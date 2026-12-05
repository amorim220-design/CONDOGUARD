import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Info,
} from 'lucide-react';
import type {
  ActivityFeedEntry,
  ConnectionState,
  RealtimeBackupSession,
} from '../types/backup';
import { formatDateTimeBR } from '../utils/backupCalculations';
import { RealtimeBackupMonitor } from './RealtimeBackupMonitor';

interface RecentActivityViewProps {
  session: RealtimeBackupSession;
  activities: ActivityFeedEntry[];
  onStartBackup: () => void;
  onPauseBackup: () => void;
  onResumeBackup: () => void;
  onCancelBackup: () => void;
  onToggleConnection?: (state: ConnectionState) => void;
}

export function RecentActivityView({
  session,
  activities,
  onStartBackup,
  onPauseBackup,
  onResumeBackup,
  onCancelBackup,
  onToggleConnection,
}: RecentActivityViewProps) {
  const renderIcon = (status: ActivityFeedEntry['status']) => {
    switch (status) {
      case 'sucesso':
        return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />;
      case 'aviso':
        return <AlertTriangle className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" aria-hidden="true" />;
      case 'erro':
        return <AlertOctagon className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />;
      default:
        return <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />;
    }
  };

  return (
    <div className="space-y-6">
      <RealtimeBackupMonitor
        session={session}
        onStart={onStartBackup}
        onPause={onPauseBackup}
        onResume={onResumeBackup}
        onCancel={onCancelBackup}
        onToggleConnection={onToggleConnection}
      />

      <section
        aria-label="Linha do tempo de atividades recentes"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Registro cronológico de eventos
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Operações de envio, verificações SHA-256, restaurações e detecções do monitor local.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            {activities.length} evento(s)
          </span>
        </div>

        <ol className="divide-y divide-slate-100 dark:divide-slate-800/80">
          {activities.length === 0 ? (
            <li className="px-5 py-10 text-center text-xs text-slate-500 dark:text-slate-400">
              Nenhuma atividade registrada até o momento. Gere um snapshot local ou execute a validação da conexão para acompanhar os registros reais.
            </li>
          ) : (
            activities.map((entry) => (
              <li key={entry.id} className="px-5 py-4 flex items-start justify-between gap-4">
                <div className="flex items-start gap-3 min-w-0">
                  {renderIcon(entry.status)}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {entry.title}
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
                      {entry.detail}
                    </p>
                    <div className="mt-1 flex items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span>{entry.actor}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{entry.type}</span>
                    </div>
                  </div>
                </div>
                <div className="inline-flex items-center gap-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                  <Clock className="w-3 h-3" aria-hidden="true" />
                  <span>{formatDateTimeBR(entry.timestamp)}</span>
                </div>
              </li>
            ))
          )}
        </ol>
      </section>
    </div>
  );
}
