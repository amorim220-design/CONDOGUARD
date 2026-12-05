import type {
  AlertSeverity,
  BackupExecutionRecord,
  BackupFileRecord,
  BackupScheduleConfig,
  CloudStorageQuota,
  CustomDateRange,
  DailyMetricPoint,
  DashboardMetrics,
  FileCategory,
  PeriodFilterKey,
  RemoteFolderStatus,
  SmartAlert,
} from '../types/backup';

const KB = 1024;
const MB = KB * 1024;
const GB = MB * 1024;
const TB = GB * 1024;

export function formatBytes(bytes: number, decimals = 2): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes >= TB) {
    return `${(bytes / TB).toFixed(decimals).replace('.', ',')} TB`;
  }
  if (bytes >= GB) {
    return `${(bytes / GB).toFixed(decimals).replace('.', ',')} GB`;
  }
  if (bytes >= MB) {
    return `${(bytes / MB).toFixed(decimals === 2 ? 1 : decimals).replace('.', ',')} MB`;
  }
  if (bytes >= KB) {
    return `${(bytes / KB).toFixed(0)} KB`;
  }
  return `${Math.round(bytes)} B`;
}

export function formatPercent(value: number, decimals = 1): string {
  if (!Number.isFinite(value)) return '0,0%';
  return `${value.toFixed(decimals).replace('.', ',')}%`;
}

export function formatNumberBR(value: number): string {
  return new Intl.NumberFormat('pt-BR').format(Math.round(value));
}

const brDateTimeFormatter = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export function formatDateTimeBR(iso: string | null | undefined): string {
  if (!iso) return 'Nunca enviado';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Data inválida';
  return brDateTimeFormatter.format(date).replace(',', '');
}

export function formatDateBR(isoOrYmd: string | null | undefined): string {
  if (!isoOrYmd) return '—';
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoOrYmd)) {
    const [yyyy, mm, dd] = isoOrYmd.split('-');
    return `${dd}/${mm}/${yyyy}`;
  }
  const date = new Date(isoOrYmd);
  if (Number.isNaN(date.getTime())) return '—';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const yyyy = date.getFullYear();
  return `${dd}/${mm}/${yyyy}`;
}

export function formatDuration(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safe / 3600);
  const minutes = Math.floor((safe % 3600) / 60);
  const seconds = safe % 60;
  if (hours > 0) {
    return `${hours}h ${String(minutes).padStart(2, '0')}m ${String(seconds).padStart(2, '0')}s`;
  }
  if (minutes > 0) {
    return `${minutes}m ${String(seconds).padStart(2, '0')}s`;
  }
  return `${seconds}s`;
}

export function computeStorageSummary(totalBytes: number, usedBytes: number) {
  const safeTotal = Math.max(0, totalBytes);
  const safeUsed = Math.max(0, Math.min(usedBytes, safeTotal > 0 ? safeTotal : usedBytes));
  const availableBytes = Math.max(0, safeTotal - safeUsed);
  const usedPercent = safeTotal > 0 ? Math.min(100, (safeUsed / safeTotal) * 100) : 0;

  return {
    totalCapacityBytes: safeTotal,
    usedBytes: safeUsed,
    availableBytes,
    usedPercent,
  };
}

export function computeIncrementalSavings(fullDatasetBytes: number, transferredBytes: number) {
  const safeFull = Math.max(0, fullDatasetBytes);
  const safeTransferred = Math.max(0, transferredBytes);
  const savedBytes = Math.max(0, safeFull - safeTransferred);
  const savingsPercent = safeFull > 0 ? Math.min(100, (savedBytes / safeFull) * 100) : 0;

  return {
    savedBytes,
    savingsPercent,
  };
}

/**
 * Regra crítica de negócio:
 * Somente atualizar a data da pasta remota após conclusão e verificação bem-sucedidas.
 */
export function resolveRemoteFolderTimestamp(
  currentRemoteTimestamp: string,
  execution: Pick<BackupExecutionRecord, 'result' | 'integrityVerified' | 'endedAt'>
): { timestamp: string; updated: boolean } {
  if (execution.result === 'concluido' && execution.integrityVerified) {
    return {
      timestamp: execution.endedAt,
      updated: true,
    };
  }
  return {
    timestamp: currentRemoteTimestamp,
    updated: false,
  };
}

