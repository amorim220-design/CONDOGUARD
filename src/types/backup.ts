export type NavigationSection =
  | 'visao-geral'
  | 'arquivos'
  | 'atividade'
  | 'historico'
  | 'agendamento'
  | 'restauracao'
  | 'relatorios'
  | 'configuracoes'
  | 'portaria';

export type FileBackupStatus =
  | 'salvo'
  | 'novo'
  | 'modificado'
  | 'identico'
  | 'falha'
  | 'pendente'
  | 'transferindo';

export type IntegrityStatus =
  | 'verificado'
  | 'pendente'
  | 'divergente'
  | 'inacessivel';

export type FileCategory =
  | 'Documentos'
  | 'Planilhas'
  | 'Banco de Dados'
  | 'Imagens CFTV'
  | 'Atas e Contratos'
  | 'Outros';

export interface FileVersionEntry {
  versionNumber: number;
  uploadedAt: string;
  localModifiedAt: string;
  sizeBytes: number;
  sha256: string;
  trigger: 'Automático' | 'Manual';
  note: string;
}

export interface BackupFileRecord {
  id: string;
  name: string;
  sourceFolder: string;
  cloudPath: string;
  typeLabel: string;
  extension: string;
  category: FileCategory;
  sizeBytes: number;
  createdAt: string;
  localModifiedAt: string;
  lastUploadedAt: string | null;
  lastVerifiedAt: string | null;
  status: FileBackupStatus;
  integrityStatus: IntegrityStatus;
  versionsCount: number;
  failureReason: string | null;
  isDeletedLocally: boolean;
  sha256: string;
  versions: FileVersionEntry[];
}

export type ExecutionResult = 'concluido' | 'incompleto' | 'falha' | 'cancelado';

export interface ExecutionFailureItem {
  fileName: string;
  sourceFolder: string;
  reason: string;
}

export interface BackupExecutionRecord {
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
  result: ExecutionResult;
  integrityVerified: boolean;
  remoteFolderUpdated: boolean;
  summaryNote: string;
  failures: ExecutionFailureItem[];
}

export interface CloudStorageQuota {
  totalBytes: number;
  usedBytes: number;
  providerName: string;
  accountEmail: string | null;
  isConnected: boolean;
  lastQueriedAt: string;
  sourceLabel: string;
}

export type PeriodFilterKey = '7d' | '30d' | '90d' | '365d' | 'custom';

export interface CustomDateRange {
  startDate: string; // YYYY-MM-DD
  endDate: string; // YYYY-MM-DD
}

export interface DailyMetricPoint {
  date: string; // YYYY-MM-DD
  usedGB: number;
  newFiles: number;
  modifiedFiles: number;
  completedBackups: number;
  incompleteBackups: number;
  failedBackups: number;
  transferredGB: number;
  fullDatasetGB: number;
}

export type ConnectionState = 'online' | 'instavel' | 'desconectado';

export type RealtimeSessionStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'cancelling'
  | 'completed'
  | 'cancelled'
  | 'failed';

export interface RealtimeBackupSession {
  runId: string;
  status: RealtimeSessionStatus;
  origin: 'manual' | 'automatico';
  responsibleUser: string | null;
  overallProgress: number; // 0..100
  currentFileProgress: number; // 0..100
  currentFileName: string | null;
  totalFilesToProcess: number;
  processedFiles: number;
  remainingFiles: number;
  skippedIdenticalFiles: number;
  transferredBytes: number;
  totalBytesToTransfer: number;
  transferSpeedMBps: number;
  elapsedSeconds: number;
  etaSeconds: number;
  failures: ExecutionFailureItem[];
  connectionState: ConnectionState;
  startedAt: string | null;
  queueFileIds: string[];
  currentQueueIndex: number;
  newAndModifiedCompleted: number;
}

export type AlertCategory =
  | 'backup_concluido'
  | 'backup_incompleto'
  | 'falha_conexao'
  | 'arquivos_nao_salvos'
  | 'arquivos_inacessiveis'
  | 'alteracoes_massa'
  | 'falha_integridade'
  | 'conta_desconectada'
  | 'backup_atrasado'
  | 'armazenamento_limite';

export type AlertSeverity = 'info' | 'sucesso' | 'aviso' | 'critico';

export interface SmartAlert {
  id: string;
  category: AlertCategory;
  severity: AlertSeverity;
  title: string;
  description: string;
  timestamp: string;
  read: boolean;
  actionSection?: NavigationSection;
  actionLabel?: string;
  thresholdPercent?: 80 | 90 | 95;
}

export type ScheduleFrequency = 'diario' | 'dias-uteis' | 'semanal' | 'cada-6h' | 'personalizado';

export interface BackupScheduleConfig {
  enabled: boolean;
  frequency: ScheduleFrequency;
  timeOfDay: string; // HH:mm
  daysOfWeek: number[]; // 0=Dom .. 6=Sab
  sourceFolders: string[];
  incrementalOnly: boolean;
  verifyIntegrityAfterUpload: boolean;
  preserveDeletedInCloud: boolean;
  bandwidthLimitMbps: number; // 0 = sem limite
  retryOnDisconnect: boolean;
  maxRetries: number;
  nextScheduledAt: string;
}

export interface RemoteFolderStatus {
  localPath: string;
  cloudPath: string;
  filesCount: number;
  totalBytes: number;
  lastVerifiedCloudDate: string;
  pendingCount: number;
  failedCount: number;
}

export interface ActivityFeedEntry {
  id: string;
  timestamp: string;
  type: 'backup' | 'verificacao' | 'restauracao' | 'alerta' | 'agendamento' | 'sistema';
  title: string;
  detail: string;
  actor: string;
  status: 'sucesso' | 'aviso' | 'erro' | 'info';
}

export interface DashboardMetrics {
  totalCapacityBytes: number;
  usedBytes: number;
  availableBytes: number;
  usedPercent: number;
  totalProtectedFiles: number;
  newFilesCount: number;
  modifiedFilesCount: number;
  identicalPreservedCount: number;
  uploadedSuccessCount: number;
  notUploadedCount: number;
  pendingFilesCount: number;
  failedFilesCount: number;
  deletedLocallyPreservedCount: number;
  transferredBytesTotal: number;
  incrementalSavingsBytes: number;
  incrementalSavingsPercent: number;
  lastSuccessfulBackupAt: string | null;
  nextScheduledBackupAt: string | null;
}

export interface RestoreRequest {
  id: string;
  fileIds: string[];
  destinationMode: 'original' | 'alternativa';
  customDestinationPath: string;
  conflictPolicy: 'manter-ambos' | 'sobrescrever' | 'ignorar';
  snapshotDate: string;
}

export interface CloudBackupProvider {
  readonly id: string;
  readonly displayName: string;
  getStorageQuota(): Promise<CloudStorageQuota>;
  listTrackedFiles(): Promise<BackupFileRecord[]>;
  listExecutions(): Promise<BackupExecutionRecord[]>;
  listRemoteFolders(): Promise<RemoteFolderStatus[]>;
  getIntegrationStatus(): {
    connected: boolean;
    provider: string;
    message: string;
    requiredScopes: string[];
  };
}
