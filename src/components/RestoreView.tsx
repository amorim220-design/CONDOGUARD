import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  FolderInput,
  RotateCcw,
  ShieldCheck,
} from 'lucide-react';
import type { BackupExecutionRecord, BackupFileRecord } from '../types/backup';
import {
  executeRealRestore,
  type DriveIntegrationStatusResponse,
  type LocalEngineStatus,
  type RecoveryValidationReport,
  type RestoreExecutionResult,
  type SnapshotRecord,
} from '../services/localAgentClient';
import { formatBytes, formatDateTimeBR } from '../utils/backupCalculations';
import { NewPcRecoveryWizard } from './NewPcRecoveryWizard';

interface RestoreViewProps {
  files: BackupFileRecord[];
  executions: BackupExecutionRecord[];
  onCompleteRestore: (result: RestoreExecutionResult) => void;
  localStatus: LocalEngineStatus | null;
  localSnapshots: SnapshotRecord[];
  onCreateSnapshot: () => Promise<void>;
  onRecoveryValidated: (report: RecoveryValidationReport) => void;
  driveStatus: DriveIntegrationStatusResponse | null;
  onOpenGoogleLinkWizard: () => void;
  onSnapshotsUpdated: () => Promise<void>;
}

export function RestoreView({
  files,
  executions,
  onCompleteRestore,
  localStatus,
  localSnapshots,
  onCreateSnapshot,
  onRecoveryValidated,
  driveStatus,
  onOpenGoogleLinkWizard,
  onSnapshotsUpdated,
}: RestoreViewProps) {
  const [activeTab, setActiveTab] = useState<'arquivos' | 'novo-computador'>('arquivos');
  const restorableFiles = useMemo(
    () => files.filter((f) => f.lastUploadedAt !== null || !f.isDeletedLocally),
    [files]
  );

  const verifiedSnapshots = useMemo(
    () => executions.filter((e) => e.result === 'concluido' && e.integrityVerified),
    [executions]
  );

  const [selectedSnapshotId, setSelectedSnapshotId] = useState(verifiedSnapshots[0]?.id ?? 'latest');
  const [onlyDeletedLocally, setOnlyDeletedLocally] = useState(false);
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
  const [destinationMode, setDestinationMode] = useState<'original' | 'alternativa'>('alternativa');
  const [customPath, setCustomPath] = useState('restauracao_portaria');
  const [conflictPolicy, setConflictPolicy] = useState<'manter-ambos' | 'sobrescrever' | 'ignorar'>('manter-ambos');

  const [restoreStatus, setRestoreStatus] = useState<'idle' | 'running' | 'done' | 'error'>('idle');
  const [restoreResult, setRestoreResult] = useState<RestoreExecutionResult | null>(null);
  const [restoreError, setRestoreError] = useState<string | null>(null);

  const visibleFiles = useMemo(
    () => (onlyDeletedLocally ? restorableFiles.filter((f) => f.isDeletedLocally) : restorableFiles),
    [restorableFiles, onlyDeletedLocally]
  );

  const selectedFiles = useMemo(
    () => restorableFiles.filter((f) => selectedFileIds.includes(f.id)),
    [restorableFiles, selectedFileIds]
  );

  const totalSelectedBytes = selectedFiles.reduce((acc, f) => acc + f.sizeBytes, 0);

  const toggleFile = (id: string) => {
    setSelectedFileIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
    if (restoreStatus !== 'idle') setRestoreStatus('idle');
  };

  const handleStartRestore = async () => {
    if (selectedFiles.length === 0) return;
    setRestoreStatus('running');
    setRestoreError(null);
    setRestoreResult(null);
    try {
      const response = await executeRealRestore({
        fileIds: selectedFiles.map((f) => f.id),
        destinationMode,
        customDestinationPath: destinationMode === 'alternativa' ? customPath.trim() : undefined,
        conflictPolicy,
      });
      setRestoreResult(response.result);
      setRestoreStatus(response.result.failedCount > 0 && response.result.restoredCount === 0 ? 'error' : 'done');
      onCompleteRestore(response.result);
      await onSnapshotsUpdated();
    } catch (err) {
      setRestoreError(err instanceof Error ? err.message : 'Falha ao restaurar arquivos.');
      setRestoreStatus('error');
    }
  };

  return (
    <div className="space-y-5">
      <div
        role="tablist"
        aria-label="Modo de restauração"
        className="inline-flex items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'arquivos'}
          onClick={() => setActiveTab('arquivos')}
          className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'arquivos'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Restaurar arquivos e pastas
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'novo-computador'}
          onClick={() => setActiveTab('novo-computador')}
          className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
            activeTab === 'novo-computador'
              ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Recuperação em novo computador
        </button>
      </div>

      {activeTab === 'novo-computador' ? (
        <NewPcRecoveryWizard
          localStatus={localStatus}
          snapshots={localSnapshots}
          onCreateSnapshot={onCreateSnapshot}
          onRecoveryValidated={onRecoveryValidated}
          driveStatus={driveStatus}
          onOpenGoogleLinkWizard={onOpenGoogleLinkWizard}
          onSnapshotsUpdated={onSnapshotsUpdated}
        />
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
          {/* Seleção de arquivos e ponto de restauração */}
          <section className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Assistente de restauração segura
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  Recupere arquivos íntegros diretamente do Google Drive ou do cofre local com verificação obrigatória de integridade SHA-256.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={onlyDeletedLocally}
                  onChange={(e) => setOnlyDeletedLocally(e.target.checked)}
                  className="w-4 h-4 rounded accent-blue-600"
                />
                <span>Somente excluídos localmente</span>
              </label>
            </div>

            <div className="p-5 border-b border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-4">
              <div className="flex-1 min-w-[220px]">
                <label htmlFor="restore-snapshot" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Ponto de restauração verificado
                </label>
                <select
                  id="restore-snapshot"
                  value={selectedSnapshotId}
                  onChange={(e) => setSelectedSnapshotId(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
                >
                  {verifiedSnapshots.length === 0 ? (
                    <option value="latest">Estado verificado mais recente (inventário atual)</option>
                  ) : (
                    verifiedSnapshots.map((snap) => (
                      <option key={snap.id} value={snap.id}>
                        {snap.id} — {formatDateTimeBR(snap.endedAt)} (SHA-256 verificado)
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div className="flex items-center gap-2 pt-4">
                <button
                  type="button"
                  onClick={() => setSelectedFileIds(visibleFiles.map((f) => f.id))}
                  className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
                >
                  Selecionar todos ({visibleFiles.length})
                </button>
                <span className="text-slate-300 dark:text-slate-700">|</span>
                <button
                  type="button"
                  onClick={() => setSelectedFileIds([])}
                  className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                >
                  Limpar seleção
                </button>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[460px] overflow-y-auto">
              {visibleFiles.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  Nenhum arquivo disponível para restauração neste filtro. Varra os diretórios ou execute um backup incremental primeiro.
                </div>
              ) : (
                visibleFiles.map((file) => {
                  const checked = selectedFileIds.includes(file.id);
                  return (
                    <label
                      key={file.id}
                      className="flex items-center justify-between gap-4 px-5 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer text-xs"
                    >
                      <div className="flex items-start gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleFile(file.id)}
                          className="mt-0.5 w-4 h-4 rounded accent-blue-600 shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                            {file.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                            {file.cloudPath}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                            <span>Salvo na nuvem: {formatDateTimeBR(file.lastUploadedAt)}</span>
                            <span>·</span>
                            <span>{file.versionsCount} versão(ões)</span>
                            {file.isDeletedLocally && (
                              <>
                                <span>·</span>
                                <span className="inline-flex items-center gap-1 text-teal-700 dark:text-teal-400 font-medium">
                                  <Archive className="w-3 h-3" aria-hidden="true" />
                                  Excluído localmente
                                </span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 shrink-0">
                        {formatBytes(file.sizeBytes)}
                      </span>
                    </label>
                  );
                })
              )}
            </div>
          </section>

          {/* Painel de destino e execução */}
          <aside className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] flex flex-col justify-between space-y-5">
            <div className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
                <FolderInput className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                <span>Destino e política de conflito</span>
              </div>

              <div className="space-y-2 text-xs">
                <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input
                    type="radio"
                    name="restore-dest"
                    checked={destinationMode === 'alternativa'}
                    onChange={() => setDestinationMode('alternativa')}
                    className="accent-blue-600"
                  />
                  <span>Restaurar em subpasta segura (recomendado)</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer text-slate-700 dark:text-slate-300">
                  <input
                    type="radio"
                    name="restore-dest"
                    checked={destinationMode === 'original'}
                    onChange={() => setDestinationMode('original')}
                    className="accent-blue-600"
                  />
                  <span>Restaurar na pasta original da portaria</span>
                </label>
              </div>

              {destinationMode === 'alternativa' && (
                <div>
                  <label htmlFor="restore-custom-path" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Subpasta de destino (confinada ao diretório de restauração)
                  </label>
                  <input
                    id="restore-custom-path"
                    type="text"
                    value={customPath}
                    onChange={(e) => setCustomPath(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
              )}

              <div>
                <label htmlFor="restore-conflict" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Se o arquivo já existir no destino
                </label>
                <select
                  id="restore-conflict"
                  value={conflictPolicy}
                  onChange={(e) => setConflictPolicy(e.target.value as 'manter-ambos' | 'sobrescrever' | 'ignorar')}
                  className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                >
                  <option value="manter-ambos">Manter ambos (renomear restaurado)</option>
                  <option value="sobrescrever">Sobrescrever versão local</option>
                  <option value="ignorar">Ignorar arquivos já existentes</option>
                </select>
              </div>

              <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Arquivos selecionados</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {selectedFiles.length}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500 dark:text-slate-400">Volume estimado</span>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {formatBytes(totalSelectedBytes)}
                  </span>
                </div>
              </div>

              {restoreStatus === 'running' && (
                <div className="p-3 rounded-lg bg-blue-50 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 text-xs text-blue-800 dark:text-blue-300">
                  Baixando arquivos, conferindo assinatura SHA-256 e gravando no destino...
                </div>
              )}

              {restoreError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{restoreError}</span>
                </div>
              )}

              {restoreResult && (
                <div className="p-3.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-300 space-y-2">
                  <div className="flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                    <span>
                      Restauração {restoreResult.requestId}: {restoreResult.restoredCount} restaurado(s), {restoreResult.skippedCount} ignorado(s), {restoreResult.failedCount} falha(s).
                    </span>
                  </div>
                  <div className="text-[11px] font-mono break-all opacity-90">
                    Destino: {restoreResult.destinationBase}
                  </div>
                  <ul className="space-y-1 max-h-32 overflow-y-auto text-[11px]">
                    {restoreResult.items.map((item) => (
                      <li key={item.fileId} className="flex items-center justify-between gap-2">
                        <span className="truncate font-mono">{item.fileName}</span>
                        <span className="shrink-0 font-semibold">
                          {item.status === 'restaurado'
                            ? item.sha256Verified
                              ? 'SHA-256 OK'
                              : 'Restaurado'
                            : item.status}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={selectedFiles.length === 0 || restoreStatus === 'running'}
                onClick={handleStartRestore}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white transition-colors"
              >
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                <span>{restoreStatus === 'running' ? 'Restaurando arquivos...' : 'Executar restauração verificada'}</span>
              </button>
              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                <span>Validação SHA-256 obrigatória antes da gravação no disco</span>
              </div>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}
