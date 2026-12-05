import crypto from 'node:crypto';
import type { LocalSqliteManager } from './sqliteManager';
import type { LocalTokenVault, ProtectedOAuthTokens, PublicTokenVaultMetadata } from './tokenVault';

export const GOOGLE_OAUTH_AUTH_ENDPOINT = 'https://accounts.google.com/o/oauth2/v2/auth';
export const GOOGLE_OAUTH_TOKEN_ENDPOINT = 'https://oauth2.googleapis.com/token';
export const GOOGLE_OAUTH_REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';
export const GOOGLE_DRIVE_ABOUT_ENDPOINT =
  'https://www.googleapis.com/drive/v3/about?fields=user(emailAddress,displayName,photoLink),storageQuota(limit,usage,usageInDrive,usageInDriveTrash)';

export const GOOGLE_DRIVE_MINIMAL_SCOPES = [
  'openid',
  'email',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/drive.metadata.readonly',
] as const;

export interface ParsedDriveQuota {
  totalBytes: number;
  usedBytes: number;
  usageInDriveBytes: number;
  usageInTrashBytes: number;
  availableBytes: number;
  usedPercent: number;
  isUnlimited: boolean;
  queriedAt: string;
}

export interface PendingAuthenticatedAccount {
  accountEmail: string;
  accountDisplayName: string;
  institutionalEmailExpected: string;
  matchesExpectedEmail: boolean | null;
  quota: ParsedDriveQuota;
  tokens: ProtectedOAuthTokens;
}

export interface OAuthFlowPublicState {
  flowId: string;
  status: 'awaiting_google' | 'awaiting_confirmation' | 'confirmed' | 'cancelled' | 'error';
  authUrl: string;
  redirectUri: string;
  promptUsed: 'select_account consent';
  institutionalEmailHint: string;
  createdAt: string;
  expiresAt: string;
  errorMessage: string | null;
  pendingAccount: {
    accountEmail: string;
    accountDisplayName: string;
    institutionalEmailExpected: string;
    matchesExpectedEmail: boolean | null;
    quota: ParsedDriveQuota;
  } | null;
}

interface InternalOAuthFlow {
  flowId: string;
  state: string;
  codeVerifier: string;
  clientId: string;
  redirectUri: string;
  authUrl: string;
  institutionalEmailHint: string;
  status: OAuthFlowPublicState['status'];
  createdAtMs: number;
  expiresAtMs: number;
  errorMessage: string | null;
  pending: PendingAuthenticatedAccount | null;
}

type FetchLike = typeof fetch;

const FLOW_TTL_MS = 10 * 60 * 1000;
const SAFE_ORIGIN_RE = /^https?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?$/;
const SAFE_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseGoogleDriveQuota(rawQuota?: {
  limit?: string;
  usage?: string;
  usageInDrive?: string;
  usageInDriveTrash?: string;
}): ParsedDriveQuota {
  const usedBytes = Math.max(0, Number(rawQuota?.usage ?? 0) || 0);
  const usageInDriveBytes = Math.max(0, Number(rawQuota?.usageInDrive ?? usedBytes) || 0);
  const usageInTrashBytes = Math.max(0, Number(rawQuota?.usageInDriveTrash ?? 0) || 0);
  const rawLimit = rawQuota?.limit ? Number(rawQuota.limit) : 0;
  const isUnlimited = !Number.isFinite(rawLimit) || rawLimit <= 0;
  const totalBytes = isUnlimited ? Math.max(usedBytes, 1) : rawLimit;
  const availableBytes = isUnlimited ? 0 : Math.max(0, totalBytes - usedBytes);
  const usedPercent = isUnlimited
    ? 0
    : Number(Math.min(100, (usedBytes / Math.max(1, totalBytes)) * 100).toFixed(1));

  return {
    totalBytes,
    usedBytes,
    usageInDriveBytes,
    usageInTrashBytes,
    availableBytes,
    usedPercent,
    isUnlimited,
    queriedAt: new Date().toISOString(),
  };
}

export class GoogleOAuthManager {
  private readonly sqlite: LocalSqliteManager;
  private readonly vault: LocalTokenVault;
  private readonly envClientId: string;
  private readonly envClientSecret: string;
  private readonly envRedirectUri: string;
  private readonly fetchImpl: FetchLike;
  private readonly flows = new Map<string, InternalOAuthFlow>();
  private reauthRequired = false;
  private lastRefreshError: string | null = null;

