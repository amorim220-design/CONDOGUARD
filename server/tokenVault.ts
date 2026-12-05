import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export interface ProtectedOAuthTokens {
  accessToken: string;
  refreshToken: string | null;
  expiresAt: number; // epoch ms
  tokenType: string;
  scope: string;
  accountEmail: string;
  accountDisplayName: string;
  createdAt: string;
  lastRefreshedAt: string;
}

export interface PublicTokenVaultMetadata {
  hasStoredTokens: boolean;
  hasRefreshToken: boolean;
  tokenExpiresAt: string | null;
  lastRefreshedAt: string | null;
  protectionMechanism: string;
  accountEmail: string | null;
  accountDisplayName: string | null;
  autoRenewEnabled: boolean;
}

interface EncryptedEnvelopeV1 {
  version: 1;
  alg: 'aes-256-gcm';
  dpapiProtectedKey?: string;
  iv: string;
  tag: string;
  ciphertext: string;
  updatedAt: string;
}

const AAD_CONTEXT = Buffer.from('condoguard-portaria-drive-vault-v1', 'utf8');

/**
 * Cofre local criptografado para tokens OAuth 2.0 do Google Drive.
 * - Nunca grava tokens em texto puro no disco, no SQLite, no frontend ou no GitHub.
 * - Utiliza AES-256-GCM com chave local selada (e encapsulamento DPAPI adicional no Windows quando disponível).
 */
export class LocalTokenVault {
  readonly vaultDir: string;
  readonly tokenFilePath: string;
  readonly clientSecretFilePath: string;
  readonly sealKeyPath: string;
  private readonly platform: NodeJS.Platform;

  constructor(baseDataDir: string, options?: { platform?: NodeJS.Platform }) {
    this.platform = options?.platform ?? process.platform;
    this.vaultDir = path.join(path.resolve(baseDataDir), 'vault');
    this.tokenFilePath = path.join(this.vaultDir, 'google_drive_tokens.enc');
    this.clientSecretFilePath = path.join(this.vaultDir, 'google_oauth_client.enc');
    this.sealKeyPath = path.join(this.vaultDir, '.machine_seal.key');
  }

  private ensureVaultDir(): void {
    if (!fs.existsSync(this.vaultDir)) {
      fs.mkdirSync(this.vaultDir, { recursive: true, mode: 0o700 });
    }
    try {
      fs.chmodSync(this.vaultDir, 0o700);
    } catch {
      // Permissões POSIX podem não se aplicar no Windows
    }
  }

  private getOrCreateMachineKey(): Buffer {
    this.ensureVaultDir();
    if (fs.existsSync(this.sealKeyPath)) {
      const rawHex = fs.readFileSync(this.sealKeyPath, 'utf8').trim();
      const parsed = Buffer.from(rawHex, 'hex');
      if (parsed.length === 32) {
        return parsed;
      }
    }
    const key = crypto.randomBytes(32);
    fs.writeFileSync(this.sealKeyPath, key.toString('hex'), { encoding: 'utf8', mode: 0o600 });
    try {
      fs.chmodSync(this.sealKeyPath, 0o600);
    } catch {
      // Windows NTFS usa ACLs de usuário
    }
    return key;
  }

