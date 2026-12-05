import { useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Cloud,
  CloudDownload,
  Database,
  FolderSync,
  HardDrive,
  Laptop,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type {
  DriveIntegrationStatusResponse,
  LocalEngineStatus,
  RecoveryValidationReport,
  RemoteBackupDiscoveryItem,
  SnapshotRecord,
} from '../services/localAgentClient';
import {
  downloadDriveRecoveryPackage,
  listRemoteDriveBackups,
  validateIndependentRecovery,
} from '../services/localAgentClient';
import { formatBytes, formatDateTimeBR } from '../utils/backupCalculations';

interface NewPcRecoveryWizardProps {
  localStatus: LocalEngineStatus | null;
  snapshots: SnapshotRecord[];
  onCreateSnapshot: () => Promise<void>;
  onRecoveryValidated: (report: RecoveryValidationReport) => void;
  driveStatus: DriveIntegrationStatusResponse | null;
  onOpenGoogleLinkWizard: () => void;
  onSnapshotsUpdated: () => Promise<void>;
}

const STEPS = [
  { id: 1, title: 'Novo computador', subtitle: 'Diagnóstico local' },
  { id: 2, title: 'Conta / Origem', subtitle: 'Google Drive OAuth ou Mídia' },
  { id: 3, title: 'Localizar backup', subtitle: 'Snapshot SQLite e manifesto' },
  { id: 4, title: 'Reconstruir', subtitle: 'Pastas e configurações' },
  { id: 5, title: 'Integridade', subtitle: 'Validação final' },
];

export function NewPcRecoveryWizard({
  localStatus,
  snapshots,
  onCreateSnapshot,
  onRecoveryValidated,
  driveStatus,
  onOpenGoogleLinkWizard,
  onSnapshotsUpdated,
}: NewPcRecoveryWizardProps) {
  const [step, setStep] = useState(1);
  const [sourceMode, setSourceMode] = useState<'google-drive-oauth' | 'midia-local'>('google-drive-oauth');
  const [selectedSnapshotId, setSelectedSnapshotId] = useState<string>(snapshots[0]?.id ?? '');
  const [targetBaseDir, setTargetBaseDir] = useState('C:\\Portaria\\');
  const [preserveExistingDb, setPreserveExistingDb] = useState(true);
  const [isValidating, setIsValidating] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [report, setReport] = useState<RecoveryValidationReport | null>(null);
  const [remoteItems, setRemoteItems] = useState<RemoteBackupDiscoveryItem[]>([]);
  const [isLoadingRemote, setIsLoadingRemote] = useState(false);
  const [remoteNotice, setRemoteNotice] = useState<string | null>(null);

  const effectiveSnapshotId = selectedSnapshotId || snapshots[0]?.id || '';
  const selectedSnapshot = snapshots.find((s) => s.id === effectiveSnapshotId) ?? snapshots[0] ?? null;

  const handleFetchRemoteBackups = async () => {
    setIsLoadingRemote(true);
    setRemoteNotice(null);
    setValidationError(null);
    try {
      const items = await listRemoteDriveBackups();
      setRemoteItems(items);
      if (items.length === 0) {
        setRemoteNotice('Nenhum snapshot remoto encontrado ainda na conta vinculada.');
      }
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Falha ao consultar backups no Google Drive.');
    } finally {
      setIsLoadingRemote(false);
    }
  };

  const handleDownloadRemoteSnapshot = async (item: RemoteBackupDiscoveryItem) => {
    setIsLoadingRemote(true);
    setValidationError(null);
    try {
      const matchingManifest = remoteItems.find(
        (m) =>
          m.kind === 'environment_manifest' &&
          ((item.snapshotId && m.snapshotId === item.snapshotId) ||
            m.name.replace('environment_manifest_', '') === item.name.replace('portaria_snapshot_', '').replace('.sqlite', '.json'))
      );
      const res = await downloadDriveRecoveryPackage({
        snapshotFileId: item.id,
        snapshotFileName: item.name,
        manifestFileId: matchingManifest?.id,
        manifestFileName: matchingManifest?.name,
      });
      await onSnapshotsUpdated();
      setSelectedSnapshotId(res.snapshot.id);
      setReport(res.report);
      onRecoveryValidated(res.report);
      setRemoteNotice(
        `Snapshot "${item.name}" baixado do Google Drive e validado (SQLite ${res.report.sqliteIntegrityCheck.toUpperCase()}).`
      );
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Falha ao baixar pacote do Google Drive.');
    } finally {
      setIsLoadingRemote(false);
    }
  };

  const handleRunValidation = async () => {
    if (!effectiveSnapshotId) {
      setValidationError('Gere ou selecione um snapshot consistente antes de prosseguir.');
      return;
    }
    setIsValidating(true);
    setValidationError(null);
    try {
      const result = await validateIndependentRecovery(effectiveSnapshotId);
      setReport(result);
      onRecoveryValidated(result);
      setStep(5);
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Erro ao validar o pacote de recuperação.');
    } finally {
      setIsValidating(false);
    }
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden">
      {/* Cabeçalho do assistente */}
      <div className="p-6 border-b border-slate-100 dark:border-slate-800">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Assistente de recuperação independente em novo computador
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-3xl">
              Reconstrua o aplicativo da portaria, o banco SQLite e todas as configurações em uma nova máquina Windows sem depender do computador original.
            </p>
          </div>
          <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
            Etapa {step} de {STEPS.length}
          </span>
        </div>

        {/* Barra de etapas limpa */}
        <ol className="mt-5 grid grid-cols-2 sm:grid-cols-5 gap-2">
          {STEPS.map((item) => {
            const isCurrent = step === item.id;
            const isCompleted = step > item.id;
            return (
              <li key={item.id}>
                <button
                  type="button"
                  onClick={() => {
                    if (item.id < step || (item.id === 5 && report)) setStep(item.id);
                  }}
                  disabled={item.id > step && !(item.id === 5 && report)}
                  className={`w-full text-left p-2.5 rounded-lg border transition-colors ${
                    isCurrent
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/40 dark:border-blue-500'
                      : isCompleted
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'border-slate-200/80 dark:border-slate-800 opacity-65'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <span className="font-mono">{item.id}.</span>
                    <span className="truncate">{item.title}</span>
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {item.subtitle}
                  </div>
                </button>
              </li>
            );
          })}
        </ol>
      </div>

      {/* Conteúdo da etapa ativa */}
      <div className="p-6 space-y-5 text-xs">
        {step === 1 && (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <Laptop className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  1. Diagnóstico do ambiente local no novo computador Windows
                </h3>
                <p className="text-slate-600 dark:text-slate-400 mt-1">
                  O aplicativo instalado a partir do GitHub Releases privado já inicializou o motor local SQLite em modo offline, pronto para receber os dados restaurados.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-4 rounded-lg bg-slate-50 dark:bg-slate-800/50">
              <div>
                <div className="text-slate-500 dark:text-slate-400">Motor de banco local</div>
                <div className="mt-1 font-semibold font-mono text-slate-900 dark:text-slate-100">
                  {localStatus?.engine ?? 'SQLite (node:sqlite)'} · {localStatus?.journalMode ?? 'WAL'}
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Operação sem internet</div>
                <div className="mt-1 font-semibold text-emerald-700 dark:text-emerald-400">
                  Habilitada (100% local)
                </div>
              </div>
              <div>
                <div className="text-slate-500 dark:text-slate-400">Dependência do PC original</div>
                <div className="mt-1 font-semibold text-emerald-700 dark:text-emerald-400">
                  Nenhuma (recuperação independente)
                </div>
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              2. Selecionar origem dos backups e vincular conta institucional no novo computador
            </h3>
            <p className="text-slate-600 dark:text-slate-400">
              Escolha entre autenticar a conta Google Drive institucional via OAuth 2.0 (<code className="font-mono">prompt=select_account</code>) ou restaurar offline via mídia local / HD externo.
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <label
                className={`p-4 rounded-xl border cursor-pointer transition-colors ${
                  sourceMode === 'google-drive-oauth'
                    ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="radio"
                    name="recovery-source"
                    checked={sourceMode === 'google-drive-oauth'}
                    onChange={() => setSourceMode('google-drive-oauth')}
                    className="mt-0.5 accent-blue-600"
                  />
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <Cloud className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                      <span>Google Drive Institucional (OAuth 2.0 Independente)</span>
                    </div>
                    <p className="text-slate-500 dark:text-slate-400 mt-1">
                      Abre o seletor oficial de contas do Google (<code className="font-mono">prompt=select_account</code>) para localizar snapshots SQLite e manifestos diretamente da conta institucional no novo PC.
                    </p>
                  </div>
                </div>
              </label>

              <label
                className={`p-4 rounded-xl border cursor-pointer transition-colors ${
                  sourceMode === 'midia-local'
                    ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="flex items-start gap-2.5">
                  <input
                    type="radio"
                    name="recovery-source"
                    checked={sourceMode === 'midia-local'}
                    onChange={() => setSourceMode('midia-local')}
                    className="mt-0.5 accent-blue-600"
                  />
                  <div>
                    <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      <HardDrive className="w-4 h-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                      <span>Mídia local / HD externo (100% offline)</span>
                    </div>
                    <p className="text-slate-500 dark:text-slate-400 mt-1">
                      Permite reconstruir a portaria mesmo sem internet, lendo o snapshot <code className="font-mono">.sqlite</code> e o manifesto <code className="font-mono">.json</code> localmente.
                    </p>
                  </div>
                </div>
              </label>
            </div>

            {sourceMode === 'google-drive-oauth' && (
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {driveStatus?.summary.linked
                      ? `Conta conectada: ${driveStatus.summary.accountEmail}`
                      : 'Nenhuma conta Google Drive conectada neste novo computador'}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {driveStatus?.summary.linked && driveStatus.summary.lastQuota
                      ? `Capacidade consultada: ${formatBytes(driveStatus.summary.lastQuota.totalBytes)} · Pasta: ${driveStatus.summary.targetRootFolder}`
                      : 'Clique ao lado para autenticar como Administrador com seletor de contas (sem informar senha do Google no aplicativo).'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onOpenGoogleLinkWizard}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-medium bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>{driveStatus?.summary.linked ? 'Trocar ou gerenciar conta' : 'Vincular Google Drive'}</span>
                </button>
              </div>
            )}
          </div>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  3. Localizar snapshots consistentes do SQLite e manifesto de ambiente
                </h3>
                <p className="text-slate-600 dark:text-slate-400 mt-0.5">
                  Cada snapshot foi gerado via <code className="font-mono">VACUUM INTO</code> e inclui o arquivo <code className="font-mono">environment_manifest_*.json</code> para reconstrução das pastas e políticas.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {driveStatus?.summary.linked && (
                  <button
                    type="button"
                    disabled={isLoadingRemote}
                    onClick={handleFetchRemoteBackups}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-medium disabled:opacity-50"
                  >
                    <CloudDownload className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isLoadingRemote ? 'Buscando no Drive...' : 'Buscar snapshots no Google Drive'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onCreateSnapshot}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
                >
                  <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Gerar novo snapshot local</span>
                </button>
              </div>
            </div>

            {remoteNotice && (
              <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300">
                {remoteNotice}
              </div>
            )}

            {remoteItems.filter((i) => i.kind === 'sqlite_snapshot').length > 0 && (
              <div className="p-4 rounded-xl bg-blue-50/60 dark:bg-blue-950/20 border border-blue-200 dark:border-blue-900/50 space-y-2.5">
                <div className="font-semibold text-blue-900 dark:text-blue-200">
                  Snapshots encontrados no Google Drive ({driveStatus?.summary.accountEmail})
                </div>
                {remoteItems
                  .filter((i) => i.kind === 'sqlite_snapshot')
                  .map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-blue-100 dark:border-blue-900/40"
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {item.name}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          {formatBytes(item.sizeBytes)} · Modificado em {formatDateTimeBR(item.modifiedTime)}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={isLoadingRemote}
                        onClick={() => handleDownloadRemoteSnapshot(item)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium"
                      >
                        Baixar e preparar restauração
                      </button>
                    </div>
                  ))}
              </div>
            )}

            {snapshots.length === 0 ? (
              <div className="p-6 text-center rounded-lg bg-slate-50 dark:bg-slate-800/50 text-slate-500">
                Nenhum snapshot encontrado ainda. Clique em &ldquo;Gerar novo snapshot agora&rdquo;.
              </div>
            ) : (
              <div className="space-y-2.5">
                {snapshots.map((snap) => {
                  const selected = snap.id === effectiveSnapshotId;
                  return (
                    <label
                      key={snap.id}
                      className={`block p-4 rounded-lg border cursor-pointer transition-colors ${
                        selected
                          ? 'border-blue-600 bg-blue-50/50 dark:bg-blue-950/30'
                          : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <input
                            type="radio"
                            name="selected-snapshot"
                            checked={selected}
                            onChange={() => setSelectedSnapshotId(snap.id)}
                            className="mt-1 accent-blue-600"
                          />
                          <div className="min-w-0">
                            <div className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {snap.id} · {snap.fileName}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              Manifesto: {snap.manifestFileName} · SHA-256: {snap.sha256.slice(0, 18)}…
                            </div>
                            <div className="mt-1 text-slate-600 dark:text-slate-400">
                              {snap.notes}
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono tabular-nums shrink-0">
                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {formatBytes(snap.sizeBytes)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatDateTimeBR(snap.createdAt)}
                          </div>
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-sans font-medium mt-0.5">
                            SQLite {snap.integrityStatus.toUpperCase()} · {snap.tableCount} tabelas
                          </div>
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="space-y-4">
            <div className="flex items-start gap-3">
              <FolderSync className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  4. Confirmar reconstrução de ambiente e validar pacote
                </h3>
                <p className="text-slate-600 dark:text-slate-400 mt-1">
                  O assistente verificará a assinatura criptográfica <code className="font-mono">SHA-256</code>, executará <code className="font-mono">PRAGMA integrity_check</code> no snapshot SQLite selecionado e validará o manifesto de ambiente antes de qualquer restauração definitiva.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label htmlFor="rec-target-dir" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                  Diretório raiz no novo computador Windows
                </label>
                <input
                  id="rec-target-dir"
                  type="text"
                  value={targetBaseDir}
                  onChange={(e) => setTargetBaseDir(e.target.value)}
                  className="w-full px-3 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                />
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                <div className="text-slate-500 dark:text-slate-400">Snapshot selecionado</div>
                <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {selectedSnapshot?.fileName ?? 'Nenhum'}
                </div>
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={preserveExistingDb}
                onChange={(e) => setPreserveExistingDb(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-blue-600"
              />
              <span>
                <strong>Modo seguro (não destrutivo):</strong> nunca sobrescrever nem excluir banco de dados existente sem confirmação explícita da administração.
              </span>
            </label>

            {validationError && (
              <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-300 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{validationError}</span>
              </div>
            )}
          </div>
        )}

        {step === 5 && report && (
          <div className="space-y-5">
            <div
              className={`p-4 rounded-xl border flex items-start gap-3 ${
                report.readyForProductionSwitch
                  ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/60 text-emerald-900 dark:text-emerald-200'
                  : 'bg-red-50/70 dark:bg-red-950/30 border-red-200 dark:border-red-900/60 text-red-900 dark:text-red-200'
              }`}
            >
              <ShieldCheck className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-semibold">
                  {report.readyForProductionSwitch
                    ? 'Pacote de recuperação validado com 100% de integridade'
                    : 'Atenção: inconsistência detectada no pacote de recuperação'}
                </h3>
                <p className="mt-0.5 opacity-90">
                  Verificado em {formatDateTimeBR(report.verifiedAt)} · Destino planejado:{' '}
                  <span className="font-mono">{targetBaseDir}</span> · Independente do computador original.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                <div className="text-slate-500 dark:text-slate-400">Verificação SHA-256</div>
                <div
                  className={`mt-1 font-semibold ${
                    report.sha256Match
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {report.sha256Match ? 'Assinatura idêntica' : 'Divergência detectada'}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                <div className="text-slate-500 dark:text-slate-400">SQLite integrity_check</div>
                <div className="mt-1 font-mono font-semibold text-emerald-700 dark:text-emerald-400 uppercase">
                  {report.sqliteIntegrityCheck}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                <div className="text-slate-500 dark:text-slate-400">Manifesto de ambiente</div>
                <div className="mt-1 font-semibold text-emerald-700 dark:text-emerald-400">
                  {report.manifestValid ? 'Válido e sanitizado' : 'Incompleto'}
                </div>
              </div>
              <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-800/50">
                <div className="text-slate-500 dark:text-slate-400">Tabelas validadas</div>
                <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {report.restorableTables.length} tabelas
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  <Database className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  <span>Tabelas SQLite verificadas no snapshot</span>
                </div>
                <ul className="space-y-1.5 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  {report.restorableTables.map((tbl) => (
                    <li key={tbl.name} className="flex justify-between">
                      <span>{tbl.name}</span>
                      <span className="tabular-nums text-slate-500">{tbl.rows} registro(s)</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800">
                <div className="flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100 mb-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  <span>Pastas Windows mapeadas para reconstrução</span>
                </div>
                <ul className="space-y-1 font-mono text-[11px] text-slate-700 dark:text-slate-300">
                  {report.watchedFoldersToRecreate.map((folder) => (
                    <li key={folder}>{folder}</li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Rodapé de navegação do assistente */}
      <div className="px-6 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={step === 1}
          onClick={() => setStep((s) => Math.max(1, s - 1))}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800"
        >
          <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
          <span>Voltar</span>
        </button>

        <div className="flex items-center gap-2">
          {step < 4 && (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(4, s + 1))}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors"
            >
              <span>Avançar</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
          {step === 4 && (
            <button
              type="button"
              disabled={isValidating}
              onClick={handleRunValidation}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-colors"
            >
              <ShieldCheck className="w-4 h-4" aria-hidden="true" />
              <span>{isValidating ? 'Validando integridade...' : 'Validar restauração e integridade'}</span>
            </button>
          )}
          {step === 5 && (
            <button
              type="button"
              onClick={() => {
                setReport(null);
                setStep(1);
              }}
              className="px-4 py-2 rounded-lg text-xs font-medium bg-slate-900 dark:bg-blue-600 text-white"
            >
              Iniciar nova verificação
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