  constructor(options: {
    sqlite: LocalSqliteManager;
    vault: LocalTokenVault;
    envClientId?: string;
    envClientSecret?: string;
    envRedirectUri?: string;
    fetchImpl?: FetchLike;
  }) {
    this.sqlite = options.sqlite;
    this.vault = options.vault;
    this.envClientId = (options.envClientId ?? '').trim();
    this.envClientSecret = (options.envClientSecret ?? '').trim();
    this.envRedirectUri = (options.envRedirectUri ?? '').trim();
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private pruneExpiredFlows(): void {
    const now = Date.now();
    for (const [id, flow] of this.flows.entries()) {
      if (flow.expiresAtMs <= now) {
        this.flows.delete(id);
      }
    }
  }

  private getEffectiveClientSecret(): string {
    return this.envClientSecret || this.vault.loadClientSecret() || '';
  }

  hasClientSecretConfigured(): boolean {
    return Boolean(this.getEffectiveClientSecret());
  }

  getResolvedRedirectUri(origin?: string): string {
    const customRedirectUri = this.sqlite.getGoogleDriveRedirectUri();
    if (customRedirectUri) return customRedirectUri;
    if (this.envRedirectUri) return this.envRedirectUri;
    const cleanOrigin = (origin ?? '').trim();
    if (SAFE_ORIGIN_RE.test(cleanOrigin)) {
      return `${cleanOrigin}/api/oauth/google/callback`;
    }
    return `http://${this.sqlite.windowsAgentHost}:3000/api/oauth/google/callback`;
  }

  saveOAuthConfiguration(input: {
    clientId?: string;
    clientSecret?: string;
    redirectUri?: string;
    targetFolder?: string;
  }): {
    clientIdConfigured: boolean;
    clientSecretConfigured: boolean;
    effectiveRedirectUri: string;
    targetRootFolder: string;
  } {
    if (typeof input.clientId === 'string' && input.clientId.trim().length > 0) {
      this.sqlite.saveGoogleDriveClientId(input.clientId);
    }
    if (typeof input.clientSecret === 'string' && input.clientSecret.trim().length > 0) {
      this.vault.saveClientSecret(input.clientSecret);
    }
    if (typeof input.redirectUri === 'string') {
      this.sqlite.saveGoogleDriveRedirectUri(input.redirectUri);
    }
    if (typeof input.targetFolder === 'string' && input.targetFolder.trim().length > 0) {
      this.sqlite.saveLocalConfig({ targetRootFolder: input.targetFolder });
    }
    const summary = this.sqlite.getLinkedDriveSummary(this.envClientId);
    return {
      clientIdConfigured: summary.clientIdConfigured,
      clientSecretConfigured: this.hasClientSecretConfigured(),
      effectiveRedirectUri: this.getResolvedRedirectUri(),
      targetRootFolder: summary.targetRootFolder,
    };
  }

  startOAuthFlow(input: {
    origin?: string;
    institutionalEmail?: string;
    clientId?: string;
    clientSecret?: string;
    redirectUri?: string;
    targetFolder?: string;
  }): OAuthFlowPublicState {
    this.pruneExpiredFlows();

    if (typeof input.clientId === 'string' && input.clientId.trim().length > 0) {
      this.sqlite.saveGoogleDriveClientId(input.clientId);
    }
    if (typeof input.clientSecret === 'string' && input.clientSecret.trim().length > 0) {
      this.vault.saveClientSecret(input.clientSecret);
    }
    if (typeof input.redirectUri === 'string' && input.redirectUri.trim().length > 0) {
      this.sqlite.saveGoogleDriveRedirectUri(input.redirectUri);
    }
    if (typeof input.targetFolder === 'string' && input.targetFolder.trim().length > 0) {
      this.sqlite.saveLocalConfig({ targetRootFolder: input.targetFolder });
    }

    const effectiveClientId = this.sqlite.getEffectiveGoogleDriveClientId(this.envClientId);
    if (!effectiveClientId) {
      throw new Error(
        'Configure o ID do Cliente OAuth 2.0 (GOOGLE_DRIVE_CLIENT_ID) no Assistente de Configuração OAuth antes de abrir a página oficial do Google.'
      );
    }

    const institutionalEmailHint = (input.institutionalEmail ?? '').trim();
    if (institutionalEmailHint && !SAFE_EMAIL_RE.test(institutionalEmailHint)) {
      throw new Error('Informe um endereço de e-mail institucional válido ou deixe o campo em branco.');
    }

    if (institutionalEmailHint) {
      this.sqlite.saveLocalConfig({ plannedAccountLabel: institutionalEmailHint });
    }

    const flowId = crypto.randomBytes(12).toString('hex');
    const state = crypto.randomBytes(24).toString('hex');
    const codeVerifier = crypto.randomBytes(48).toString('base64url');
    const codeChallenge = crypto.createHash('sha256').update(codeVerifier).digest('base64url');
    const redirectUri = this.getResolvedRedirectUri(input.origin);

    const params = new URLSearchParams({
      client_id: effectiveClientId,
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: GOOGLE_DRIVE_MINIMAL_SCOPES.join(' '),
      access_type: 'offline',
      prompt: 'select_account consent',
      include_granted_scopes: 'false',
      code_challenge: codeChallenge,
      code_challenge_method: 'S256',
      state,
    });

    // Opcionalmente sugere o e-mail institucional informado, mantendo o seletor de contas e "Usar outra conta"
    if (institutionalEmailHint) {
      params.set('login_hint', institutionalEmailHint);
    }

    const authUrl = `${GOOGLE_OAUTH_AUTH_ENDPOINT}?${params.toString()}`;
    const now = Date.now();
    const flow: InternalOAuthFlow = {
      flowId,
      state,
      codeVerifier,
      clientId: effectiveClientId,
      redirectUri,
      authUrl,
      institutionalEmailHint,
      status: 'awaiting_google',
      createdAtMs: now,
      expiresAtMs: now + FLOW_TTL_MS,
      errorMessage: null,
      pending: null,
    };

    this.flows.set(flowId, flow);
    return this.toPublicFlow(flow);
  }

  private toPublicFlow(flow: InternalOAuthFlow): OAuthFlowPublicState {
    return {
      flowId: flow.flowId,
      status: flow.status,
      authUrl: flow.authUrl,
      redirectUri: flow.redirectUri,
      promptUsed: 'select_account consent',
      institutionalEmailHint: flow.institutionalEmailHint,
      createdAt: new Date(flow.createdAtMs).toISOString(),
      expiresAt: new Date(flow.expiresAtMs).toISOString(),
      errorMessage: flow.errorMessage,
      pendingAccount: flow.pending
        ? {
            accountEmail: flow.pending.accountEmail,
            accountDisplayName: flow.pending.accountDisplayName,
            institutionalEmailExpected: flow.pending.institutionalEmailExpected,
            matchesExpectedEmail: flow.pending.matchesExpectedEmail,
            quota: flow.pending.quota,
          }
        : null,
    };
  }

  getFlowStatus(flowId: string): OAuthFlowPublicState | null {
    this.pruneExpiredFlows();
    const flow = this.flows.get(flowId);
    return flow ? this.toPublicFlow(flow) : null;
  }

  async handleOAuthCallback(params: {
    code?: string;
    state?: string;
    error?: string;
    errorDescription?: string;
  }): Promise<{ ok: boolean; flowId: string | null; title: string; message: string; accountEmail?: string }> {
    this.pruneExpiredFlows();

    const state = (params.state ?? '').trim();
    if (!state) {
      return {
        ok: false,
        flowId: null,
        title: 'Sessão de autenticação inválida',
        message: 'Parâmetro de segurança (state) ausente no retorno do Google.',
      };
    }

    const flow = Array.from(this.flows.values()).find((item) => item.state === state);
    if (!flow) {
      return {
        ok: false,
        flowId: null,
        title: 'Solicitação expirada ou já utilizada',
        message: 'Inicie novamente a vinculação pela área administrativa do CondoGuard Portaria.',
      };
    }

    // Consome o state para impedir reutilização
    flow.state = `consumed_${crypto.randomBytes(8).toString('hex')}`;

    if (params.error) {
      flow.status = params.error === 'access_denied' ? 'cancelled' : 'error';
      flow.errorMessage =
        params.error === 'access_denied'
          ? 'Autorização cancelada na tela do Google pelo administrador.'
          : `Google OAuth retornou erro: ${params.errorDescription || params.error}`;
      return {
        ok: false,
        flowId: flow.flowId,
        title: flow.status === 'cancelled' ? 'Vinculação cancelada' : 'Falha na autenticação Google',
        message: flow.errorMessage,
      };
    }

    const code = (params.code ?? '').trim();
    if (!code) {
      flow.status = 'error';
      flow.errorMessage = 'Código de autorização OAuth 2.0 não recebido.';
      return {
        ok: false,
        flowId: flow.flowId,
        title: 'Código de autorização ausente',
        message: flow.errorMessage,
      };
    }

    try {
      const tokenBody = new URLSearchParams({
        code,
        client_id: flow.clientId,
        redirect_uri: flow.redirectUri,
        grant_type: 'authorization_code',
        code_verifier: flow.codeVerifier,
      });
      const effectiveSecret = this.getEffectiveClientSecret();
      if (effectiveSecret) {
        tokenBody.set('client_secret', effectiveSecret);
      }

      const tokenRes = await this.fetchImpl(GOOGLE_OAUTH_TOKEN_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenBody.toString(),
      });

      const tokenJson = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        token_type?: string;
        scope?: string;
        error?: string;
        error_description?: string;
      };

      if (!tokenRes.ok || !tokenJson.access_token) {
        throw new Error(
          tokenJson.error_description ||
            tokenJson.error ||
            'Não foi possível trocar o código de autorização pelos tokens do Google Drive.'
        );
      }

      // Consulta imediata de identidade real + cota real da conta autenticada (sem persistir ainda)
      const aboutRes = await this.fetchImpl(GOOGLE_DRIVE_ABOUT_ENDPOINT, {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      });
      const aboutJson = (await aboutRes.json()) as {
        user?: { emailAddress?: string; displayName?: string };
        storageQuota?: {
          limit?: string;
          usage?: string;
          usageInDrive?: string;
          usageInDriveTrash?: string;
        };
        error?: { message?: string };
      };

      if (!aboutRes.ok || !aboutJson.user?.emailAddress) {
        throw new Error(
          aboutJson.error?.message ||
            'Conta autenticada, porém não foi possível consultar o e-mail e a cota do Google Drive.'
        );
      }

      const accountEmail = aboutJson.user.emailAddress.trim();
      const accountDisplayName = (aboutJson.user.displayName ?? accountEmail).trim();
      const quota = parseGoogleDriveQuota(aboutJson.storageQuota);
      const nowIso = new Date().toISOString();
      const expiresInMs = Math.max(60, Number(tokenJson.expires_in ?? 3600)) * 1000;

      const expected = flow.institutionalEmailHint.toLowerCase();
      const matchesExpectedEmail = expected ? accountEmail.toLowerCase() === expected : null;

      flow.pending = {
        accountEmail,
        accountDisplayName,
        institutionalEmailExpected: flow.institutionalEmailHint,
        matchesExpectedEmail,
        quota,
        tokens: {
          accessToken: tokenJson.access_token,
          refreshToken: tokenJson.refresh_token ?? null,
          expiresAt: Date.now() + expiresInMs,
          tokenType: tokenJson.token_type ?? 'Bearer',
          scope: tokenJson.scope ?? GOOGLE_DRIVE_MINIMAL_SCOPES.join(' '),
          accountEmail,
          accountDisplayName,
          createdAt: nowIso,
          lastRefreshedAt: nowIso,
        },
      };
      flow.status = 'awaiting_confirmation';
      flow.errorMessage = null;

      return {
        ok: true,
        flowId: flow.flowId,
        title: 'Conta Google autenticada — confirme no CondoGuard Portaria',
        message: `Conta identificada: ${accountEmail}. Retorne ao painel administrativo do CondoGuard Portaria para revisar a capacidade consultada e confirmar a vinculação definitiva.`,
        accountEmail,
      };
    } catch (err) {
      flow.status = 'error';
      flow.errorMessage =
        err instanceof Error ? err.message : 'Erro desconhecido ao validar tokens do Google Drive.';
      return {
        ok: false,
        flowId: flow.flowId,
        title: 'Falha ao validar autenticação do Google Drive',
        message: flow.errorMessage,
      };
    }
  }

  confirmPendingLink(flowId: string): {
    linkedEmail: string;
    linkedDisplayName: string;
    quota: ParsedDriveQuota;
  } {
    this.pruneExpiredFlows();
    const flow = this.flows.get(flowId);
    if (!flow || flow.status !== 'awaiting_confirmation' || !flow.pending) {
      throw new Error('Nenhuma autenticação pendente de confirmação foi encontrada. Inicie o fluxo novamente.');
    }

    if (flow.pending.matchesExpectedEmail === false) {
      throw new Error('A conta autenticada não corresponde ao e-mail institucional informado. Troque de conta.');
    }
    const { accountEmail, accountDisplayName, quota, tokens } = flow.pending;
    this.vault.saveTokens(tokens);
    this.sqlite.saveConfirmedDriveLink({
      accountEmail,
      accountDisplayName,
      quota: {
        totalBytes: quota.totalBytes,
        usedBytes: quota.usedBytes,
        usageInDriveBytes: quota.usageInDriveBytes,
        isUnlimited: quota.isUnlimited,
        queriedAt: quota.queriedAt,
      },
    });

    this.reauthRequired = false;
    this.lastRefreshError = null;
    flow.status = 'confirmed';
    flow.pending = null; // Remove tokens da memória temporária do fluxo

    return {
      linkedEmail: accountEmail,
      linkedDisplayName: accountDisplayName,
      quota,
    };
  }

  async cancelPendingFlow(flowId: string): Promise<void> {
    const flow = this.flows.get(flowId);
    if (!flow) return;
    const tokenToRevoke = flow.pending?.tokens.accessToken;
    flow.pending = null;
    flow.status = 'cancelled';
    flow.errorMessage = 'Vinculação cancelada pelo administrador antes da confirmação.';
    this.flows.delete(flowId);

    if (tokenToRevoke) {
      try {
        await this.fetchImpl(GOOGLE_OAUTH_REVOKE_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: tokenToRevoke }).toString(),
        });
      } catch {
        // Melhor esforço
      }
    }
  }

  async disconnectAccount(): Promise<void> {
    const stored = this.vault.loadTokens();
    const tokenToRevoke = stored?.refreshToken || stored?.accessToken || null;
    this.vault.clearTokens();
    this.sqlite.clearDriveLinkState();
    this.reauthRequired = false;
    this.lastRefreshError = null;

    if (tokenToRevoke) {
      try {
        await this.fetchImpl(GOOGLE_OAUTH_REVOKE_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ token: tokenToRevoke }).toString(),
        });
      } catch {
        // Mantém desconexão local garantida mesmo offline
      }
    }
  }

  async ensureValidAccessToken(options?: {
    forceRefresh?: boolean;
  }): Promise<{ accessToken: string; refreshed: boolean }> {
    const tokens = this.vault.loadTokens();
    if (!tokens) {
      throw new Error('Nenhuma conta Google Drive institucional está vinculada neste computador.');
    }

    // Margem preventiva de 2 minutos antes da expiração (ou força renovação quando solicitada na validação)
    if (!options?.forceRefresh && Date.now() < tokens.expiresAt - 120_000) {
      return { accessToken: tokens.accessToken, refreshed: false };
    }

    if (!tokens.refreshToken) {
      this.reauthRequired = true;
      this.lastRefreshError =
        'Token de acesso expirado e sem refresh token disponível. Reautentique a conta institucional.';
      throw new Error(this.lastRefreshError);
    }

    const clientId = this.sqlite.getEffectiveGoogleDriveClientId(this.envClientId);
    if (!clientId) {
      throw new Error('Client ID OAuth não localizado para renovação automática do token.');
    }

    const body = new URLSearchParams({
      client_id: clientId,
      refresh_token: tokens.refreshToken,
      grant_type: 'refresh_token',
    });
    const effectiveSecret = this.getEffectiveClientSecret();
    if (effectiveSecret) {
      body.set('client_secret', effectiveSecret);
    }

    const res = await this.fetchImpl(GOOGLE_OAUTH_TOKEN_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });

    const data = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
      refresh_token?: string;
      scope?: string;
      error?: string;
      error_description?: string;
    };

    if (!res.ok || !data.access_token) {
      if (data.error === 'invalid_grant') {
        this.reauthRequired = true;
      }
      this.lastRefreshError =
        data.error_description || data.error || 'Falha ao renovar autorização do Google Drive.';
      throw new Error(this.lastRefreshError);
    }

    const nowIso = new Date().toISOString();
    const expiresInMs = Math.max(60, Number(data.expires_in ?? 3600)) * 1000;
    const updated: ProtectedOAuthTokens = {
      ...tokens,
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? tokens.refreshToken,
      scope: data.scope ?? tokens.scope,
      expiresAt: Date.now() + expiresInMs,
      lastRefreshedAt: nowIso,
    };

    this.vault.saveTokens(updated);
    this.reauthRequired = false;
    this.lastRefreshError = null;
    return { accessToken: updated.accessToken, refreshed: true };
  }

  getVaultPublicStatus(): PublicTokenVaultMetadata & {
    reauthRequired: boolean;
    lastRefreshError: string | null;
  } {
    return {
      ...this.vault.getPublicMetadata(),
      reauthRequired: this.reauthRequired,
      lastRefreshError: this.lastRefreshError,
    };
  }
}