export function computeDashboardMetrics(
  files: BackupFileRecord[],
  quota: CloudStorageQuota,
  executions: BackupExecutionRecord[],
  schedule: BackupScheduleConfig
): DashboardMetrics {
  const storage = computeStorageSummary(quota.totalBytes, quota.usedBytes);

  let totalProtectedFiles = 0;
  let newFilesCount = 0;
  let modifiedFilesCount = 0;
  let identicalPreservedCount = 0;
  let uploadedSuccessCount = 0;
  let notUploadedCount = 0;
  let pendingFilesCount = 0;
  let failedFilesCount = 0;
  let deletedLocallyPreservedCount = 0;

  for (const file of files) {
    if (file.lastUploadedAt !== null || file.status === 'salvo' || file.status === 'identico') {
      totalProtectedFiles += 1;
    }
    if (file.isDeletedLocally && file.lastUploadedAt !== null) {
      deletedLocallyPreservedCount += 1;
    }

    switch (file.status) {
      case 'salvo':
        uploadedSuccessCount += 1;
        break;
      case 'identico':
        identicalPreservedCount += 1;
        break;
      case 'novo':
        newFilesCount += 1;
        notUploadedCount += 1;
        break;
      case 'modificado':
        modifiedFilesCount += 1;
        notUploadedCount += 1;
        break;
      case 'pendente':
        pendingFilesCount += 1;
        notUploadedCount += 1;
        break;
      case 'falha':
        failedFilesCount += 1;
        notUploadedCount += 1;
        break;
      case 'transferindo':
        pendingFilesCount += 1;
        notUploadedCount += 1;
        break;
    }
  }

  const transferredBytesTotal = executions.reduce((acc, run) => acc + run.transferredBytes, 0);
  const fullDatasetBytesTotal = executions.reduce((acc, run) => acc + run.datasetTotalBytes, 0);
  const savings = computeIncrementalSavings(fullDatasetBytesTotal, transferredBytesTotal);

  const sortedSuccessRuns = executions
    .filter((run) => run.result === 'concluido' && run.integrityVerified)
    .sort((a, b) => new Date(b.endedAt).getTime() - new Date(a.endedAt).getTime());

  const lastSuccessfulBackupAt = sortedSuccessRuns[0]?.endedAt ?? null;
  const nextScheduledBackupAt = schedule.enabled ? schedule.nextScheduledAt : null;

  return {
    totalCapacityBytes: storage.totalCapacityBytes,
    usedBytes: storage.usedBytes,
    availableBytes: storage.availableBytes,
    usedPercent: storage.usedPercent,
    totalProtectedFiles,
    newFilesCount,
    modifiedFilesCount,
    identicalPreservedCount,
    uploadedSuccessCount,
    notUploadedCount,
    pendingFilesCount,
    failedFilesCount,
    deletedLocallyPreservedCount,
    transferredBytesTotal,
    incrementalSavingsBytes: savings.savedBytes,
    incrementalSavingsPercent: savings.savingsPercent,
    lastSuccessfulBackupAt,
    nextScheduledBackupAt,
  };
}

export function filterTimeSeriesByPeriod(
  series: DailyMetricPoint[],
  period: PeriodFilterKey,
  customRange?: CustomDateRange
): DailyMetricPoint[] {
  if (series.length === 0) return [];
  const sorted = [...series].sort((a, b) => a.date.localeCompare(b.date));

  if (period === 'custom' && customRange?.startDate && customRange?.endDate) {
    const start = customRange.startDate <= customRange.endDate ? customRange.startDate : customRange.endDate;
    const end = customRange.endDate >= customRange.startDate ? customRange.endDate : customRange.startDate;
    const filtered = sorted.filter((point) => point.date >= start && point.date <= end);
    return filtered.length > 0 ? filtered : sorted.slice(-7);
  }

  const dayMap: Record<Exclude<PeriodFilterKey, 'custom'>, number> = {
    '7d': 7,
    '30d': 30,
    '90d': 90,
    '365d': 365,
  };
  const count = dayMap[period === 'custom' ? '30d' : period];
  return sorted.slice(-count);
}

function distributeRoundedValues(rawValues: number[], targetSum: number, decimals: number): number[] {
  const factor = 10 ** decimals;
  const targetUnits = Math.round(targetSum * factor);
  const rawTotal = rawValues.reduce((acc, v) => acc + v, 0);
  if (rawValues.length === 0 || rawTotal <= 0 || targetUnits <= 0) {
    return rawValues.map(() => 0);
  }

  const exactUnits = rawValues.map((v) => (v / rawTotal) * targetUnits);
  const floorUnits = exactUnits.map((u) => Math.floor(u));
  let remainder = targetUnits - floorUnits.reduce((acc, u) => acc + u, 0);

  const rankedIndices = exactUnits
    .map((u, idx) => ({ idx, frac: u - floorUnits[idx] }))
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < rankedIndices.length && remainder > 0; i += 1) {
    floorUnits[rankedIndices[i].idx] += 1;
    remainder -= 1;
  }

  return floorUnits.map((u) => Number((u / factor).toFixed(decimals)));
}

