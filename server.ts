import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { AdminAuthManager } from './server/adminAuth';
import { BackupEngine } from './server/backupEngine';
import { GoogleDriveClient } from './server/googleDriveClient';
import { GoogleOAuthManager } from './server/googleOAuthManager';
import { resolveRuntimeConfig } from './server/runtimeConfig';
import { LocalSqliteManager } from './server/sqliteManager';
import { LocalTokenVault } from './server/tokenVault';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const runtimeConfig = resolveRuntimeConfig(process.env);
const PORT = runtimeConfig.port;
const HOST = runtimeConfig.bindHost;
const isProd = process.env.NODE_ENV === 'production';

const sqliteManager = new LocalSqliteManager({
  dataDir: runtimeConfig.directories.baseDataDir,
  dbPath: runtimeConfig.directories.dbPath,
  snapshotsDir: runtimeConfig.directories.snapshotsDir,
  restoreStagingDir: runtimeConfig.directories.restoreStagingDir,
  monitoredFilesDir: runtimeConfig.directories.monitoredFilesDir,
  windowsAgentHost: runtimeConfig.windowsAgentHost,
  activeBindHost: runtimeConfig.bindHost,
  backupMode: runtimeConfig.backupMode,
  defaultTargetFolder: runtimeConfig.googleDrive.targetFolder,
});

const tokenVault = new LocalTokenVault(runtimeConfig.directories.baseDataDir, {
  platform: runtimeConfig.platform,
});

const adminAuth = new AdminAuthManager(sqliteManager);

const oauthManager = new GoogleOAuthManager({
  sqlite: sqliteManager,
  vault: tokenVault,
  envClientId: runtimeConfig.googleDrive.envClientId,
  envClientSecret: process.env.GOOGLE_DRIVE_CLIENT_SECRET ?? '',
  envRedirectUri: runtimeConfig.googleDrive.redirectUri,
});

const driveClient = new GoogleDriveClient({
  oauth: oauthManager,
  sqlite: sqliteManager,
});

const backupEngine = new BackupEngine({
  sqlite: sqliteManager,
  driveClient,
  oauth: oauthManager,
});

// Garante pelo menos um snapshot inicial consistente do banco local
if (sqliteManager.listSnapshots().length === 0) {
  sqliteManager.createConsistentSnapshot({
    triggerSource: 'automatico',
    notes: 'Snapshot inicial consistente do banco local SQLite (pronto para backup incremental)',
  });
}

