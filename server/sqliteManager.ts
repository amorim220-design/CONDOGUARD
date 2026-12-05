import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_GOOGLE_DRIVE_TARGET_FOLDER,
  type BackupRuntimeMode,
} from './runtimeConfig';

export interface SnapshotRecord {
  id: string;
  fileName: string;
  manifestFileName: string;
  createdAt: string;
  sizeBytes: number;
  sha256: string;
  integrityStatus: 'ok' | 'falha';
  walMode: boolean;
  includesEnvManifest: boolean;
  triggerSource: 'manual' | 'automatico' | 'cli';
  syncedToDrive: boolean;
  notes: string;
  tableCount: number;
}

export interface EnvironmentManifest {
  manifestVersion: string;
  appName: string;
  appVersion: string;
  schemaVersion: number;
  generatedAt: string;
  snapshotId: string;
  snapshotFileName: string;
  snapshotSha256: string;
  databaseEngine: 'SQLite (WAL)';
  offlineCapable: boolean;
  watchedWindowsFolders: string[];
  schedulePolicy: {
    enabled: boolean;
    frequency: string;
    timeOfDay: string;
    daysOfWeek: number[];
    incrementalOnly: boolean;
    verifyIntegrityAfterUpload: boolean;
    preserveDeletedInCloud: boolean;
    bandwidthLimitMbps: number;
    retryOnDisconnect: boolean;
    maxRetries: number;
  };
  googleDriveIntegration: {
    mode: 'aguardando_conexao' | 'validacao_teste' | 'producao';
    linkedAccount: string | null;
    targetRootFolder: string;
    targetFolderId: string | null;
    requiredScopes: string[];
  };
  excludedFromManifest: string[];
}

export interface LinkedDriveAccountSummary {
  linked: boolean;
  accountEmail: string | null;
  accountDisplayName: string | null;
  linkedAt: string | null;
  realBackupAuthorized: boolean;
  realBackupAuthorizedAt: string | null;
  clientIdConfigured: boolean;
  clientIdPreview: string;
  customRedirectUri: string;
  targetRootFolder: string;
  targetFolderId: string | null;
  lastValidation: unknown | null;
  lastQuota: {
    totalBytes: number;
    usedBytes: number;
    usageInDriveBytes: number;
    isUnlimited: boolean;
    queriedAt: string;
  } | null;
}

export interface LocalAdminConfig {
  initialSetupCompleted: boolean;
  initialSetupCompletedAt: string | null;
  condominiumName: string;
  workstationName: string;
  backupMode: BackupRuntimeMode;
  windowsAgentHost: string;
  autoResolvedDataDir: string;
  autoResolvedSnapshotsDir: string;
  autoResolvedDbPath: string;
  autoResolvedRestoreDir: string;
  autoResolvedMonitoredDir: string;
  watchedWindowsFolders: string[];
  googleDrivePrep: {
    linked: boolean;
    linkedEmail: string | null;
    linkedDisplayName: string | null;
    realBackupAuthorized: boolean;
    credentialsRequiredNow: boolean;
    envVarsEmptySafe: boolean;
    clientIdConfigured: boolean;
    targetRootFolder: string;
    targetFolderId: string | null;
    linkingLocation: 'area-administrativa';
    plannedAccountLabel: string;
  };
}

export interface LocalEngineStatus {
  engine: 'SQLite (node:sqlite)';
  journalMode: string;
  offlineReady: boolean;
  backupMode: BackupRuntimeMode;
  windowsAgentHost: string;
  activeBindHost: string;
  googleDriveCredentialsRequired: false;
  googleDriveLinked: boolean;
  googleDriveLinkedEmail: string | null;
  googleDriveRealBackupAuthorized: boolean;
  initialSetupCompleted: boolean;
  condominiumName: string;
  dbPathDisplay: string;
  dataDirDisplay: string;
  snapshotsDirDisplay: string;
  restoreStagingDirDisplay: string;
  monitoredFilesDirDisplay: string;
  dbSizeBytes: number;
  existingDbPreserved: boolean;
  schemaVersion: number;
  snapshotCount: number;
  lastSnapshotAt: string | null;
  lastIntegrityCheck: 'ok' | 'pendente' | 'falha';
  tableSummary: Array<{ name: string; rows: number }>;
  googleDriveMode: 'aguardando_conexao' | 'validacao_teste' | 'producao';
}

export interface RecoveryValidationReport {
  snapshotId: string;
  snapshotFileName: string;
  verifiedAt: string;
  sha256Match: boolean;
  computedSha256: string;
  expectedSha256: string;
  sqliteIntegrityCheck: string;
  manifestValid: boolean;
  restorableTables: Array<{ name: string; rows: number }>;
  watchedFoldersToRecreate: string[];
  independentFromOriginalPc: boolean;
  readyForProductionSwitch: boolean;
  warnings: string[];
}

export interface StoredFileVersion {
  versionNumber: number;
  uploadedAt: string;
  localModifiedAt: string;
  sizeBytes: number;
  sha256: string;
  trigger: 'Automático' | 'Manual';
  note: string;
  driveFileId?: string | null;
}

export interface StoredTrackedFile {
  id: string;
  name: string;
  sourceFolder: string;
  localPath: string;
  cloudPath: string;
  typeLabel: string;
  extension: string;
  category:
    | 'Documentos'
    | 'Planilhas'
    | 'Banco de Dados'
    | 'Imagens CFTV'
    | 'Atas e Contratos'
    | 'Outros';
  sizeBytes: number;
  createdAt: string;
  localModifiedAt: string;
  lastUploadedAt: string | null;
  lastVerifiedAt: string | null;
  status: 'salvo' | 'novo' | 'modificado' | 'identico' | 'falha' | 'pendente' | 'transferindo';
  integrityStatus: 'verificado' | 'pendente' | 'divergente' | 'inacessivel';
  versionsCount: number;
  failureReason: string | null;
  isDeletedLocally: boolean;
  sha256: string;
  driveFileId: string | null;
  driveFolderId: string | null;
  versions: StoredFileVersion[];
}

export interface StoredExecutionRecord {
  id: string;
  startedAt: string;
  endedAt: string;
  durationSeconds: number;
  origin: 'automatico' | 'manual';
  responsibleUser: string | null;
  filesAnalyzed: number;
  newAndModifiedFiles: number;
  identicalPreservedFiles: number;
  failedFiles: number;
  transferredBytes: number;
  datasetTotalBytes: number;
  result: 'concluido' | 'incompleto' | 'falha' | 'cancelado';
  integrityVerified: boolean;
  remoteFolderUpdated: boolean;
  summaryNote: string;
  failures: Array<{ fileName: string; sourceFolder: string; reason: string }>;
}

export interface StoredRemoteFolder {
  localPath: string;
  cloudPath: string;
  driveFolderId: string | null;
  filesCount: number;
  totalBytes: number;
  lastVerifiedCloudDate: string;
  pendingCount: number;
  failedCount: number;
}

export interface StoredActivityEntry {
  id: string;
  timestamp: string;
  type: 'backup' | 'verificacao' | 'restauracao' | 'alerta' | 'agendamento' | 'sistema';
  title: string;
  detail: string;
  actor: string;
  status: 'sucesso' | 'aviso' | 'erro' | 'info';
}

export interface StoredSchedulePolicy {
  enabled: boolean;
  frequency: 'diario' | 'dias-uteis' | 'semanal' | 'cada-6h' | 'personalizado';
  timeOfDay: string;
  daysOfWeek: number[];
  sourceFolders: string[];
  incrementalOnly: boolean;
  verifyIntegrityAfterUpload: boolean;
  preserveDeletedInCloud: boolean;
  bandwidthLimitMbps: number;
  retryOnDisconnect: boolean;
  maxRetries: number;
  lastScheduledRunAt: string | null;
}