export function computeCategoryDistribution(
  files: BackupFileRecord[],
  targetTotalBytes?: number
): Array<{
  category: FileCategory;
  count: number;
  sizeBytes: number;
  sizeGB: number;
  percent: number;
}> {
  const map = new Map<FileCategory, { count: number; sizeBytes: number }>();
  let totalRawBytes = 0;

  for (const file of files) {
    totalRawBytes += file.sizeBytes;
    const entry = map.get(file.category) ?? { count: 0, sizeBytes: 0 };
    entry.count += 1;
    entry.sizeBytes += file.sizeBytes;
    map.set(file.category, entry);
  }

  const sorted = Array.from(map.entries())
    .map(([category, data]) => ({
      category,
      count: data.count,
      rawSizeBytes: data.sizeBytes,
    }))
    .sort((a, b) => b.rawSizeBytes - a.rawSizeBytes);

  const effectiveTotalBytes =
    typeof targetTotalBytes === 'number' && targetTotalBytes > 0 ? targetTotalBytes : totalRawBytes;
  const effectiveTotalGB = Number((effectiveTotalBytes / GB).toFixed(1));
  const rawWeights = sorted.map((item) => item.rawSizeBytes);

  const exactPercents = distributeRoundedValues(rawWeights, 100, 1);
  const exactGBs = distributeRoundedValues(rawWeights, effectiveTotalGB, 1);

  return sorted.map((item, idx) => ({
    category: item.category,
    count: item.count,
    sizeBytes:
      totalRawBytes > 0
        ? Math.round((item.rawSizeBytes / totalRawBytes) * effectiveTotalBytes)
        : 0,
    sizeGB: exactGBs[idx] ?? 0,
    percent: exactPercents[idx] ?? 0,
  }));
}

export function syncRemoteFoldersWithFiles(
  remoteFolders: RemoteFolderStatus[],
  files: BackupFileRecord[]
): RemoteFolderStatus[] {
  return remoteFolders.map((folder) => {
    const folderFiles = files.filter((f) => f.sourceFolder === folder.localPath);
    const pendingCount = folderFiles.filter((f) =>
      ['novo', 'modificado', 'pendente', 'transferindo'].includes(f.status)
    ).length;
    const failedCount = folderFiles.filter((f) => f.status === 'falha').length;
    return {
      ...folder,
      filesCount: folderFiles.length,
      pendingCount,
      failedCount,
    };
  });
}

