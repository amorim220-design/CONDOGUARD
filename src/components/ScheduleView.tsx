import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, FolderCheck, Lock, Save } from 'lucide-react';
import type { BackupScheduleConfig, ScheduleFrequency } from '../types/backup';
import { calculateNextScheduledBackup, formatDateTimeBR } from '../utils/backupCalculations';

interface ScheduleViewProps {
  schedule: BackupScheduleConfig;
  allFolders: string[];
  onSaveSchedule: (updated: BackupScheduleConfig) => Promise<boolean> | void;
  isAdminAuthenticated: boolean;
  onRequestAdminUnlock: () => void;
}

const WEEKDAYS = [
  { id: 0, label: 'Dom' },
  { id: 1, label: 'Seg' },
  { id: 2, label: 'Ter' },
  { id: 3, label: 'Qua' },
  { id: 4, label: 'Qui' },
  { id: 5, label: 'Sex' },
  { id: 6, label: 'Sáb' },
];

export function ScheduleView({
  schedule,
  allFolders,
  onSaveSchedule,
  isAdminAuthenticated,
  onRequestAdminUnlock,
}: ScheduleViewProps) {
  const [draft, setDraft] = useState<BackupScheduleConfig>(schedule);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setDraft(schedule);
  }, [schedule]);

  const selectableFolders = useMemo(
    () => Array.from(new Set([...allFolders, ...draft.sourceFolders])).sort(),
    [allFolders, draft.sourceFolders]
  );

  const previewNextRun = calculateNextScheduledBackup(draft, new Date());

  const toggleDay = (dayId: number) => {
    setDraft((prev) => {
      const exists = prev.daysOfWeek.includes(dayId);
      const nextDays = exists
        ? prev.daysOfWeek.filter((d) => d !== dayId)
        : [...prev.daysOfWeek, dayId].sort();
      return { ...prev, daysOfWeek: nextDays.length > 0 ? nextDays : [dayId] };
    });
    setSavedNotice(false);
  };

  const toggleFolder = (folder: string) => {
    setDraft((prev) => {
      const exists = prev.sourceFolders.includes(folder);
      const nextFolders = exists
        ? prev.sourceFolders.filter((f) => f !== folder)
        : [...prev.sourceFolders, folder];
      return { ...prev, sourceFolders: nextFolders.length > 0 ? nextFolders : [folder] };
    });
    setSavedNotice(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdminAuthenticated) {
      onRequestAdminUnlock();
      return;
    }
    const nextIso = calculateNextScheduledBackup(draft, new Date());
    const saved = await onSaveSchedule({ ...draft, nextScheduledAt: nextIso });
    if (saved !== false) {
      setSavedNotice(true);
    }
  };

  return (
    <form onSubmit={handleSave} className="grid grid-cols-1 xl:grid-cols-12 gap-6">
      <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Política de agendamento automático
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Defina frequência, janela de execução e regras de integridade para o serviço em segundo plano no Windows.
            </p>
          </div>
          <label className="inline-flex items-center gap-2.5 cursor-pointer text-xs font-medium text-slate-800 dark:text-slate-200">
            <input
              type="checkbox"
              checked={draft.enabled}
              onChange={(e) => {
                setDraft((p) => ({ ...p, enabled: e.target.checked }));
                setSavedNotice(false);
              }}
              className="w-4 h-4 rounded accent-blue-600"
            />
            <span>Agendamento ativo</span>
          </label>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
          <div>
            <label htmlFor="sched-frequency" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Frequência de execução
            </label>
            <select
              id="sched-frequency"
              value={draft.frequency}
              onChange={(e) => {
                const freq = e.target.value as ScheduleFrequency;
                setDraft((p) => ({
                  ...p,
                  frequency: freq,
                  daysOfWeek:
                    freq === 'diario'
                      ? [0, 1, 2, 3, 4, 5, 6]
                      : freq === 'dias-uteis'
                        ? [1, 2, 3, 4, 5]
                        : p.daysOfWeek,
                }));
                setSavedNotice(false);
              }}
              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="diario">Diário (todos os dias)</option>
              <option value="dias-uteis">Dias úteis (Segunda a Sexta)</option>
              <option value="semanal">Semanal (dias selecionados)</option>
              <option value="cada-6h">A cada 6 horas</option>
              <option value="personalizado">Personalizado</option>
            </select>
          </div>

          <div>
            <label htmlFor="sched-time" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Horário preferencial (horário local)
            </label>
            <input
              id="sched-time"
              type="time"
              disabled={draft.frequency === 'cada-6h'}
              value={draft.timeOfDay}
              onChange={(e) => {
                setDraft((p) => ({ ...p, timeOfDay: e.target.value }));
                setSavedNotice(false);
              }}
              className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 disabled:opacity-50"
            />
          </div>
        </div>

        {(draft.frequency === 'semanal' || draft.frequency === 'personalizado') && (
          <div>
            <div className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">
              Dias da semana incluídos
            </div>
            <div className="flex flex-wrap gap-2">
              {WEEKDAYS.map((day) => {
                const active = draft.daysOfWeek.includes(day.id);
                return (
                  <button
                    key={day.id}
                    type="button"
                    onClick={() => toggleDay(day.id)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                      active
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {day.label}
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Pastas incluídas */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200 mb-3">
            Pastas de origem selecionadas ({draft.sourceFolders.length})
          </div>
          {selectableFolders.length === 0 ? (
            <div className="p-4 rounded-lg border border-dashed border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              Nenhuma pasta configurada ainda. Use o Assistente inicial em Configurações para definir os diretórios monitorados.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {selectableFolders.map((folder) => {
                const checked = draft.sourceFolders.includes(folder);
                return (
                  <label
                    key={folder}
                    className="flex items-center gap-2.5 p-2.5 rounded-lg border border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer text-xs"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleFolder(folder)}
                      className="w-4 h-4 rounded accent-blue-600"
                    />
                    <span className="font-mono text-slate-800 dark:text-slate-200 truncate">{folder}</span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        {/* Opções técnicas */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="text-xs font-semibold text-slate-800 dark:text-slate-200">
            Regras de transferência e integridade
          </div>
          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.incrementalOnly}
              onChange={(e) => {
                setDraft((p) => ({ ...p, incrementalOnly: e.target.checked }));
                setSavedNotice(false);
              }}
              className="mt-0.5 w-4 h-4 rounded accent-blue-600"
            />
            <span>
              <strong>Modo incremental inteligente:</strong> envia somente arquivos novos ou modificados, ignorando arquivos idênticos já preservados.
            </span>
          </label>
          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.verifyIntegrityAfterUpload}
              onChange={(e) => {
                setDraft((p) => ({ ...p, verifyIntegrityAfterUpload: e.target.checked }));
                setSavedNotice(false);
              }}
              className="mt-0.5 w-4 h-4 rounded accent-blue-600"
            />
            <span>
              <strong>Validação SHA-256 obrigatória:</strong> somente atualizar a data da pasta remota após conclusão e verificação de integridade.
            </span>
          </label>
          <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={draft.preserveDeletedInCloud}
              onChange={(e) => {
                setDraft((p) => ({ ...p, preserveDeletedInCloud: e.target.checked }));
                setSavedNotice(false);
              }}
              className="mt-0.5 w-4 h-4 rounded accent-blue-600"
            />
            <span>
              <strong>Preservar arquivos excluídos localmente:</strong> nunca remover cópias na nuvem quando um arquivo for apagado no PC da portaria.
            </span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
            <div>
              <label htmlFor="sched-bw" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Limite de banda de upload (Mbps — 0 = ilimitado)
              </label>
              <input
                id="sched-bw"
                type="number"
                min={0}
                max={1000}
                value={draft.bandwidthLimitMbps}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, bandwidthLimitMbps: Number(e.target.value) || 0 }));
                  setSavedNotice(false);
                }}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
            <div>
              <label htmlFor="sched-retries" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                Tentativas automáticas em caso de queda
              </label>
              <input
                id="sched-retries"
                type="number"
                min={1}
                max={10}
                value={draft.maxRetries}
                onChange={(e) => {
                  setDraft((p) => ({ ...p, maxRetries: Math.max(1, Number(e.target.value) || 1) }));
                  setSavedNotice(false);
                }}
                className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          {!isAdminAuthenticated ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-400">
              <Lock className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Alteração restrita ao Gerente / Administrador.</span>
            </span>
          ) : savedNotice ? (
            <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
              <span>Agendamento persistido no SQLite e ativo no motor em segundo plano.</span>
            </span>
          ) : (
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Alterações entram em vigor imediatamente no agendador local em segundo plano.
            </span>
          )}

          <button
            type="submit"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors"
          >
            {isAdminAuthenticated ? <Save className="w-4 h-4" aria-hidden="true" /> : <Lock className="w-4 h-4" aria-hidden="true" />}
            <span>{isAdminAuthenticated ? 'Salvar agendamento' : 'Desbloquear como Admin para salvar'}</span>
          </button>
        </div>
      </div>

      {/* Painel lateral de resumo do próximo ciclo */}
      <aside className="xl:col-span-4 space-y-5">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <CalendarClock className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span>Previsão do próximo ciclo</span>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60">
            <div className="text-xs text-slate-500 dark:text-slate-400">Próximo backup agendado</div>
            <div className="mt-1.5 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
              {draft.enabled ? formatDateTimeBR(previewNextRun) : 'Pausado'}
            </div>
          </div>

          <dl className="space-y-2.5 text-xs">
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Modo de envio</dt>
              <dd className="font-medium text-slate-900 dark:text-slate-100">
                {draft.incrementalOnly ? 'Incremental (delta)' : 'Completo'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Pastas incluídas</dt>
              <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">
                {draft.sourceFolders.length} pastas
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Limite de banda</dt>
              <dd className="font-mono font-medium text-slate-900 dark:text-slate-100">
                {draft.bandwidthLimitMbps > 0 ? `${draft.bandwidthLimitMbps} Mbps` : 'Ilimitado'}
              </dd>
            </div>
            <div className="flex justify-between">
              <dt className="text-slate-500 dark:text-slate-400">Verificação de hash</dt>
              <dd className="font-medium text-emerald-700 dark:text-emerald-400">
                {draft.verifyIntegrityAfterUpload ? 'SHA-256 obrigatório' : 'Desativada'}
              </dd>
            </div>
          </dl>

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-start gap-2 text-xs text-slate-500 dark:text-slate-400">
            <FolderCheck className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" aria-hidden="true" />
            <span>
              Recomendação para portarias: mantenha o backup automático de madrugada (02:00) para evitar concorrência com câmeras CFTV e controle de acesso em horário de pico.
            </span>
          </div>
        </div>
      </aside>
    </form>
  );
}
