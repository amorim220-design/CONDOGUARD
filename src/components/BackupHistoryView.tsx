import { useMemo, useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Eye,
  FolderCheck,
  FolderLock,
  Search,
  User,
  Bot,
  X,
} from 'lucide-react';
import type { BackupExecutionRecord, ExecutionResult } from '../types/backup';
import {
  computeIncrementalSavings,
  formatBytes,
  formatDateTimeBR,
  formatDuration,
  formatNumberBR,
  formatPercent,
} from '../utils/backupCalculations';
import { ExecutionResultIndicator } from './StatusIndicator';

interface BackupHistoryViewProps {
  executions: BackupExecutionRecord[];
}

export function BackupHistoryView({ executions }: BackupHistoryViewProps) {
  const [search, setSearch] = useState('');
  const [resultFilter, setResultFilter] = useState<ExecutionResult | 'todos'>('todos');
  const [originFilter, setOriginFilter] = useState<'todos' | 'automatico' | 'manual'>('todos');
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);

  const selectedRun = useMemo(
    () => executions.find((run) => run.id === selectedRunId) ?? null,
    [executions, selectedRunId]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return executions.filter((run) => {
      if (resultFilter !== 'todos' && run.result !== resultFilter) return false;
      if (originFilter !== 'todos' && run.origin !== originFilter) return false;
      if (q) {
        const hay = `${run.id} ${run.responsibleUser ?? 'automático'} ${run.summaryNote}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [executions, search, resultFilter, originFilter]);

  return (
    <div className="space-y-5">
      <section
        aria-label="Histórico de execuções de backup"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden"
      >
        <div className="p-4 border-b border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3">
          <div className="relative flex-1 min-w-[240px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <label htmlFor="history-search" className="sr-only">
              Pesquisar por identificador, usuário ou observação
            </label>
            <input
              id="history-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar por ID da execução, responsável ou observação..."
              className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filtrar por resultado final"
              value={resultFilter}
              onChange={(e) => setResultFilter(e.target.value as ExecutionResult | 'todos')}
              className="text-xs px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            >
              <option value="todos">Todos os resultados</option>
              <option value="concluido">Concluído</option>
              <option value="incompleto">Incompleto</option>
              <option value="falha">Com falha</option>
              <option value="cancelado">Cancelado</option>
            </select>

            <select
              aria-label="Filtrar por origem"
              value={originFilter}
              onChange={(e) => setOriginFilter(e.target.value as 'todos' | 'automatico' | 'manual')}
              className="text-xs px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
            >
              <option value="todos">Automático e Manual</option>
              <option value="automatico">Somente Automáticos</option>
              <option value="manual">Somente Manuais</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[1240px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-3 px-4">ID da execução</th>
                <th className="py-3 px-3">Início</th>
                <th className="py-3 px-3">Término</th>
                <th className="py-3 px-3">Duração</th>
                <th className="py-3 px-3">Origem / Responsável</th>
                <th className="py-3 px-3 text-right">Analisados</th>
                <th className="py-3 px-3 text-right">Novos/Mod.</th>
                <th className="py-3 px-3 text-right">Idênticos</th>
                <th className="py-3 px-3 text-right">Falhas</th>
                <th className="py-3 px-3 text-right">Transferido</th>
                <th className="py-3 px-3">Pasta remota</th>
                <th className="py-3 px-3">Resultado</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={13} className="py-10 px-4 text-center text-slate-500 dark:text-slate-400">
                    Nenhuma execução de backup registrada até o momento.
                  </td>
                </tr>
              ) : (
                filtered.map((run) => (
                  <tr key={run.id} className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors">
                  <td className="py-3 px-4 font-mono font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                    {run.id}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {formatDateTimeBR(run.startedAt)}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    {formatDateTimeBR(run.endedAt)}
                  </td>
                  <td className="py-3 px-3 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                    {formatDuration(run.durationSeconds)}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    {run.origin === 'manual' ? (
                      <span className="inline-flex items-center gap-1.5 text-slate-800 dark:text-slate-200">
                        <User className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                        <span>Manual · {run.responsibleUser ?? 'Gerente'}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400">
                        <Bot className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                        <span>Automático agendado</span>
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {formatNumberBR(run.filesAnalyzed)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-blue-700 dark:text-blue-400 font-medium">
                    {formatNumberBR(run.newAndModifiedFiles)}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                    {formatNumberBR(run.identicalPreservedFiles)}
                  </td>
                  <td
                    className={`py-3 px-3 text-right font-mono tabular-nums font-medium ${
                      run.failedFiles > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    {run.failedFiles}
                  </td>
                  <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                    {formatBytes(run.transferredBytes)}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    {run.remoteFolderUpdated ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                        <FolderCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Data atualizada</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400">
                        <FolderLock className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Mantida (não validado)</span>
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 whitespace-nowrap">
                    <ExecutionResultIndicator result={run.result} />
                  </td>
                  <td className="py-3 px-4 text-right whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => setSelectedRunId(run.id)}
                      aria-label={`Ver detalhes da execução ${run.id}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                    >
                      <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Detalhes</span>
                    </button>
                  </td>
                </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal de Detalhes da Execução */}
      {selectedRun && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="execution-detail-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/50 backdrop-blur-[1px]"
          onClick={() => setSelectedRunId(null)}
        >
          <div
            className="w-full max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-2xl overflow-hidden max-h-[88vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div>
                <h3
                  id="execution-detail-title"
                  className="text-base font-semibold font-mono text-slate-900 dark:text-slate-100"
                >
                  Execução {selectedRun.id}
                </h3>
                <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <ExecutionResultIndicator result={selectedRun.result} />
                  <span aria-hidden="true">·</span>
                  <span>
                    {selectedRun.origin === 'manual'
                      ? `Manual por ${selectedRun.responsibleUser}`
                      : 'Automático agendado'}
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRunId(null)}
                aria-label="Fechar detalhes da execução"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5 text-xs">
              <p className="text-slate-700 dark:text-slate-300 leading-relaxed bg-slate-50 dark:bg-slate-800/50 p-3.5 rounded-lg">
                {selectedRun.summaryNote}
              </p>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Início</div>
                  <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatDateTimeBR(selectedRun.startedAt)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Término</div>
                  <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatDateTimeBR(selectedRun.endedAt)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Duração</div>
                  <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatDuration(selectedRun.durationSeconds)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Economia incremental</div>
                  <div className="mt-1 font-mono font-semibold tabular-nums text-teal-700 dark:text-teal-400">
                    {formatPercent(
                      computeIncrementalSavings(selectedRun.datasetTotalBytes, selectedRun.transferredBytes)
                        .savingsPercent
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-4 border-t border-slate-100 dark:border-slate-800">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Analisados</div>
                  <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatNumberBR(selectedRun.filesAnalyzed)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Novos/Mod.</div>
                  <div className="mt-1 text-base font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400">
                    {formatNumberBR(selectedRun.newAndModifiedFiles)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Idênticos</div>
                  <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {formatNumberBR(selectedRun.identicalPreservedFiles)}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Falhas</div>
                  <div className="mt-1 text-base font-bold font-mono tabular-nums text-red-600 dark:text-red-400">
                    {selectedRun.failedFiles}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Transferido</div>
                  <div className="mt-1 text-base font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatBytes(selectedRun.transferredBytes)}
                  </div>
                </div>
              </div>

              <div className="pt-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between">
                <span className="text-slate-600 dark:text-slate-400">
                  Regra de integridade da pasta remota:
                </span>
                {selectedRun.remoteFolderUpdated ? (
                  <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                    <span>Verificação SHA-256 aprovada — data remota atualizada</span>
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 font-medium text-orange-700 dark:text-orange-400">
                    <FolderLock className="w-4 h-4" aria-hidden="true" />
                    <span>Data da pasta remota preservada (execução não integral)</span>
                  </span>
                )}
              </div>

              {selectedRun.failures.length > 0 && (
                <div className="pt-4 border-t border-slate-100 dark:border-slate-800">
                  <div className="flex items-center gap-2 font-semibold text-red-700 dark:text-red-400 mb-2.5">
                    <AlertOctagon className="w-4 h-4" aria-hidden="true" />
                    <span>Arquivos com falha nesta execução ({selectedRun.failures.length})</span>
                  </div>
                  <ul className="space-y-2">
                    {selectedRun.failures.map((item, idx) => (
                      <li
                        key={`${item.fileName}-${idx}`}
                        className="p-3 rounded-lg bg-red-50/70 dark:bg-red-950/30 border border-red-200/70 dark:border-red-900/50"
                      >
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                          {item.fileName}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                          {item.sourceFolder}
                        </div>
                        <div className="mt-1 text-red-700 dark:text-red-300">{item.reason}</div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
