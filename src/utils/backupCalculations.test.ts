import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateNextScheduledBackup,
  computeCategoryDistribution,
  computeDashboardMetrics,
  computeIncrementalSavings,
  computeStorageSummary,
  evaluateDynamicAlerts,
  filterTimeSeriesByPeriod,
  formatBytes,
  formatDateTimeBR,
  formatDuration,
  resolveRemoteFolderTimestamp,
  syncRemoteFoldersWithFiles,
} from './backupCalculations';
import type {
  BackupExecutionRecord,
  BackupFileRecord,
  BackupScheduleConfig,
  CloudStorageQuota,
  DailyMetricPoint,
  RemoteFolderStatus,
} from '../types/backup';

const GB = 1024 * 1024 * 1024;
const TB = 1024 * GB;

function buildSampleQuota(overrides?: Partial<CloudStorageQuota>): CloudStorageQuota {
  return {
    totalBytes: 2 * TB,
    usedBytes: 400 * GB,
    providerName: 'Google Drive',
    accountEmail: 'backup.portaria@condominio.org',
    isConnected: true,
    lastQueriedAt: '2026-12-05T10:00:00Z',
    sourceLabel: 'Google Drive API v3',
    ...overrides,
  };
}

function buildSampleFiles(): BackupFileRecord[] {
  return [
    {
      id: 'f-1',
      name: 'portaria_snapshot_01.sqlite',
      sourceFolder: 'BancoDados/Snapshots',
      cloudPath: 'CondoGuard Portaria - Backups/BancoDados/Snapshots/portaria_snapshot_01.sqlite',
      typeLabel: 'SQLITE',
      extension: '.sqlite',
      category: 'Banco de Dados',
      sizeBytes: 100 * 1024 * 1024,
      createdAt: '2026-12-01T02:00:00Z',
      localModifiedAt: '2026-12-01T02:00:00Z',
      lastUploadedAt: '2026-12-01T02:01:00Z',
      lastVerifiedAt: '2026-12-01T02:01:00Z',
      status: 'salvo',
      integrityStatus: 'verificado',
      versionsCount: 1,
      failureReason: null,
      isDeletedLocally: false,
      sha256: 'a'.repeat(64),
      versions: [],
    },
    {
      id: 'f-2',
      name: 'ata_assembleia.pdf',
      sourceFolder: 'arquivos_portaria',
      cloudPath: 'CondoGuard Portaria - Backups/arquivos_portaria/ata_assembleia.pdf',
      typeLabel: 'PDF',
      extension: '.pdf',
      category: 'Atas e Contratos',
      sizeBytes: 50 * 1024 * 1024,
      createdAt: '2026-12-02T02:00:00Z',
      localModifiedAt: '2026-12-02T02:00:00Z',
      lastUploadedAt: '2026-12-02T02:01:00Z',
      lastVerifiedAt: '2026-12-02T02:01:00Z',
      status: 'identico',
      integrityStatus: 'verificado',
      versionsCount: 2,
      failureReason: null,
      isDeletedLocally: true,
      sha256: 'b'.repeat(64),
      versions: [],
    },
    {
      id: 'f-3',
      name: 'planilha_portaria.xlsx',
      sourceFolder: 'arquivos_portaria',
      cloudPath: 'CondoGuard Portaria - Backups/arquivos_portaria/planilha_portaria.xlsx',
      typeLabel: 'XLSX',
      extension: '.xlsx',
      category: 'Planilhas',
      sizeBytes: 25 * 1024 * 1024,
      createdAt: '2026-12-04T09:00:00Z',
      localModifiedAt: '2026-12-04T09:00:00Z',
      lastUploadedAt: null,
      lastVerifiedAt: null,
      status: 'novo',
      integrityStatus: 'pendente',
      versionsCount: 0,
      failureReason: null,
      isDeletedLocally: false,
      sha256: 'c'.repeat(64),
      versions: [],
    },
    {
      id: 'f-4',
      name: 'cftv_ocorrencia.jpg',
      sourceFolder: 'arquivos_portaria',
      cloudPath: 'CondoGuard Portaria - Backups/arquivos_portaria/cftv_ocorrencia.jpg',
      typeLabel: 'JPG',
      extension: '.jpg',
      category: 'Imagens CFTV',
      sizeBytes: 15 * 1024 * 1024,
      createdAt: '2026-12-04T10:00:00Z',
      localModifiedAt: '2026-12-05T08:00:00Z',
      lastUploadedAt: '2026-12-04T10:05:00Z',
      lastVerifiedAt: '2026-12-04T10:05:00Z',
      status: 'modificado',
      integrityStatus: 'verificado',
      versionsCount: 1,
      failureReason: null,
      isDeletedLocally: false,
      sha256: 'd'.repeat(64),
      versions: [],
    },
    {
      id: 'f-5',
      name: 'registro_ocorrencia_falha.txt',
      sourceFolder: 'arquivos_portaria',
      cloudPath: 'CondoGuard Portaria - Backups/arquivos_portaria/registro_ocorrencia_falha.txt',
      typeLabel: 'TXT',
      extension: '.txt',
      category: 'Documentos',
      sizeBytes: 10 * 1024 * 1024,
      createdAt: '2026-12-04T11:00:00Z',
      localModifiedAt: '2026-12-04T11:00:00Z',
      lastUploadedAt: null,
      lastVerifiedAt: null,
      status: 'falha',
      integrityStatus: 'inacessivel',
      versionsCount: 0,
      failureReason: 'Arquivo em uso por outro processo',
      isDeletedLocally: false,
      sha256: 'e'.repeat(64),
      versions: [],
    },
  ];
}

