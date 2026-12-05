import {
  ArrowLeft,
  Database,
  FolderOpen,
  HardDrive,
  ShieldCheck,
} from 'lucide-react';
import type { LocalAdminConfig, LocalEngineStatus } from '../services/localAgentClient';
import { formatBytes, formatDateTimeBR } from '../utils/backupCalculations';

interface PortariaPreservedViewProps {
  lastSuccessfulBackupAt: string | null;
  localStatus: LocalEngineStatus | null;
  localConfig: LocalAdminConfig | null;
  onReturnToBackup: () => void;
}

export function PortariaPreservedView({
  lastSuccessfulBackupAt,
  localStatus,
  localConfig,
  onReturnToBackup,
}: PortariaPreservedViewProps) {
  const totalTables = localStatus?.tableSummary.length ?? 0;
  const totalRows = localStatus?.tableSummary.reduce((acc, tbl) => acc + tbl.rows, 0) ?? 0;
  const watchedFolders = localConfig?.watchedWindowsFolders ?? [];

  const modules = [
    {
      title: 'Banco SQLite Local da Portaria',
      metric: localStatus ? `${totalTables} tabela(s) · ${totalRows} registro(s)` : 'Aguardando leitura local',
      detail: localStatus?.dbPathDisplay ?? 'Banco local WAL configurado',
      icon: Database,
    },
    {
      title: 'Snapshots Consistentes (WAL)',
      metric: `${localStatus?.snapshotCount ?? 0} snapshot(s) validado(s)`,
      detail: localStatus?.snapshotsDirDisplay ?? 'Diretório automático de snapshots',
      icon: HardDrive,
    },
    {
      title: 'Diretórios Monitorados no Windows',
      metric: `${watchedFolders.length} pasta(s) configurada(s)`,
      detail: watchedFolders.slice(0, 2).join(' · ') || 'Diretório de arquivos da portaria',
      icon: FolderOpen,
    },
    {
      title: 'Integridade do Ambiente Local',
      metric: localStatus?.lastIntegrityCheck === 'ok' ? 'PRAGMA integrity_check OK' : 'Aguardando snapshot',
      detail: localConfig?.condominiumName ?? 'CondoGuard Portaria',
      icon: ShieldCheck,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            Módulos locais da portaria integrados
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Indicadores reais do banco SQLite em modo WAL e das pastas configuradas para proteção contínua.
          </p>
        </div>
        <button
          type="button"
          onClick={onReturnToBackup}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" aria-hidden="true" />
          <span>Voltar à Central de Backup</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {modules.map((mod) => {
          const Icon = mod.icon;
          return (
            <div
              key={mod.title}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
            >
              <div className="flex items-start justify-between gap-3">
                <Icon className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                <span className="text-xs font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {mod.metric}
                </span>
              </div>
              <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">{mod.title}</h3>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 font-mono break-all">{mod.detail}</p>
            </div>
          );
        })}
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
        <div className="flex items-center gap-3">
          <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
          <span>
            Tamanho atual do banco local:{' '}
            <strong className="font-mono text-slate-900 dark:text-slate-100">
              {localStatus ? formatBytes(localStatus.dbSizeBytes) : '—'}
            </strong>
          </span>
        </div>
        <span>
          Último backup integral em nuvem:{' '}
          <strong className="font-mono text-slate-900 dark:text-slate-100">
            {formatDateTimeBR(lastSuccessfulBackupAt)}
          </strong>
        </span>
      </div>
    </div>
  );
}
