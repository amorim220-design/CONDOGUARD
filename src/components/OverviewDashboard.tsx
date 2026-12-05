import { useMemo } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertOctagon,
  Archive,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  Clock,
  Cloud,
  CloudOff,
  Equal,
  FilePenLine,
  FilePlus2,
  HardDrive,
  ShieldCheck,
  TrendingDown,
} from 'lucide-react';
import type {
  BackupFileRecord,
  CloudStorageQuota,
  ConnectionState,
  CustomDateRange,
  DailyMetricPoint,
  DashboardMetrics,
  FileBackupStatus,
  NavigationSection,
  PeriodFilterKey,
  RealtimeBackupSession,
} from '../types/backup';
import {
  computeCategoryDistribution,
  filterTimeSeriesByPeriod,
  formatBytes,
  formatDateBR,
  formatDateTimeBR,
  formatNumberBR,
  formatPercent,
} from '../utils/backupCalculations';
import { FILE_STATUS_META } from './StatusIndicator';
import { RealtimeBackupMonitor } from './RealtimeBackupMonitor';

interface OverviewDashboardProps {
  metrics: DashboardMetrics;
  quota: CloudStorageQuota;
  files: BackupFileRecord[];
  timeSeries: DailyMetricPoint[];
  periodFilter: PeriodFilterKey;
  customRange: CustomDateRange;
  onChangePeriod: (period: PeriodFilterKey) => void;
  onChangeCustomRange: (range: CustomDateRange) => void;
  isDark: boolean;
  session: RealtimeBackupSession;
  onStartBackup: () => void;
  onPauseBackup: () => void;
  onResumeBackup: () => void;
  onCancelBackup: () => void;
  onToggleConnection?: (state: ConnectionState) => void;
  onNavigateToFilesWithFilter: (statusFilter: FileBackupStatus | 'todos' | 'excluidos' | 'nao-enviados') => void;
  onNavigateSection: (section: NavigationSection) => void;
  onOpenGoogleLinkWizard?: () => void;
}

const CATEGORY_COLORS = ['#2563eb', '#0d9488', '#6366f1', '#ea580c', '#16a34a', '#64748b'];