// Varredura real dos arquivos e snapshots existentes em disco na inicialização
backupEngine.scanWorkspace();

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Cabeçalhos básicos de proteção para o servidor local
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    next();
  });

  // ============================================================================
  // Controle de Acesso Operacional (Porteiro vs Gerente / Administrador)
  // ============================================================================
  app.get('/api/local/admin/status', (req, res) => {
    const token = req.header('X-Admin-Session');
    res.json(adminAuth.getStatus(token));
  });

  app.post('/api/local/admin/setup-pin', (req, res) => {
    try {
      const pin = String(req.body?.pin ?? '');
      const operatorName =
        typeof req.body?.operatorName === 'string' ? req.body.operatorName : undefined;
      const session = adminAuth.setupInitialPin(pin, operatorName);
      res.status(201).json({
        adminToken: session.token,
        expiresAt: new Date(session.expiresAt).toISOString(),
        status: adminAuth.getStatus(session.token),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Não foi possível definir o PIN administrativo.',
      });
    }
  });

  app.post('/api/local/admin/unlock', (req, res) => {
    try {
      const pin = String(req.body?.pin ?? '');
      const operatorName =
        typeof req.body?.operatorName === 'string' ? req.body.operatorName : undefined;
      const session = adminAuth.verifyAndUnlock(pin, operatorName);
      res.json({
        adminToken: session.token,
        expiresAt: new Date(session.expiresAt).toISOString(),
        status: adminAuth.getStatus(session.token),
      });
    } catch (err) {
      res.status(401).json({
        error: err instanceof Error ? err.message : 'Falha na autenticação administrativa.',
      });
    }
  });

  app.post('/api/local/admin/switch-porteiro', (req, res) => {
    const token = req.header('X-Admin-Session');
    const operatorName =
      typeof req.body?.operatorName === 'string'
        ? req.body.operatorName
        : 'João Silva (Porteiro — Turno Diurno)';
    adminAuth.switchToPorteiro(operatorName, token);
    res.json(adminAuth.getStatus(null));
  });

  app.post('/api/local/admin/change-pin', adminAuth.requireAdminMiddleware, (req, res) => {
    try {
      adminAuth.changeAdminPin(String(req.body?.currentPin ?? ''), String(req.body?.newPin ?? ''));
      res.json({ updated: true });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Falha ao atualizar PIN administrativo.',
      });
    }
  });

  // ============================================================================
  // OAuth 2.0 Independente Google Drive (prompt=select_account) + Cofre Local
  // ============================================================================
  app.get(['/api/oauth/google/callback', '/api/oauth/google/callback/'], async (req, res) => {
    const result = await oauthManager.handleOAuthCallback({
      code: typeof req.query.code === 'string' ? req.query.code : undefined,
      state: typeof req.query.state === 'string' ? req.query.state : undefined,
      error: typeof req.query.error === 'string' ? req.query.error : undefined,
      errorDescription:
        typeof req.query.error_description === 'string' ? req.query.error_description : undefined,
    });

    const safeTitle = escapeHtml(result.title);
    const safeMessage = escapeHtml(result.message);
    const safeFlowId = escapeHtml(result.flowId ?? '');
    const safeStatusColor = result.ok ? '#059669' : '#d97706';

    res.status(result.ok ? 200 : 400).type('html').send(`<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>CondoGuard Portaria — Retorno Google OAuth 2.0</title>
  <style>
    body { font-family: Inter, system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; padding: 32px 16px; display: flex; align-items: center; justify-content: center; min-height: 100vh; }
    .card { max-width: 520px; width: 100%; background: #fff; border: 1px solid #e2e8f0; border-radius: 16px; padding: 28px; box-shadow: 0 10px 25px rgba(15, 23, 42, 0.08); }
    .badge { display: inline-block; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600; color: #fff; background: ${safeStatusColor}; margin-bottom: 12px; }
    h1 { font-size: 18px; margin: 0 0 10px; }
    p { font-size: 14px; line-height: 1.6; color: #475569; margin: 0 0 18px; }
    button { background: #2563eb; color: #fff; border: none; border-radius: 8px; padding: 10px 16px; font-size: 13px; font-weight: 600; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <div class="badge">${result.ok ? 'Autenticação recebida' : 'Atenção'}</div>
    <h1>${safeTitle}</h1>
    <p>${safeMessage}</p>
    <button type="button" onclick="window.close()">Fechar esta guia e voltar ao CondoGuard</button>
  </div>
  <script>
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        var ch = new BroadcastChannel('condoguard-oauth');
        ch.postMessage({ flowId: '${safeFlowId}', ok: ${result.ok ? 'true' : 'false'} });
        ch.close();
      }
    } catch (_) {}
  </script>
</body>
</html>`);
  });

  app.post('/api/oauth/google/start', adminAuth.requireAdminMiddleware, (req, res) => {
    try {
      const origin =
        typeof req.body?.origin === 'string' && req.body.origin.trim().length > 0
          ? req.body.origin.trim()
          : `${req.protocol}://${req.get('host')}`;
      const flow = oauthManager.startOAuthFlow({
        origin,
        institutionalEmail:
          typeof req.body?.institutionalEmail === 'string' ? req.body.institutionalEmail : undefined,
        clientId: typeof req.body?.clientId === 'string' ? req.body.clientId : undefined,
        clientSecret: typeof req.body?.clientSecret === 'string' ? req.body.clientSecret : undefined,
        redirectUri: typeof req.body?.redirectUri === 'string' ? req.body.redirectUri : undefined,
        targetFolder: typeof req.body?.targetFolder === 'string' ? req.body.targetFolder : undefined,
      });
      res.status(201).json(flow);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Falha ao iniciar fluxo OAuth 2.0.',
      });
    }
  });

  app.get('/api/oauth/google/flow/:flowId', adminAuth.requireAdminMiddleware, (req, res) => {
    const flowId = String(req.params.flowId || '').trim();
    if (!/^[a-f0-9]{12,64}$/.test(flowId)) {
      res.status(400).json({ error: 'Identificador de fluxo OAuth inválido.' });
      return;
    }
    const flow = oauthManager.getFlowStatus(flowId);
    if (!flow) {
      res.status(404).json({ error: 'Sessão de autenticação expirada ou não encontrada.' });
      return;
    }
    res.json(flow);
  });

  app.post('/api/oauth/google/confirm', adminAuth.requireAdminMiddleware, async (req, res) => {
    try {
      const flowId = String(req.body?.flowId ?? '').trim();
      const confirmed = oauthManager.confirmPendingLink(flowId);

      // Cria/localiza automaticamente a pasta "CondoGuard Portaria - Backups" e registra seu ID no SQLite
      let targetFolderId: string | null = null;
      let targetFolderName = sqliteManager.getLinkedDriveSummary(runtimeConfig.googleDrive.envClientId).targetRootFolder;
      let folderProvisionError: string | null = null;
      try {
        const ensured = await driveClient.ensureTargetRootFolder();
        targetFolderId = ensured.folderId;
        targetFolderName = ensured.folderName;
      } catch (folderErr) {
        folderProvisionError =
          folderErr instanceof Error
            ? folderErr.message
            : 'Não foi possível criar automaticamente a pasta destino no Google Drive.';
      }

      sqliteManager.recordActivity({
        type: 'sistema',
        title: 'Conta Google Drive institucional vinculada',
        detail: targetFolderId
          ? `Conta autenticada: ${confirmed.linkedEmail}. Pasta "${targetFolderName}" criada/registrada automaticamente (ID: ${targetFolderId}).`
          : `Conta autenticada: ${confirmed.linkedEmail}. Aguardando validação da pasta destino.`,
        actor: confirmed.linkedEmail,
        status: targetFolderId ? 'sucesso' : 'info',
      });

      res.json({
        confirmed: true,
        ...confirmed,
        targetFolderName,
        targetFolderId,
        folderProvisionError,
        driveStatus: {
          summary: sqliteManager.getLinkedDriveSummary(runtimeConfig.googleDrive.envClientId),
          vault: oauthManager.getVaultPublicStatus(),
          clientSecretConfigured: oauthManager.hasClientSecretConfigured(),
        },
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Não foi possível confirmar a vinculação.',
      });
    }
  });

  app.post('/api/oauth/google/cancel', adminAuth.requireAdminMiddleware, async (req, res) => {
    const flowId = String(req.body?.flowId ?? '').trim();
    if (flowId) {
      await oauthManager.cancelPendingFlow(flowId);
    }
    res.json({ cancelled: true });
  });

  app.post('/api/oauth/google/disconnect', adminAuth.requireAdminMiddleware, async (_req, res) => {
    await oauthManager.disconnectAccount();
    sqliteManager.recordActivity({
      type: 'sistema',
      title: 'Conta Google Drive desconectada',
      detail: 'Tokens removidos do cofre local e integração retornada para "Aguardando vinculação".',
      actor: 'Administrador',
      status: 'aviso',
    });
    res.json({
      disconnected: true,
      summary: sqliteManager.getLinkedDriveSummary(runtimeConfig.googleDrive.envClientId),
      vault: oauthManager.getVaultPublicStatus(),
    });
  });

  // ============================================================================
  // Status Google Drive, Cota Real, Validação Round-Trip e Recuperação
  // ============================================================================
  app.get('/api/local/drive/status', (req, res) => {
    const originHeader = req.get('origin') || `${req.protocol}://${req.get('host')}`;
    const resolvedRedirect = oauthManager.getResolvedRedirectUri(originHeader);
    res.json({
      summary: sqliteManager.getLinkedDriveSummary(runtimeConfig.googleDrive.envClientId),
      vault: oauthManager.getVaultPublicStatus(),
      clientSecretConfigured: oauthManager.hasClientSecretConfigured(),
      redirectUriSuggestion: resolvedRedirect,
      redirectUriDefaultOrigin: `${originHeader.replace(/\/+$/, '')}/api/oauth/google/callback`,
      windowsRedirectUriExample: 'http://127.0.0.1:3000/api/oauth/google/callback',
      scopes: [
        'openid',
        'email',
        'https://www.googleapis.com/auth/drive.file',
        'https://www.googleapis.com/auth/drive.metadata.readonly',
      ],
    });
  });

  app.post('/api/local/drive/oauth-config', adminAuth.requireAdminMiddleware, (req, res) => {
    try {
      const originHeader = req.get('origin') || `${req.protocol}://${req.get('host')}`;
      const result = oauthManager.saveOAuthConfiguration({
        clientId: typeof req.body?.clientId === 'string' ? req.body.clientId : undefined,
        clientSecret: typeof req.body?.clientSecret === 'string' ? req.body.clientSecret : undefined,
        redirectUri: typeof req.body?.redirectUri === 'string' ? req.body.redirectUri : undefined,
        targetFolder: typeof req.body?.targetFolder === 'string' ? req.body.targetFolder : undefined,
      });
      res.json({
        saved: true,
        ...result,
        effectiveRedirectUri: oauthManager.getResolvedRedirectUri(originHeader),
        summary: sqliteManager.getLinkedDriveSummary(runtimeConfig.googleDrive.envClientId),
      });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao salvar configuração OAuth 2.0 do Google Drive.',
      });
    }
  });

  app.post('/api/local/drive/refresh-quota', async (_req, res) => {
    try {
      const live = await driveClient.queryLiveQuotaAndProfile();
      res.json({
        ...live,
        summary: sqliteManager.getLinkedDriveSummary(runtimeConfig.googleDrive.envClientId),
        vault: oauthManager.getVaultPublicStatus(),
      });
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Falha ao consultar capacidade real da conta no Google Drive.',
      });
    }
  });

  app.post(
    '/api/local/drive/validate-connection',
    adminAuth.requireAdminMiddleware,
    async (_req, res) => {
      try {
        const report = await driveClient.runFullConnectionValidation();
        res.json(report);
      } catch (err) {
        res.status(400).json({
          error:
            err instanceof Error
              ? err.message
              : 'Erro ao executar validação completa da conexão com o Google Drive.',
        });
      }
    }
  );

  app.post('/api/local/drive/test-fictitious', adminAuth.requireAdminMiddleware, async (req, res) => {
    try {
      const simulateModifiedFile = Boolean(req.body?.simulateModifiedFile);
      const result = await driveClient.runFictitiousIncrementalTest({ simulateModifiedFile });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error
            ? err.message
            : 'Erro ao executar teste incremental com arquivos de validação no Google Drive.',
      });
    }
  });

  app.post('/api/local/drive/authorize-real', adminAuth.requireAdminMiddleware, (req, res) => {
    try {
      if (typeof req.body?.authorized !== 'boolean') throw new Error('Autorização deve ser um valor booleano.');
      const authorized = req.body.authorized;
      if (authorized) {
        const summary = sqliteManager.getLinkedDriveSummary(runtimeConfig.googleDrive.envClientId);
        const report = sqliteManager.getLastDriveValidation() as { overallPassed?: boolean; accountEmail?: string; targetFolderId?: string } | null;
        if (!report?.overallPassed || !summary.targetFolderId || report.targetFolderId !== summary.targetFolderId || report.accountEmail?.toLowerCase() !== summary.accountEmail?.toLowerCase()) {
          throw new Error('Conclua a validação real da conexão, envio e recuperação na conta e pasta atuais antes de autorizar backups.');
        }
      }
      sqliteManager.setRealBackupAuthorized(authorized);
      sqliteManager.recordActivity({
        type: 'sistema',
        title: authorized
          ? 'Backups reais autorizados pela administração'
          : 'Autorização de backups reais suspensa',
        detail: authorized
          ? 'O envio incremental de snapshots e arquivos locais da portaria para o Google Drive foi liberado.'
          : 'O envio real foi pausado manualmente pelo administrador.',
        actor: 'Administrador',
        status: authorized ? 'sucesso' : 'aviso',
      });
      res.json({
        realBackupAuthorized: authorized,
        summary: sqliteManager.getLinkedDriveSummary(runtimeConfig.googleDrive.envClientId),
        status: sqliteManager.getStatus(runtimeConfig.googleDrive.envClientId),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Falha ao atualizar autorização de backup real.',
      });
    }
  });

  app.post('/api/local/drive/sync-snapshot', adminAuth.requireAdminMiddleware, async (req, res) => {
    try {
      const snapshotId = String(req.body?.snapshotId ?? '').trim();
      if (!snapshotId || !/^[a-zA-Z0-9._-]+$/.test(snapshotId)) {
        res.status(400).json({ error: 'Identificador de snapshot inválido.' });
        return;
      }
      const syncResult = await driveClient.syncSnapshotToDrive(snapshotId);
      res.json(syncResult);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Falha ao sincronizar snapshot no Google Drive.',
      });
    }
  });

  app.get('/api/local/drive/remote-backups', adminAuth.requireAdminMiddleware, async (_req, res) => {
    try {
      const items = await driveClient.listRemoteBackups();
      res.json({ items });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Não foi possível listar backups remotos.',
      });
    }
  });

  app.post('/api/local/drive/download-recovery', adminAuth.requireAdminMiddleware, async (req, res) => {
    try {
      const result = await driveClient.downloadRecoveryPackage({
        snapshotFileId: String(req.body?.snapshotFileId ?? '').trim(),
        snapshotFileName: String(req.body?.snapshotFileName ?? '').trim(),
        manifestFileId:
          typeof req.body?.manifestFileId === 'string' ? req.body.manifestFileId.trim() : undefined,
        manifestFileName:
          typeof req.body?.manifestFileName === 'string'
            ? req.body.manifestFileName.trim()
            : undefined,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error:
          err instanceof Error ? err.message : 'Falha ao baixar e validar pacote de recuperação.',
      });
    }
  });

  // ============================================================================
  // Motor Real de Backup, Inventário, Dashboard e Restauração
  // ============================================================================
  app.get('/api/local/dashboard', (_req, res) => {
    try {
      res.json(backupEngine.getDashboardPayload(runtimeConfig.googleDrive.envClientId));
    } catch (err) {
      res.status(500).json({
        error: 'Falha ao carregar estado real da Central de Backup.',
        detail: err instanceof Error ? err.message : 'Erro desconhecido',
      });
    }
  });

  app.post('/api/local/backup/scan', (_req, res) => {
    try {
      const files = backupEngine.scanWorkspace();
      res.json({
        files,
        dashboard: backupEngine.getDashboardPayload(runtimeConfig.googleDrive.envClientId),
      });
    } catch (err) {
      res.status(500).json({
        error: err instanceof Error ? err.message : 'Erro ao varrer arquivos locais.',
      });
    }
  });

  app.post('/api/local/backup/start', async (req, res) => {
    try {
      const origin = req.body?.origin === 'automatico' ? 'automatico' : 'manual';
      const responsibleUser =
        typeof req.body?.responsibleUser === 'string' ? req.body.responsibleUser : null;
      const session = await backupEngine.startBackup({ origin, responsibleUser });
      res.status(202).json(session);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Não foi possível iniciar o backup incremental.',
      });
    }
  });

  app.post('/api/local/backup/pause', (_req, res) => {
    res.json(backupEngine.pauseBackup());
  });

  app.post('/api/local/backup/resume', (_req, res) => {
    res.json(backupEngine.resumeBackup());
  });

  app.post('/api/local/backup/cancel', (_req, res) => {
    res.json(backupEngine.cancelBackup());
  });

  app.post('/api/local/files/:id/sync', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9._-]+$/.test(id)) {
        res.status(400).json({ error: 'Identificador de arquivo inválido.' });
        return;
      }
      const actor = typeof req.body?.actor === 'string' ? req.body.actor : null;
      const updatedFile = await backupEngine.syncSingleFile(id, actor);
      res.json({
        file: updatedFile,
        dashboard: backupEngine.getDashboardPayload(runtimeConfig.googleDrive.envClientId),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Falha ao sincronizar arquivo.',
      });
    }
  });

  app.post('/api/local/files/:id/verify', async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9._-]+$/.test(id)) {
        res.status(400).json({ error: 'Identificador de arquivo inválido.' });
        return;
      }
      const verifiedFile = await backupEngine.verifySingleFile(id);
      res.json({
        file: verifiedFile,
        dashboard: backupEngine.getDashboardPayload(runtimeConfig.googleDrive.envClientId),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Falha ao verificar integridade SHA-256.',
      });
    }
  });

  app.post('/api/local/restore', async (req, res) => {
    try {
      const fileIds = Array.isArray(req.body?.fileIds)
        ? req.body.fileIds.filter((v: unknown): v is string => typeof v === 'string')
        : [];
      const destinationMode =
        req.body?.destinationMode === 'alternativa' ? 'alternativa' : 'original';
      const conflictPolicy =
        req.body?.conflictPolicy === 'sobrescrever' || req.body?.conflictPolicy === 'ignorar'
          ? req.body.conflictPolicy
          : 'manter-ambos';

      const result = await backupEngine.restoreFiles({
        fileIds,
        destinationMode,
        customDestinationPath:
          typeof req.body?.customDestinationPath === 'string'
            ? req.body.customDestinationPath
            : undefined,
        conflictPolicy,
        actor: typeof req.body?.actor === 'string' ? req.body.actor : undefined,
      });

      res.json({
        result,
        dashboard: backupEngine.getDashboardPayload(runtimeConfig.googleDrive.envClientId),
      });
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Falha ao executar restauração dos arquivos.',
      });
    }
  });

  // ============================================================================
  // Motor SQLite Local, Configuração e Snapshots Consistentes
  // ============================================================================
  app.get('/api/local/status', (_req, res) => {
    try {
      res.json(sqliteManager.getStatus(runtimeConfig.googleDrive.envClientId));
    } catch (err) {
      res.status(500).json({
        error: 'Falha ao consultar status do banco SQLite local.',
        detail: err instanceof Error ? err.message : 'Erro desconhecido',
      });
    }
  });

  app.get('/api/local/config', (_req, res) => {
    try {
      res.json(sqliteManager.getLocalConfig(runtimeConfig.googleDrive.envClientId));
    } catch (err) {
      res.status(500).json({
        error: 'Falha ao consultar configuração local da portaria.',
        detail: err instanceof Error ? err.message : 'Erro desconhecido',
      });
    }
  });

  app.put('/api/local/config', adminAuth.requireAdminMiddleware, (req, res) => {
    try {
      const body = req.body ?? {};
      const updated = sqliteManager.saveLocalConfig({
        condominiumName: typeof body.condominiumName === 'string' ? body.condominiumName : undefined,
        workstationName: typeof body.workstationName === 'string' ? body.workstationName : undefined,
        watchedWindowsFolders: Array.isArray(body.watchedWindowsFolders)
          ? body.watchedWindowsFolders
          : undefined,
        targetRootFolder:
          typeof body.targetRootFolder === 'string' ? body.targetRootFolder : undefined,
        plannedAccountLabel:
          typeof body.plannedAccountLabel === 'string' ? body.plannedAccountLabel : undefined,
        googleDriveClientId:
          typeof body.googleDriveClientId === 'string' ? body.googleDriveClientId : undefined,
        markSetupCompleted: Boolean(body.markSetupCompleted),
      });
      backupEngine.scanWorkspace();
      res.json(updated);
    } catch (err) {
      res.status(400).json({
        error: 'Falha ao salvar configuração inicial no SQLite local.',
        detail: err instanceof Error ? err.message : 'Erro desconhecido',
      });
    }
  });

  app.get('/api/local/snapshots', (_req, res) => {
    try {
      res.json({ snapshots: sqliteManager.listSnapshots() });
    } catch (err) {
      res.status(500).json({
        error: 'Falha ao listar snapshots SQLite.',
        detail: err instanceof Error ? err.message : 'Erro desconhecido',
      });
    }
  });

  app.post('/api/local/snapshots', (req, res) => {
    try {
      const triggerRaw = req.body?.triggerSource;
      const triggerSource =
        triggerRaw === 'automatico' || triggerRaw === 'cli' ? triggerRaw : 'manual';
      const notes =
        typeof req.body?.notes === 'string' && req.body.notes.trim().length > 0
          ? req.body.notes.trim()
          : 'Snapshot consistente gerado sob demanda pelo gerente';

      const created = sqliteManager.createConsistentSnapshot({ triggerSource, notes });
      backupEngine.scanWorkspace();
      res.status(201).json(created);
    } catch (err) {
      res.status(500).json({
        error: 'Não foi possível gerar o snapshot consistente do SQLite.',
        detail: err instanceof Error ? err.message : 'Erro desconhecido',
      });
    }
  });

  app.post('/api/local/snapshots/:id/verify', (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      if (!/^[a-zA-Z0-9._-]+$/.test(id)) {
        res.status(400).json({ error: 'Identificador de snapshot inválido.' });
        return;
      }
      const report = sqliteManager.verifySnapshotById(id);
      res.json(report);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Snapshot não encontrado.',
      });
    }
  });

  app.get('/api/local/environment-manifest', (_req, res) => {
    try {
      const snapshots = sqliteManager.listSnapshots();
      const latest = snapshots[0];
      const manifest = sqliteManager.buildEnvironmentManifest(
        latest
          ? { id: latest.id, fileName: latest.fileName, sha256: latest.sha256 }
          : undefined
      );
      res.json(manifest);
    } catch (err) {
      res.status(500).json({
        error: 'Falha ao gerar manifesto de ambiente.',
        detail: err instanceof Error ? err.message : 'Erro desconhecido',
      });
    }
  });

  app.put('/api/local/schedule', adminAuth.requireAdminMiddleware, (req, res) => {
    try {
      const body = req.body ?? {};
      const savedPolicy = sqliteManager.saveSchedulePolicy({
        enabled: Boolean(body.enabled),
        frequency: String(body.frequency ?? 'diario'),
        timeOfDay: String(body.timeOfDay ?? '02:00'),
        daysOfWeek: Array.isArray(body.daysOfWeek) ? body.daysOfWeek : undefined,
        sourceFolders: Array.isArray(body.sourceFolders) ? body.sourceFolders : undefined,
        incrementalOnly: Boolean(body.incrementalOnly),
        verifyIntegrityAfterUpload: Boolean(body.verifyIntegrityAfterUpload),
        preserveDeletedInCloud: Boolean(body.preserveDeletedInCloud),
        bandwidthLimitMbps:
          typeof body.bandwidthLimitMbps === 'number' ? body.bandwidthLimitMbps : undefined,
        retryOnDisconnect:
          typeof body.retryOnDisconnect === 'boolean' ? body.retryOnDisconnect : undefined,
        maxRetries: typeof body.maxRetries === 'number' ? body.maxRetries : undefined,
      });
      sqliteManager.recordActivity({
        type: 'agendamento',
        title: 'Política de agendamento atualizada',
        detail: savedPolicy.enabled
          ? `Backup automático ativo (${savedPolicy.frequency} às ${savedPolicy.timeOfDay}).`
          : 'Backup automático pausado pelo administrador.',
        actor: 'Administrador',
        status: 'info',
      });
      res.json({
        saved: true,
        updatedAt: new Date().toISOString(),
        dashboard: backupEngine.getDashboardPayload(runtimeConfig.googleDrive.envClientId),
      });
    } catch (err) {
      res.status(400).json({
        error: 'Falha ao salvar política de agendamento no SQLite local.',
        detail: err instanceof Error ? err.message : 'Erro desconhecido',
      });
    }
  });

  app.post('/api/local/recovery/validate', (req, res) => {
    try {
      const snapshotId =
        typeof req.body?.snapshotId === 'string' && req.body.snapshotId.trim().length > 0
          ? req.body.snapshotId.trim()
          : sqliteManager.listSnapshots()[0]?.id;

      if (!snapshotId || !/^[a-zA-Z0-9._-]+$/.test(snapshotId)) {
        res.status(400).json({ error: 'Nenhum snapshot válido selecionado para validação.' });
        return;
      }

      const report = sqliteManager.verifySnapshotById(snapshotId);
      res.json(report);
    } catch (err) {
      res.status(404).json({
        error: err instanceof Error ? err.message : 'Erro ao validar pacote de recuperação.',
      });
    }
  });

  // Renovação preventiva automática em segundo plano enquanto a autorização estiver válida
  const renewalTimer = setInterval(() => {
    const summary = sqliteManager.getLinkedDriveSummary(runtimeConfig.googleDrive.envClientId);
    if (summary.linked) {
      void oauthManager.ensureValidAccessToken().catch(() => {
        // Erros de renovação ficam registrados em oauthManager.lastRefreshError para aviso na UI
      });
    }
  }, 10 * 60 * 1000);
  renewalTimer.unref?.();

  // Agendador automático em segundo plano (executa snapshots e backups mesmo com UI fechada)
  const schedulerTimer = setInterval(() => {
    void backupEngine.tickScheduler().catch(() => {
      // Falhas pontuais registradas no banco SQLite
    });
  }, 30 * 1000);
  schedulerTimer.unref?.();

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build não encontrado. Execute npm run build.');
      }
    });
  }

  const server = app.listen(PORT, HOST, () => {
    console.log(
      `[CondoGuard Local Agent] Modo=${runtimeConfig.backupMode} | SQLite/Web ativo em http://${HOST}:${PORT} (padrão Windows: ${runtimeConfig.windowsAgentHost})`
    );
  });

  const gracefulShutdown = () => {
    clearInterval(renewalTimer);
    clearInterval(schedulerTimer);
    server.close(() => {
      sqliteManager.close();
      process.exit(0);
    });
  };
  process.on('SIGINT', gracefulShutdown);
  process.on('SIGTERM', gracefulShutdown);
}

startServer().catch((err) => {
  console.error('Erro ao iniciar CondoGuard Local Agent:', err);
  process.exit(1);
});