  private tryWrapWithWindowsDpapi(plainBuffer: Buffer): string | undefined {
    if (this.platform !== 'win32') return undefined;
    try {
      const b64 = plainBuffer.toString('base64');
      const psScript = [
        'Add-Type -AssemblyName System.Security;',
        `$bytes = [Convert]::FromBase64String('${b64}');`,
        '$enc = [System.Security.Cryptography.ProtectedData]::Protect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::LocalMachine);',
        '[Convert]::ToBase64String($enc)',
      ].join(' ');
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
        encoding: 'utf8',
        timeout: 4000,
      }).trim();
      return out || undefined;
    } catch {
      return undefined;
    }
  }

  private tryUnwrapWindowsDpapi(dpapiBase64: string): Buffer | null {
    if (this.platform !== 'win32') return null;
    try {
      if (!/^[A-Za-z0-9+/=]+$/.test(dpapiBase64)) return null;
      const psScript = [
        'Add-Type -AssemblyName System.Security;',
        `$bytes = [Convert]::FromBase64String('${dpapiBase64}');`,
        '$dec = [System.Security.Cryptography.ProtectedData]::Unprotect($bytes, $null, [System.Security.Cryptography.DataProtectionScope]::LocalMachine);',
        '[Convert]::ToBase64String($dec)',
      ].join(' ');
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
        encoding: 'utf8',
        timeout: 4000,
      }).trim();
      return out ? Buffer.from(out, 'base64') : null;
    } catch {
      return null;
    }
  }

  private saveEncryptedJson(targetFilePath: string, payloadObj: unknown): void {
    this.ensureVaultDir();
    const machineKey = this.getOrCreateMachineKey();
    const dek = crypto.randomBytes(32);
    const derivedMaster = crypto.scryptSync(machineKey, 'condoguard-vault-salt-v1', 32);

    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', dek, iv);
    cipher.setAAD(AAD_CONTEXT);
    const serialized = Buffer.from(JSON.stringify(payloadObj), 'utf8');
    const ciphertext = Buffer.concat([cipher.update(serialized), cipher.final()]);
    const tag = cipher.getAuthTag();

    // Se no Windows, protege a DEK com DPAPI; caso contrário, protege a DEK com AES-256-GCM usando a chave da máquina
    const dpapiWrapped = this.tryWrapWithWindowsDpapi(dek);
    let keyPayload: string | undefined = dpapiWrapped;
    if (!keyPayload) {
      const keyIv = crypto.randomBytes(12);
      const keyCipher = crypto.createCipheriv('aes-256-gcm', derivedMaster, keyIv);
      keyCipher.setAAD(AAD_CONTEXT);
      const encDek = Buffer.concat([keyCipher.update(dek), keyCipher.final()]);
      const keyTag = keyCipher.getAuthTag();
      keyPayload = `local:${keyIv.toString('base64')}:${keyTag.toString('base64')}:${encDek.toString('base64')}`;
    }

    const envelope: EncryptedEnvelopeV1 = {
      version: 1,
      alg: 'aes-256-gcm',
      dpapiProtectedKey: keyPayload,
      iv: iv.toString('base64'),
      tag: tag.toString('base64'),
      ciphertext: ciphertext.toString('base64'),
      updatedAt: new Date().toISOString(),
    };

    const tempPath = `${targetFilePath}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(envelope, null, 2), { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tempPath, targetFilePath);
    try {
      fs.chmodSync(targetFilePath, 0o600);
    } catch {
      // Windows
    }
  }

  private loadEncryptedJson<T>(targetFilePath: string): T | null {
    if (!fs.existsSync(targetFilePath)) {
      return null;
    }
    try {
      const raw = fs.readFileSync(targetFilePath, 'utf8');
      const envelope = JSON.parse(raw) as EncryptedEnvelopeV1;
      if (envelope.version !== 1 || envelope.alg !== 'aes-256-gcm' || !envelope.dpapiProtectedKey) {
        return null;
      }

      let dek: Buffer | null = null;
      if (envelope.dpapiProtectedKey.startsWith('local:')) {
        const parts = envelope.dpapiProtectedKey.split(':');
        if (parts.length !== 4) return null;
        const machineKey = this.getOrCreateMachineKey();
        const derivedMaster = crypto.scryptSync(machineKey, 'condoguard-vault-salt-v1', 32);
        const keyIv = Buffer.from(parts[1], 'base64');
        const keyTag = Buffer.from(parts[2], 'base64');
        const encDek = Buffer.from(parts[3], 'base64');
        const keyDecipher = crypto.createDecipheriv('aes-256-gcm', derivedMaster, keyIv);
        keyDecipher.setAAD(AAD_CONTEXT);
        keyDecipher.setAuthTag(keyTag);
        dek = Buffer.concat([keyDecipher.update(encDek), keyDecipher.final()]);
      } else {
        dek = this.tryUnwrapWindowsDpapi(envelope.dpapiProtectedKey);
      }

      if (!dek || dek.length !== 32) return null;

      const decipher = crypto.createDecipheriv(
        'aes-256-gcm',
        dek,
        Buffer.from(envelope.iv, 'base64')
      );
      decipher.setAAD(AAD_CONTEXT);
      decipher.setAuthTag(Buffer.from(envelope.tag, 'base64'));
      const plaintext = Buffer.concat([
        decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
        decipher.final(),
      ]);

      return JSON.parse(plaintext.toString('utf8')) as T;
    } catch {
      return null;
    }
  }

  private secureDeleteFile(targetFilePath: string): void {
    if (fs.existsSync(targetFilePath)) {
      try {
        const len = fs.statSync(targetFilePath).size;
        if (len > 0) {
          fs.writeFileSync(targetFilePath, crypto.randomBytes(len));
        }
      } catch {
        // segue para remoção
      }
      fs.unlinkSync(targetFilePath);
    }
  }

  saveTokens(tokens: ProtectedOAuthTokens): void {
    this.saveEncryptedJson(this.tokenFilePath, tokens);
  }

  loadTokens(): ProtectedOAuthTokens | null {
    return this.loadEncryptedJson<ProtectedOAuthTokens>(this.tokenFilePath);
  }

  clearTokens(): void {
    this.secureDeleteFile(this.tokenFilePath);
  }

  saveClientSecret(clientSecret: string): void {
    const clean = clientSecret.trim();
    if (!clean) {
      this.clearClientSecret();
      return;
    }
    this.saveEncryptedJson(this.clientSecretFilePath, { clientSecret: clean });
  }

  loadClientSecret(): string | null {
    const loaded = this.loadEncryptedJson<{ clientSecret?: string }>(this.clientSecretFilePath);
    return loaded?.clientSecret?.trim() || null;
  }

  hasClientSecret(): boolean {
    return Boolean(this.loadClientSecret());
  }

  clearClientSecret(): void {
    this.secureDeleteFile(this.clientSecretFilePath);
  }

  getPublicMetadata(): PublicTokenVaultMetadata {
    const loaded = this.loadTokens();
    if (!loaded) {
      return {
        hasStoredTokens: false,
        hasRefreshToken: false,
        tokenExpiresAt: null,
        lastRefreshedAt: null,
        protectionMechanism:
          this.platform === 'win32'
            ? 'AES-256-GCM + Windows DPAPI (cofre local)'
            : 'AES-256-GCM (cofre local isolado)',
        accountEmail: null,
        accountDisplayName: null,
        autoRenewEnabled: false,
      };
    }

    return {
      hasStoredTokens: true,
      hasRefreshToken: Boolean(loaded.refreshToken),
      tokenExpiresAt: new Date(loaded.expiresAt).toISOString(),
      lastRefreshedAt: loaded.lastRefreshedAt,
      protectionMechanism:
        this.platform === 'win32'
          ? 'AES-256-GCM + Windows DPAPI (cofre local)'
          : 'AES-256-GCM (cofre local isolado)',
      accountEmail: loaded.accountEmail,
      accountDisplayName: loaded.accountDisplayName,
      autoRenewEnabled: Boolean(loaded.refreshToken),
    };
  }
}