const SAFE_SEGMENT_RE = /^[a-zA-Z0-9._-]+$/;
const DEFAULT_WATCHED_FOLDERS: string[] = [];

export function resolveConfinedPath(baseDir: string, fileName: string): string {
  if (!fileName || !SAFE_SEGMENT_RE.test(fileName) || fileName.includes('..')) {
    throw new Error('Nome de arquivo inválido ou fora do escopo permitido.');
  }
  const normalizedBase = path.resolve(baseDir);
  const target = path.resolve(normalizedBase, fileName);
  if (!target.startsWith(normalizedBase + path.sep)) {
    throw new Error('Tentativa de acesso fora do diretório confinado bloqueada.');
  }
  return target;
}

export function computeFileSha256(filePath: string): string {
  const hash = crypto.createHash('sha256');
  const content = fs.readFileSync(filePath);
  hash.update(content);
  return hash.digest('hex');
}

export class LocalSqliteManager {
  readonly dataDir: string;
  readonly snapshotsDir: string;
  readonly restoreStagingDir: string;
  readonly monitoredFilesDir: string;
  readonly dbPath: string;
  readonly windowsAgentHost: string;
  readonly activeBindHost: string;
  readonly backupMode: BackupRuntimeMode;
  readonly existingDbPreserved: boolean;
  private db: DatabaseSync;

  constructor(options?: {
    dataDir?: string;
    dbPath?: string;
    snapshotsDir?: string;
    restoreStagingDir?: string;
    monitoredFilesDir?: string;
    windowsAgentHost?: string;
    activeBindHost?: string;
    backupMode?: BackupRuntimeMode;
    defaultTargetFolder?: string;
  }) {
    this.dataDir = path.resolve(options?.dataDir ?? path.join(process.cwd(), 'data'));
    this.snapshotsDir = path.resolve(options?.snapshotsDir ?? path.join(this.dataDir, 'snapshots'));
    this.restoreStagingDir = path.resolve(
      options?.restoreStagingDir ?? path.join(this.dataDir, 'restauracao')
    );
    this.monitoredFilesDir = path.resolve(
      options?.monitoredFilesDir ?? path.join(this.dataDir, 'arquivos_portaria')
    );
    this.dbPath = path.resolve(
      options?.dbPath ?? path.join(this.dataDir, 'condoguard_portaria.sqlite')
    );
    this.windowsAgentHost = options?.windowsAgentHost ?? '127.0.0.1';
    this.activeBindHost = options?.activeBindHost ?? '127.0.0.1';
    this.backupMode = options?.backupMode ?? 'producao';

    fs.mkdirSync(this.dataDir, { recursive: true });
    fs.mkdirSync(this.snapshotsDir, { recursive: true });
    fs.mkdirSync(this.restoreStagingDir, { recursive: true });
    fs.mkdirSync(this.monitoredFilesDir, { recursive: true });

    this.existingDbPreserved = fs.existsSync(this.dbPath);
    this.db = new DatabaseSync(this.dbPath);
    this.initializeNonDestructively(options?.defaultTargetFolder ?? DEFAULT_GOOGLE_DRIVE_TARGET_FOLDER);
  }