export function OverviewDashboard({
  metrics,
  quota,
  files,
  timeSeries,
  periodFilter,
  customRange,
  onChangePeriod,
  onChangeCustomRange,
  isDark,
  session,
  onStartBackup,
  onPauseBackup,
  onResumeBackup,
  onCancelBackup,
  onToggleConnection,
  onNavigateToFilesWithFilter,
  onNavigateSection,
  onOpenGoogleLinkWizard,
}: OverviewDashboardProps) {
  const todayYmd = new Date().toISOString().slice(0, 10);
  const filteredSeries = useMemo(
    () => filterTimeSeriesByPeriod(timeSeries, periodFilter, customRange),
    [timeSeries, periodFilter, customRange]
  );

  // Para períodos longos (90d/365d), agrega em pontos legíveis sem perder fidelidade
  const chartSeries = useMemo(() => {
    if (filteredSeries.length <= 35) {
      return filteredSeries.map((pt) => ({
        ...pt,
        label: formatDateBR(pt.date).slice(0, 5),
      }));
    }
    const bucketSize = filteredSeries.length > 180 ? 15 : 5;
    const aggregated: Array<DailyMetricPoint & { label: string }> = [];
    for (let i = 0; i < filteredSeries.length; i += bucketSize) {
      const slice = filteredSeries.slice(i, i + bucketSize);
      const last = slice[slice.length - 1];
      aggregated.push({
        date: last.date,
        label: formatDateBR(last.date).slice(0, 5),
        usedGB: last.usedGB,
        newFiles: slice.reduce((a, b) => a + b.newFiles, 0),
        modifiedFiles: slice.reduce((a, b) => a + b.modifiedFiles, 0),
        completedBackups: slice.reduce((a, b) => a + b.completedBackups, 0),
        incompleteBackups: slice.reduce((a, b) => a + b.incompleteBackups, 0),
        failedBackups: slice.reduce((a, b) => a + b.failedBackups, 0),
        transferredGB: Number(slice.reduce((a, b) => a + b.transferredGB, 0).toFixed(2)),
        fullDatasetGB: Number(slice.reduce((a, b) => a + b.fullDatasetGB, 0).toFixed(1)),
      });
    }
    return aggregated;
  }, [filteredSeries]);

  const categoryData = useMemo(
    () => computeCategoryDistribution(files, metrics.usedBytes),
    [files, metrics.usedBytes]
  );

  const storagePieData = useMemo(() => {
    if (!quota.isConnected || metrics.totalCapacityBytes <= 0) {
      return [
        {
          name: 'Aguardando vinculação',
          value: 1,
          color: isDark ? '#1e293b' : '#e2e8f0',
        },
      ];
    }
    const totalGB = Number((metrics.totalCapacityBytes / 1024 ** 3).toFixed(2));
    const usedGB = Number((metrics.usedBytes / 1024 ** 3).toFixed(2));
    const availableGB = Number(Math.max(0, totalGB - usedGB).toFixed(2));
    return [
      {
        name: 'Espaço utilizado',
        value: usedGB,
        color: metrics.usedPercent >= 90 ? '#dc2626' : metrics.usedPercent >= 80 ? '#ea580c' : '#2563eb',
      },
      {
        name: 'Espaço disponível',
        value: availableGB,
        color: isDark ? '#1e293b' : '#e2e8f0',
      },
    ];
  }, [quota.isConnected, metrics.totalCapacityBytes, metrics.usedBytes, metrics.usedPercent, isDark]);

  const periodStats = useMemo(() => {
    const transferredGB = filteredSeries.reduce((acc, item) => acc + item.transferredGB, 0);
    const fullDatasetGB = filteredSeries.reduce((acc, item) => acc + item.fullDatasetGB, 0);
    const savedGB = Math.max(0, fullDatasetGB - transferredGB);
    const savedPercent = fullDatasetGB > 0 ? (savedGB / fullDatasetGB) * 100 : 0;
    const completed = filteredSeries.reduce((acc, item) => acc + item.completedBackups, 0);
    const incomplete = filteredSeries.reduce((acc, item) => acc + item.incompleteBackups, 0);
    const failed = filteredSeries.reduce((acc, item) => acc + item.failedBackups, 0);
    return { transferredGB, fullDatasetGB, savedGB, savedPercent, completed, incomplete, failed };
  }, [filteredSeries]);

  const axisTickColor = isDark ? '#94a3b8' : '#64748b';
  const gridColor = isDark ? '#1e293b' : '#f1f5f9';
  const tooltipStyle = {
    backgroundColor: isDark ? '#0f172a' : '#ffffff',
    borderColor: isDark ? '#334155' : '#e2e8f0',
    borderRadius: '10px',
    fontSize: '12px',
    color: isDark ? '#f1f5f9' : '#0f172a',
    boxShadow: '0 8px 24px rgba(15, 23, 42, 0.14)',
  };

  const inventoryBreakdown: Array<{
    key: FileBackupStatus | 'nao-enviados' | 'excluidos';
    label: string;
    count: number;
    colorClass: string;
    icon: typeof CheckCircle2;
  }> = [
    {
      key: 'salvo',
      label: 'Enviados com sucesso',
      count: metrics.uploadedSuccessCount,
      colorClass: FILE_STATUS_META.salvo.textClass,
      icon: CheckCircle2,
    },
    {
      key: 'identico',
      label: 'Idênticos preservados',
      count: metrics.identicalPreservedCount,
      colorClass: FILE_STATUS_META.identico.textClass,
      icon: Equal,
    },
    {
      key: 'novo',
      label: 'Arquivos novos',
      count: metrics.newFilesCount,
      colorClass: FILE_STATUS_META.novo.textClass,
      icon: FilePlus2,
    },
    {
      key: 'modificado',
      label: 'Arquivos modificados',
      count: metrics.modifiedFilesCount,
      colorClass: FILE_STATUS_META.modificado.textClass,
      icon: FilePenLine,
    },
    {
      key: 'pendente',
      label: 'Arquivos pendentes',
      count: metrics.pendingFilesCount,
      colorClass: FILE_STATUS_META.pendente.textClass,
      icon: Clock,
    },
    {
      key: 'falha',
      label: 'Arquivos com falhas',
      count: metrics.failedFilesCount,
      colorClass: FILE_STATUS_META.falha.textClass,
      icon: AlertOctagon,
    },
    {
      key: 'nao-enviados',
      label: 'Não enviados',
      count: metrics.notUploadedCount,
      colorClass: 'text-amber-700 dark:text-amber-400',
      icon: CloudOff,
    },
    {
      key: 'excluidos',
      label: 'Excluídos localmente (na nuvem)',
      count: metrics.deletedLocallyPreservedCount,
      colorClass: 'text-teal-700 dark:text-teal-400',
      icon: Archive,
    },
  ];

  const isSessionVisible =
    session.status === 'running' ||
    session.status === 'paused' ||
    session.status === 'cancelling' ||
    session.status === 'completed';

  return (
    <div className="space-y-6">
      {/* Monitor em tempo real destacado quando ativo ou recém-concluído */}
      {isSessionVisible && (
        <RealtimeBackupMonitor
          session={session}
          onStart={onStartBackup}
          onPause={onPauseBackup}
          onResume={onResumeBackup}
          onCancel={onCancelBackup}
          onToggleConnection={onToggleConnection}
          compact
        />
      )}

      {/* Bloco Principal: Capacidade Dinâmica da Nuvem & Ciclo de Backup */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* Card Capacidade da Nuvem */}
        <div className="xl:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                <Cloud className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <span>Armazenamento em nuvem</span>
                <span aria-hidden="true">·</span>
                <span>{quota.sourceLabel}</span>
              </div>
              <div className="mt-3 flex items-baseline gap-3">
                {quota.isConnected ? (
                  <>
                    <span className="text-3xl font-bold tracking-tight font-mono tabular-nums text-slate-900 dark:text-slate-100">
                      {formatBytes(metrics.usedBytes)}
                    </span>
                    <span className="text-sm text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                      de {formatBytes(metrics.totalCapacityBytes)} ({formatPercent(metrics.usedPercent)})
                    </span>
                  </>
                ) : (
                  <span className="text-2xl font-bold tracking-tight text-amber-700 dark:text-amber-400">
                    Aguardando vinculação
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => (onOpenGoogleLinkWizard ? onOpenGoogleLinkWizard() : onNavigateSection('configuracoes'))}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              <span>{quota.isConnected ? 'Gerenciar Google Drive' : 'Vincular Google Drive'}</span>
              <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>

          {/* Barra de ocupação com marcas de 80% / 90% / 95% */}
          <div className="mt-5">
            <div className="relative h-3 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-300 ${
                  metrics.usedPercent >= 95
                    ? 'bg-red-600'
                    : metrics.usedPercent >= 90
                      ? 'bg-red-500'
                      : metrics.usedPercent >= 80
                        ? 'bg-orange-500'
                        : 'bg-blue-600'
                }`}
                style={{ width: `${Math.min(100, metrics.usedPercent)}%` }}
              />
              <div
                className="absolute top-0 bottom-0 w-px bg-slate-400/60 dark:bg-slate-500/60"
                style={{ left: '80%' }}
                title="Limite de alerta: 80%"
              />
              <div
                className="absolute top-0 bottom-0 w-px bg-orange-500/70"
                style={{ left: '90%' }}
                title="Limite de alerta: 90%"
              />
            </div>
            <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              <span>Ocupado: {formatPercent(metrics.usedPercent)}</span>
              <span>Disponível: {formatBytes(metrics.availableBytes)}</span>
            </div>
          </div>

          {/* Sub-grade limpa com divisores sutis */}
          <div className="mt-6 pt-5 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Capacidade total</div>
              <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {quota.isConnected ? formatBytes(metrics.totalCapacityBytes) : 'Aguardando vinculação'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Espaço utilizado</div>
              <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {quota.isConnected ? formatBytes(metrics.usedBytes) : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Espaço disponível</div>
              <div className="mt-1 text-base font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {quota.isConnected ? formatBytes(metrics.availableBytes) : '—'}
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">Percentual ocupado</div>
              <div
                className={`mt-1 text-base font-semibold font-mono tabular-nums ${
                  !quota.isConnected
                    ? 'text-slate-500 dark:text-slate-400'
                    : metrics.usedPercent >= 90
                      ? 'text-red-600 dark:text-red-400'
                      : metrics.usedPercent >= 80
                        ? 'text-orange-600 dark:text-orange-400'
                        : 'text-blue-700 dark:text-blue-400'
                }`}
              >
                {quota.isConnected ? formatPercent(metrics.usedPercent) : '—'}
              </div>
            </div>
          </div>
        </div>

        {/* Card Saúde Operacional, Transferência e Cronograma */}
        <div className="xl:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between">
          <div className="grid grid-cols-2 gap-5">
            <div>
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Arquivos protegidos</span>
              </div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatNumberBR(metrics.totalProtectedFiles)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                de {formatNumberBR(files.length)} monitorados (com cópia na nuvem)
              </div>
            </div>

            <div>
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <TrendingDown className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                <span>Economia incremental</span>
              </div>
              <div className="mt-1.5 text-2xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                {formatPercent(metrics.incrementalSavingsPercent)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {formatBytes(metrics.incrementalSavingsBytes)} poupados
              </div>
            </div>

            <div>
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <HardDrive className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <span>Volume transferido</span>
              </div>
              <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {formatBytes(metrics.transferredBytesTotal)}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                nos últimos ciclos registrados
              </div>
            </div>

            <div>
              <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                <Archive className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                <span>Preservados na nuvem</span>
              </div>
              <div className="mt-1.5 text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                {metrics.deletedLocallyPreservedCount}
              </div>
              <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                excluídos localmente
              </div>
            </div>
          </div>

          <div className="mt-5 pt-4 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Último backup bem-sucedido</div>
                <div className="mt-0.5 text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatDateTimeBR(metrics.lastSuccessfulBackupAt)}
                </div>
              </div>
            </div>
            <div className="flex items-start gap-2.5">
              <CalendarClock className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" aria-hidden="true" />
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Próximo backup agendado</div>
                <div className="mt-0.5 text-xs font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {metrics.nextScheduledBackupAt
                    ? formatDateTimeBR(metrics.nextScheduledBackupAt)
                    : 'Agendamento pausado'}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Situação detalhada do inventário de arquivos (clicável para filtrar a tabela) */}
      <section
        aria-label="Indicadores detalhados de arquivos"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Situação dos arquivos monitorados
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Clique em qualquer indicador para abrir a listagem filtrada em Arquivos e pastas.
            </p>
          </div>
          <button
            type="button"
            onClick={() => onNavigateToFilesWithFilter('todos')}
            className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
          >
            Ver inventário completo
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-3">
          {inventoryBreakdown.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onNavigateToFilesWithFilter(item.key)}
                className="group text-left p-3.5 rounded-lg bg-slate-50/80 hover:bg-slate-100/90 dark:bg-slate-800/45 dark:hover:bg-slate-800/85 transition-colors flex flex-col justify-between min-h-[108px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
              >
                <div className="flex items-center justify-between">
                  <Icon className={`w-4 h-4 shrink-0 ${item.colorClass}`} aria-hidden="true" />
                  <ArrowUpRight
                    className="w-3.5 h-3.5 text-slate-400 opacity-0 group-hover:opacity-100 transition-opacity"
                    aria-hidden="true"
                  />
                </div>
                <div className="mt-2">
                  <div className={`text-2xl font-bold font-mono tabular-nums leading-none ${item.colorClass}`}>
                    {formatNumberBR(item.count)}
                  </div>
                  <div className="mt-1.5 text-xs text-slate-600 dark:text-slate-400 leading-snug">
                    {item.label}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Barra de Filtro de Período para os Gráficos */}
      <div className="flex flex-wrap items-center justify-between gap-4 pt-1">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Análise gráfica e evolução do armazenamento
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Passe o cursor sobre qualquer gráfico para inspecionar métricas detalhadas do período selecionado.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="Filtro de período dos gráficos"
            className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80"
          >
            {(
              [
                { id: '7d', label: '7 dias' },
                { id: '30d', label: '30 dias' },
                { id: '90d', label: '90 dias' },
                { id: '365d', label: '365 dias' },
                { id: 'custom', label: 'Personalizado' },
              ] as Array<{ id: PeriodFilterKey; label: string }>
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangePeriod(opt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  periodFilter === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {periodFilter === 'custom' && (
            <div className="flex items-center gap-2 text-xs">
              <label className="sr-only" htmlFor="custom-start-date">
                Data inicial
              </label>
              <input
                id="custom-start-date"
                type="date"
                value={customRange.startDate}
                max={customRange.endDate}
                onChange={(e) => onChangeCustomRange({ ...customRange, startDate: e.target.value })}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-mono text-xs"
              />
              <span className="text-slate-400">até</span>
              <label className="sr-only" htmlFor="custom-end-date">
                Data final
              </label>
              <input
                id="custom-end-date"
                type="date"
                value={customRange.endDate}
                min={customRange.startDate}
                max={todayYmd}
                onChange={(e) => onChangeCustomRange({ ...customRange, endDate: e.target.value })}
                className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 font-mono text-xs"
              />
            </div>
          )}
        </div>
      </div>

      {/* Linha 1 de Gráficos: Donut Armazenamento + Evolução do Armazenamento */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 1. Gráfico circular utilizado vs disponível */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Armazenamento utilizado vs. disponível
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {quota.isConnected
              ? `Distribuição atual sobre ${formatBytes(metrics.totalCapacityBytes)}`
              : 'Aguardando vinculação com o Google Drive'}
          </p>
          <div className="h-60 mt-3 relative">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={storagePieData}
                  cx="50%"
                  cy="50%"
                  innerRadius={64}
                  outerRadius={90}
                  paddingAngle={quota.isConnected ? 2 : 0}
                  dataKey="value"
                  stroke="none"
                >
                  {storagePieData.map((entry) => (
                    <Cell key={entry.name} fill={entry.color} />
                  ))}
                </Pie>
                {quota.isConnected && (
                  <Tooltip
                    contentStyle={tooltipStyle}
                    formatter={(value: unknown) => [`${Number(value).toFixed(2).replace('.', ',')} GB`, 'Volume']}
                  />
                )}
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
              {quota.isConnected ? (
                <>
                  <span className="text-2xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatPercent(metrics.usedPercent)}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">ocupado</span>
                </>
              ) : (
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Aguardando vinculação
                </span>
              )}
            </div>
          </div>
          <div className="mt-2 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-300">
              Utilizado: <strong className="font-mono tabular-nums">{quota.isConnected ? formatBytes(metrics.usedBytes) : '—'}</strong>
            </span>
            <span className="text-slate-600 dark:text-slate-300">
              Livre: <strong className="font-mono tabular-nums">{quota.isConnected ? formatBytes(metrics.availableBytes) : '—'}</strong>
            </span>
          </div>
        </div>

        {/* 2. Gráfico de linha com evolução do armazenamento */}
        <div className="lg:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Evolução do armazenamento na nuvem (GB)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Crescimento histórico acumulado ({filteredSeries.length} dias exibidos)
              </p>
            </div>
            <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {filteredSeries.length > 0
                ? `${formatDateBR(filteredSeries[0].date)} — ${formatDateBR(filteredSeries[filteredSeries.length - 1].date)}`
                : ''}
            </span>
          </div>
          <div className="h-64 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="storageEvolutionGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.28} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="label" tick={{ fill: axisTickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis
                  tick={{ fill: axisTickColor, fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  domain={[0, 'auto']}
                  tickFormatter={(v) => `${Number(v).toFixed(0)} GB`}
                  width={72}
                />
                <Tooltip
                  contentStyle={tooltipStyle}
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload?.date ? `Data: ${formatDateBR(payload[0].payload.date)}` : ''
                  }
                  formatter={(value: unknown) => [`${Number(value).toFixed(1).replace('.', ',')} GB`, 'Armazenamento ocupado']}
                />
                <Area
                  type="monotone"
                  dataKey="usedGB"
                  name="Espaço utilizado"
                  stroke="#2563eb"
                  strokeWidth={2.2}
                  fill="url(#storageEvolutionGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Linha 2 de Gráficos: Novos e Modificados + Distribuição por Categoria */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 3. Arquivos novos e modificados por período */}
        <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Arquivos novos e modificados por período
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Atividade incremental detectada nas pastas da portaria
          </p>
          <div className="h-64 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartSeries} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="label" tick={{ fill: axisTickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: axisTickColor, fontSize: 11 }} axisLine={false} tickLine={false} width={38} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  labelFormatter={(_, payload) =>
                    payload?.[0]?.payload?.date ? `Data: ${formatDateBR(payload[0].payload.date)}` : ''
                  }
                />
                <Legend wrapperStyle={{ fontSize: '12px' }} />
                <Bar dataKey="newFiles" name="Arquivos novos" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="modifiedFiles" name="Arquivos modificados" fill="#ea580c" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* 4. Distribuição por categoria de arquivo */}
        <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Distribuição por categoria de arquivo
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {categoryData.length > 0
              ? `Distribuição real sobre ${formatBytes(files.reduce((acc, f) => acc + f.sizeBytes, 0))} monitorados localmente`
              : 'Sem arquivos monitorados catalogados até o momento'}
          </p>
          {categoryData.length === 0 ? (
            <div className="h-52 mt-3 flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 rounded-lg bg-slate-50 dark:bg-slate-800/40 px-4 text-center">
              Gere um snapshot local ou adicione arquivos nas pastas monitoradas para exibir a distribuição real.
            </div>
          ) : (
            <>
              <div className="h-52 mt-3">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={categoryData}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 8, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke={gridColor} horizontal={false} />
                    <XAxis
                      type="number"
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(v) => `${Number(v).toFixed(1)} GB`}
                    />
                    <YAxis
                      type="category"
                      dataKey="category"
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={124}
                    />
                    <Tooltip
                      contentStyle={tooltipStyle}
                      formatter={(value: unknown, _name, item) => [
                        `${Number(value).toFixed(2).replace('.', ',')} GB (${item?.payload?.count ?? 0} monitorados · ${formatPercent(Number(item?.payload?.percent ?? 0))})`,
                        'Volume proporcional',
                      ]}
                    />
                    <Bar dataKey="sizeGB" radius={[0, 4, 4, 0]} barSize={18}>
                      {categoryData.map((entry, idx) => (
                        <Cell key={entry.category} fill={CATEGORY_COLORS[idx % CATEGORY_COLORS.length]} />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
              <div className="mt-2 pt-3 border-t border-slate-100 dark:border-slate-800/80 grid grid-cols-2 gap-x-4 gap-y-1 text-xs">
                {categoryData.map((cat, idx) => (
                  <div key={cat.category} className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 truncate">
                      <span
                        className="w-2 h-2 rounded-full shrink-0"
                        style={{ backgroundColor: CATEGORY_COLORS[idx % CATEGORY_COLORS.length] }}
                      />
                      <span className="truncate">{cat.category}</span>
                    </span>
                    <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200 shrink-0">
                      {formatPercent(cat.percent)}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Linha 3 de Gráficos: Backups Concluídos/Incompletos/Falhas + Volume Transferido + Economia Incremental */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* 5. Backups concluídos, incompletos e com falhas */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Resultado dos backups
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Concluídos, incompletos e com falhas
              </p>
            </div>
          </div>
          <div className="h-52 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chartSeries} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="label" tick={{ fill: axisTickColor, fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: axisTickColor, fontSize: 11 }} axisLine={false} tickLine={false} allowDecimals={false} />
                <Tooltip contentStyle={tooltipStyle} />
                <Bar dataKey="completedBackups" stackId="a" name="Concluídos" fill="#16a34a" radius={[0, 0, 0, 0]} />
                <Bar dataKey="incompleteBackups" stackId="a" name="Incompletos" fill="#ea580c" />
                <Bar dataKey="failedBackups" stackId="a" name="Com falhas" fill="#dc2626" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs tabular-nums">
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              Concluídos: {periodStats.completed}
            </span>
            <span className="text-orange-700 dark:text-orange-400 font-medium">
              Incompletos: {periodStats.incomplete}
            </span>
            <span className="text-red-700 dark:text-red-400 font-medium">
              Falhas: {periodStats.failed}
            </span>
          </div>
        </div>

        {/* 6. Volume de dados transferidos */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Volume de dados transferidos (GB)
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Total enviado no período: <strong className="font-mono">{periodStats.transferredGB.toFixed(1).replace('.', ',')} GB</strong>
          </p>
          <div className="h-52 mt-4">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartSeries} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
                <defs>
                  <linearGradient id="transferGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#0d9488" stopOpacity={0.32} />
                    <stop offset="95%" stopColor="#0d9488" stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke={gridColor} vertical={false} />
                <XAxis dataKey="label" tick={{ fill: axisTickColor, fontSize: 10 }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fill: axisTickColor, fontSize: 11 }} axisLine={false} tickLine={false} />
                <Tooltip
                  contentStyle={tooltipStyle}
                  formatter={(value: unknown) => [`${Number(value).toFixed(2).replace('.', ',')} GB`, 'Transferido']}
                />
                <Area
                  type="monotone"
                  dataKey="transferredGB"
                  name="Dados transferidos"
                  stroke="#0d9488"
                  strokeWidth={2}
                  fill="url(#transferGrad)"
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>Média diária no período</span>
            <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
              {(periodStats.transferredGB / Math.max(1, filteredSeries.length)).toFixed(2).replace('.', ',')} GB/dia
            </span>
          </div>
        </div>

        {/* 7. Indicador de economia obtida pelo backup incremental */}
        <div className="lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Economia do backup incremental
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Banda economizada ao preservar arquivos idênticos sem reenvio
            </p>

            <div className="mt-5 flex items-baseline gap-2">
              <span className="text-4xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                {formatPercent(periodStats.savedPercent)}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400">de redução de tráfego</span>
            </div>

            <div className="mt-5 space-y-3.5">
              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-slate-600 dark:text-slate-400">Sem incremental (envio integral)</span>
                  <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {formatNumberBR(periodStats.fullDatasetGB)} GB
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-200 dark:bg-slate-700 w-full" />
              </div>

              <div>
                <div className="flex items-center justify-between text-xs mb-1">
                  <span className="text-teal-700 dark:text-teal-400 font-medium">Com incremental (efetivamente enviado)</span>
                  <span className="font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                    {periodStats.transferredGB.toFixed(1).replace('.', ',')} GB
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 w-full overflow-hidden">
                  <div
                    className="h-full rounded-full bg-teal-600 dark:bg-teal-500"
                    style={{
                      width: `${Math.max(3, 100 - periodStats.savedPercent)}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>

          <div className="mt-5 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-xs">
            <span className="text-slate-500 dark:text-slate-400">Volume economizado no período</span>
            <span className="font-mono font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
              {formatNumberBR(periodStats.savedGB)} GB
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
