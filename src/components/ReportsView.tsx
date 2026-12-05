import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileSpreadsheet,
  FileText,
  Printer,
} from 'lucide-react';
import type {
  BackupExecutionRecord,
  BackupFileRecord,
  CloudStorageQuota,
  CustomDateRange,
  DailyMetricPoint,
  DashboardMetrics,
  PeriodFilterKey,
} from '../types/backup';
import {
  filterTimeSeriesByPeriod,
  formatBytes,
  formatDateTimeBR,
  formatNumberBR,
  formatPercent,
} from '../utils/backupCalculations';
import { exportAdministrativeExcel, exportAdministrativePDF } from '../utils/reportExporter';

interface ReportsViewProps {
  metrics: DashboardMetrics;
  quota: CloudStorageQuota;
  files: BackupFileRecord[];
  executions: BackupExecutionRecord[];
  timeSeries: DailyMetricPoint[];
  periodFilter: PeriodFilterKey;
  customRange: CustomDateRange;
  defaultCondominiumName?: string;
}

export function ReportsView({
  metrics,
  quota,
  files,
  executions,
  timeSeries,
  periodFilter,
  customRange,
  defaultCondominiumName,
}: ReportsViewProps) {
  const [condominiumName, setCondominiumName] = useState(
    defaultCondominiumName ?? 'CondoGuard Portaria'
  );
  const [syndicName, setSyndicName] = useState('Síndico / Conselho Administrativo');
  const [managerName, setManagerName] = useState('Gerência Predial');
  const [reportPeriod, setReportPeriod] = useState<PeriodFilterKey>(periodFilter);
  const [lastExportMessage, setLastExportMessage] = useState<string | null>(null);

  useEffect(() => {
    if (defaultCondominiumName) {
      setCondominiumName(defaultCondominiumName);
    }
  }, [defaultCondominiumName]);

  const periodSeries = useMemo(
    () => filterTimeSeriesByPeriod(timeSeries, reportPeriod, customRange),
    [timeSeries, reportPeriod, customRange]
  );

  const periodLabelMap: Record<PeriodFilterKey, string> = {
    '7d': 'Últimos 7 dias',
    '30d': 'Últimos 30 dias',
    '90d': 'Últimos 90 dias',
    '365d': 'Últimos 365 dias',
    custom: `Personalizado (${customRange.startDate} a ${customRange.endDate})`,
  };

  const growthGB = useMemo(() => {
    if (periodSeries.length < 2) return 0;
    return Math.max(0, periodSeries[periodSeries.length - 1].usedGB - periodSeries[0].usedGB);
  }, [periodSeries]);

  const modifiedFiles = useMemo(() => files.filter((f) => f.status === 'modificado'), [files]);
  const unsavedFiles = useMemo(
    () => files.filter((f) => ['novo', 'modificado', 'pendente', 'falha'].includes(f.status)),
    [files]
  );
  const failedFiles = useMemo(() => files.filter((f) => f.status === 'falha'), [files]);

  const nowIso = new Date().toISOString();

  const handleExportPDF = () => {
    const fileName = exportAdministrativePDF({
      condominiumName,
      syndicName,
      managerName,
      periodLabel: periodLabelMap[reportPeriod],
      metrics,
      quota,
      files,
      executions,
      periodSeries,
      generatedAtIso: nowIso,
    });
    setLastExportMessage(`Relatório PDF gerado e baixado: ${fileName}`);
  };

  const handleExportExcel = () => {
    const fileName = exportAdministrativeExcel({
      condominiumName,
      syndicName,
      managerName,
      periodLabel: periodLabelMap[reportPeriod],
      metrics,
      quota,
      files,
      executions,
      periodSeries,
      generatedAtIso: nowIso,
    });
    setLastExportMessage(`Planilha Excel (.xlsx) gerada e baixada: ${fileName}`);
  };

  return (
    <div className="space-y-6">
      {/* Controles de geração do relatório */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Relatórios administrativos para apresentação ao síndico
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Exporte documentos completos em PDF ou Excel (.xlsx) com resumo real de armazenamento, histórico, pendências, crescimento e economia incremental.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleExportPDF}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <FileText className="w-4 h-4" aria-hidden="true" />
              <span>Exportar PDF</span>
            </button>
            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-4 h-4" aria-hidden="true" />
              <span>Exportar Excel (.xlsx)</span>
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Printer className="w-4 h-4" aria-hidden="true" />
              <span>Imprimir</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-4 gap-4 pt-2">
          <div>
            <label htmlFor="rep-condo" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Condomínio
            </label>
            <input
              id="rep-condo"
              type="text"
              value={condominiumName}
              onChange={(e) => setCondominiumName(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="rep-syndic" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Destinatário (Síndico)
            </label>
            <input
              id="rep-syndic"
              type="text"
              value={syndicName}
              onChange={(e) => setSyndicName(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="rep-manager" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Responsável pela emissão
            </label>
            <input
              id="rep-manager"
              type="text"
              value={managerName}
              onChange={(e) => setManagerName(e.target.value)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            />
          </div>
          <div>
            <label htmlFor="rep-period" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
              Período de apuração
            </label>
            <select
              id="rep-period"
              value={reportPeriod}
              onChange={(e) => setReportPeriod(e.target.value as PeriodFilterKey)}
              className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="7d">Últimos 7 dias</option>
              <option value="30d">Últimos 30 dias</option>
              <option value="90d">Últimos 90 dias</option>
              <option value="365d">Últimos 365 dias</option>
              <option value="custom">Período personalizado</option>
            </select>
          </div>
        </div>

        {lastExportMessage && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{lastExportMessage}</span>
          </div>
        )}
      </section>

      {/* Pré-visualização Executiva do Relatório para o Síndico */}
      <article className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-6 py-5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="text-xs text-slate-300">Prévia do Relatório Executivo · {periodLabelMap[reportPeriod]}</div>
            <h3 className="text-lg font-semibold mt-0.5">{condominiumName}</h3>
            <div className="text-xs text-slate-300 mt-1">
              Apresentação para: {syndicName} · Emitido por: {managerName}
            </div>
          </div>
          <div className="text-right text-xs text-slate-300 font-mono tabular-nums">
            <div>Última atualização</div>
            <div className="text-white font-semibold mt-0.5">{formatDateTimeBR(nowIso)}</div>
            {!quota.isConnected && (
              <div className="text-amber-300 mt-1">Aguardando vinculação com o Google Drive</div>
            )}
          </div>
        </div>

        <div className="p-6 space-y-6 text-xs">
          {/* 1. Resumo de armazenamento, crescimento e economia */}
          <div>
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              1. Resumo de armazenamento, crescimento e economia incremental
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Capacidade / Ocupação</div>
                <div className="mt-1 text-sm font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {quota.isConnected
                    ? `${formatBytes(metrics.usedBytes)} / ${formatBytes(metrics.totalCapacityBytes)}`
                    : 'Aguardando vinculação'}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {quota.isConnected ? `${formatPercent(metrics.usedPercent)} ocupado` : quota.sourceLabel}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Crescimento no período</div>
                <div className="mt-1 text-sm font-bold font-mono tabular-nums text-blue-700 dark:text-blue-400">
                  +{growthGB.toFixed(1).replace('.', ',')} GB
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{periodLabelMap[reportPeriod]}</div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Economia de transferência</div>
                <div className="mt-1 text-sm font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400">
                  {formatPercent(metrics.incrementalSavingsPercent)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  {formatBytes(metrics.incrementalSavingsBytes)} poupados
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Arquivos protegidos</div>
                <div className="mt-1 text-sm font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {formatNumberBR(metrics.totalProtectedFiles)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {metrics.deletedLocallyPreservedCount} preservado(s) na nuvem
                </div>
              </div>
            </div>
          </div>

          {/* 2. Resumo de pendências, modificados e falhas */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2 border-t border-slate-100 dark:border-slate-800">
            <div>
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Arquivos modificados ({modifiedFiles.length})
              </h4>
              <ul className="space-y-1.5 text-slate-600 dark:text-slate-400">
                {modifiedFiles.length === 0 ? (
                  <li>Nenhum arquivo modificado pendente.</li>
                ) : (
                  modifiedFiles.slice(0, 4).map((f) => (
                    <li key={f.id} className="truncate font-mono text-[11px]">
                      • {f.name} ({formatDateTimeBR(f.localModifiedAt)})
                    </li>
                  ))
                )}
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Arquivos não salvos ({unsavedFiles.length})
              </h4>
              <ul className="space-y-1.5 text-slate-600 dark:text-slate-400">
                {unsavedFiles.length === 0 ? (
                  <li className="text-emerald-700 dark:text-emerald-400">Todos os arquivos monitorados sincronizados.</li>
                ) : (
                  unsavedFiles.slice(0, 4).map((f) => (
                    <li key={f.id} className="truncate font-mono text-[11px]">
                      • {f.name} ({f.status})
                    </li>
                  ))
                )}
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-red-700 dark:text-red-400 mb-2">
                Falhas e pendências críticas ({failedFiles.length})
              </h4>
              <ul className="space-y-1.5 text-slate-600 dark:text-slate-400">
                {failedFiles.length === 0 ? (
                  <li className="text-emerald-700 dark:text-emerald-400">Nenhuma falha pendente registrada.</li>
                ) : (
                  failedFiles.map((f) => (
                    <li key={f.id} className="text-[11px]">
                      <span className="font-mono font-medium text-slate-800 dark:text-slate-200">{f.name}</span>:{' '}
                      <span className="text-red-600 dark:text-red-400">{f.failureReason}</span>
                    </li>
                  ))
                )}
              </ul>
            </div>
          </div>

          {/* 3. Últimas execuções incluídas */}
          <div className="pt-2 border-t border-slate-100 dark:border-slate-800">
            <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
              2. Últimas execuções de backup incluídas no relatório
            </h4>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2 pr-4">Execução</th>
                    <th className="py-2 pr-4">Início</th>
                    <th className="py-2 pr-4">Origem</th>
                    <th className="py-2 pr-4 text-right">Transferido</th>
                    <th className="py-2 pr-4 text-right">Falhas</th>
                    <th className="py-2 text-right">Resultado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                  {executions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-4 text-center text-slate-500 dark:text-slate-400">
                        Nenhuma execução de backup registrada até o momento.
                      </td>
                    </tr>
                  ) : (
                    executions.slice(0, 5).map((run) => (
                      <tr key={run.id}>
                        <td className="py-2 pr-4 font-mono font-medium text-slate-900 dark:text-slate-100">{run.id}</td>
                        <td className="py-2 pr-4 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                          {formatDateTimeBR(run.startedAt)}
                        </td>
                        <td className="py-2 pr-4 text-slate-600 dark:text-slate-400">
                          {run.origin === 'manual' ? `Manual (${run.responsibleUser})` : 'Automático'}
                        </td>
                        <td className="py-2 pr-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {formatBytes(run.transferredBytes)}
                        </td>
                        <td className="py-2 pr-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                          {run.failedFiles}
                        </td>
                        <td className="py-2 text-right font-medium capitalize text-slate-800 dark:text-slate-200">
                          {run.result}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </article>
    </div>
  );
}
