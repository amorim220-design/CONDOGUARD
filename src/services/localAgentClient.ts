import type { AdminSessionStatus } from '../../server/adminAuth';
import type { RestoreExecutionResult } from '../../server/backupEngine';
import type {
  DriveConnectionValidationReport,
  FictitiousIncrementalTestResult,
  RemoteBackupDiscoveryItem,
} from '../../server/googleDriveClient';
import type { OAuthFlowPublicState, ParsedDriveQuota } from '../../server/googleOAuthManager';
import type {
  EnvironmentManifest,
  LinkedDriveAccountSummary,
  LocalAdminConfig,
  LocalEngineStatus,
  RecoveryValidationReport,
  SnapshotRecord,
} from '../../server/sqliteManager';
import type { PublicTokenVaultMetadata } from '../../server/tokenVault';
import type {
  ActivityFeedEntry,
  BackupExecutionRecord,
  BackupFileRecord,
  BackupScheduleConfig,
  CloudStorageQuota,
  DailyMetricPoint,
  RealtimeBackupSession,
  RemoteFolderStatus,
} from '../types/backup';

export type {
  AdminSessionStatus,
  DriveConnectionValidationReport,
  EnvironmentManifest,
  FictitiousIncrementalTestResult,
  LinkedDriveAccountSummary,
  LocalAdminConfig,
  LocalEngineStatus,
  OAuthFlowPublicState,
  ParsedDriveQuota,
  PublicTokenVaultMetadata,
  RecoveryValidationReport,
  RemoteBackupDiscoveryItem,
  RestoreExecutionResult,
  SnapshotRecord,
};

export interface DriveIntegrationStatusResponse {
  summary: LinkedDriveAccountSummary;
  vault: PublicTokenVaultMetadata & {
    reauthRequired: boolean;
    lastRefreshError: string | null;
  };
  clientSecretConfigured?: boolean;
  redirectUriSuggestion: string;
  redirectUriDefaultOrigin?: string;
  windowsRedirectUriExample?: string;
  scopes: string[];
}

export interface DashboardPayload {
  quota: CloudStorageQuota;
  files: BackupFileRecord[];
  executions: BackupExecutionRecord[];
  remoteFolders: RemoteFolderStatus[];
  activities: ActivityFeedEntry[];
  timeSeries: DailyMetricPoint[];
  schedule: BackupScheduleConfig;
  session: RealtimeBackupSession;
  localStatus: LocalEngineStatus;
  localConfig: LocalAdminConfig;
  driveSummary: LinkedDriveAccountSummary;
  vault: PublicTokenVaultMetadata & {
    reauthRequired: boolean;
    lastRefreshError: string | null;
  };
}

// Token de sessão administrativa mantido exclusivamente em memória JS (nunca em localStorage/sessionStorage)
let inMemoryAdminToken: string | null = null;

export function getInMemoryAdminToken(): string | null {
  return inMemoryAdminToken;
}

export function clearInMemoryAdminToken(): void {
  inMemoryAdminToken = null;
}

function adminHeaders(extra?: Record<string, string>): HeadersInit {
  const headers: Record<string, string> = { ...(extra ?? {}) };
  if (inMemoryAdminToken) {
    headers['X-Admin-Session'] = inMemoryAdminToken;
  }
  return headers;
}

async function parseErrorMessage(res: Response, fallback: string): Promise<string> {
  try {
    const data = (await res.json()) as { error?: string };
    if (data?.error) return data.error;
  } catch {
    // usa fallback
  }
  return fallback;
}

export async function fetchDashboardState(): Promise<DashboardPayload> {
  const res = await fetch('/api/local/dashboard');
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Falha ao consultar estado real da Central de Backup.'));
  return (await res.json()) as DashboardPayload;
}

export async function triggerWorkspaceScan(): Promise<{
  files: BackupFileRecord[];
  dashboard: DashboardPayload;
}> {
  const res = await fetch('/api/local/backup/scan', { method: 'POST' });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Falha ao varrer arquivos locais.'));
  return (await res.json()) as { files: BackupFileRecord[]; dashboard: DashboardPayload };
}

export async function startRealBackup(payload?: {
  origin?: 'manual' | 'automatico';
  responsibleUser?: string | null;
}): Promise<RealtimeBackupSession> {
  const res = await fetch('/api/local/backup/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload ?? { origin: 'manual' }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Não foi possível iniciar o backup incremental.'));
  return (await res.json()) as RealtimeBackupSession;
}