const SAMPLE_EXECUTIONS: BackupExecutionRecord[] = [
  {
    id: 'RUN-01',
    startedAt: '2026-12-04T02:00:00Z',
    endedAt: '2026-12-04T02:01:30Z',
    durationSeconds: 90,
    origin: 'automatico',
    responsibleUser: 'Agendador Automático',
    filesAnalyzed: 5,
    newAndModifiedFiles: 2,
    identicalPreservedFiles: 3,
    failedFiles: 0,
    transferredBytes: 150 * 1024 * 1024,
    datasetTotalBytes: 200 * 1024 * 1024,
    result: 'concluido',
    integrityVerified: true,
    remoteFolderUpdated: true,
    summaryNote: 'Execução concluída com verificação SHA-256.',
    failures: [],
  },
];

const SAMPLE_SCHEDULE: BackupScheduleConfig = {
  enabled: true,
  frequency: 'diario',
  timeOfDay: '02:00',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  sourceFolders: ['BancoDados/Snapshots', 'arquivos_portaria'],
  incrementalOnly: true,
  verifyIntegrityAfterUpload: true,
  preserveDeletedInCloud: true,
  bandwidthLimitMbps: 0,
  retryOnDisconnect: true,
  maxRetries: 3,
  nextScheduledAt: '2026-12-06T02:00:00Z',
};

test('computeStorageSummary dynamically computes space for arbitrary real cloud quotas (including 2 TB institutional plan)', () => {
  const twoTbQuota = computeStorageSummary(2 * TB, 512 * GB);
  assert.equal(twoTbQuota.totalCapacityBytes, 2 * TB);
  assert.equal(twoTbQuota.availableBytes, 1536 * GB);
  assert.equal(twoTbQuota.usedBytes + twoTbQuota.availableBytes, twoTbQuota.totalCapacityBytes);
  assert.equal(Math.round(twoTbQuota.usedPercent), 25);

  const zeroQuota = computeStorageSummary(0, 0);
  assert.equal(zeroQuota.totalCapacityBytes, 0);
  assert.equal(zeroQuota.availableBytes, 0);
  assert.equal(zeroQuota.usedPercent, 0);
});

