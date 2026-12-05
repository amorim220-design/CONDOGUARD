import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Bell,
  Building2,
  CalendarClock,
  Cloud,
  FileBarChart2,
  FolderTree,
  History,
  Info,
  LayoutDashboard,
  Menu,
  Moon,
  Play,
  RotateCcw,
  Settings,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react';
import type {
  ActivityFeedEntry,
  BackupExecutionRecord,
  BackupFileRecord,
  BackupScheduleConfig,
  CloudStorageQuota,
  CustomDateRange,
  DailyMetricPoint,
  NavigationSection,
  PeriodFilterKey,
  RealtimeBackupSession,
  RemoteFolderStatus,
} from './types/backup';
import {
  computeDashboardMetrics,
  evaluateDynamicAlerts,
  syncRemoteFoldersWithFiles,
} from './utils/backupCalculations';
import { OverviewDashboard } from './components/OverviewDashboard';
import { FilesAndFoldersView, type FilesStatusFilter } from './components/FilesAndFoldersView';
import { RecentActivityView } from './components/RecentActivityView';
import { BackupHistoryView } from './components/BackupHistoryView';
import { ScheduleView } from './components/ScheduleView';
import { RestoreView } from './components/RestoreView';
import { ReportsView } from './components/ReportsView';
import { SettingsView } from './components/SettingsView';
import { AlertsDrawer } from './components/AlertsDrawer';
import { PortariaPreservedView } from './components/PortariaPreservedView';
import { InitialSetupWizard } from './components/InitialSetupWizard';
import { AdminGoogleLinkWizard } from './components/AdminGoogleLinkWizard';
import {
  cancelRealBackup,
  clearInMemoryAdminToken,
  createLocalSnapshot,
  executeRealRestore,
  fetchAdminStatus,
  fetchDashboardState,
  fetchDriveIntegrationStatus,
  fetchLocalSnapshots,
  pauseRealBackup,
  persistScheduleToLocalSqlite,
  resumeRealBackup,
  saveLocalAdminConfig,
  startRealBackup,
  switchToPorteiroRole,
  syncSingleTrackedFile,
  triggerWorkspaceScan,
  verifySingleTrackedFile,
  type AdminSessionStatus,
  type DashboardPayload,
  type DriveIntegrationStatusResponse,
  type FictitiousIncrementalTestResult,
  type LocalAdminConfig,
  type LocalEngineStatus,
  type RecoveryValidationReport,
  type RestoreExecutionResult,
  type SnapshotRecord,
} from './services/localAgentClient';

const NAV_ITEMS: Array<{
  id: NavigationSection;
  label: string;
  subtitle: string;
  icon: typeof LayoutDashboard;
}> = [
  { id: 'visao-geral', label: 'Visão geral', subtitle: 'Painel e indicadores', icon: LayoutDashboard },
  { id: 'arquivos', label: 'Arquivos e pastas', subtitle: 'Inventário e versões', icon: FolderTree },
  { id: 'atividade', label: 'Atividade recente', subtitle: 'Monitor em tempo real', icon: Activity },
  { id: 'historico', label: 'Histórico de backups', subtitle: 'Execuções registradas', icon: History },
  { id: 'agendamento', label: 'Agendamento', subtitle: 'Políticas automáticas', icon: CalendarClock },
  { id: 'restauracao', label: 'Restauração', subtitle: 'Recuperação segura', icon: RotateCcw },
  { id: 'relatorios', label: 'Relatórios', subtitle: 'PDF e Excel (Síndico)', icon: FileBarChart2 },
  { id: 'configuracoes', label: 'Configurações', subtitle: 'Nuvem, alertas e tema', icon: Settings },
];

const INITIAL_DISCONNECTED_QUOTA: CloudStorageQuota = {
  totalBytes: 0,
  usedBytes: 0,
  providerName: 'Google Drive',
  accountEmail: null,
  isConnected: false,
  lastQueriedAt: '',
  sourceLabel: 'Aguardando vinculação',
};

const INITIAL_SCHEDULE: BackupScheduleConfig = {
  enabled: true,
  frequency: 'diario',
  timeOfDay: '02:00',
  daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
  sourceFolders: [],
  incrementalOnly: true,
  verifyIntegrityAfterUpload: true,
  preserveDeletedInCloud: true,
  bandwidthLimitMbps: 0,
  retryOnDisconnect: true,
  maxRetries: 3,
  nextScheduledAt: new Date().toISOString(),
};