  private initializeNonDestructively(defaultTargetFolder: string): void {
    this.db.exec('PRAGMA journal_mode = WAL;');
    this.db.exec('PRAGMA synchronous = NORMAL;');
    this.db.exec('PRAGMA busy_timeout = 5000;');
    this.db.exec('PRAGMA foreign_keys = ON;');

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS portaria_metadata (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS backup_snapshots (
        id TEXT PRIMARY KEY,
        file_name TEXT NOT NULL,
        manifest_file_name TEXT NOT NULL,
        created_at TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        integrity_status TEXT NOT NULL,
        wal_mode INTEGER NOT NULL DEFAULT 1,
        includes_env_manifest INTEGER NOT NULL DEFAULT 1,
        trigger_source TEXT NOT NULL DEFAULT 'manual',
        synced_to_drive INTEGER NOT NULL DEFAULT 0,
        notes TEXT NOT NULL DEFAULT '',
        table_count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS tracked_files (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        source_folder TEXT NOT NULL,
        local_path TEXT NOT NULL UNIQUE,
        cloud_path TEXT NOT NULL,
        type_label TEXT NOT NULL,
        extension TEXT NOT NULL,
        category TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL,
        local_modified_at TEXT NOT NULL,
        last_uploaded_at TEXT,
        last_verified_at TEXT,
        status TEXT NOT NULL,
        integrity_status TEXT NOT NULL,
        versions_count INTEGER NOT NULL DEFAULT 0,
        failure_reason TEXT,
        is_deleted_locally INTEGER NOT NULL DEFAULT 0,
        sha256 TEXT NOT NULL,
        drive_file_id TEXT,
        drive_folder_id TEXT
      );

      CREATE TABLE IF NOT EXISTS file_versions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        file_id TEXT NOT NULL,
        version_number INTEGER NOT NULL,
        uploaded_at TEXT NOT NULL,
        local_modified_at TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        sha256 TEXT NOT NULL,
        trigger_label TEXT NOT NULL,
        note TEXT NOT NULL,
        drive_file_id TEXT,
        FOREIGN KEY (file_id) REFERENCES tracked_files(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS backup_executions (
        id TEXT PRIMARY KEY,
        started_at TEXT NOT NULL,
        ended_at TEXT NOT NULL,
        duration_seconds INTEGER NOT NULL DEFAULT 0,
        origin TEXT NOT NULL,
        responsible_user TEXT,
        files_analyzed INTEGER NOT NULL DEFAULT 0,
        new_and_modified_files INTEGER NOT NULL DEFAULT 0,
        identical_preserved_files INTEGER NOT NULL DEFAULT 0,
        failed_files INTEGER NOT NULL DEFAULT 0,
        transferred_bytes INTEGER NOT NULL DEFAULT 0,
        dataset_total_bytes INTEGER NOT NULL DEFAULT 0,
        result TEXT NOT NULL,
        integrity_verified INTEGER NOT NULL DEFAULT 0,
        remote_folder_updated INTEGER NOT NULL DEFAULT 0,
        summary_note TEXT NOT NULL DEFAULT '',
        failures_json TEXT NOT NULL DEFAULT '[]'
      );

      CREATE TABLE IF NOT EXISTS remote_folders (
        local_path TEXT PRIMARY KEY,
        cloud_path TEXT NOT NULL,
        drive_folder_id TEXT,
        files_count INTEGER NOT NULL DEFAULT 0,
        total_bytes INTEGER NOT NULL DEFAULT 0,
        last_verified_cloud_date TEXT NOT NULL DEFAULT '',
        pending_count INTEGER NOT NULL DEFAULT 0,
        failed_count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS activity_feed (
        id TEXT PRIMARY KEY,
        timestamp TEXT NOT NULL,
        type TEXT NOT NULL,
        title TEXT NOT NULL,
        detail TEXT NOT NULL,
        actor TEXT NOT NULL,
        status TEXT NOT NULL
      );
    `);

    const nowIso = new Date().toISOString();
    const upsertMeta = this.db.prepare(
      'INSERT OR IGNORE INTO portaria_metadata (key, value, updated_at) VALUES (?, ?, ?)'
    );
    upsertMeta.run('schema_version', '2', nowIso);
    upsertMeta.run('app_version', '1.0.0', nowIso);
    upsertMeta.run('condominium_name', 'CondoGuard Portaria', nowIso);
    upsertMeta.run('workstation_name', 'PORTARIA-WIN-01', nowIso);
    upsertMeta.run('initial_setup_completed', 'false', nowIso);
    upsertMeta.run('google_drive_target_folder', defaultTargetFolder, nowIso);
    upsertMeta.run('google_drive_target_folder_id', '', nowIso);
    upsertMeta.run('google_drive_redirect_uri', '', nowIso);
    upsertMeta.run('google_drive_planned_account', '', nowIso);
    upsertMeta.run('google_drive_client_id', '', nowIso);
    upsertMeta.run('google_drive_linked_email', '', nowIso);
    upsertMeta.run('google_drive_linked_name', '', nowIso);
    upsertMeta.run('google_drive_linked_at', '', nowIso);
    upsertMeta.run('google_drive_real_backup_authorized', 'false', nowIso);
    upsertMeta.run('google_drive_real_backup_authorized_at', '', nowIso);
    upsertMeta.run('google_drive_last_validation_json', '', nowIso);
    upsertMeta.run(
      'watched_folders',
      JSON.stringify([this.snapshotsDir, this.monitoredFilesDir]),
      nowIso
    );
    upsertMeta.run(
      'schedule_policy',
      JSON.stringify({
        enabled: true,
        frequency: 'diario',
        timeOfDay: '02:00',
        daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
        incrementalOnly: true,
        verifyIntegrityAfterUpload: true,
        preserveDeletedInCloud: true,
        bandwidthLimitMbps: 0,
        retryOnDisconnect: true,
        maxRetries: 3,
      }),
      nowIso
    );
    upsertMeta.run('last_scheduled_run_at', '', nowIso);

    // Atualiza suavemente bancos antigos com caminho placeholder de demonstração ainda não vinculado
    const currentFolder = (this.getMetadata('google_drive_target_folder') ?? '').trim();
    const currentFolderId = (this.getMetadata('google_drive_target_folder_id') ?? '').trim();
    if (
      !currentFolderId &&
      (currentFolder === '/Condominio_Acacias/Portaria' || currentFolder === '')
    ) {
      this.setInternalSecretMetadata('google_drive_target_folder', defaultTargetFolder);
    }
    this.setInternalSecretMetadata('schema_version', '2');
  }

  getMetadata(key: string): string | null {
    const row = this.db
      .prepare('SELECT value FROM portaria_metadata WHERE key = ?')
      .get(key) as { value: string } | undefined;
    return row?.value ?? null;
  }

  setInternalSecretMetadata(key: string, value: string): void {
    const nowIso = new Date().toISOString();
    this.db
      .prepare(
        'INSERT INTO portaria_metadata (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
      )
      .run(key, value, nowIso);
  }

  getWatchedFolders(): string[] {
    try {
      const raw = this.getMetadata('watched_folders');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
        }
      }
    } catch {
      // mantém padrão
    }
    return [this.snapshotsDir, this.monitoredFilesDir];
  }

  getSchedulePolicy(): StoredSchedulePolicy {
    const defaults: StoredSchedulePolicy = {
      enabled: true,
      frequency: 'diario',
      timeOfDay: '02:00',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      sourceFolders: this.getWatchedFolders(),
      incrementalOnly: true,
      verifyIntegrityAfterUpload: true,
      preserveDeletedInCloud: true,
      bandwidthLimitMbps: 0,
      retryOnDisconnect: true,
      maxRetries: 3,
      lastScheduledRunAt: (this.getMetadata('last_scheduled_run_at') ?? '').trim() || null,
    };

    try {
      const raw = this.getMetadata('schedule_policy');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<StoredSchedulePolicy>;
        return {
          ...defaults,
          ...parsed,
          daysOfWeek:
            Array.isArray(parsed.daysOfWeek) && parsed.daysOfWeek.length > 0
              ? parsed.daysOfWeek
              : defaults.daysOfWeek,
          sourceFolders: defaults.sourceFolders,
          lastScheduledRunAt: (this.getMetadata('last_scheduled_run_at') ?? '').trim() || null,
        };
      }
    } catch {
      // mantém padrão
    }
    return defaults;
  }

  markScheduleExecuted(isoTimestamp: string): void {
    this.setInternalSecretMetadata('last_scheduled_run_at', isoTimestamp);
  }

  saveSchedulePolicy(policy: {
    enabled: boolean;
    frequency: string;
    timeOfDay: string;
    daysOfWeek?: number[];
    sourceFolders?: string[];
    incrementalOnly: boolean;
    verifyIntegrityAfterUpload: boolean;
    preserveDeletedInCloud: boolean;
    bandwidthLimitMbps?: number;
    retryOnDisconnect?: boolean;
    maxRetries?: number;
  }): StoredSchedulePolicy {
    const nowIso = new Date().toISOString();
    const stmt = this.db.prepare(
      'INSERT INTO portaria_metadata (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    );
    const allowedFreqs = new Set(['diario', 'dias-uteis', 'semanal', 'cada-6h', 'personalizado']);
    const frequency = allowedFreqs.has(policy.frequency)
      ? (policy.frequency as StoredSchedulePolicy['frequency'])
      : 'diario';
    const daysOfWeek = Array.isArray(policy.daysOfWeek)
      ? policy.daysOfWeek.filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
      : [0, 1, 2, 3, 4, 5, 6];

    const sanitizedPolicy = {
      enabled: Boolean(policy.enabled),
      frequency,
      timeOfDay: /^\d{2}:\d{2}$/.test(policy.timeOfDay) ? policy.timeOfDay : '02:00',
      daysOfWeek: daysOfWeek.length > 0 ? daysOfWeek : [0, 1, 2, 3, 4, 5, 6],
      incrementalOnly: Boolean(policy.incrementalOnly),
      verifyIntegrityAfterUpload: Boolean(policy.verifyIntegrityAfterUpload),
      preserveDeletedInCloud: Boolean(policy.preserveDeletedInCloud),
      bandwidthLimitMbps: Math.max(0, Number(policy.bandwidthLimitMbps ?? 0) || 0),
      retryOnDisconnect: policy.retryOnDisconnect !== false,
      maxRetries: Math.min(10, Math.max(1, Number(policy.maxRetries ?? 3) || 3)),
    };
    stmt.run('schedule_policy', JSON.stringify(sanitizedPolicy), nowIso);

    if (Array.isArray(policy.sourceFolders) && policy.sourceFolders.length > 0) {
      const cleanFolders = policy.sourceFolders
        .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
        .map((f) => f.trim().slice(0, 180))
        .slice(0, 30);
      if (cleanFolders.length > 0) {
        stmt.run('watched_folders', JSON.stringify(cleanFolders), nowIso);
      }
    }

    return this.getSchedulePolicy();
  }

  getTableSummary(): Array<{ name: string; rows: number }> {
    const tables = this.db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
      )
      .all() as Array<{ name: string }>;

    return tables.map(({ name }) => {
      if (!/^[a-zA-Z0-9_]+$/.test(name)) {
        return { name, rows: 0 };
      }
      const countRow = this.db.prepare(`SELECT COUNT(*) as total FROM "${name}"`).get() as {
        total: number;
      };
      return { name, rows: countRow.total };
    });
  }

  private formatDisplayPath(targetPath: string): string {
    const rel = path.relative(process.cwd(), targetPath);
    if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) {
      return rel.split(path.sep).join('/');
    }
    return targetPath;
  }

  getTargetFolderId(): string | null {
    const val = (this.getMetadata('google_drive_target_folder_id') ?? '').trim();
    return val || null;
  }

  saveTargetFolderId(folderId: string): void {
    this.setInternalSecretMetadata('google_drive_target_folder_id', folderId.trim());
  }

  saveLastDriveValidation(report: unknown): void {
    this.setInternalSecretMetadata('google_drive_last_validation_json', JSON.stringify(report));
  }

  getLastDriveValidation(): unknown | null {
    try {
      const raw = (this.getMetadata('google_drive_last_validation_json') ?? '').trim();
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }

  getLinkedDriveSummary(envClientId?: string): LinkedDriveAccountSummary {
    const linkedEmail = (this.getMetadata('google_drive_linked_email') ?? '').trim() || null;
    const linkedName = (this.getMetadata('google_drive_linked_name') ?? '').trim() || null;
    const linkedAt = (this.getMetadata('google_drive_linked_at') ?? '').trim() || null;
    const realBackupAuthorized = this.getMetadata('google_drive_real_backup_authorized') === 'true';
    const realBackupAuthorizedAt =
      (this.getMetadata('google_drive_real_backup_authorized_at') ?? '').trim() || null;
    const storedClientId = (this.getMetadata('google_drive_client_id') ?? '').trim();
    const effectiveClientId = (envClientId ?? '').trim() || storedClientId;

    let lastQuota: LinkedDriveAccountSummary['lastQuota'] = null;
    try {
      const rawQuota = this.getMetadata('google_drive_last_quota_json');
      if (rawQuota) {
        lastQuota = JSON.parse(rawQuota) as LinkedDriveAccountSummary['lastQuota'];
      }
    } catch {
      lastQuota = null;
    }

    return {
      linked: Boolean(linkedEmail),
      accountEmail: linkedEmail,
      accountDisplayName: linkedName,
      linkedAt,
      realBackupAuthorized: Boolean(linkedEmail) && realBackupAuthorized,
      realBackupAuthorizedAt,
      clientIdConfigured: effectiveClientId.length > 0,
      clientIdPreview: effectiveClientId
        ? `${effectiveClientId.slice(0, 12)}…${effectiveClientId.slice(-18)}`
        : '',
      customRedirectUri: (this.getMetadata('google_drive_redirect_uri') ?? '').trim(),
      targetRootFolder:
        (this.getMetadata('google_drive_target_folder') ?? '').trim() ||
        DEFAULT_GOOGLE_DRIVE_TARGET_FOLDER,
      targetFolderId: this.getTargetFolderId(),
      lastValidation: this.getLastDriveValidation(),
      lastQuota,
    };
  }

  saveGoogleDriveClientId(clientId: string): void {
    const clean = clientId.trim().slice(0, 180);
    if (clean && !/^[a-zA-Z0-9._-]+\.apps\.googleusercontent\.com$/.test(clean)) {
      throw new Error(
        'ID do Cliente OAuth inválido. Informe o Client ID gerado no Google Cloud Console (terminado em .apps.googleusercontent.com).'
      );
    }
    this.setInternalSecretMetadata('google_drive_client_id', clean);
  }

  getEffectiveGoogleDriveClientId(envClientId?: string): string {
    return (envClientId ?? '').trim() || (this.getMetadata('google_drive_client_id') ?? '').trim();
  }

  saveGoogleDriveRedirectUri(redirectUri: string): void {
    const clean = redirectUri.trim().slice(0, 260);
    if (clean && !/^https?:\/\/[a-zA-Z0-9.-]+(:\d{1,5})?\/api\/oauth\/google\/callback\/?$/.test(clean)) {
      throw new Error(
        'URI de redirecionamento OAuth inválida. Deve terminar em /api/oauth/google/callback.'
      );
    }
    this.setInternalSecretMetadata('google_drive_redirect_uri', clean);
  }

  getGoogleDriveRedirectUri(): string {
    return (this.getMetadata('google_drive_redirect_uri') ?? '').trim();
  }

  saveConfirmedDriveLink(input: {
    accountEmail: string;
    accountDisplayName: string;
    quota?: {
      totalBytes: number;
      usedBytes: number;
      usageInDriveBytes: number;
      isUnlimited: boolean;
      queriedAt: string;
    } | null;
  }): void {
    const nowIso = new Date().toISOString();
    this.setInternalSecretMetadata('google_drive_linked_email', input.accountEmail.trim());
    this.setInternalSecretMetadata('google_drive_linked_name', input.accountDisplayName.trim());
    this.setInternalSecretMetadata('google_drive_linked_at', nowIso);
    // Segurança obrigatória: nunca iniciar backups reais automaticamente após vincular!
    this.setInternalSecretMetadata('google_drive_real_backup_authorized', 'false');
    this.setInternalSecretMetadata('google_drive_real_backup_authorized_at', '');
    this.setInternalSecretMetadata('google_drive_target_folder_id', '');
    this.setInternalSecretMetadata('google_drive_last_validation_json', '');
    if (input.quota) {
      this.setInternalSecretMetadata('google_drive_last_quota_json', JSON.stringify(input.quota));
    }
  }

  updateDriveQuotaCache(quota: {
    totalBytes: number;
    usedBytes: number;
    usageInDriveBytes: number;
    isUnlimited: boolean;
    queriedAt: string;
  }): void {
    this.setInternalSecretMetadata('google_drive_last_quota_json', JSON.stringify(quota));
  }

  setRealBackupAuthorized(authorized: boolean): void {
    const linkedEmail = (this.getMetadata('google_drive_linked_email') ?? '').trim();
    if (authorized && !linkedEmail) {
      throw new Error(
        'Vincule e confirme uma conta Google Drive institucional antes de autorizar backups reais.'
      );
    }
    this.setInternalSecretMetadata('google_drive_real_backup_authorized', authorized ? 'true' : 'false');
    this.setInternalSecretMetadata(
      'google_drive_real_backup_authorized_at',
      authorized ? new Date().toISOString() : ''
    );
  }

  clearDriveLinkState(): void {
    this.setInternalSecretMetadata('google_drive_linked_email', '');
    this.setInternalSecretMetadata('google_drive_linked_name', '');
    this.setInternalSecretMetadata('google_drive_linked_at', '');
    this.setInternalSecretMetadata('google_drive_real_backup_authorized', 'false');
    this.setInternalSecretMetadata('google_drive_real_backup_authorized_at', '');
    this.setInternalSecretMetadata('google_drive_last_quota_json', '');
    this.setInternalSecretMetadata('google_drive_target_folder_id', '');
    this.setInternalSecretMetadata('google_drive_last_validation_json', '');
  }

  markSnapshotSyncedToDrive(snapshotId: string): void {
    this.db.prepare('UPDATE backup_snapshots SET synced_to_drive = 1 WHERE id = ?').run(snapshotId);
  }

  registerDownloadedSnapshot(input: {
    id: string;
    fileName: string;
    manifestFileName: string;
    sizeBytes: number;
    sha256: string;
    integrityStatus: 'ok' | 'falha';
    tableCount?: number;
    notes: string;
  }): SnapshotRecord {
    const createdAt = new Date().toISOString();
    let resolvedTableCount = input.tableCount ?? 0;
    try {
      const snapPath = resolveConfinedPath(this.snapshotsDir, input.fileName);
      if (fs.existsSync(snapPath)) {
        const verification = this.verifySnapshotFile(snapPath);
        resolvedTableCount = verification.tables.length;
      }
    } catch {
      // mantém valor informado
    }

    this.db
      .prepare(
        `INSERT OR REPLACE INTO backup_snapshots (
          id, file_name, manifest_file_name, created_at, size_bytes, sha256,
          integrity_status, wal_mode, includes_env_manifest, trigger_source,
          synced_to_drive, notes, table_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, 'manual', 1, ?, ?)`
      )
      .run(
        input.id,
        input.fileName,
        input.manifestFileName,
        createdAt,
        input.sizeBytes,
        input.sha256,
        input.integrityStatus,
        input.notes,
        resolvedTableCount
      );

    return {
      id: input.id,
      fileName: input.fileName,
      manifestFileName: input.manifestFileName,
      createdAt,
      sizeBytes: input.sizeBytes,
      sha256: input.sha256,
      integrityStatus: input.integrityStatus,
      walMode: true,
      includesEnvManifest: true,
      triggerSource: 'manual',
      syncedToDrive: true,
      notes: input.notes,
      tableCount: resolvedTableCount,
    };
  }

  // ============================================================================
  // Persistência Real de Arquivos Monitorados, Versões, Execuções, Pastas e Feed
  // ============================================================================

  upsertTrackedFile(file: Omit<StoredTrackedFile, 'versions'>): void {
    this.db
      .prepare(
        `INSERT INTO tracked_files (
          id, name, source_folder, local_path, cloud_path, type_label, extension, category,
          size_bytes, created_at, local_modified_at, last_uploaded_at, last_verified_at,
          status, integrity_status, versions_count, failure_reason, is_deleted_locally,
          sha256, drive_file_id, drive_folder_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(id) DO UPDATE SET
          name = excluded.name,
          source_folder = excluded.source_folder,
          local_path = excluded.local_path,
          cloud_path = excluded.cloud_path,
          type_label = excluded.type_label,
          extension = excluded.extension,
          category = excluded.category,
          size_bytes = excluded.size_bytes,
          local_modified_at = excluded.local_modified_at,
          last_uploaded_at = excluded.last_uploaded_at,
          last_verified_at = excluded.last_verified_at,
          status = excluded.status,
          integrity_status = excluded.integrity_status,
          versions_count = excluded.versions_count,
          failure_reason = excluded.failure_reason,
          is_deleted_locally = excluded.is_deleted_locally,
          sha256 = excluded.sha256,
          drive_file_id = excluded.drive_file_id,
          drive_folder_id = excluded.drive_folder_id`
      )
      .run(
        file.id,
        file.name,
        file.sourceFolder,
        file.localPath,
        file.cloudPath,
        file.typeLabel,
        file.extension,
        file.category,
        file.sizeBytes,
        file.createdAt,
        file.localModifiedAt,
        file.lastUploadedAt,
        file.lastVerifiedAt,
        file.status,
        file.integrityStatus,
        file.versionsCount,
        file.failureReason,
        file.isDeletedLocally ? 1 : 0,
        file.sha256,
        file.driveFileId,
        file.driveFolderId
      );
  }

  addFileVersion(fileId: string, version: StoredFileVersion): void {
    this.db
      .prepare(
        `INSERT INTO file_versions (
          file_id, version_number, uploaded_at, local_modified_at, size_bytes,
          sha256, trigger_label, note, drive_file_id
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        fileId,
        version.versionNumber,
        version.uploadedAt,
        version.localModifiedAt,
        version.sizeBytes,
        version.sha256,
        version.trigger,
        version.note,
        version.driveFileId ?? null
      );
  }

  listTrackedFilesWithVersions(): StoredTrackedFile[] {
    const rows = this.db
      .prepare(
        `SELECT id, name, source_folder, local_path, cloud_path, type_label, extension, category,
                size_bytes, created_at, local_modified_at, last_uploaded_at, last_verified_at,
                status, integrity_status, versions_count, failure_reason, is_deleted_locally,
                sha256, drive_file_id, drive_folder_id
         FROM tracked_files
         ORDER BY local_modified_at DESC, name ASC`
      )
      .all() as Array<{
      id: string;
      name: string;
      source_folder: string;
      local_path: string;
      cloud_path: string;
      type_label: string;
      extension: string;
      category: StoredTrackedFile['category'];
      size_bytes: number;
      created_at: string;
      local_modified_at: string;
      last_uploaded_at: string | null;
      last_verified_at: string | null;
      status: StoredTrackedFile['status'];
      integrity_status: StoredTrackedFile['integrityStatus'];
      versions_count: number;
      failure_reason: string | null;
      is_deleted_locally: number;
      sha256: string;
      drive_file_id: string | null;
      drive_folder_id: string | null;
    }>;

    const versionRows = this.db
      .prepare(
        `SELECT file_id, version_number, uploaded_at, local_modified_at, size_bytes,
                sha256, trigger_label, note, drive_file_id
         FROM file_versions
         ORDER BY version_number DESC`
      )
      .all() as Array<{
      file_id: string;
      version_number: number;
      uploaded_at: string;
      local_modified_at: string;
      size_bytes: number;
      sha256: string;
      trigger_label: 'Automático' | 'Manual';
      note: string;
      drive_file_id: string | null;
    }>;

    const versionsByFile = new Map<string, StoredFileVersion[]>();
    for (const v of versionRows) {
      const list = versionsByFile.get(v.file_id) ?? [];
      list.push({
        versionNumber: v.version_number,
        uploadedAt: v.uploaded_at,
        localModifiedAt: v.local_modified_at,
        sizeBytes: v.size_bytes,
        sha256: v.sha256,
        trigger: v.trigger_label === 'Automático' ? 'Automático' : 'Manual',
        note: v.note,
        driveFileId: v.drive_file_id,
      });
      versionsByFile.set(v.file_id, list);
    }

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      sourceFolder: row.source_folder,
      localPath: row.local_path,
      cloudPath: row.cloud_path,
      typeLabel: row.type_label,
      extension: row.extension,
      category: row.category,
      sizeBytes: row.size_bytes,
      createdAt: row.created_at,
      localModifiedAt: row.local_modified_at,
      lastUploadedAt: row.last_uploaded_at,
      lastVerifiedAt: row.last_verified_at,
      status: row.status,
      integrityStatus: row.integrity_status,
      versionsCount: row.versions_count,
      failureReason: row.failure_reason,
      isDeletedLocally: Boolean(row.is_deleted_locally),
      sha256: row.sha256,
      driveFileId: row.drive_file_id,
      driveFolderId: row.drive_folder_id,
      versions: versionsByFile.get(row.id) ?? [],
    }));
  }

  getTrackedFileById(id: string): StoredTrackedFile | null {
    return this.listTrackedFilesWithVersions().find((item) => item.id === id) ?? null;
  }

  recordExecution(exec: StoredExecutionRecord): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO backup_executions (
          id, started_at, ended_at, duration_seconds, origin, responsible_user,
          files_analyzed, new_and_modified_files, identical_preserved_files,
          failed_files, transferred_bytes, dataset_total_bytes, result,
          integrity_verified, remote_folder_updated, summary_note, failures_json
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        exec.id,
        exec.startedAt,
        exec.endedAt,
        exec.durationSeconds,
        exec.origin,
        exec.responsibleUser,
        exec.filesAnalyzed,
        exec.newAndModifiedFiles,
        exec.identicalPreservedFiles,
        exec.failedFiles,
        exec.transferredBytes,
        exec.datasetTotalBytes,
        exec.result,
        exec.integrityVerified ? 1 : 0,
        exec.remoteFolderUpdated ? 1 : 0,
        exec.summaryNote,
        JSON.stringify(exec.failures)
      );
  }

  listExecutions(limit = 100): StoredExecutionRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, started_at, ended_at, duration_seconds, origin, responsible_user,
                files_analyzed, new_and_modified_files, identical_preserved_files,
                failed_files, transferred_bytes, dataset_total_bytes, result,
                integrity_verified, remote_folder_updated, summary_note, failures_json
         FROM backup_executions
         ORDER BY started_at DESC
         LIMIT ?`
      )
      .all(limit) as Array<{
      id: string;
      started_at: string;
      ended_at: string;
      duration_seconds: number;
      origin: 'automatico' | 'manual';
      responsible_user: string | null;
      files_analyzed: number;
      new_and_modified_files: number;
      identical_preserved_files: number;
      failed_files: number;
      transferred_bytes: number;
      dataset_total_bytes: number;
      result: StoredExecutionRecord['result'];
      integrity_verified: number;
      remote_folder_updated: number;
      summary_note: string;
      failures_json: string;
    }>;

    return rows.map((r) => {
      let failures: StoredExecutionRecord['failures'] = [];
      try {
        failures = JSON.parse(r.failures_json);
      } catch {
        failures = [];
      }
      return {
        id: r.id,
        startedAt: r.started_at,
        endedAt: r.ended_at,
        durationSeconds: r.duration_seconds,
        origin: r.origin,
        responsibleUser: r.responsible_user,
        filesAnalyzed: r.files_analyzed,
        newAndModifiedFiles: r.new_and_modified_files,
        identicalPreservedFiles: r.identical_preserved_files,
        failedFiles: r.failed_files,
        transferredBytes: r.transferred_bytes,
        datasetTotalBytes: r.dataset_total_bytes,
        result: r.result,
        integrityVerified: Boolean(r.integrity_verified),
        remoteFolderUpdated: Boolean(r.remote_folder_updated),
        summaryNote: r.summary_note,
        failures,
      };
    });
  }

  upsertRemoteFolder(folder: StoredRemoteFolder): void {
    this.db
      .prepare(
        `INSERT INTO remote_folders (
          local_path, cloud_path, drive_folder_id, files_count, total_bytes,
          last_verified_cloud_date, pending_count, failed_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        ON CONFLICT(local_path) DO UPDATE SET
          cloud_path = excluded.cloud_path,
          drive_folder_id = COALESCE(excluded.drive_folder_id, remote_folders.drive_folder_id),
          files_count = excluded.files_count,
          total_bytes = excluded.total_bytes,
          last_verified_cloud_date = CASE
            WHEN excluded.last_verified_cloud_date <> '' THEN excluded.last_verified_cloud_date
            ELSE remote_folders.last_verified_cloud_date
          END,
          pending_count = excluded.pending_count,
          failed_count = excluded.failed_count`
      )
      .run(
        folder.localPath,
        folder.cloudPath,
        folder.driveFolderId,
        folder.filesCount,
        folder.totalBytes,
        folder.lastVerifiedCloudDate,
        folder.pendingCount,
        folder.failedCount
      );
  }

  listRemoteFolders(): StoredRemoteFolder[] {
    const rows = this.db
      .prepare(
        `SELECT local_path, cloud_path, drive_folder_id, files_count, total_bytes,
                last_verified_cloud_date, pending_count, failed_count
         FROM remote_folders
         ORDER BY local_path ASC`
      )
      .all() as Array<{
      local_path: string;
      cloud_path: string;
      drive_folder_id: string | null;
      files_count: number;
      total_bytes: number;
      last_verified_cloud_date: string;
      pending_count: number;
      failed_count: number;
    }>;

    return rows.map((r) => ({
      localPath: r.local_path,
      cloudPath: r.cloud_path,
      driveFolderId: r.drive_folder_id,
      filesCount: r.files_count,
      totalBytes: r.total_bytes,
      lastVerifiedCloudDate: r.last_verified_cloud_date,
      pendingCount: r.pending_count,
      failedCount: r.failed_count,
    }));
  }

  recordActivity(entry: Omit<StoredActivityEntry, 'id' | 'timestamp'> & { id?: string; timestamp?: string }): StoredActivityEntry {
    const finalEntry: StoredActivityEntry = {
      id: entry.id ?? `ACT-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      timestamp: entry.timestamp ?? new Date().toISOString(),
      type: entry.type,
      title: entry.title,
      detail: entry.detail,
      actor: entry.actor,
      status: entry.status,
    };

    this.db
      .prepare(
        `INSERT INTO activity_feed (id, timestamp, type, title, detail, actor, status)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      .run(
        finalEntry.id,
        finalEntry.timestamp,
        finalEntry.type,
        finalEntry.title,
        finalEntry.detail,
        finalEntry.actor,
        finalEntry.status
      );

    return finalEntry;
  }

  listActivities(limit = 150): StoredActivityEntry[] {
    return this.db
      .prepare(
        `SELECT id, timestamp, type, title, detail, actor, status
         FROM activity_feed
         ORDER BY timestamp DESC
         LIMIT ?`
      )
      .all(limit) as unknown as StoredActivityEntry[];
  }

  getDailyTimeSeries(currentQuotaUsedBytes: number): Array<{
    date: string;
    usedGB: number;
    newFiles: number;
    modifiedFiles: number;
    completedBackups: number;
    incompleteBackups: number;
    failedBackups: number;
    transferredGB: number;
    fullDatasetGB: number;
  }> {
    const executions = this.listExecutions(500);
    const files = this.listTrackedFilesWithVersions();

    const byDate = new Map<
      string,
      {
        newFiles: number;
        modifiedFiles: number;
        completedBackups: number;
        incompleteBackups: number;
        failedBackups: number;
        transferredBytes: number;
        fullDatasetBytes: number;
      }
    >();

    for (const ex of executions) {
      const ymd = ex.startedAt.slice(0, 10);
      const bucket = byDate.get(ymd) ?? {
        newFiles: 0,
        modifiedFiles: 0,
        completedBackups: 0,
        incompleteBackups: 0,
        failedBackups: 0,
        transferredBytes: 0,
        fullDatasetBytes: 0,
      };
      if (ex.result === 'concluido') bucket.completedBackups += 1;
      else if (ex.result === 'incompleto') bucket.incompleteBackups += 1;
      else if (ex.result === 'falha') bucket.failedBackups += 1;
      bucket.transferredBytes += ex.transferredBytes;
      bucket.fullDatasetBytes = Math.max(bucket.fullDatasetBytes, ex.datasetTotalBytes);
      byDate.set(ymd, bucket);
    }

    for (const file of files) {
      const ymd = file.localModifiedAt.slice(0, 10);
      const bucket = byDate.get(ymd) ?? {
        newFiles: 0,
        modifiedFiles: 0,
        completedBackups: 0,
        incompleteBackups: 0,
        failedBackups: 0,
        transferredBytes: 0,
        fullDatasetBytes: 0,
      };
      if (file.status === 'novo') bucket.newFiles += 1;
      else if (file.status === 'modificado' || file.versionsCount > 1) bucket.modifiedFiles += 1;
      else bucket.newFiles += 1;
      byDate.set(ymd, bucket);
    }

    const totalDatasetBytes = files.reduce((acc, f) => acc + f.sizeBytes, 0);
    const dates = Array.from(byDate.keys()).sort();
    const usedGB = Number((currentQuotaUsedBytes / 1024 ** 3).toFixed(4));

    return dates.map((date) => {
      const b = byDate.get(date)!;
      return {
        date,
        usedGB,
        newFiles: b.newFiles,
        modifiedFiles: b.modifiedFiles,
        completedBackups: b.completedBackups,
        incompleteBackups: b.incompleteBackups,
        failedBackups: b.failedBackups,
        transferredGB: Number((b.transferredBytes / 1024 ** 3).toFixed(4)),
        fullDatasetGB: Number(
          (Math.max(b.fullDatasetBytes, totalDatasetBytes) / 1024 ** 3).toFixed(4)
        ),
      };
    });
  }

  getLocalConfig(envClientId?: string): LocalAdminConfig {
    const watchedWindowsFolders = this.getWatchedFolders();
    const driveSummary = this.getLinkedDriveSummary(envClientId);

    return {
      initialSetupCompleted: this.getMetadata('initial_setup_completed') === 'true',
      initialSetupCompletedAt: this.getMetadata('initial_setup_completed_at'),
      condominiumName: this.getMetadata('condominium_name') ?? 'CondoGuard Portaria',
      workstationName: this.getMetadata('workstation_name') ?? 'PORTARIA-WIN-01',
      backupMode: driveSummary.linked ? 'producao' : this.backupMode,
      windowsAgentHost: this.windowsAgentHost,
      autoResolvedDataDir: this.formatDisplayPath(this.dataDir),
      autoResolvedSnapshotsDir: this.formatDisplayPath(this.snapshotsDir),
      autoResolvedDbPath: this.formatDisplayPath(this.dbPath),
      autoResolvedRestoreDir: this.formatDisplayPath(this.restoreStagingDir),
      autoResolvedMonitoredDir: this.formatDisplayPath(this.monitoredFilesDir),
      watchedWindowsFolders,
      googleDrivePrep: {
        linked: driveSummary.linked,
        linkedEmail: driveSummary.accountEmail,
        linkedDisplayName: driveSummary.accountDisplayName,
        realBackupAuthorized: driveSummary.realBackupAuthorized,
        credentialsRequiredNow: false,
        envVarsEmptySafe: true,
        clientIdConfigured: driveSummary.clientIdConfigured,
        targetRootFolder: driveSummary.targetRootFolder,
        targetFolderId: driveSummary.targetFolderId,
        linkingLocation: 'area-administrativa',
        plannedAccountLabel: this.getMetadata('google_drive_planned_account') ?? '',
      },
    };
  }

  saveLocalConfig(input: {
    condominiumName?: string;
    workstationName?: string;
    watchedWindowsFolders?: string[];
    targetRootFolder?: string;
    plannedAccountLabel?: string;
    googleDriveClientId?: string;
    markSetupCompleted?: boolean;
  }): LocalAdminConfig {
    const nowIso = new Date().toISOString();
    const upsert = this.db.prepare(
      'INSERT INTO portaria_metadata (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at'
    );

    if (typeof input.condominiumName === 'string' && input.condominiumName.trim().length > 0) {
      upsert.run('condominium_name', input.condominiumName.trim().slice(0, 120), nowIso);
    }
    if (typeof input.workstationName === 'string' && input.workstationName.trim().length > 0) {
      upsert.run('workstation_name', input.workstationName.trim().slice(0, 120), nowIso);
    }
    if (Array.isArray(input.watchedWindowsFolders) && input.watchedWindowsFolders.length > 0) {
      const cleanFolders = input.watchedWindowsFolders
        .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
        .map((f) => f.trim().slice(0, 180))
        .slice(0, 30);
      if (cleanFolders.length > 0) {
        upsert.run('watched_folders', JSON.stringify(cleanFolders), nowIso);
      }
    }
    if (typeof input.targetRootFolder === 'string' && input.targetRootFolder.trim().length > 0) {
      const sanitizedFolder = input.targetRootFolder
        .trim()
        .replace(/^\/+/, '')
        .replace(/[^a-zA-Z0-9/_ -]/g, '')
        .slice(0, 120);
      if (sanitizedFolder.length > 0) {
        const previous = (this.getMetadata('google_drive_target_folder') ?? '').trim();
        upsert.run('google_drive_target_folder', sanitizedFolder, nowIso);
        if (previous !== sanitizedFolder) {
          upsert.run('google_drive_target_folder_id', '', nowIso);
        }
      }
    }
    if (typeof input.plannedAccountLabel === 'string') {
      upsert.run(
        'google_drive_planned_account',
        input.plannedAccountLabel.trim().slice(0, 120),
        nowIso
      );
    }
    if (typeof input.googleDriveClientId === 'string') {
      this.saveGoogleDriveClientId(input.googleDriveClientId);
    }
    if (input.markSetupCompleted) {
      upsert.run('initial_setup_completed', 'true', nowIso);
      upsert.run('initial_setup_completed_at', nowIso, nowIso);
    }

    return this.getLocalConfig();
  }

  getStatus(envClientId?: string): LocalEngineStatus {
    const journalRow = this.db.prepare('PRAGMA journal_mode;').get() as
      | { journal_mode: string }
      | undefined;
    const stats = fs.existsSync(this.dbPath) ? fs.statSync(this.dbPath) : null;
    const snapshots = this.listSnapshots();
    const lastSnap = snapshots[0] ?? null;
    const driveSummary = this.getLinkedDriveSummary(envClientId);

    const googleDriveMode: LocalEngineStatus['googleDriveMode'] = driveSummary.realBackupAuthorized
      ? 'producao'
      : driveSummary.linked
        ? 'validacao_teste'
        : 'aguardando_conexao';

    return {
      engine: 'SQLite (node:sqlite)',
      journalMode: (journalRow?.journal_mode ?? 'wal').toUpperCase(),
      offlineReady: true,
      backupMode: driveSummary.linked ? 'producao' : this.backupMode,
      windowsAgentHost: this.windowsAgentHost,
      activeBindHost: this.activeBindHost,
      googleDriveCredentialsRequired: false,
      googleDriveLinked: driveSummary.linked,
      googleDriveLinkedEmail: driveSummary.accountEmail,
      googleDriveRealBackupAuthorized: driveSummary.realBackupAuthorized,
      initialSetupCompleted: this.getMetadata('initial_setup_completed') === 'true',
      condominiumName: this.getMetadata('condominium_name') ?? 'CondoGuard Portaria',
      dbPathDisplay: this.formatDisplayPath(this.dbPath),
      dataDirDisplay: this.formatDisplayPath(this.dataDir),
      snapshotsDirDisplay: this.formatDisplayPath(this.snapshotsDir),
      restoreStagingDirDisplay: this.formatDisplayPath(this.restoreStagingDir),
      monitoredFilesDirDisplay: this.formatDisplayPath(this.monitoredFilesDir),
      dbSizeBytes: stats?.size ?? 0,
      existingDbPreserved: this.existingDbPreserved,
      schemaVersion: Number(this.getMetadata('schema_version') ?? '2'),
      snapshotCount: snapshots.length,
      lastSnapshotAt: lastSnap?.createdAt ?? null,
      lastIntegrityCheck: lastSnap ? lastSnap.integrityStatus : 'pendente',
      tableSummary: this.getTableSummary(),
      googleDriveMode,
    };
  }

  listSnapshots(): SnapshotRecord[] {
    const rows = this.db
      .prepare(
        `SELECT id, file_name, manifest_file_name, created_at, size_bytes, sha256,
                integrity_status, wal_mode, includes_env_manifest, trigger_source,
                synced_to_drive, notes, table_count
         FROM backup_snapshots
         ORDER BY created_at DESC`
      )
      .all() as Array<{
      id: string;
      file_name: string;
      manifest_file_name: string;
      created_at: string;
      size_bytes: number;
      sha256: string;
      integrity_status: 'ok' | 'falha';
      wal_mode: number;
      includes_env_manifest: number;
      trigger_source: 'manual' | 'automatico' | 'cli';
      synced_to_drive: number;
      notes: string;
      table_count: number;
    }>;

    return rows.map((row) => ({
      id: row.id,
      fileName: row.file_name,
      manifestFileName: row.manifest_file_name,
      createdAt: row.created_at,
      sizeBytes: row.size_bytes,
      sha256: row.sha256,
      integrityStatus: row.integrity_status,
      walMode: Boolean(row.wal_mode),
      includesEnvManifest: Boolean(row.includes_env_manifest),
      triggerSource: row.trigger_source,
      syncedToDrive: Boolean(row.synced_to_drive),
      notes: row.notes,
      tableCount: row.table_count,
    }));
  }

  buildEnvironmentManifest(snapshotInfo?: {
    id: string;
    fileName: string;
    sha256: string;
  }): EnvironmentManifest {
    const watchedFolders = this.getWatchedFolders();
    const policy = this.getSchedulePolicy();
    const driveSummary = this.getLinkedDriveSummary();

    return {
      manifestVersion: '1.0',
      appName: 'CondoGuard Portaria — Central de Backup',
      appVersion: this.getMetadata('app_version') ?? '1.0.0',
      schemaVersion: Number(this.getMetadata('schema_version') ?? '2'),
      generatedAt: new Date().toISOString(),
      snapshotId: snapshotInfo?.id ?? 'ENV-PREVIEW',
      snapshotFileName: snapshotInfo?.fileName ?? 'condoguard_portaria.sqlite',
      snapshotSha256: snapshotInfo?.sha256 ?? 'pendente',
      databaseEngine: 'SQLite (WAL)',
      offlineCapable: true,
      watchedWindowsFolders: watchedFolders,
      schedulePolicy: {
        enabled: policy.enabled,
        frequency: policy.frequency,
        timeOfDay: policy.timeOfDay,
        daysOfWeek: policy.daysOfWeek,
        incrementalOnly: policy.incrementalOnly,
        verifyIntegrityAfterUpload: policy.verifyIntegrityAfterUpload,
        preserveDeletedInCloud: policy.preserveDeletedInCloud,
        bandwidthLimitMbps: policy.bandwidthLimitMbps,
        retryOnDisconnect: policy.retryOnDisconnect,
        maxRetries: policy.maxRetries,
      },
      googleDriveIntegration: {
        mode: driveSummary.realBackupAuthorized
          ? 'producao'
          : driveSummary.linked
            ? 'validacao_teste'
            : 'aguardando_conexao',
        linkedAccount: driveSummary.accountEmail,
        targetRootFolder: driveSummary.targetRootFolder,
        targetFolderId: driveSummary.targetFolderId,
        requiredScopes: [
          'https://www.googleapis.com/auth/drive.file',
          'https://www.googleapis.com/auth/drive.metadata.readonly',
        ],
      },
      excludedFromManifest: [
        'Senhas e PINs administrativos (scrypt hashes)',
        'Tokens OAuth e refresh tokens',
        'Client secrets e cofre criptografado',
        'Chaves privadas de criptografia',
        'Variáveis de ambiente (.env)',
      ],
    };
  }

  createConsistentSnapshot(options?: {
    triggerSource?: 'manual' | 'automatico' | 'cli';
    notes?: string;
  }): { snapshot: SnapshotRecord; manifest: EnvironmentManifest } {
    const triggerSource = options?.triggerSource ?? 'manual';
    const notes =
      (options?.notes ?? 'Snapshot consistente SQLite (VACUUM INTO) pronto para envio incremental')
        .trim()
        .slice(0, 240);

    const now = new Date();
    const stamp = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(now.getDate()).padStart(2, '0'),
      '_',
      String(now.getHours()).padStart(2, '0'),
      String(now.getMinutes()).padStart(2, '0'),
      String(now.getSeconds()).padStart(2, '0'),
    ].join('');
    const rand = crypto.randomBytes(2).toString('hex');
    const id = `SNAP-${stamp}-${rand.toUpperCase()}`;
    const fileName = `portaria_snapshot_${stamp}_${rand}.sqlite`;
    const tempFileName = `${fileName}.tmp`;
    const manifestFileName = `environment_manifest_${stamp}_${rand}.json`;

    const tempPath = resolveConfinedPath(this.snapshotsDir, tempFileName);
    const finalPath = resolveConfinedPath(this.snapshotsDir, fileName);
    const manifestPath = resolveConfinedPath(this.snapshotsDir, manifestFileName);

    if (fs.existsSync(tempPath)) {
      fs.unlinkSync(tempPath);
    }

    this.db.exec('PRAGMA wal_checkpoint(PASSIVE);');
    this.db.prepare('VACUUM INTO ?').run(tempPath);
    fs.renameSync(tempPath, finalPath);

    const sha256 = computeFileSha256(finalPath);
    const stat = fs.statSync(finalPath);
    const verification = this.verifySnapshotFile(finalPath);

    const manifest = this.buildEnvironmentManifest({ id, fileName, sha256 });
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    const createdAt = now.toISOString();
    const integrityStatus: 'ok' | 'falha' = verification.integrityOk ? 'ok' : 'falha';

    this.db
      .prepare(
        `INSERT INTO backup_snapshots (
          id, file_name, manifest_file_name, created_at, size_bytes, sha256,
          integrity_status, wal_mode, includes_env_manifest, trigger_source,
          synced_to_drive, notes, table_count
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?, 0, ?, ?)`
      )
      .run(
        id,
        fileName,
        manifestFileName,
        createdAt,
        stat.size,
        sha256,
        integrityStatus,
        triggerSource,
        notes,
        verification.tables.length
      );

    return {
      snapshot: {
        id,
        fileName,
        manifestFileName,
        createdAt,
        sizeBytes: stat.size,
        sha256,
        integrityStatus,
        walMode: true,
        includesEnvManifest: true,
        triggerSource,
        syncedToDrive: false,
        notes,
        tableCount: verification.tables.length,
      },
      manifest,
    };
  }

  private verifySnapshotFile(snapshotPath: string): {
    integrityOk: boolean;
    integrityMessage: string;
    tables: Array<{ name: string; rows: number }>;
  } {
    const snapDb = new DatabaseSync(snapshotPath, { readOnly: true });
    try {
      const checkRow = snapDb.prepare('PRAGMA integrity_check;').get() as
        | { integrity_check: string }
        | undefined;
      const integrityMessage = checkRow?.integrity_check ?? 'unknown';
      const tables = snapDb
        .prepare(
          "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
        )
        .all() as Array<{ name: string }>;

      const summary = tables.map(({ name }) => {
        if (!/^[a-zA-Z0-9_]+$/.test(name)) return { name, rows: 0 };
        const count = snapDb.prepare(`SELECT COUNT(*) as total FROM "${name}"`).get() as {
          total: number;
        };
        return { name, rows: count.total };
      });

      return {
        integrityOk: integrityMessage.toLowerCase() === 'ok',
        integrityMessage,
        tables: summary,
      };
    } finally {
      snapDb.close();
    }
  }

  verifySnapshotById(snapshotId: string): RecoveryValidationReport {
    const record = this.listSnapshots().find((s) => s.id === snapshotId);
    if (!record) {
      throw new Error('Snapshot não encontrado no catálogo local.');
    }

    const snapPath = resolveConfinedPath(this.snapshotsDir, record.fileName);
    const manifestPath = resolveConfinedPath(this.snapshotsDir, record.manifestFileName);

    if (!fs.existsSync(snapPath)) {
      throw new Error('Arquivo físico do snapshot não localizado em disco.');
    }

    const computedSha256 = computeFileSha256(snapPath);
    const sha256Match = computedSha256 === record.sha256;
    const verification = this.verifySnapshotFile(snapPath);

    let manifestValid = false;
    let watchedFoldersToRecreate = DEFAULT_WATCHED_FOLDERS;
    const warnings: string[] = [];

    if (fs.existsSync(manifestPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as Partial<EnvironmentManifest>;
        manifestValid =
          parsed.manifestVersion === '1.0' &&
          parsed.snapshotSha256 === record.sha256 &&
          Array.isArray(parsed.watchedWindowsFolders);
        if (Array.isArray(parsed.watchedWindowsFolders)) {
          watchedFoldersToRecreate = parsed.watchedWindowsFolders;
        }
      } catch {
        warnings.push('Manifesto de ambiente encontrado, porém com JSON inválido.');
      }
    } else {
      warnings.push('Manifesto de ambiente ausente; serão aplicadas pastas locais configuradas.');
    }

    if (!sha256Match) {
      warnings.push('Divergência de assinatura SHA-256 detectada no arquivo do snapshot.');
    }
    if (!verification.integrityOk) {
      warnings.push(`PRAGMA integrity_check retornou: ${verification.integrityMessage}`);
    }

    return {
      snapshotId: record.id,
      snapshotFileName: record.fileName,
      verifiedAt: new Date().toISOString(),
      sha256Match,
      computedSha256,
      expectedSha256: record.sha256,
      sqliteIntegrityCheck: verification.integrityMessage,
      manifestValid,
      restorableTables: verification.tables,
      watchedFoldersToRecreate,
      independentFromOriginalPc: true,
      readyForProductionSwitch: sha256Match && verification.integrityOk && manifestValid,
      warnings,
    };
  }

  close(): void {
    this.db.close();
  }
}