test('computeIncrementalSavings accurately computes transfer savings percentage', () => {
  const result = computeIncrementalSavings(1000 * GB, 20 * GB);
  assert.equal(result.savedBytes, 980 * GB);
  assert.equal(Number(result.savingsPercent.toFixed(1)), 98.0);
});

test('resolveRemoteFolderTimestamp updates ONLY when execution is concluido AND integrityVerified', () => {
  const prev = '2026-12-03T02:14:19Z';
  const next = '2026-12-04T02:18:42Z';

  assert.equal(
    resolveRemoteFolderTimestamp(prev, { result: 'incompleto', integrityVerified: false, endedAt: next }).updated,
    false
  );
  assert.equal(
    resolveRemoteFolderTimestamp(prev, { result: 'concluido', integrityVerified: false, endedAt: next }).updated,
    false
  );
  assert.equal(
    resolveRemoteFolderTimestamp(prev, { result: 'cancelado', integrityVerified: true, endedAt: next }).updated,
    false
  );

  const verifiedSuccess = resolveRemoteFolderTimestamp(prev, {
    result: 'concluido',
    integrityVerified: true,
    endedAt: next,
  });
  assert.equal(verifiedSuccess.updated, true);
  assert.equal(verifiedSuccess.timestamp, next);
});

test('computeDashboardMetrics maintains strict mutually exclusive file counts and real disconnected state', () => {
  const files = buildSampleFiles();
  const disconnected = computeDashboardMetrics(
    [],
    buildSampleQuota({ isConnected: false, totalBytes: 0, usedBytes: 0, accountEmail: null }),
    [],
    SAMPLE_SCHEDULE
  );
  assert.equal(disconnected.totalCapacityBytes, 0);
  assert.equal(disconnected.usedBytes, 0);
  assert.equal(disconnected.availableBytes, 0);
  assert.equal(disconnected.totalProtectedFiles, 0);

  const metrics = computeDashboardMetrics(files, buildSampleQuota(), SAMPLE_EXECUTIONS, SAMPLE_SCHEDULE);
  assert.equal(metrics.usedBytes + metrics.availableBytes, metrics.totalCapacityBytes);

  const exclusiveSum =
    metrics.uploadedSuccessCount +
    metrics.identicalPreservedCount +
    metrics.newFilesCount +
    metrics.modifiedFilesCount +
    metrics.pendingFilesCount +
    metrics.failedFilesCount;
  assert.equal(exclusiveSum, files.length);
  assert.equal(
    metrics.notUploadedCount,
    metrics.newFilesCount + metrics.modifiedFilesCount + metrics.pendingFilesCount + metrics.failedFilesCount
  );
  assert.equal(metrics.deletedLocallyPreservedCount, 1);
  assert.equal(metrics.lastSuccessfulBackupAt, '2026-12-04T02:01:30Z');
});

test('evaluateDynamicAlerts reports Aguardando vinculacao when disconnected and exact 80/90/95 thresholds when connected', () => {
  const files = buildSampleFiles();
  const nowIso = '2026-12-05T12:00:00Z';

  const disconnectedAlerts = evaluateDynamicAlerts(
    buildSampleQuota({ isConnected: false, totalBytes: 0, usedBytes: 0 }),
    files,
    SAMPLE_EXECUTIONS,
    nowIso
  );
  assert.ok(disconnectedAlerts.some((a) => a.category === 'conta_desconectada' && a.title.includes('Aguardando vinculação')));
  assert.equal(disconnectedAlerts.find((a) => a.category === 'armazenamento_limite'), undefined);

  const alerts80 = evaluateDynamicAlerts(
    buildSampleQuota({ totalBytes: 1000 * GB, usedBytes: 820 * GB }),
    files,
    SAMPLE_EXECUTIONS,
    nowIso
  );
  assert.equal(alerts80.find((a) => a.category === 'armazenamento_limite')?.thresholdPercent, 80);

  const alerts90 = evaluateDynamicAlerts(
    buildSampleQuota({ totalBytes: 1000 * GB, usedBytes: 910 * GB }),
    files,
    SAMPLE_EXECUTIONS,
    nowIso
  );
  assert.equal(alerts90.find((a) => a.category === 'armazenamento_limite')?.thresholdPercent, 90);

  const alerts95 = evaluateDynamicAlerts(
    buildSampleQuota({ totalBytes: 1000 * GB, usedBytes: 960 * GB }),
    files,
    SAMPLE_EXECUTIONS,
    nowIso
  );
  assert.equal(alerts95.find((a) => a.category === 'armazenamento_limite')?.thresholdPercent, 95);
  assert.ok(alerts80.some((a) => a.category === 'arquivos_inacessiveis'));
});