export function evaluateDynamicAlerts(
  quota: CloudStorageQuota,
  files: BackupFileRecord[],
  executions: BackupExecutionRecord[],
  nowIso: string
): SmartAlert[] {
  const alerts: SmartAlert[] = [];
  const { usedPercent, availableBytes } = computeStorageSummary(quota.totalBytes, quota.usedBytes);

  // Storage threshold alerts: 95%, 90%, 80% (somente quando a conta real está conectada e com cota > 0)
  if (quota.isConnected && quota.totalBytes > 0) {
    if (usedPercent >= 95) {
      alerts.push({
        id: 'dyn-storage-95',
        category: 'armazenamento_limite',
        severity: 'critico',
        title: `Armazenamento crítico acima de 95% (${formatPercent(usedPercent)})`,
        description: `Restam apenas ${formatBytes(availableBytes)} livres na cota atual (${formatBytes(quota.totalBytes)}). Novos backups podem ser bloqueados.`,
        timestamp: nowIso,
        read: false,
        actionSection: 'configuracoes',
        actionLabel: 'Revisar cota e retenção',
        thresholdPercent: 95,
      });
    } else if (usedPercent >= 90) {
      alerts.push({
        id: 'dyn-storage-90',
        category: 'armazenamento_limite',
        severity: 'critico',
        title: `Armazenamento acima de 90% (${formatPercent(usedPercent)})`,
        description: `Espaço disponível reduzido para ${formatBytes(availableBytes)}. Recomenda-se revisão da política de retenção ou ampliação da conta em nuvem.`,
        timestamp: nowIso,
        read: false,
        actionSection: 'configuracoes',
        actionLabel: 'Ajustar retenção',
        thresholdPercent: 90,
      });
    } else if (usedPercent >= 80) {
      alerts.push({
        id: 'dyn-storage-80',
        category: 'armazenamento_limite',
        severity: 'aviso',
        title: `Armazenamento acima de 80% (${formatPercent(usedPercent)})`,
        description: `A ocupação atingiu ${formatPercent(usedPercent)} da capacidade dinâmica detectada (${formatBytes(quota.totalBytes)}). Espaço livre: ${formatBytes(availableBytes)}.`,
        timestamp: nowIso,
        read: false,
        actionSection: 'visao-geral',
        actionLabel: 'Ver distribuição',
        thresholdPercent: 80,
      });
    }
  }

  // Disconnected Google account alert
  if (!quota.isConnected) {
    alerts.push({
      id: 'dyn-google-disconnected',
      category: 'conta_desconectada',
      severity: 'aviso',
      title: 'Aguardando vinculação com o Google Drive',
      description:
        'Vincule a conta institucional na Área Administrativa para consultar a cota real e iniciar os backups em nuvem.',
      timestamp: nowIso,
      read: false,
      actionSection: 'configuracoes',
      actionLabel: 'Vincular Google Drive',
    });
  }

  // Unsaved & failed files
  const unsavedCount = files.filter(
    (f) => f.status === 'novo' || f.status === 'modificado' || f.status === 'pendente' || f.status === 'falha'
  ).length;
  if (unsavedCount > 0) {
    const severity: AlertSeverity = files.some((f) => f.status === 'falha') ? 'aviso' : 'info';
    alerts.push({
      id: 'dyn-unsaved-files',
      category: 'arquivos_nao_salvos',
      severity,
      title: `${unsavedCount} arquivo(s) aguardando sincronização na nuvem`,
      description: 'Existem arquivos novos, modificados, pendentes ou com falha que ainda precisam ser enviados.',
      timestamp: nowIso,
      read: false,
      actionSection: 'arquivos',
      actionLabel: 'Inspecionar arquivos',
    });
  }

  // Integrity divergence
  const integrityIssues = files.filter((f) => f.integrityStatus === 'divergente');
  if (integrityIssues.length > 0) {
    alerts.push({
      id: 'dyn-integrity-failure',
      category: 'falha_integridade',
      severity: 'critico',
      title: `Falha de integridade SHA-256 em ${integrityIssues.length} arquivo(s)`,
      description: `Divergência detectada em ${integrityIssues.map((f) => f.name).join(', ')}. Reenvio completo recomendado.`,
      timestamp: nowIso,
      read: false,
      actionSection: 'arquivos',
      actionLabel: 'Verificar integridade',
    });
  }

  // Inaccessible files
  const inaccessibleFiles = files.filter((f) => f.integrityStatus === 'inacessivel');
  if (inaccessibleFiles.length > 0) {
    alerts.push({
      id: 'dyn-inaccessible-files',
      category: 'arquivos_inacessiveis',
      severity: 'critico',
      title: `${inaccessibleFiles.length} arquivo(s) inacessível(is) na máquina local`,
      description: `Permissão negada ou bloqueio de leitura em ${inaccessibleFiles[0].name}.`,
      timestamp: nowIso,
      read: false,
      actionSection: 'arquivos',
      actionLabel: 'Ver motivo',
    });
  }

  // Overdue backup (> 26 hours since last successful backup)
  const lastSuccess = executions
    .filter((e) => e.result === 'concluido')
    .sort((a, b) => new Date(b.endedAt).getTime() - new Date(a.endedAt).getTime())[0];
  if (lastSuccess) {
    const diffHours = (new Date(nowIso).getTime() - new Date(lastSuccess.endedAt).getTime()) / (1000 * 60 * 60);
    if (diffHours > 26) {
      alerts.push({
        id: 'dyn-backup-overdue',
        category: 'backup_atrasado',
        severity: 'aviso',
        title: 'Backup automático atrasado',
        description: `O último backup concluído ocorreu há ${Math.floor(diffHours)} horas. Verifique o agendamento ou execute manualmente.`,
        timestamp: nowIso,
        read: false,
        actionSection: 'agendamento',
        actionLabel: 'Revisar agendamento',
      });
    }
  }

  return alerts;
}

export function calculateNextScheduledBackup(
  config: Pick<BackupScheduleConfig, 'enabled' | 'frequency' | 'timeOfDay' | 'daysOfWeek'>,
  fromDate: Date = new Date()
): string {
  if (!config.enabled) return '';

  const [hhStr, mmStr] = (config.timeOfDay || '02:00').split(':');
  const hours = Number.parseInt(hhStr, 10) || 0;
  const minutes = Number.parseInt(mmStr, 10) || 0;

  if (config.frequency === 'cada-6h') {
    const next = new Date(fromDate.getTime() + 6 * 60 * 60 * 1000);
    next.setMinutes(0, 0, 0);
    return next.toISOString();
  }

  const candidate = new Date(fromDate);
  candidate.setHours(hours, minutes, 0, 0);
  if (candidate.getTime() <= fromDate.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }

  const allowedDays =
    config.frequency === 'diario'
      ? [0, 1, 2, 3, 4, 5, 6]
      : config.frequency === 'dias-uteis'
        ? [1, 2, 3, 4, 5]
        : config.daysOfWeek.length > 0
          ? config.daysOfWeek
          : [1];

  for (let i = 0; i < 8; i += 1) {
    if (allowedDays.includes(candidate.getDay())) {
      return candidate.toISOString();
    }
    candidate.setDate(candidate.getDate() + 1);
  }

  return candidate.toISOString();
}