const INITIAL_SESSION: RealtimeBackupSession = {
  runId: 'AGUARDANDO',
  status: 'idle',
  origin: 'manual',
  responsibleUser: null,
  overallProgress: 0,
  currentFileProgress: 0,
  currentFileName: null,
  totalFilesToProcess: 0,
  processedFiles: 0,
  remainingFiles: 0,
  skippedIdenticalFiles: 0,
  transferredBytes: 0,
  totalBytesToTransfer: 0,
  transferSpeedMBps: 0,
  elapsedSeconds: 0,
  etaSeconds: 0,
  failures: [],
  connectionState: typeof navigator !== 'undefined' && !navigator.onLine ? 'desconectado' : 'online',
  startedAt: null,
  queueFileIds: [],
  currentQueueIndex: 0,
  newAndModifiedCompleted: 0,
};

function buildInitialCustomRange(): CustomDateRange {
  const end = new Date();
  const start = new Date(end);
  start.setDate(end.getDate() - 29);
  return {
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
  };
}

export default function App() {
  const [activeSection, setActiveSection] = useState<NavigationSection>('visao-geral');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [alertsDrawerOpen, setAlertsDrawerOpen] = useState(false);

  // Tema Claro / Escuro sincronizado com <html class="dark">
  const [isDark, setIsDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return window.localStorage.getItem('condoguard-backup-theme') === 'dark';
  });

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
      window.localStorage.setItem('condoguard-backup-theme', 'dark');
    } else {
      root.classList.remove('dark');
      window.localStorage.setItem('condoguard-backup-theme', 'light');
    }
  }, [isDark]);

  // Estado real persistido no SQLite local + Google Drive API v3
  const [quota, setQuota] = useState<CloudStorageQuota>(INITIAL_DISCONNECTED_QUOTA);
  const [files, setFiles] = useState<BackupFileRecord[]>([]);
  const [executions, setExecutions] = useState<BackupExecutionRecord[]>([]);
  const [remoteFolders, setRemoteFolders] = useState<RemoteFolderStatus[]>([]);
  const [schedule, setSchedule] = useState<BackupScheduleConfig>(INITIAL_SCHEDULE);
  const [activities, setActivities] = useState<ActivityFeedEntry[]>([]);
  const [timeSeries, setTimeSeries] = useState<DailyMetricPoint[]>([]);
  const [readAlertIds, setReadAlertIds] = useState<Set<string>>(() => new Set());

  const [periodFilter, setPeriodFilter] = useState<PeriodFilterKey>('30d');
  const [customRange, setCustomRange] = useState<CustomDateRange>(() => buildInitialCustomRange());
  const [filesStatusFilter, setFilesStatusFilter] = useState<FilesStatusFilter>('todos');
  const [session, setSession] = useState<RealtimeBackupSession>(INITIAL_SESSION);
  const [feedbackBanner, setFeedbackBanner] = useState<string | null>(null);
  const [localStatus, setLocalStatus] = useState<LocalEngineStatus | null>(null);
  const [localConfig, setLocalConfig] = useState<LocalAdminConfig | null>(null);
  const [localSnapshots, setLocalSnapshots] = useState<SnapshotRecord[]>([]);
  const [isCreatingSnapshot, setIsCreatingSnapshot] = useState(false);
  const [initialSetupOpen, setInitialSetupOpen] = useState(false);
  const [googleLinkWizardOpen, setGoogleLinkWizardOpen] = useState(false);
  const [adminStatus, setAdminStatus] = useState<AdminSessionStatus | null>(null);
  const [driveStatus, setDriveStatus] = useState<DriveIntegrationStatusResponse | null>(null);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  const applyDashboardPayload = useCallback(
    (payload: DashboardPayload) => {
      setQuota(payload.quota);
      setFiles(payload.files);
      setExecutions(payload.executions);
      setRemoteFolders(payload.remoteFolders);
      setActivities(payload.activities);
      setTimeSeries(payload.timeSeries);
      setSchedule(payload.schedule);
      setSession({
        ...payload.session,
        connectionState: !isOnline ? 'desconectado' : payload.session.connectionState,
      });
      setLocalStatus(payload.localStatus);
      setLocalConfig(payload.localConfig);
    },
    [isOnline]
  );

  const refreshLocalEngine = useCallback(async () => {
    try {
      const [dashboardData, snapshotsData, adminData, driveData] = await Promise.all([
        fetchDashboardState(),
        fetchLocalSnapshots(),
        fetchAdminStatus(),
        fetchDriveIntegrationStatus(),
      ]);
      applyDashboardPayload(dashboardData);
      setLocalSnapshots(snapshotsData);
      setAdminStatus(adminData);
      setDriveStatus(driveData);
    } catch {
      // Mantém operação local resiliente caso o servidor esteja reiniciando
    }
  }, [applyDashboardPayload]);

  useEffect(() => {
    void refreshLocalEngine();
  }, [refreshLocalEngine]);

  // Polling real enquanto houver sessão de backup ativa no servidor
  useEffect(() => {
    if (
      session.status !== 'running' &&
      session.status !== 'paused' &&
      session.status !== 'cancelling'
    ) {
      return;
    }
    const timer = window.setInterval(() => {
      void fetchDashboardState()
        .then((payload) => {
          applyDashboardPayload(payload);
        })
        .catch(() => {
          // aguarda próximo ciclo
        });
    }, 700);
    return () => window.clearInterval(timer);
  }, [session.status, applyDashboardPayload]);

  const showFeedback = useCallback((message: string) => {
    setFeedbackBanner(message);
  }, []);

  useEffect(() => {
    if (!feedbackBanner) return;
    const t = window.setTimeout(() => setFeedbackBanner(null), 5000);
    return () => window.clearTimeout(t);
  }, [feedbackBanner]);

  // Métricas reais (todos os indicadores) e pastas sincronizadas com o inventário
  const metrics = useMemo(
    () => computeDashboardMetrics(files, quota, executions, schedule),
    [files, quota, executions, schedule]
  );

  const syncedRemoteFolders = useMemo(
    () => syncRemoteFoldersWithFiles(remoteFolders, files),
    [remoteFolders, files]
  );

  // Alertas dinâmicos reais baseados exclusivamente no estado atual
  const alerts = useMemo(() => {
    const dynamic = evaluateDynamicAlerts(quota, files, executions, new Date().toISOString());
    return dynamic
      .map((item) => ({
        ...item,
        read: readAlertIds.has(item.id),
      }))
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  }, [quota, files, executions, readAlertIds]);

  const unreadAlertsCount = useMemo(() => alerts.filter((a) => !a.read).length, [alerts]);

  const handleStartBackup = useCallback(async () => {
    if (!driveStatus?.summary.linked) {
      showFeedback('Vincule a conta Google Drive institucional na área administrativa antes de iniciar o backup.');
      setGoogleLinkWizardOpen(true);
      return;
    }
    if (!driveStatus.summary.realBackupAuthorized) {
      showFeedback(
        'Conta vinculada, mas backups reais ainda aguardam confirmação administrativa. Autorize no assistente do Google Drive.'
      );
      setGoogleLinkWizardOpen(true);
      return;
    }
    try {
      const nextSession = await startRealBackup({
        origin: 'manual',
        responsibleUser: adminStatus?.activeOperatorName ?? 'Gerente Predial',
      });
      setSession(nextSession);
      showFeedback(`Backup incremental iniciado (${nextSession.runId}).`);
      await refreshLocalEngine();
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'Não foi possível iniciar o backup incremental.');
    }
  }, [driveStatus, adminStatus?.activeOperatorName, refreshLocalEngine, showFeedback]);

  const handlePauseBackup = useCallback(async () => {
    try {
      const updated = await pauseRealBackup();
      setSession(updated);
      await refreshLocalEngine();
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'Falha ao pausar backup.');
    }
  }, [refreshLocalEngine, showFeedback]);

  const handleResumeBackup = useCallback(async () => {
    try {
      const updated = await resumeRealBackup();
      setSession(updated);
      await refreshLocalEngine();
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'Falha ao retomar backup.');
    }
  }, [refreshLocalEngine, showFeedback]);

  const handleCancelBackup = useCallback(async () => {
    try {
      const updated = await cancelRealBackup();
      setSession(updated);
      showFeedback('Solicitação de cancelamento seguro enviada ao motor de backup.');
      await refreshLocalEngine();
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'Falha ao cancelar backup.');
    }
  }, [refreshLocalEngine, showFeedback]);

  const handleSyncSingleFile = useCallback(
    async (fileId: string) => {
      if (!driveStatus?.summary.linked || !driveStatus.summary.realBackupAuthorized) {
        showFeedback('Vincule e autorize a conta Google Drive na área administrativa para sincronizar arquivos.');
        setGoogleLinkWizardOpen(true);
        return;
      }
      try {
        const res = await syncSingleTrackedFile(fileId, adminStatus?.activeOperatorName);
        applyDashboardPayload(res.dashboard);
        showFeedback(`Arquivo "${res.file.name}" sincronizado no Google Drive e verificado via SHA-256.`);
      } catch (err) {
        showFeedback(err instanceof Error ? err.message : 'Falha ao sincronizar arquivo.');
      }
    },
    [driveStatus, adminStatus?.activeOperatorName, applyDashboardPayload, showFeedback]
  );

  const handleVerifySingleFile = useCallback(
    async (fileId: string) => {
      try {
        const res = await verifySingleTrackedFile(fileId);
        applyDashboardPayload(res.dashboard);
        showFeedback(`Integridade SHA-256 verificada para "${res.file.name}": ${res.file.integrityStatus}.`);
      } catch (err) {
        showFeedback(err instanceof Error ? err.message : 'Falha na verificação de integridade.');
      }
    },
    [applyDashboardPayload, showFeedback]
  );

  const handleQuickRestoreFile = useCallback(
    async (fileId: string) => {
      try {
        const res = await executeRealRestore({
          fileIds: [fileId],
          destinationMode: 'alternativa',
          customDestinationPath: 'restauracao_rapida',
          conflictPolicy: 'manter-ambos',
          actor: adminStatus?.activeOperatorName,
        });
        applyDashboardPayload(res.dashboard);
        const restoredItem = res.result.items[0];
        if (restoredItem?.status === 'restaurado') {
          showFeedback(
            `Arquivo "${restoredItem.fileName}" restaurado com SHA-256 verificado em ${restoredItem.targetPath}.`
          );
        } else {
          showFeedback(restoredItem?.message ?? 'Restauração processada.');
        }
      } catch (err) {
        showFeedback(err instanceof Error ? err.message : 'Falha ao restaurar arquivo.');
      }
    },
    [adminStatus?.activeOperatorName, applyDashboardPayload, showFeedback]
  );

  const handleCompleteRestore = useCallback(
    (result: RestoreExecutionResult) => {
      showFeedback(
        `Restauração ${result.requestId} concluída: ${result.restoredCount} arquivo(s) restaurado(s) em ${result.destinationBase}.`
      );
      void refreshLocalEngine();
    },
    [refreshLocalEngine, showFeedback]
  );

  const handleCreateLocalSnapshot = useCallback(async () => {
    setIsCreatingSnapshot(true);
    try {
      const { snapshot } = await createLocalSnapshot(
        'Snapshot consistente SQLite (VACUUM INTO) gerado manualmente'
      );
      await triggerWorkspaceScan();
      await refreshLocalEngine();
      showFeedback(
        `Snapshot consistente ${snapshot.id} criado, validado (SHA-256 + integrity_check OK) e catalogado no inventário.`
      );
    } catch {
      showFeedback('Falha ao gerar snapshot consistente no agente SQLite local.');
    } finally {
      setIsCreatingSnapshot(false);
    }
  }, [refreshLocalEngine, showFeedback]);

  const handleRecoveryValidated = useCallback(
    (report: RecoveryValidationReport) => {
      void refreshLocalEngine();
      showFeedback(
        `Validação do pacote ${report.snapshotId}: ${report.readyForProductionSwitch ? 'SHA-256 e SQLite OK.' : 'Verifique os alertas no relatório.'}`
      );
    },
    [refreshLocalEngine, showFeedback]
  );

  const handleSaveInitialSetup = useCallback(
    async (payload: {
      condominiumName: string;
      workstationName: string;
      watchedWindowsFolders: string[];
      targetRootFolder: string;
      plannedAccountLabel: string;
      markSetupCompleted: boolean;
    }) => {
      const updated = await saveLocalAdminConfig(payload);
      setLocalConfig(updated);
      await triggerWorkspaceScan();
      await refreshLocalEngine();
      showFeedback('Configuração inicial gravada no banco SQLite local e diretórios varridos.');
    },
    [refreshLocalEngine, showFeedback]
  );

  const handleSaveSchedule = useCallback(
    async (updated: BackupScheduleConfig): Promise<boolean> => {
      try {
        const res = await persistScheduleToLocalSqlite({
          enabled: updated.enabled,
          frequency: updated.frequency,
          timeOfDay: updated.timeOfDay,
          daysOfWeek: updated.daysOfWeek,
          sourceFolders: updated.sourceFolders,
          incrementalOnly: updated.incrementalOnly,
          verifyIntegrityAfterUpload: updated.verifyIntegrityAfterUpload,
          preserveDeletedInCloud: updated.preserveDeletedInCloud,
          bandwidthLimitMbps: updated.bandwidthLimitMbps,
          retryOnDisconnect: updated.retryOnDisconnect,
          maxRetries: updated.maxRetries,
        });
        applyDashboardPayload(res.dashboard);
        showFeedback('Política de agendamento gravada no SQLite local e ativa em segundo plano.');
        return true;
      } catch (err) {
        showFeedback(
          err instanceof Error
            ? err.message
            : 'Alteração restrita ao Gerente / Administrador.'
        );
        return false;
      }
    },
    [applyDashboardPayload, showFeedback]
  );

  const handleSwitchWorkstationOperator = useCallback(
    async (targetRole: 'porteiro-diurno' | 'porteiro-noturno' | 'administrador') => {
      if (targetRole === 'administrador') {
        setGoogleLinkWizardOpen(true);
        return;
      }
      const porteiroName =
        targetRole === 'porteiro-noturno'
          ? 'Marcos Souza (Porteiro — Turno Noturno)'
          : 'João Silva (Porteiro — Turno Diurno)';
      clearInMemoryAdminToken();
      try {
        const updatedStatus = await switchToPorteiroRole(porteiroName);
        setAdminStatus(updatedStatus);
      } catch {
        // fallback gracioso
      }
      showFeedback(
        `Operador ativo: ${porteiroName}. A conta Google institucional vinculada permanece preservada, sem acesso às configurações administrativas.`
      );
    },
    [showFeedback]
  );

  const handleTestDriveReported = useCallback(
    (result: FictitiousIncrementalTestResult) => {
      void refreshLocalEngine();
      showFeedback(
        `Teste incremental concluído em ${result.accountEmail}: ${result.uploadedCount} enviado(s), ${result.skippedIdenticalCount} idêntico(s) preservado(s).`
      );
    },
    [refreshLocalEngine, showFeedback]
  );

  const currentNavMeta =
    activeSection === 'portaria'
      ? { label: 'Módulos da portaria', subtitle: 'Visão operacional preservada' }
      : NAV_ITEMS.find((i) => i.id === activeSection) ?? NAV_ITEMS[0];

  const isBackupRunning =
    session.status === 'running' || session.status === 'paused' || session.status === 'cancelling';
  const allFolders = useMemo(
    () =>
      Array.from(
        new Set([
          ...files.map((f) => f.sourceFolder),
          ...(localConfig?.watchedWindowsFolders ?? []),
        ])
      ).sort(),
    [files, localConfig?.watchedWindowsFolders]
  );

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 transition-colors duration-200">
      {/* Sidebar Desktop (260px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
        <div className="px-5 h-16 flex items-center gap-2.5 border-b border-slate-200 dark:border-slate-800">
          <div className="w-8 h-8 rounded-lg bg-blue-600 flex items-center justify-center text-white shrink-0">
            <Cloud className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="text-sm font-bold tracking-tight text-slate-900 dark:text-slate-100 truncate">
              CondoGuard
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              Central de Backup
            </div>
          </div>
        </div>

        <nav aria-label="Navegação da Central de Backup" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-xs font-medium transition-colors ${
                  active
                    ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-blue-600 dark:text-blue-400' : 'text-slate-400 dark:text-slate-500'
                  }`}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}

          <div className="pt-4 mt-4 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setActiveSection('portaria')}
              aria-current={activeSection === 'portaria' ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-xs font-medium transition-colors ${
                activeSection === 'portaria'
                  ? 'bg-slate-900 text-white dark:bg-slate-800 dark:text-slate-100'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
              }`}
            >
              <Building2 className="w-4 h-4 shrink-0 text-slate-400" aria-hidden="true" />
              <span className="truncate">Módulos da portaria</span>
            </button>
          </div>
        </nav>

        {/* Perfil operacional da portaria + estado real da conta vinculada no rodapé da barra lateral */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 text-[11px] space-y-2.5">
          <div>
            <label htmlFor="operator-role-select" className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400 mb-1">
              Operador no posto
            </label>
            <select
              id="operator-role-select"
              value={
                adminStatus?.isAdminAuthenticated
                  ? 'administrador'
                  : adminStatus?.activeOperatorName.includes('Noturno')
                    ? 'porteiro-noturno'
                    : 'porteiro-diurno'
              }
              onChange={(e) =>
                void handleSwitchWorkstationOperator(
                  e.target.value as 'porteiro-diurno' | 'porteiro-noturno' | 'administrador'
                )
              }
              className="w-full px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-medium"
            >
              <option value="porteiro-diurno">João Silva · Porteiro (Diurno)</option>
              <option value="porteiro-noturno">Marcos Souza · Porteiro (Noturno)</option>
              <option value="administrador">Gerente / Admin (Configurar)</option>
            </select>
          </div>

          <div className="pt-1 border-t border-slate-100 dark:border-slate-800 space-y-1">
            <div
              className={`flex items-center gap-1.5 font-semibold ${
                driveStatus?.summary.linked
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              <Info className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>
                {driveStatus?.summary.realBackupAuthorized
                  ? 'Google Drive Ativo'
                  : driveStatus?.summary.linked
                    ? 'Vinculado (Em validação)'
                    : 'Aguardando vinculação'}
              </span>
            </div>
            <p className="text-slate-500 dark:text-slate-400 leading-relaxed truncate" title={driveStatus?.summary.accountEmail ?? undefined}>
              {driveStatus?.summary.linked
                ? `Conta fixa: ${driveStatus.summary.accountEmail}`
                : 'Nenhuma conta Google vinculada.'}
            </p>
          </div>
        </div>
      </aside>

      {/* Drawer Mobile */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden flex bg-slate-950/50"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            className="w-72 bg-white dark:bg-slate-900 h-full flex flex-col border-r border-slate-200 dark:border-slate-800"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 h-14 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="text-sm font-bold text-slate-900 dark:text-slate-100">CondoGuard · Backup</span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Fechar menu de navegação"
                className="p-1.5 rounded-lg text-slate-500"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-xs font-medium ${
                      active
                        ? 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => {
                  setActiveSection('portaria');
                  setMobileMenuOpen(false);
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left text-xs font-medium text-slate-600 dark:text-slate-400 border-t border-slate-100 dark:border-slate-800 mt-3 pt-3"
              >
                <Building2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>Módulos da portaria</span>
              </button>
            </nav>
          </div>
        </div>
      )}

      {/* Área Principal */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar limpa */}
        <header className="sticky top-0 z-30 h-16 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 sm:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Abrir menu de navegação"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400 whitespace-nowrap hidden sm:inline">
                Central de Backup
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="text-sm sm:text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentNavMeta.label}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsDark((d) => !d)}
              aria-label={isDark ? 'Ativar tema claro' : 'Ativar tema escuro'}
              title={isDark ? 'Alternar para tema claro' : 'Alternar para tema escuro'}
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>

            <button
              type="button"
              onClick={() => setAlertsDrawerOpen(true)}
              aria-label={`Abrir alertas inteligentes (${unreadAlertsCount} não lidos)`}
              className="relative inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Bell className="w-4 h-4" aria-hidden="true" />
              <span className="hidden sm:inline">Alertas</span>
              {unreadAlertsCount > 0 && (
                <span className="font-mono font-bold text-red-600 dark:text-red-400 tabular-nums">
                  ({unreadAlertsCount})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                if (isBackupRunning) {
                  setActiveSection('atividade');
                } else {
                  void handleStartBackup();
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{isBackupRunning ? 'Ver em andamento' : 'Iniciar backup'}</span>
            </button>
          </div>
        </header>

        {/* Faixa informativa real do estado de conexão Google Drive */}
        <div
          className={`border-b px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 text-xs ${
            driveStatus?.summary.linked
              ? 'bg-emerald-50/75 dark:bg-emerald-950/25 border-emerald-200/70 dark:border-emerald-900/40'
              : 'bg-amber-50/80 dark:bg-amber-950/25 border-amber-200/70 dark:border-amber-900/40'
          }`}
        >
          <div
            className={`flex items-center gap-2 ${
              driveStatus?.summary.linked
                ? 'text-emerald-900 dark:text-emerald-300'
                : 'text-amber-900 dark:text-amber-300'
            }`}
          >
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>
              {driveStatus?.summary.realBackupAuthorized ? (
                <>
                  <strong>Google Drive conectado ({driveStatus.summary.accountEmail}):</strong> backups reais autorizados · Pasta: {driveStatus.summary.targetRootFolder} · Operador: {adminStatus?.activeOperatorName ?? 'Porteiro'}.
                </>
              ) : driveStatus?.summary.linked ? (
                <>
                  <strong>Conta vinculada ({driveStatus.summary.accountEmail}):</strong> cota real consultada · Backups reais aguardando validação e confirmação administrativa.
                </>
              ) : (
                <>
                  <strong>Aguardando vinculação:</strong> operação local SQLite (WAL) ativa em {localStatus?.windowsAgentHost ?? '127.0.0.1'}. Vincule a conta Google Drive institucional pela área administrativa.
                </>
              )}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setGoogleLinkWizardOpen(true)}
              className="font-semibold underline underline-offset-2 hover:opacity-80 whitespace-nowrap"
            >
              {driveStatus?.summary.linked ? 'Gerenciar Google Drive' : 'Vincular Google Drive'}
            </button>
            <button
              type="button"
              onClick={() => setInitialSetupOpen(true)}
              className="font-medium underline underline-offset-2 hover:opacity-80 whitespace-nowrap"
            >
              Assistente inicial
            </button>
            <button
              type="button"
              onClick={() => setActiveSection('configuracoes')}
              className="font-medium underline underline-offset-2 hover:opacity-80 whitespace-nowrap"
            >
              Área administrativa
            </button>
          </div>
        </div>

        {/* Toast de confirmação funcional */}
        {feedbackBanner && (
          <div
            role="status"
            className="mx-4 sm:mx-6 mt-4 px-4 py-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/60 text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between gap-3"
          >
            <span>{feedbackBanner}</span>
            <button
              type="button"
              onClick={() => setFeedbackBanner(null)}
              aria-label="Dispensar notificação"
              className="text-emerald-700 dark:text-emerald-400 hover:opacity-75"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Conteúdo da seção selecionada */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1600px] w-full mx-auto">
          {activeSection === 'visao-geral' && (
            <OverviewDashboard
              metrics={metrics}
              quota={quota}
              files={files}
              timeSeries={timeSeries}
              periodFilter={periodFilter}
              customRange={customRange}
              onChangePeriod={setPeriodFilter}
              onChangeCustomRange={setCustomRange}
              isDark={isDark}
              session={session}
              onStartBackup={() => void handleStartBackup()}
              onPauseBackup={() => void handlePauseBackup()}
              onResumeBackup={() => void handleResumeBackup()}
              onCancelBackup={() => void handleCancelBackup()}
              onNavigateToFilesWithFilter={(filter) => {
                setFilesStatusFilter(filter);
                setActiveSection('arquivos');
              }}
              onNavigateSection={setActiveSection}
              onOpenGoogleLinkWizard={() => setGoogleLinkWizardOpen(true)}
            />
          )}

          {activeSection === 'arquivos' && (
            <FilesAndFoldersView
              files={files}
              remoteFolders={syncedRemoteFolders}
              statusFilter={filesStatusFilter}
              onChangeStatusFilter={setFilesStatusFilter}
              onSyncSingleFile={(id) => void handleSyncSingleFile(id)}
              onVerifySingleFile={(id) => void handleVerifySingleFile(id)}
              onQuickRestoreFile={(id) => void handleQuickRestoreFile(id)}
            />
          )}

          {activeSection === 'atividade' && (
            <RecentActivityView
              session={session}
              activities={activities}
              onStartBackup={() => void handleStartBackup()}
              onPauseBackup={() => void handlePauseBackup()}
              onResumeBackup={() => void handleResumeBackup()}
              onCancelBackup={() => void handleCancelBackup()}
            />
          )}

          {activeSection === 'historico' && <BackupHistoryView executions={executions} />}

          {activeSection === 'agendamento' && (
            <ScheduleView
              schedule={schedule}
              allFolders={allFolders}
              onSaveSchedule={handleSaveSchedule}
              isAdminAuthenticated={Boolean(adminStatus?.isAdminAuthenticated)}
              onRequestAdminUnlock={() => setGoogleLinkWizardOpen(true)}
            />
          )}

          {activeSection === 'restauracao' && (
            <RestoreView
              files={files}
              executions={executions}
              onCompleteRestore={handleCompleteRestore}
              localStatus={localStatus}
              localSnapshots={localSnapshots}
              onCreateSnapshot={handleCreateLocalSnapshot}
              onRecoveryValidated={handleRecoveryValidated}
              driveStatus={driveStatus}
              onOpenGoogleLinkWizard={() => setGoogleLinkWizardOpen(true)}
              onSnapshotsUpdated={refreshLocalEngine}
            />
          )}

          {activeSection === 'relatorios' && (
            <ReportsView
              metrics={metrics}
              quota={quota}
              files={files}
              executions={executions}
              timeSeries={timeSeries}
              periodFilter={periodFilter}
              customRange={customRange}
              defaultCondominiumName={localConfig?.condominiumName}
            />
          )}

          {activeSection === 'configuracoes' && (
            <SettingsView
              quota={quota}
              isDark={isDark}
              onToggleTheme={setIsDark}
              localStatus={localStatus}
              localConfig={localConfig}
              localSnapshots={localSnapshots}
              onCreateSnapshot={handleCreateLocalSnapshot}
              isCreatingSnapshot={isCreatingSnapshot}
              onOpenInitialSetup={() => setInitialSetupOpen(true)}
              onOpenNewPcRecovery={() => setActiveSection('restauracao')}
              adminStatus={adminStatus}
              driveStatus={driveStatus}
              onOpenGoogleLinkWizard={() => setGoogleLinkWizardOpen(true)}
            />
          )}

          {activeSection === 'portaria' && (
            <PortariaPreservedView
              lastSuccessfulBackupAt={metrics.lastSuccessfulBackupAt}
              localStatus={localStatus}
              localConfig={localConfig}
              onReturnToBackup={() => setActiveSection('visao-geral')}
            />
          )}
        </main>
      </div>

      {/* Painel de Alertas Inteligentes */}
      <AlertsDrawer
        open={alertsDrawerOpen}
        alerts={alerts}
        onClose={() => setAlertsDrawerOpen(false)}
        onMarkRead={(id) => setReadAlertIds((prev) => new Set(prev).add(id))}
        onMarkAllRead={() => setReadAlertIds(new Set(alerts.map((a) => a.id)))}
        onNavigate={(section) => setActiveSection(section)}
      />

      {/* Assistente de Configuração Inicial */}
      <InitialSetupWizard
        open={initialSetupOpen}
        onClose={() => setInitialSetupOpen(false)}
        localStatus={localStatus}
        localConfig={localConfig}
        onSaveConfig={handleSaveInitialSetup}
        onCreateSnapshot={handleCreateLocalSnapshot}
        onOpenRecoveryWizard={() => setActiveSection('restauracao')}
        onOpenGoogleLinkWizard={() => {
          setInitialSetupOpen(false);
          setGoogleLinkWizardOpen(true);
        }}
        isAdminAuthenticated={Boolean(adminStatus?.isAdminAuthenticated)}
        onRequestAdminUnlock={() => setGoogleLinkWizardOpen(true)}
      />

      {/* Assistente Administrativo de Configuração OAuth e Vinculação Google Drive */}
      <AdminGoogleLinkWizard
        open={googleLinkWizardOpen}
        onClose={() => setGoogleLinkWizardOpen(false)}
        adminStatus={adminStatus}
        driveStatus={driveStatus}
        localStatus={localStatus}
        onAdminStatusChanged={(next) => setAdminStatus(next)}
        onDriveStateUpdated={refreshLocalEngine}
        onTestResultReported={handleTestDriveReported}
      />
    </div>
  );
}