test('filterTimeSeriesByPeriod and computeCategoryDistribution compute exact real totals', () => {
  const series: DailyMetricPoint[] = Array.from({ length: 40 }, (_, i) => ({
    date: new Date(Date.UTC(2026, 10, 1 + i)).toISOString().slice(0, 10),
    usedGB: 100 + i,
    newFiles: i % 3,
    modifiedFiles: i % 2,
    transferredGB: 1.5,
    completedBackups: 1,
    incompleteBackups: 0,
    failedBackups: 0,
    fullDatasetGB: 200,
  }));

  assert.equal(filterTimeSeriesByPeriod(series, '7d').length, 7);
  assert.equal(filterTimeSeriesByPeriod(series, '30d').length, 30);

  const files = buildSampleFiles();
  const dist = computeCategoryDistribution(files, 100 * GB);
  const percentSum = Number(dist.reduce((acc, item) => acc + item.percent, 0).toFixed(1));
  assert.equal(percentSum, 100.0);
  const totalCount = dist.reduce((acc, item) => acc + item.count, 0);
  assert.equal(totalCount, files.length);
});

test('syncRemoteFoldersWithFiles reconciles folder counts with tracked files', () => {
  const files = buildSampleFiles();
  const folders: RemoteFolderStatus[] = [
    {
      localPath: 'BancoDados/Snapshots',
      cloudPath: 'CondoGuard Portaria - Backups/BancoDados/Snapshots',
      filesCount: 0,
      totalBytes: 0,
      lastVerifiedCloudDate: '2026-12-04T02:01:30Z',
      pendingCount: 0,
      failedCount: 0,
    },
    {
      localPath: 'arquivos_portaria',
      cloudPath: 'CondoGuard Portaria - Backups/arquivos_portaria',
      filesCount: 0,
      totalBytes: 0,
      lastVerifiedCloudDate: '2026-12-04T02:01:30Z',
      pendingCount: 0,
      failedCount: 0,
    },
  ];
  const synced = syncRemoteFoldersWithFiles(folders, files);
  assert.equal(synced.reduce((acc, folder) => acc + folder.filesCount, 0), files.length);
  assert.equal(synced.reduce((acc, folder) => acc + folder.failedCount, 0), 1);
});

test('Brazilian formatting helpers and schedule calculator work cleanly', () => {
  assert.equal(formatBytes(2 * TB), '2,00 TB');
  assert.equal(formatDuration(3665), '1h 01m 05s');
  assert.match(formatDateTimeBR('2026-12-05T14:30:00Z'), /^\d{2}\/\d{2}\/2026 \d{2}:\d{2}$/);
  assert.equal(formatDateTimeBR(null), 'Nunca enviado');

  const next = calculateNextScheduledBackup(
    { enabled: true, frequency: 'diario', timeOfDay: '03:30', daysOfWeek: [0, 1, 2, 3, 4, 5, 6] },
    new Date('2026-12-05T10:00:00Z')
  );
  assert.ok(new Date(next).getTime() > new Date('2026-12-05T10:00:00Z').getTime());
});