export async function pauseRealBackup(): Promise<RealtimeBackupSession> {
  const res = await fetch('/api/local/backup/pause', { method: 'POST' });
  if (!res.ok) throw new Error('Não foi possível pausar o backup.');
  return (await res.json()) as RealtimeBackupSession;
}

export async function resumeRealBackup(): Promise<RealtimeBackupSession> {
  const res = await fetch('/api/local/backup/resume', { method: 'POST' });
  if (!res.ok) throw new Error('Não foi possível retomar o backup.');
  return (await res.json()) as RealtimeBackupSession;
}

export async function cancelRealBackup(): Promise<RealtimeBackupSession> {
  const res = await fetch('/api/local/backup/cancel', { method: 'POST' });
  if (!res.ok) throw new Error('Não foi possível cancelar o backup.');
  return (await res.json()) as RealtimeBackupSession;
}

export async function syncSingleTrackedFile(
  fileId: string,
  actor?: string
): Promise<{ file: BackupFileRecord; dashboard: DashboardPayload }> {
  const res = await fetch(`/api/local/files/${encodeURIComponent(fileId)}/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ actor }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Falha ao sincronizar arquivo no Google Drive.'));
  return (await res.json()) as { file: BackupFileRecord; dashboard: DashboardPayload };
}

export async function verifySingleTrackedFile(
  fileId: string
): Promise<{ file: BackupFileRecord; dashboard: DashboardPayload }> {
  const res = await fetch(`/api/local/files/${encodeURIComponent(fileId)}/verify`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Falha ao verificar integridade SHA-256.'));
  return (await res.json()) as { file: BackupFileRecord; dashboard: DashboardPayload };
}

export async function executeRealRestore(payload: {
  fileIds: string[];
  destinationMode: 'original' | 'alternativa';
  customDestinationPath?: string;
  conflictPolicy: 'manter-ambos' | 'sobrescrever' | 'ignorar';
  actor?: string;
}): Promise<{ result: RestoreExecutionResult; dashboard: DashboardPayload }> {
  const res = await fetch('/api/local/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Falha ao executar restauração dos arquivos.'));
  return (await res.json()) as { result: RestoreExecutionResult; dashboard: DashboardPayload };
}

export async function fetchAdminStatus(): Promise<AdminSessionStatus> {
  const res = await fetch('/api/local/admin/status', {
    headers: adminHeaders(),
  });
  if (!res.ok) throw new Error('Falha ao consultar controle de acesso administrativo.');
  const status = (await res.json()) as AdminSessionStatus;
  if (!status.isAdminAuthenticated) {
    inMemoryAdminToken = null;
  }
  return status;
}

export async function setupInitialAdminPin(
  pin: string,
  operatorName?: string
): Promise<{ adminToken: string; expiresAt: string; status: AdminSessionStatus }> {
  const res = await fetch('/api/local/admin/setup-pin', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin, operatorName }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Falha ao definir PIN administrativo.'));
  const data = (await res.json()) as {
    adminToken: string;
    expiresAt: string;
    status: AdminSessionStatus;
  };
  inMemoryAdminToken = data.adminToken;
  return data;
}

export async function unlockAdminSession(
  pin: string,
  operatorName?: string
): Promise<{ adminToken: string; expiresAt: string; status: AdminSessionStatus }> {
  const res = await fetch('/api/local/admin/unlock', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ pin, operatorName }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'PIN administrativo inválido.'));
  const data = (await res.json()) as {
    adminToken: string;
    expiresAt: string;
    status: AdminSessionStatus;
  };
  inMemoryAdminToken = data.adminToken;
  return data;
}

export async function switchToPorteiroRole(operatorName: string): Promise<AdminSessionStatus> {
  const res = await fetch('/api/local/admin/switch-porteiro', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ operatorName }),
  });
  inMemoryAdminToken = null;
  if (!res.ok) throw new Error('Falha ao alternar para perfil de porteiro.');
  return (await res.json()) as AdminSessionStatus;
}

export async function fetchDriveIntegrationStatus(): Promise<DriveIntegrationStatusResponse> {
  const res = await fetch('/api/local/drive/status');
  if (!res.ok) throw new Error('Falha ao consultar estado da vinculação com o Google Drive.');
  return (await res.json()) as DriveIntegrationStatusResponse;
}

export async function saveGoogleOAuthConfiguration(payload: {
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  targetFolder?: string;
}): Promise<{
  saved: boolean;
  clientIdConfigured: boolean;
  clientSecretConfigured: boolean;
  effectiveRedirectUri: string;
  targetRootFolder: string;
  summary: LinkedDriveAccountSummary;
}> {
  const res = await fetch('/api/local/drive/oauth-config', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Falha ao salvar configuração OAuth do Google Drive.'));
  }
  return (await res.json()) as {
    saved: boolean;
    clientIdConfigured: boolean;
    clientSecretConfigured: boolean;
    effectiveRedirectUri: string;
    targetRootFolder: string;
    summary: LinkedDriveAccountSummary;
  };
}

export async function startGoogleOAuthFlow(payload: {
  institutionalEmail?: string;
  clientId?: string;
  clientSecret?: string;
  redirectUri?: string;
  targetFolder?: string;
  origin?: string;
}): Promise<OAuthFlowPublicState> {
  const res = await fetch('/api/oauth/google/start', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Não foi possível iniciar o OAuth 2.0 do Google.'));
  return (await res.json()) as OAuthFlowPublicState;
}

export async function pollGoogleOAuthFlow(flowId: string): Promise<OAuthFlowPublicState> {
  const res = await fetch(`/api/oauth/google/flow/${encodeURIComponent(flowId)}`, {
    headers: adminHeaders(),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Sessão OAuth não encontrada.'));
  return (await res.json()) as OAuthFlowPublicState;
}

export async function confirmGoogleOAuthLink(flowId: string): Promise<{
  confirmed: boolean;
  linkedEmail: string;
  linkedDisplayName: string;
  quota: ParsedDriveQuota;
  targetFolderName: string;
  targetFolderId: string | null;
  folderProvisionError?: string | null;
}> {
  const res = await fetch('/api/oauth/google/confirm', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ flowId }),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Falha ao confirmar vinculação da conta.'));
  return (await res.json()) as {
    confirmed: boolean;
    linkedEmail: string;
    linkedDisplayName: string;
    quota: ParsedDriveQuota;
    targetFolderName: string;
    targetFolderId: string | null;
    folderProvisionError?: string | null;
  };
}

export async function cancelGoogleOAuthLink(flowId: string): Promise<void> {
  await fetch('/api/oauth/google/cancel', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ flowId }),
  });
}

export async function disconnectGoogleDriveAccount(): Promise<void> {
  const res = await fetch('/api/oauth/google/disconnect', {
    method: 'POST',
    headers: adminHeaders(),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Não foi possível desconectar a conta Google.'));
}

export async function refreshLiveDriveQuota(): Promise<{
  accountEmail: string;
  accountDisplayName: string;
  quota: ParsedDriveQuota;
  tokenRefreshed: boolean;
}> {
  const res = await fetch('/api/local/drive/refresh-quota', {
    method: 'POST',
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Não foi possível atualizar a cota real do Google Drive.'));
  return (await res.json()) as {
    accountEmail: string;
    accountDisplayName: string;
    quota: ParsedDriveQuota;
    tokenRefreshed: boolean;
  };
}

export async function runFullDriveConnectionValidation(): Promise<DriveConnectionValidationReport> {
  const res = await fetch('/api/local/drive/validate-connection', {
    method: 'POST',
    headers: adminHeaders(),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Falha ao executar validação completa com o Google Drive.'));
  }
  return (await res.json()) as DriveConnectionValidationReport;
}

export async function runDriveFictitiousIncrementalTest(
  simulateModifiedFile = false
): Promise<FictitiousIncrementalTestResult> {
  const res = await fetch('/api/local/drive/test-fictitious', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ simulateModifiedFile }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Falha no teste incremental com arquivos de validação.'));
  }
  return (await res.json()) as FictitiousIncrementalTestResult;
}

export async function setRealDriveBackupAuthorized(authorized: boolean): Promise<void> {
  const res = await fetch('/api/local/drive/authorize-real', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ authorized }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Falha ao atualizar autorização de backups reais.'));
  }
}

export async function syncSnapshotToGoogleDrive(snapshotId: string): Promise<{
  snapshotId: string;
  skippedIdentical: boolean;
  driveSnapshotFileId: string;
  driveManifestFileId: string;
  remoteFolderUpdatedAt: string;
}> {
  const res = await fetch('/api/local/drive/sync-snapshot', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify({ snapshotId }),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Falha ao enviar snapshot SQLite para o Google Drive.'));
  }
  return (await res.json()) as {
    snapshotId: string;
    skippedIdentical: boolean;
    driveSnapshotFileId: string;
    driveManifestFileId: string;
    remoteFolderUpdatedAt: string;
  };
}

export async function listRemoteDriveBackups(): Promise<RemoteBackupDiscoveryItem[]> {
  const res = await fetch('/api/local/drive/remote-backups', {
    headers: adminHeaders(),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Falha ao listar snapshots disponíveis no Google Drive.'));
  }
  const data = (await res.json()) as { items: RemoteBackupDiscoveryItem[] };
  return data.items;
}

export async function downloadDriveRecoveryPackage(payload: {
  snapshotFileId: string;
  snapshotFileName: string;
  manifestFileId?: string;
  manifestFileName?: string;
}): Promise<{ snapshot: SnapshotRecord; report: RecoveryValidationReport }> {
  const res = await fetch('/api/local/drive/download-recovery', {
    method: 'POST',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    throw new Error(await parseErrorMessage(res, 'Falha ao baixar snapshot remoto do Google Drive.'));
  }
  return (await res.json()) as { snapshot: SnapshotRecord; report: RecoveryValidationReport };
}

export async function fetchLocalEngineStatus(): Promise<LocalEngineStatus> {
  const res = await fetch('/api/local/status');
  if (!res.ok) throw new Error('Falha ao consultar o motor local SQLite.');
  return (await res.json()) as LocalEngineStatus;
}

export async function fetchLocalAdminConfig(): Promise<LocalAdminConfig> {
  const res = await fetch('/api/local/config');
  if (!res.ok) throw new Error('Falha ao consultar configuração local.');
  return (await res.json()) as LocalAdminConfig;
}

export async function saveLocalAdminConfig(payload: {
  condominiumName?: string;
  workstationName?: string;
  watchedWindowsFolders?: string[];
  targetRootFolder?: string;
  plannedAccountLabel?: string;
  googleDriveClientId?: string;
  markSetupCompleted?: boolean;
}): Promise<LocalAdminConfig> {
  const res = await fetch('/api/local/config', {
    method: 'PUT',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Falha ao salvar configuração inicial no SQLite.'));
  return (await res.json()) as LocalAdminConfig;
}

export async function fetchLocalSnapshots(): Promise<SnapshotRecord[]> {
  const res = await fetch('/api/local/snapshots');
  if (!res.ok) throw new Error('Falha ao listar snapshots SQLite.');
  const data = (await res.json()) as { snapshots: SnapshotRecord[] };
  return data.snapshots;
}

export async function createLocalSnapshot(notes?: string): Promise<{
  snapshot: SnapshotRecord;
  manifest: EnvironmentManifest;
}> {
  const res = await fetch('/api/local/snapshots', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ triggerSource: 'manual', notes }),
  });
  if (!res.ok) throw new Error('Não foi possível criar o snapshot SQLite.');
  return (await res.json()) as {
    snapshot: SnapshotRecord;
    manifest: EnvironmentManifest;
  };
}

export async function verifyLocalSnapshot(snapshotId: string): Promise<RecoveryValidationReport> {
  const res = await fetch(`/api/local/snapshots/${encodeURIComponent(snapshotId)}/verify`, {
    method: 'POST',
  });
  if (!res.ok) throw new Error('Falha na verificação de integridade do snapshot.');
  return (await res.json()) as RecoveryValidationReport;
}

export async function fetchEnvironmentManifest(): Promise<EnvironmentManifest> {
  const res = await fetch('/api/local/environment-manifest');
  if (!res.ok) throw new Error('Falha ao obter manifesto de ambiente.');
  return (await res.json()) as EnvironmentManifest;
}

export async function persistScheduleToLocalSqlite(payload: {
  enabled: boolean;
  frequency: string;
  timeOfDay: string;
  daysOfWeek?: number[];
  sourceFolders: string[];
  incrementalOnly: boolean;
  verifyIntegrityAfterUpload: boolean;
  preserveDeletedInCloud: boolean;
  bandwidthLimitMbps?: number;
  retryOnDisconnect?: boolean;
  maxRetries?: number;
}): Promise<{ saved: boolean; updatedAt: string; dashboard: DashboardPayload }> {
  const res = await fetch('/api/local/schedule', {
    method: 'PUT',
    headers: adminHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  if (!res.ok) throw new Error(await parseErrorMessage(res, 'Falha ao gravar agendamento no SQLite local.'));
  return (await res.json()) as { saved: boolean; updatedAt: string; dashboard: DashboardPayload };
}

export async function validateIndependentRecovery(
  snapshotId: string
): Promise<RecoveryValidationReport> {
  const res = await fetch('/api/local/recovery/validate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ snapshotId }),
  });
  if (!res.ok) throw new Error('Falha ao validar pacote de recuperação.');
  return (await res.json()) as RecoveryValidationReport;
}
