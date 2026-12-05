import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCheck,
  CheckCircle2,
  Info,
  X,
} from 'lucide-react';
import type { AlertSeverity, NavigationSection, SmartAlert } from '../types/backup';
import { formatDateTimeBR } from '../utils/backupCalculations';

interface AlertsDrawerProps {
  open: boolean;
  alerts: SmartAlert[];
  onClose: () => void;
  onMarkRead: (alertId: string) => void;
  onMarkAllRead: () => void;
  onNavigate: (section: NavigationSection) => void;
}

const CATEGORY_LABELS: Record<SmartAlert['category'], string> = {
  backup_concluido: 'Backup concluído',
  backup_incompleto: 'Backup incompleto',
  falha_conexao: 'Falha de conexão',
  arquivos_nao_salvos: 'Arquivos não salvos',
  arquivos_inacessiveis: 'Arquivos inacessíveis',
  alteracoes_massa: 'Alterações em massa suspeitas',
  falha_integridade: 'Falha de integridade',
  conta_desconectada: 'Conta Google desconectada',
  backup_atrasado: 'Backup atrasado',
  armazenamento_limite: 'Limite de armazenamento',
};

export function AlertsDrawer({
  open,
  alerts,
  onClose,
  onMarkRead,
  onMarkAllRead,
  onNavigate,
}: AlertsDrawerProps) {
  const [severityFilter, setSeverityFilter] = useState<AlertSeverity | 'todos'>('todos');

  const filtered = useMemo(
    () => (severityFilter === 'todos' ? alerts : alerts.filter((a) => a.severity === severityFilter)),
    [alerts, severityFilter]
  );

  if (!open) return null;

  const renderIcon = (severity: AlertSeverity) => {
    switch (severity) {
      case 'critico':
        return <AlertOctagon className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />;
      case 'aviso':
        return <AlertTriangle className="w-4 h-4 text-orange-600 dark:text-orange-400 shrink-0 mt-0.5" aria-hidden="true" />;
      case 'sucesso':
        return <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />;
      default:
        return <Info className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />;
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="alerts-drawer-title"
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full flex flex-col shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <h2 id="alerts-drawer-title" className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Alertas inteligentes ({alerts.length})
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onMarkAllRead}
              className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Marcar lidos</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar painel de alertas"
              className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center gap-1.5">
          {(
            [
              { id: 'todos', label: 'Todos' },
              { id: 'critico', label: 'Críticos' },
              { id: 'aviso', label: 'Avisos' },
              { id: 'sucesso', label: 'Sucesso' },
              { id: 'info', label: 'Informativos' },
            ] as Array<{ id: AlertSeverity | 'todos'; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSeverityFilter(tab.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                severityFilter === tab.id
                  ? 'bg-slate-900 text-white dark:bg-blue-600'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
          {filtered.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              Nenhum alerta nesta categoria de severidade.
            </div>
          ) : (
            filtered.map((alert) => (
              <div
                key={alert.id}
                className={`px-5 py-4 transition-colors ${
                  alert.read ? 'opacity-80' : 'bg-blue-50/35 dark:bg-blue-950/15'
                }`}
              >
                <div className="flex items-start gap-3">
                  {renderIcon(alert.severity)}
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-medium">{CATEGORY_LABELS[alert.category]}</span>
                      <span className="font-mono tabular-nums">{formatDateTimeBR(alert.timestamp)}</span>
                    </div>
                    <h3 className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {alert.title}
                    </h3>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      {alert.description}
                    </p>
                    <div className="mt-2.5 flex items-center gap-3">
                      {alert.actionSection && (
                        <button
                          type="button"
                          onClick={() => {
                            onMarkRead(alert.id);
                            onNavigate(alert.actionSection!);
                            onClose();
                          }}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                        >
                          <span>{alert.actionLabel ?? 'Abrir seção'}</span>
                          <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      )}
                      {!alert.read && (
                        <button
                          type="button"
                          onClick={() => onMarkRead(alert.id)}
                          className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                        >
                          Marcar como lido
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
