import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Cloud,
  FolderCog,
  HardDrive,
  Laptop,
  Plus,
  RotateCcw,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import type { LocalAdminConfig, LocalEngineStatus } from '../services/localAgentClient';

interface InitialSetupWizardProps {
  open: boolean;
  onClose: () => void;
  localStatus: LocalEngineStatus | null;
  localConfig: LocalAdminConfig | null;
  onSaveConfig: (payload: {
    condominiumName: string;
    workstationName: string;
    watchedWindowsFolders: string[];
    targetRootFolder: string;
    plannedAccountLabel: string;
    markSetupCompleted: boolean;
  }) => Promise<void>;
  onCreateSnapshot: () => Promise<void>;
  onOpenRecoveryWizard: () => void;
  onOpenGoogleLinkWizard?: () => void;
  isAdminAuthenticated: boolean;
  onRequestAdminUnlock: () => void;
}

const DEFAULT_FOLDERS = [
  'C:\\Portaria\\BancoDados\\',
  'C:\\Portaria\\Visitantes\\',
  'C:\\Portaria\\CFTV_Eventos\\',
  'C:\\Portaria\\Financeiro\\',
  'C:\\Portaria\\Atas_Assembleias\\',
  'C:\\Portaria\\Encomendas\\',
];

export function InitialSetupWizard({
  open,
  onClose,
  localStatus,
  localConfig,
  onSaveConfig,
  onCreateSnapshot,
  onOpenRecoveryWizard,
  onOpenGoogleLinkWizard,
  isAdminAuthenticated,
  onRequestAdminUnlock,
}: InitialSetupWizardProps) {
  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);
  const [condominiumName, setCondominiumName] = useState(
    localConfig?.condominiumName ?? 'CondoGuard Portaria'
  );
  const [workstationName, setWorkstationName] = useState(
    localConfig?.workstationName ?? 'PORTARIA-WIN-01'
  );
  const [folders, setFolders] = useState<string[]>(
    localConfig?.watchedWindowsFolders?.length ? localConfig.watchedWindowsFolders : DEFAULT_FOLDERS
  );
  const [newFolderInput, setNewFolderInput] = useState('');
  const [targetRootFolder, setTargetRootFolder] = useState(
    localConfig?.googleDrivePrep.targetRootFolder ?? 'CondoGuard Portaria - Backups'
  );
  const [plannedAccountLabel, setPlannedAccountLabel] = useState(
    localConfig?.googleDrivePrep.plannedAccountLabel ?? ''
  );
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setStep(1);
    setSavedSuccess(false);
    setSaveError(null);
    if (!localConfig) return;
    setCondominiumName(localConfig.condominiumName);
    setWorkstationName(localConfig.workstationName);
    setFolders(
      localConfig.watchedWindowsFolders.length > 0 ? localConfig.watchedWindowsFolders : DEFAULT_FOLDERS
    );
    setTargetRootFolder(localConfig.googleDrivePrep.targetRootFolder);
    setPlannedAccountLabel(localConfig.googleDrivePrep.plannedAccountLabel);
    // Sincroniza apenas quando o modal é aberto, sem zerar o estado de sucesso ao salvar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open) return null;

  const handleAddFolder = () => {
    const cleaned = newFolderInput.trim();
    if (!cleaned) return;
    if (!folders.includes(cleaned)) {
      setFolders((prev) => [...prev, cleaned]);
    }
    setNewFolderInput('');
  };

  const handleRemoveFolder = (folder: string) => {
    if (folders.length <= 1) return;
    setFolders((prev) => prev.filter((item) => item !== folder));
  };

  const handleFinishSetup = async (generateInitialSnapshot: boolean) => {
    if (!isAdminAuthenticated) {
      setSaveError('A gravação da configuração inicial exige desbloqueio como Gerente / Administrador.');
      return;
    }
    setIsSaving(true);
    setSaveError(null);
    try {
      await onSaveConfig({
        condominiumName: condominiumName.trim() || 'CondoGuard Portaria',
        workstationName: workstationName.trim() || 'PORTARIA-WIN-01',
        watchedWindowsFolders: folders,
        targetRootFolder: targetRootFolder.trim() || 'CondoGuard Portaria - Backups',
        plannedAccountLabel: plannedAccountLabel.trim(),
        markSetupCompleted: true,
      });
      if (generateInitialSnapshot) {
        await onCreateSnapshot();
      }
      setSavedSuccess(true);
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Não foi possível gravar as configurações no banco SQLite local.'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const steps = [
    { id: 1 as const, title: 'Ambiente local', desc: 'Offline e SQLite' },
    { id: 2 as const, title: 'Diretórios', desc: 'Pastas monitoradas' },
    { id: 3 as const, title: 'Google Drive', desc: 'Pasta de destino' },
    { id: 4 as const, title: 'Confirmar', desc: 'Salvar no SQLite' },
  ];

  const activeModeLabel = localStatus?.backupMode ?? 'producao';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="initial-setup-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Laptop className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="initial-setup-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Assistente de configuração inicial — CondoGuard Portaria
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Configure o ambiente local Windows e o diretório destino dos backups no Google Drive.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar assistente de configuração inicial"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Stepper */}
        <div className="px-6 pt-4 pb-2">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {steps.map((item) => {
              const active = step === item.id;
              const completed = step > item.id || savedSuccess;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => !savedSuccess && setStep(item.id)}
                  className={`text-left p-2.5 rounded-lg border transition-colors ${
                    active
                      ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/35'
                      : completed
                        ? 'border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-800'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {item.id}. {item.title}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">{item.desc}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Body */}
        <div className="px-6 py-5 space-y-5">
          {step === 1 && (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5">
                <Building2 className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    1. Identificação do posto da portaria e perfil offline
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    O aplicativo opera localmente com SQLite em modo WAL, sem Firebase, servidores externos ou custos fixos.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label htmlFor="setup-condo-name" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nome do condomínio
                  </label>
                  <input
                    id="setup-condo-name"
                    type="text"
                    value={condominiumName}
                    onChange={(e) => setCondominiumName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="setup-workstation" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Identificação do computador Windows
                  </label>
                  <input
                    id="setup-workstation"
                    type="text"
                    value={workstationName}
                    onChange={(e) => setWorkstationName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Modo de operação</div>
                  <div className="mt-1 font-mono font-semibold text-blue-700 dark:text-blue-400">
                    BACKUP_MODE={activeModeLabel}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Agente local Windows</div>
                  <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                    HOST={localStatus?.windowsAgentHost ?? '127.0.0.1'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Banco local</div>
                  <div className="mt-1 font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                    {localStatus ? `${localStatus.engine} · ${localStatus.journalMode}` : 'SQLite · WAL'}
                  </div>
                </div>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5">
                <FolderCog className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    2. Diretórios locais automáticos e pastas monitoradas do Windows
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Os diretórios internos do SQLite e de snapshots são criados automaticamente. Personalize abaixo as pastas da portaria incluídas no backup incremental.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">
                    PORTARIA_DATA_DIR &amp; PORTARIA_DB_PATH {localStatus?.existingDbPreserved ? '(banco preservado)' : '(automático)'}
                  </div>
                  <div className="mt-0.5 font-mono text-slate-900 dark:text-slate-100 break-all">
                    {localStatus?.dbPathDisplay ?? 'C:/CondoGuard/Dados/portaria.db'}
                  </div>
                </div>
                <div>
                  <div className="text-slate-500 dark:text-slate-400">PORTARIA_SNAPSHOTS_DIR &amp; PORTARIA_RESTORE_DIR</div>
                  <div className="mt-0.5 font-mono text-slate-900 dark:text-slate-100 break-all">
                    {localStatus?.snapshotsDirDisplay ?? 'C:/CondoGuard/Snapshots'} · {localStatus?.restoreStagingDirDisplay ?? 'C:/CondoGuard/Restauracao'}
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Pastas Windows monitoradas ({folders.length})
                </div>
                <div className="max-h-40 overflow-y-auto space-y-1.5 pr-1">
                  {folders.map((folder) => (
                    <div
                      key={folder}
                      className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800/50 border border-slate-200/80 dark:border-slate-800 text-xs"
                    >
                      <span className="font-mono text-slate-800 dark:text-slate-200 truncate">{folder}</span>
                      <button
                        type="button"
                        disabled={folders.length <= 1}
                        onClick={() => handleRemoveFolder(folder)}
                        aria-label={`Remover pasta ${folder}`}
                        className="text-slate-400 hover:text-red-600 disabled:opacity-30"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Ex.: C:\Portaria\Documentos_Sindico\"
                    value={newFolderInput}
                    onChange={(e) => setNewFolderInput(e.target.value)}
                    className="flex-1 px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={handleAddFolder}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg text-xs font-medium bg-slate-900 dark:bg-slate-700 text-white hover:opacity-90 whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Adicionar</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <div className="flex items-start gap-2.5">
                <Cloud className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    3. Pasta de destino no Google Drive institucional
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Defina o nome da pasta raiz criada na conta institucional de 2 TB. A vinculação OAuth 2.0 independente é realizada pela área administrativa com <code className="font-mono">prompt=select_account</code>.
                  </p>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-blue-50/70 dark:bg-blue-950/25 border border-blue-200/80 dark:border-blue-900/50 text-xs text-blue-900 dark:text-blue-200 space-y-1">
                <div className="font-semibold">Autenticação separada da conta de desenvolvimento</div>
                <p>
                  Nenhuma senha é digitada neste aplicativo e a conta do navegador nunca é vinculada automaticamente. O administrador escolhe a conta institucional diretamente na tela oficial do Google.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                <div>
                  <label htmlFor="setup-cloud-folder" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Pasta destino permanente no Google Drive
                  </label>
                  <input
                    id="setup-cloud-folder"
                    type="text"
                    value={targetRootFolder}
                    onChange={(e) => setTargetRootFolder(e.target.value)}
                    className="w-full px-3 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="setup-planned-account" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    E-mail da conta institucional (opcional)
                  </label>
                  <input
                    id="setup-planned-account"
                    type="text"
                    placeholder="Opcional — usado apenas como referência local"
                    value={plannedAccountLabel}
                    onChange={(e) => setPlannedAccountLabel(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {onOpenGoogleLinkWizard && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Para configurar <code className="font-mono">GOOGLE_DRIVE_CLIENT_ID</code>, <code className="font-mono">GOOGLE_DRIVE_REDIRECT_URI</code> e vincular agora:
                  </span>
                  <button
                    type="button"
                    onClick={onOpenGoogleLinkWizard}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white"
                  >
                    <Cloud className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Abrir Assistente OAuth (Vincular Google Drive)</span>
                  </button>
                </div>
              )}
            </div>
          )}

          {step === 4 && (
            <div className="space-y-4">
              {!savedSuccess ? (
                <>
                  <div className="flex items-start gap-2.5">
                    <HardDrive className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" aria-hidden="true" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        4. Revisar e gravar configuração inicial no SQLite local
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        As preferências abaixo serão salvas no banco local SQLite e incluídas no próximo manifesto sanitizado para recuperação independente em outro computador.
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 text-xs">
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Condomínio:</span>
                      <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{condominiumName}</div>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Posto Windows:</span>
                      <div className="font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{workstationName}</div>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Modo e agente:</span>
                      <div className="font-mono font-semibold text-blue-700 dark:text-blue-400 mt-0.5">
                        BACKUP_MODE={activeModeLabel} · HOST={localStatus?.windowsAgentHost ?? '127.0.0.1'}
                      </div>
                    </div>
                    <div>
                      <span className="text-slate-500 dark:text-slate-400">Pastas monitoradas / Destino:</span>
                      <div className="font-mono text-slate-900 dark:text-slate-100 mt-0.5">
                        {folders.length} pastas → {targetRootFolder}
                      </div>
                    </div>
                  </div>

                  {saveError && (
                    <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-xs text-red-700 dark:text-red-300">
                      {saveError}
                    </div>
                  )}
                </>
              ) : (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 space-y-3">
                  <div className="flex items-start gap-2.5">
                    <ShieldCheck className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <div className="text-sm font-semibold text-emerald-900 dark:text-emerald-200">
                        Configuração inicial salva no banco SQLite local
                      </div>
                      <p className="text-xs text-emerald-800 dark:text-emerald-300 mt-0.5">
                        Ambiente local configurado com segurança. Vincule a conta Google institucional na área administrativa quando desejar iniciar os envios em nuvem.
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenRecoveryWizard();
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-slate-900 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                      <span>Abrir assistente de recuperação em novo PC</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          {!savedSuccess ? (
            <>
              <button
                type="button"
                disabled={step === 1 || isSaving}
                onClick={() => setStep((s) => (s > 1 ? ((s - 1) as 1 | 2 | 3 | 4) : s))}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 disabled:opacity-40"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Voltar</span>
              </button>

              {step < 4 ? (
                <button
                  type="button"
                  onClick={() => setStep((s) => (s < 4 ? ((s + 1) as 1 | 2 | 3 | 4) : s))}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white"
                >
                  <span>Avançar</span>
                  <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              ) : !isAdminAuthenticated ? (
                <button
                  type="button"
                  onClick={onRequestAdminUnlock}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white"
                >
                  <span>Autenticar como Administrador para salvar</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleFinishSetup(false)}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50"
                  >
                    Salvar apenas configuração
                  </button>
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={() => handleFinishSetup(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{isSaving ? 'Salvando...' : 'Salvar e gerar snapshot inicial'}</span>
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="w-full flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-lg text-xs font-medium bg-slate-900 dark:bg-blue-600 text-white"
              >
                Concluir e voltar ao painel
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
