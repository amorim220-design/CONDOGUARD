import {
  AlertOctagon,
  CheckCircle2,
  Pause,
  Play,
  RefreshCw,
  Square,
  Wifi,
  WifiOff,
  AlertTriangle,
} from 'lucide-react';
import type { ConnectionState, RealtimeBackupSession } from '../types/backup';
import { formatBytes, formatDuration } from '../utils/backupCalculations';

interface RealtimeBackupMonitorProps {
  session: RealtimeBackupSession;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onToggleConnection?: (state: ConnectionState) => void;
  compact?: boolean;
}

export function RealtimeBackupMonitor({
  session,
  onStart,
  onPause,
  onResume,
  onCancel,
}: RealtimeBackupMonitorProps) {
  const isActive =
    session.status === 'running' || session.status === 'paused' || session.status === 'cancelling';

  const connectionMeta = {
    online: {
      label: 'Conexão estável',
      icon: Wifi,
      textClass: 'text-emerald-700 dark:text-emerald-400',
    },
    instavel: {
      label: 'Conexão instável',
      icon: AlertTriangle,
      textClass: 'text-orange-700 dark:text-orange-400',
    },
    desconectado: {
      label: 'Sem conexão com a internet',
      icon: WifiOff,
      textClass: 'text-red-700 dark:text-red-400',
    },
  }[session.connectionState];

  const ConnectionIcon = connectionMeta.icon;

  return (
    <section
      aria-label="Monitoramento de backup em tempo real"
      className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden"
    >
      <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-4 border-b border-slate-100 dark:border-slate-800/80">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            {session.status === 'running' ? (
              <RefreshCw className="w-4 h-4 text-teal-600 dark:text-teal-400 animate-spin shrink-0" aria-hidden="true" />
            ) : session.status === 'completed' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
            ) : (
              <RefreshCw className="w-4 h-4 text-slate-400 shrink-0" aria-hidden="true" />
            )}
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Monitoramento em tempo real
            </h2>
            <span className="text-xs text-slate-400" aria-hidden="true">·</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              {session.status === 'running' && 'Transferência incremental em andamento'}
              {session.status === 'paused' && 'Pausado com segurança pelo operador'}
              {session.status === 'cancelling' && 'Finalizando bloco atual para cancelamento seguro'}
              {session.status === 'completed' && `Concluído (${session.runId})`}
              {session.status === 'cancelled' && 'Cancelado com segurança — pasta remota preservada'}
              {session.status === 'failed' && 'Interrompido por falha de conexão'}
              {session.status === 'idle' && 'Pronto para iniciar verificação incremental'}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Estado real da conexão */}
          <div className="flex items-center gap-2 pr-2 border-r border-slate-200 dark:border-slate-800">
            <ConnectionIcon className={`w-4 h-4 ${connectionMeta.textClass}`} aria-hidden="true" />
            <span className={`text-xs font-medium whitespace-nowrap ${connectionMeta.textClass}`}>
              {connectionMeta.label}
            </span>
          </div>

          {!isActive ? (
            <button
              type="button"
              onClick={onStart}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
            >
              <Play className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Iniciar backup incremental</span>
            </button>
          ) : (
            <div className="flex items-center gap-2">
              {session.status === 'running' ? (
                <button
                  type="button"
                  onClick={onPause}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 transition-colors whitespace-nowrap shrink-0"
                >
                  <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Pausar</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={onResume}
                  disabled={session.status === 'cancelling'}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-teal-600 hover:bg-teal-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Play className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Retomar</span>
                </button>
              )}
              <button
                type="button"
                onClick={onCancel}
                disabled={session.status === 'cancelling'}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cancelar com segurança</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="p-5 space-y-5">
        {/* Progresso geral e do arquivo atual */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div>
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-medium text-slate-700 dark:text-slate-300">
                Progresso geral da execução
              </span>
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                {session.overallProgress.toFixed(0)}%
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Progresso geral do backup"
              aria-valuenow={Math.round(session.overallProgress)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
            >
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  session.status === 'paused'
                    ? 'bg-orange-500'
                    : session.status === 'completed'
                      ? 'bg-emerald-600'
                      : session.status === 'cancelled' || session.status === 'failed'
                        ? 'bg-red-500'
                        : 'bg-teal-600 dark:bg-teal-500'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, session.overallProgress))}%` }}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-xs mb-2 gap-3">
              <span className="font-medium text-slate-700 dark:text-slate-300 truncate">
                Arquivo atual:{' '}
                <span className="font-mono text-slate-900 dark:text-slate-100">
                  {session.currentFileName ?? 'Nenhum arquivo em processamento'}
                </span>
              </span>
              <span className="font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400 shrink-0">
                {session.currentFileProgress.toFixed(0)}%
              </span>
            </div>
            <div
              role="progressbar"
              aria-label="Progresso do arquivo atual"
              aria-valuenow={Math.round(session.currentFileProgress)}
              aria-valuemin={0}
              aria-valuemax={100}
              className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"
            >
              <div
                className="h-full rounded-full bg-blue-600 dark:bg-blue-500 transition-all duration-200"
                style={{ width: `${Math.min(100, Math.max(0, session.currentFileProgress))}%` }}
              />
            </div>
          </div>
        </div>

        {/* Métricas ao vivo em grade limpa */}
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4 pt-4 border-t border-slate-100 dark:border-slate-800/80">
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Processados</div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {session.processedFiles}
              <span className="text-xs font-normal text-slate-400">/{session.totalFilesToProcess}</span>
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Restantes</div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {session.remainingFiles}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Velocidade</div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-teal-700 dark:text-teal-400">
              {session.transferSpeedMBps.toFixed(1).replace('.', ',')} MB/s
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Volume enviado</div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatBytes(session.transferredBytes)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Tempo decorrido</div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {formatDuration(session.elapsedSeconds)}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Previsão (ETA)</div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {isActive ? formatDuration(session.etaSeconds) : '—'}
            </div>
          </div>
          <div>
            <div className="text-xs text-slate-500 dark:text-slate-400">Idênticos ignorados</div>
            <div className="mt-1 text-base font-semibold font-mono tabular-nums text-slate-600 dark:text-slate-300">
              {session.skippedIdenticalFiles}
            </div>
          </div>
        </div>

        {/* Falhas detectadas na sessão */}
        {session.failures.length > 0 && (
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80">
            <div className="flex items-center gap-2 text-xs font-semibold text-red-700 dark:text-red-400 mb-2">
              <AlertOctagon className="w-4 h-4" aria-hidden="true" />
              <span>Falhas registradas nesta execução ({session.failures.length})</span>
            </div>
            <ul className="space-y-1.5">
              {session.failures.map((item, idx) => (
                <li
                  key={`${item.fileName}-${idx}`}
                  className="text-xs text-slate-700 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2 py-1"
                >
                  <span className="font-mono font-medium">{item.fileName}</span>
                  <span className="text-red-600 dark:text-red-400">{item.reason}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
