import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { AdminAuthManager } from './adminAuth';
import { GoogleDriveClient } from './googleDriveClient';
import { GoogleOAuthManager } from './googleOAuthManager';
import { LocalSqliteManager } from './sqliteManager';
import { LocalTokenVault } from './tokenVault';

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'condoguard-oauth-test-'));
}

test('LocalTokenVault encrypts OAuth tokens at rest and never stores plaintext tokens', () => {
  const tmpDir = createTempDir();
  try {
    const vault = new LocalTokenVault(tmpDir, { platform: 'linux' });
    vault.saveTokens({
      accessToken: 'ya29.super-secret-access-token-xyz',
      refreshToken: '1//super-secret-refresh-token-abc',
      expiresAt: Date.now() + 3600_000,
      tokenType: 'Bearer',
      scope: 'https://www.googleapis.com/auth/drive.file',
      accountEmail: 'backup.condominio@institucional.org',
      accountDisplayName: 'Backup Institucional Portaria',
      createdAt: new Date().toISOString(),
      lastRefreshedAt: new Date().toISOString(),
    });

    const rawVaultFile = fs.readFileSync(vault.tokenFilePath, 'utf8');
    assert.ok(!rawVaultFile.includes('ya29.super-secret-access-token-xyz'));
    assert.ok(!rawVaultFile.includes('1//super-secret-refresh-token-abc'));
    assert.ok(!rawVaultFile.includes('backup.condominio@institucional.org'));

    const loaded = vault.loadTokens();
    assert.ok(loaded);
    assert.equal(loaded.accessToken, 'ya29.super-secret-access-token-xyz');
    assert.equal(loaded.refreshToken, '1//super-secret-refresh-token-abc');
    assert.equal(loaded.accountEmail, 'backup.condominio@institucional.org');

    vault.clearTokens();
    assert.equal(vault.loadTokens(), null);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('AdminAuthManager restricts config to Administrator and preserves Drive link across Porteiro shifts', () => {
  const tmpDir = createTempDir();
  const sqlite = new LocalSqliteManager({ dataDir: tmpDir });
  try {
    const admin = new AdminAuthManager(sqlite);
    assert.equal(admin.isPinConfigured(), false);

    const session = admin.setupInitialPin('9482', 'Carlos Mendes');
    assert.ok(admin.validateToken(session.token));

    sqlite.saveConfirmedDriveLink({
      accountEmail: 'portaria.2tb@condominio.org',
      accountDisplayName: 'Portaria 2TB',
      quota: {
        totalBytes: 2 * 1024 ** 4,
        usedBytes: 512 * 1024 ** 3,
        usageInDriveBytes: 512 * 1024 ** 3,
        isUnlimited: false,
        queriedAt: new Date().toISOString(),
      },
    });

    admin.switchToPorteiro('João Silva (Porteiro — Diurno)', session.token);
    assert.equal(admin.validateToken(session.token), null);
    assert.equal(admin.getStatus(session.token).activeOperatorRole, 'porteiro');

    const driveSummary = sqlite.getLinkedDriveSummary();
    assert.equal(driveSummary.linked, true);
    assert.equal(driveSummary.accountEmail, 'portaria.2tb@condominio.org');
    assert.equal(driveSummary.realBackupAuthorized, false);

    assert.throws(() => admin.verifyAndUnlock('0000'));
    const reUnlocked = admin.verifyAndUnlock('9482', 'Carlos Mendes');
    assert.ok(admin.validateToken(reUnlocked.token));

    const manifestJson = JSON.stringify(sqlite.buildEnvironmentManifest());
    assert.ok(!manifestJson.includes('admin_pin_hash'));
    assert.ok(!manifestJson.includes('admin_pin_salt'));
  } finally {
    sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('GoogleOAuthManager enforces prompt=select_account consent, pre-confirmation review, dynamic quota, and auto-refresh', async () => {
  const tmpDir = createTempDir();
  const sqlite = new LocalSqliteManager({ dataDir: tmpDir });
  const vault = new LocalTokenVault(tmpDir, { platform: 'linux' });

  let refreshCalled = 0;
  let revokeCalled = 0;
  const twoTbBytes = String(2 * 1024 ** 4);
  const usedBytes = String(350 * 1024 ** 3);

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      const bodyText = String(init?.body ?? '');
      if (bodyText.includes('grant_type=refresh_token')) {
        refreshCalled += 1;
        return new Response(
          JSON.stringify({
            access_token: 'ya29.renewed-token-2',
            expires_in: 3600,
            token_type: 'Bearer',
          }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          access_token: 'ya29.initial-token-1',
          refresh_token: '1//refresh-institucional-99',
          expires_in: 3600,
          token_type: 'Bearer',
          scope: 'openid email https://www.googleapis.com/auth/drive.file',
        }),
        { status: 200 }
      );
    }
    if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
      return new Response(
        JSON.stringify({
          user: {
            emailAddress: 'backup.institucional@condominio.org',
            displayName: 'Conta Institucional 2TB',
          },
          storageQuota: {
            limit: twoTbBytes,
            usage: usedBytes,
            usageInDrive: usedBytes,
            usageInDriveTrash: '0',
          },
        }),
        { status: 200 }
      );
    }
    if (url.startsWith('https://oauth2.googleapis.com/revoke')) {
      revokeCalled += 1;
      return new Response('', { status: 200 });
    }
    return new Response('Not found', { status: 404 });
  };

  try {
    const oauth = new GoogleOAuthManager({
      sqlite,
      vault,
      envClientId: 'test-condo-client.apps.googleusercontent.com',
      fetchImpl: mockFetch,
    });

    const flow = oauth.startOAuthFlow({
      origin: 'http://127.0.0.1:3000',
      institutionalEmail: 'backup.institucional@condominio.org',
    });

    const parsedUrl = new URL(flow.authUrl);
    assert.equal(parsedUrl.origin + parsedUrl.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
    assert.equal(parsedUrl.searchParams.get('prompt'), 'select_account consent');
    assert.equal(parsedUrl.searchParams.get('access_type'), 'offline');
    assert.equal(parsedUrl.searchParams.get('code_challenge_method'), 'S256');
    assert.equal(parsedUrl.searchParams.get('login_hint'), 'backup.institucional@condominio.org');
    assert.equal(parsedUrl.searchParams.get('include_granted_scopes'), 'false');

    const stateParam = parsedUrl.searchParams.get('state')!;
    const cb = await oauth.handleOAuthCallback({
      code: '4/0auth-code-mock',
      state: stateParam,
    });
    assert.equal(cb.ok, true);
    assert.equal(cb.accountEmail, 'backup.institucional@condominio.org');

    assert.equal(sqlite.getLinkedDriveSummary().linked, false);
    assert.equal(vault.loadTokens(), null);

    const statusBeforeConfirm = oauth.getFlowStatus(flow.flowId)!;
    assert.equal(statusBeforeConfirm.status, 'awaiting_confirmation');
    assert.equal(statusBeforeConfirm.pendingAccount?.matchesExpectedEmail, true);
    assert.equal(statusBeforeConfirm.pendingAccount?.quota.totalBytes, Number(twoTbBytes));

    const replay = await oauth.handleOAuthCallback({ code: '4/0auth-code-mock', state: stateParam });
    assert.equal(replay.ok, false);

    const confirmed = oauth.confirmPendingLink(flow.flowId);
    assert.equal(confirmed.linkedEmail, 'backup.institucional@condominio.org');
    assert.equal(sqlite.getLinkedDriveSummary().linked, true);
    assert.equal(sqlite.getLinkedDriveSummary().realBackupAuthorized, false);

    const stored = vault.loadTokens()!;
    vault.saveTokens({ ...stored, expiresAt: Date.now() + 30_000 });
    const renewed = await oauth.ensureValidAccessToken();
    assert.equal(renewed.refreshed, true);
    assert.equal(renewed.accessToken, 'ya29.renewed-token-2');
    assert.equal(refreshCalled, 1);

    await oauth.disconnectAccount();
    assert.equal(revokeCalled, 1);
    assert.equal(sqlite.getLinkedDriveSummary().linked, false);
    assert.equal(vault.loadTokens(), null);
  } finally {
    sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('GoogleDriveClient runFullConnectionValidation tests quota, folder creation, round-trip SHA-256 download, 3-case incremental check, and forced refresh', async () => {
  const tmpDir = createTempDir();
  const sqlite = new LocalSqliteManager({ dataDir: tmpDir });
  const vault = new LocalTokenVault(tmpDir, { platform: 'linux' });

  interface StoredRemoteObj {
    id: string;
    name: string;
    mimeType: string;
    parentId: string;
    content: Buffer;
    md5Checksum: string;
    modifiedTime: string;
    appProperties: Record<string, string>;
  }

  const remoteFolders = new Map<string, { id: string; name: string; parentId?: string; modifiedTime: string }>();
  const remoteFiles = new Map<string, StoredRemoteObj>();
  let folderPatchCalls = 0;
  let refreshCalls = 0;
  let idSeq = 1;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';

    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      refreshCalls += 1;
      return new Response(
        JSON.stringify({
          access_token: `ya29.refreshed-${refreshCalls}`,
          expires_in: 3600,
          token_type: 'Bearer',
        }),
        { status: 200 }
      );
    }

    if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
      return new Response(
        JSON.stringify({
          user: {
            emailAddress: 'backup.institucional@condominio.org',
            displayName: 'Portaria Institucional 2TB',
          },
          storageQuota: {
            limit: String(2 * 1024 ** 4),
            usage: String(128 * 1024 ** 3),
            usageInDrive: String(128 * 1024 ** 3),
            usageInDriveTrash: '0',
          },
        }),
        { status: 200 }
      );
    }

    const parsed = new URL(url);

    if (parsed.origin === 'https://www.googleapis.com' && parsed.pathname === '/drive/v3/files' && method === 'GET') {
      const q = parsed.searchParams.get('q') ?? '';
      if (q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
        const nameMatch = q.match(/name = '([^']+)'/);
        const name = nameMatch?.[1] ?? '';
        const matched = Array.from(remoteFolders.values()).filter((f) => f.name === name);
        return new Response(
          JSON.stringify({
            files: matched.map((m) => ({
              id: m.id,
              name: m.name,
              mimeType: 'application/vnd.google-apps.folder',
              modifiedTime: m.modifiedTime,
            })),
          }),
          { status: 200 }
        );
      }

      const parentMatch = q.match(/'([^']+)' in parents/);
      const parentId = parentMatch?.[1];
      const matchedFiles = Array.from(remoteFiles.values()).filter(
        (f) => !parentId || f.parentId === parentId
      );
      return new Response(
        JSON.stringify({
          files: matchedFiles.map((f) => ({
            id: f.id,
            name: f.name,
            mimeType: f.mimeType,
            size: String(f.content.length),
            md5Checksum: f.md5Checksum,
            modifiedTime: f.modifiedTime,
            appProperties: f.appProperties,
          })),
        }),
        { status: 200 }
      );
    }

    // Create folder (JSON POST to /drive/v3/files?fields=id,name)
    if (parsed.origin === 'https://www.googleapis.com' && parsed.pathname === '/drive/v3/files' && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        name: string;
        parents?: string[];
      };
      const id = `drive_folder_${idSeq++}_valid`;
      const created = {
        id,
        name: body.name,
        parentId: body.parents?.[0],
        modifiedTime: new Date().toISOString(),
      };
      remoteFolders.set(id, created);
      return new Response(JSON.stringify({ id, name: body.name }), { status: 200 });
    }

    // Upload multipart
    if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
      const rawBuf = Buffer.isBuffer(init?.body) ? init.body : Buffer.from(String(init?.body ?? ''));
      const raw = rawBuf.toString('utf8');
      const boundary = '--condoguard_';
      const firstHeaderEnd = raw.indexOf('\r\n\r\n');
      const metaBoundaryIdx = raw.indexOf(`\r\n${boundary}`, firstHeaderEnd);
      const metaJson = raw.slice(firstHeaderEnd + 4, metaBoundaryIdx);
      const meta = JSON.parse(metaJson) as {
        name?: string;
        mimeType?: string;
        parents?: string[];
        appProperties?: Record<string, string>;
      };

      const secondPartHeaderEnd = raw.indexOf('\r\n\r\n', metaBoundaryIdx);
      const endBoundaryIdx = raw.lastIndexOf(`\r\n${boundary}`);
      const contentBuf = Buffer.from(raw.slice(secondPartHeaderEnd + 4, endBoundaryIdx), 'utf8');
      const md5 = crypto.createHash('md5').update(contentBuf).digest('hex');

      const existingIdMatch = url.match(/\/files\/([^?]+)/);
      const fileId = existingIdMatch?.[1] ?? `drive_file_${idSeq++}_valid`;
      const existingObj = existingIdMatch?.[1] ? remoteFiles.get(existingIdMatch[1]) : undefined;

      const storedObj: StoredRemoteObj = {
        id: fileId,
        name: meta.name ?? existingObj?.name ?? 'probe.bin',
        mimeType: meta.mimeType ?? existingObj?.mimeType ?? 'application/octet-stream',
        parentId: meta.parents?.[0] ?? existingObj?.parentId ?? 'root',
        content: contentBuf,
        md5Checksum: md5,
        modifiedTime: new Date().toISOString(),
        appProperties: meta.appProperties ?? existingObj?.appProperties ?? {},
      };
      remoteFiles.set(fileId, storedObj);

      return new Response(
        JSON.stringify({
          id: storedObj.id,
          name: storedObj.name,
          md5Checksum: storedObj.md5Checksum,
          size: String(storedObj.content.length),
          modifiedTime: storedObj.modifiedTime,
        }),
        { status: 200 }
      );
    }

    // Download file bytes (alt=media)
    if (url.includes('alt=media')) {
      const match = url.match(/\/files\/([^?]+)/);
      const fileId = match?.[1] ?? '';
      const storedObj = remoteFiles.get(fileId);
      if (!storedObj) return new Response('Not found', { status: 404 });
      return new Response(new Uint8Array(storedObj.content), { status: 200 });
    }

    // GET single file metadata or PATCH folder timestamp
    if (url.startsWith('https://www.googleapis.com/drive/v3/files/')) {
      const match = url.match(/\/files\/([^?]+)/);
      const id = match?.[1] ?? '';
      if (method === 'PATCH') {
        folderPatchCalls += 1;
        return new Response(
          JSON.stringify({ id, modifiedTime: new Date().toISOString() }),
          { status: 200 }
        );
      }
      if (remoteFolders.has(id)) {
        const f = remoteFolders.get(id)!;
        return new Response(JSON.stringify({ id: f.id, name: f.name }), { status: 200 });
      }
      if (remoteFiles.has(id)) {
        const f = remoteFiles.get(id)!;
        return new Response(
          JSON.stringify({
            id: f.id,
            name: f.name,
            size: String(f.content.length),
            md5Checksum: f.md5Checksum,
            modifiedTime: f.modifiedTime,
            appProperties: f.appProperties,
          }),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    }

    return new Response('Not found', { status: 404 });
  };

  try {
    vault.saveTokens({
      accessToken: 'ya29.valid-test-token',
      refreshToken: '1//refresh-test',
      expiresAt: Date.now() + 3600_000,
      tokenType: 'Bearer',
      scope: 'https://www.googleapis.com/auth/drive.file',
      accountEmail: 'backup.institucional@condominio.org',
      accountDisplayName: 'Portaria Institucional 2TB',
      createdAt: new Date().toISOString(),
      lastRefreshedAt: new Date().toISOString(),
    });
    sqlite.saveConfirmedDriveLink({
      accountEmail: 'backup.institucional@condominio.org',
      accountDisplayName: 'Portaria Institucional 2TB',
      quota: null,
    });

    const oauth = new GoogleOAuthManager({
      sqlite,
      vault,
      envClientId: 'test-client.apps.googleusercontent.com',
      fetchImpl: mockFetch,
    });
    const drive = new GoogleDriveClient({ oauth, sqlite, fetchImpl: mockFetch });

    const report = await drive.runFullConnectionValidation();
    assert.equal(report.overallPassed, true);
    assert.equal(report.accountEmail, 'backup.institucional@condominio.org');
    assert.equal(report.targetRootFolder, 'CondoGuard Portaria - Backups');
    assert.ok(report.targetFolderId.length > 0);
    assert.equal(report.readWriteVerified, true);
    assert.equal(report.roundTripIntegrity.byteForByteMatch, true);
    assert.equal(report.roundTripIntegrity.originalSha256, report.roundTripIntegrity.downloadedSha256);
    assert.equal(report.incrementalCheck.identicalPreservedCount, 1);
    assert.equal(report.incrementalCheck.newUploadedCount, 1);
    assert.equal(report.incrementalCheck.modifiedUpdatedCount, 1);
    assert.ok(report.incrementalCheck.bytesSavedByIncremental > 0);
    assert.equal(report.tokenRefreshCheck.tested, true);
    assert.equal(report.tokenRefreshCheck.refreshed, true);
    assert.equal(refreshCalls, 1);
    assert.ok(report.remoteFolderUpdatedAt);
    assert.ok(folderPatchCalls >= 3);

    // Persiste targetFolderId e último relatório no SQLite
    const summaryAfter = sqlite.getLinkedDriveSummary();
    assert.equal(summaryAfter.targetFolderId, report.targetFolderId);
    assert.ok(summaryAfter.lastValidation);
    const lastValidation = summaryAfter.lastValidation as { overallPassed?: boolean };
    assert.equal(lastValidation.overallPassed, true);

    // Snapshot real continua bloqueado antes da autorização explícita
    const { snapshot } = sqlite.createConsistentSnapshot({ triggerSource: 'manual' });
    await assert.rejects(() => drive.syncSnapshotToDrive(snapshot.id), /autorização administrativa/i);
  } finally {
    sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Integrated OAuth config wizard encrypts Client Secret, persists Redirect URI & Target Folder, and auto-creates root backup folder on confirmation', async () => {
  const tmpDir = createTempDir();
  const sqlite = new LocalSqliteManager({ dataDir: tmpDir });
  const vault = new LocalTokenVault(tmpDir, { platform: 'linux' });

  let observedTokenSecret: string | null = null;
  let observedRedirectUri: string | null = null;
  let createdFolderName: string | null = null;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';

    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      const form = new URLSearchParams(String(init?.body ?? ''));
      observedTokenSecret = form.get('client_secret');
      observedRedirectUri = form.get('redirect_uri');
      return new Response(
        JSON.stringify({
          access_token: 'ya29.wizard-access',
          refresh_token: '1//wizard-refresh',
          expires_in: 3600,
          token_type: 'Bearer',
          scope: 'openid email https://www.googleapis.com/auth/drive.file',
        }),
        { status: 200 }
      );
    }

    if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
      return new Response(
        JSON.stringify({
          user: {
            emailAddress: 'portaria.2tb@condominio.org',
            displayName: 'Portaria 2TB Oficial',
          },
          storageQuota: {
            limit: String(2 * 1024 ** 4),
            usage: String(25 * 1024 ** 3),
            usageInDrive: String(25 * 1024 ** 3),
            usageInDriveTrash: '0',
          },
        }),
        { status: 200 }
      );
    }

    const parsed = new URL(url);
    if (parsed.origin === 'https://www.googleapis.com' && parsed.pathname === '/drive/v3/files' && method === 'GET') {
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    }
    if (parsed.origin === 'https://www.googleapis.com' && parsed.pathname === '/drive/v3/files' && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { name: string };
      createdFolderName = body.name;
      return new Response(JSON.stringify({ id: 'drive_folder_auto_root_01', name: body.name }), { status: 200 });
    }

    return new Response('{}', { status: 200 });
  };

  try {
    const oauth = new GoogleOAuthManager({ sqlite, vault, fetchImpl: mockFetch });
    const drive = new GoogleDriveClient({ oauth, sqlite, fetchImpl: mockFetch });

    const savedCfg = oauth.saveOAuthConfiguration({
      clientId: 'wizard-client-id.apps.googleusercontent.com',
      clientSecret: 'GOCSPX-segredo-local-teste',
      redirectUri: 'http://127.0.0.1:3000/api/oauth/google/callback',
      targetFolder: 'CondoGuard Portaria - Backups',
    });

    assert.equal(savedCfg.clientIdConfigured, true);
    assert.equal(savedCfg.clientSecretConfigured, true);
    assert.equal(savedCfg.effectiveRedirectUri, 'http://127.0.0.1:3000/api/oauth/google/callback');
    assert.equal(savedCfg.targetRootFolder, 'CondoGuard Portaria - Backups');

    // Garante que o Client Secret no disco está criptografado e jamais em texto puro
    const rawSecretFile = fs.readFileSync(vault.clientSecretFilePath, 'utf8');
    assert.ok(!rawSecretFile.includes('GOCSPX-segredo-local-teste'));
    assert.equal(vault.hasClientSecret(), true);
    assert.equal(vault.loadClientSecret(), 'GOCSPX-segredo-local-teste');

    const flow = oauth.startOAuthFlow({ institutionalEmail: 'portaria.2tb@condominio.org' });
    const state = new URL(flow.authUrl).searchParams.get('state')!;
    const cb = await oauth.handleOAuthCallback({ code: '4/wizard-code', state });
    assert.equal(cb.ok, true);
    assert.equal(observedTokenSecret, 'GOCSPX-segredo-local-teste');
    assert.equal(observedRedirectUri, 'http://127.0.0.1:3000/api/oauth/google/callback');

    oauth.confirmPendingLink(flow.flowId);
    const rootFolder = await drive.ensureTargetRootFolder();
    assert.equal(createdFolderName, 'CondoGuard Portaria - Backups');
    assert.equal(rootFolder.folderId, 'drive_folder_auto_root_01');
    assert.equal(sqlite.getLinkedDriveSummary().targetFolderId, 'drive_folder_auto_root_01');
  } finally {
    sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

