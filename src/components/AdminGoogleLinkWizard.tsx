import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Copy,
  ExternalLink,
  FlaskConical,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlink,
  UserCheck,
  X,
} from 'lucide-react';
import {
  cancelGoogleOAuthLink,
  confirmGoogleOAuthLink,
  disconnectGoogleDriveAccount,
  pollGoogleOAuthFlow,
  refreshLiveDriveQuota,
  runDriveFictitiousIncrementalTest,
  runFullDriveConnectionValidation,
  saveGoogleOAuthConfiguration,
  setRealDriveBackupAuthorized,
  setupInitialAdminPin,
  startGoogleOAuthFlow,
  unlockAdminSession,
  type AdminSessionStatus,
  type DriveConnectionValidationReport,
  type DriveIntegrationStatusResponse,
  type FictitiousIncrementalTestResult,
  type LocalEngineStatus,
  type OAuthFlowPublicState,
} from '../services/localAgentClient';
import { formatBytes, formatDateTimeBR, formatPercent } from '../utils/backupCalculations';

interface AdminGoogleLinkWizardProps {
  open: boolean;
  onClose: () => void;
  adminStatus: AdminSessionStatus | null;
  driveStatus: DriveIntegrationStatusResponse | null;
  localStatus?: LocalEngineStatus | null;
  onAdminStatusChanged: (status: AdminSessionStatus) => void;
  onDriveStateUpdated: () => Promise<void>;
  onTestResultReported: (result: FictitiousIncrementalTestResult) => void;
}

export function AdminGoogleLinkWizard({
  open,
  onClose,
  adminStatus,
  driveStatus,
  localStatus,
  onAdminStatusChanged,
  onDriveStateUpdated,
  onTestResultReported,
}: AdminGoogleLinkWizardProps) {
  const [pinInput, setPinInput] = useState('');
  const [operatorNameInput, setOperatorNameInput] = useState('Carlos Mendes (Gerente Predial)');
  const [authError, setAuthError] = useState<string | null>(null);
  const [isUnlocking, setIsUnlocking] = useState(false);

  const [institutionalEmail, setInstitutionalEmail] = useState('');
  const [clientIdInput, setClientIdInput] = useState('');
  const [clientSecretInput, setClientSecretInput] = useState('');
  const [redirectUriInput, setRedirectUriInput] = useState('');
  const [targetFolderInput, setTargetFolderInput] = useState('CondoGuard Portaria - Backups');
  const [showCloudConsoleGuide, setShowCloudConsoleGuide] = useState(false);
  const [flow, setFlow] = useState<OAuthFlowPublicState | null>(null);
  const [flowError, setFlowError] = useState<string | null>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [copiedUri, setCopiedUri] = useState(false);

  const [pendingActionConfirm, setPendingActionConfirm] = useState<
    null | 'validate-full' | 'test-fictitious' | 'authorize-real' | 'disconnect'
  >(null);
  const [includeModifiedInTest, setIncludeModifiedInTest] = useState(true);
  const [lastTestResult, setLastTestResult] = useState<FictitiousIncrementalTestResult | null>(null);
  const [lastValidationReport, setLastValidationReport] = useState<DriveConnectionValidationReport | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setAuthError(null);
    setFlowError(null);
    setStatusNotice(null);
    setPendingActionConfirm(null);
    setRedirectUriInput(
      driveStatus?.summary.customRedirectUri || driveStatus?.redirectUriSuggestion || `${window.location.origin}/api/oauth/google/callback`
    );
    setTargetFolderInput(driveStatus?.summary.targetRootFolder || 'CondoGuard Portaria - Backups');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Polling + BroadcastChannel quando aguardando retorno do Google OAuth 2.0
  useEffect(() => {
    if (!open || !flow || flow.status !== 'awaiting_google') return;

    let cancelled = false;
    const checkFlow = async () => {
      try {
        const updated = await pollGoogleOAuthFlow(flow.flowId);
        if (!cancelled) {
          setFlow(updated);
          if (updated.status === 'error' && updated.errorMessage) {
            setFlowError(updated.errorMessage);
          }
        }
      } catch {
        // aguarda próxima tentativa
      }
    };

    const interval = window.setInterval(() => {
      void checkFlow();
    }, 1500);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel('condoguard-oauth');
      bc.onmessage = (ev: MessageEvent<{ flowId?: string }>) => {
        if (ev.data?.flowId === flow.flowId) {
          void checkFlow();
        }
      };
    }

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      bc?.close();
    };
  }, [open, flow]);

  if (!open) return null;

  const isAdminUnlocked = Boolean(adminStatus?.isAdminAuthenticated);
  const isLinked = Boolean(driveStatus?.summary.linked);

  const handleAdminAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setIsUnlocking(true);
    try {
      if (adminStatus?.adminPinConfigured) {
        const res = await unlockAdminSession(pinInput, operatorNameInput);
        onAdminStatusChanged(res.status);
      } else {
        const res = await setupInitialAdminPin(pinInput, operatorNameInput);
        onAdminStatusChanged(res.status);
      }
      setPinInput('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Falha na autenticação administrativa.');
    } finally {
      setIsUnlocking(false);
    }
  };

  const handleSaveOAuthConfigOnly = async () => {
    setFlowError(null);
    setStatusNotice(null);
    setIsBusy(true);
    try {
      const saved = await saveGoogleOAuthConfiguration({
        clientId: clientIdInput.trim() || undefined,
        clientSecret: clientSecretInput.trim() || undefined,
        redirectUri: redirectUriInput.trim(),
        targetFolder: targetFolderInput.trim() || 'CondoGuard Portaria - Backups',
      });
      setClientSecretInput('');
      setStatusNotice(
        `Configuração OAuth salva localmente: pasta destino "${saved.targetRootFolder}" e Redirect URI "${saved.effectiveRedirectUri}".`
      );
      await onDriveStateUpdated();
    } catch (err) {
      setFlowError(err instanceof Error ? err.message : 'Não foi possível salvar a configuração OAuth.');
    } finally {
      setIsBusy(false);
    }
  };

  const handlePrepareOAuthUrl = async () => {
    setFlowError(null);
    setStatusNotice(null);
    setIsBusy(true);
    try {
      const created = await startGoogleOAuthFlow({
        institutionalEmail: institutionalEmail.trim() || undefined,
        clientId: clientIdInput.trim() || undefined,
        clientSecret: clientSecretInput.trim() || undefined,
        redirectUri: redirectUriInput.trim() || undefined,
        targetFolder: targetFolderInput.trim() || undefined,
        origin: window.location.origin,
      });
      setClientSecretInput('');
      setFlow(created);
    } catch (err) {
      setFlowError(err instanceof Error ? err.message : 'Não foi possível preparar a sessão OAuth 2.0.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleConfirmPendingLink = async () => {
    if (!flow) return;
    setIsBusy(true);
    setFlowError(null);
    try {
      const confirmed = await confirmGoogleOAuthLink(flow.flowId);
      setFlow(null);
      setStatusNotice(
        confirmed.targetFolderId
          ? `Conta institucional ${confirmed.linkedEmail} vinculada! Pasta "${confirmed.targetFolderName}" criada/registrada automaticamente (ID: ${confirmed.targetFolderId}). Execute agora a validação completa com arquivos de teste.`
          : `Conta institucional ${confirmed.linkedEmail} vinculada! ${confirmed.folderProvisionError ? `Aviso ao criar pasta automaticamente: ${confirmed.folderProvisionError}` : 'Execute a validação com arquivos de teste antes de autorizar os backups reais.'}`
      );
      await onDriveStateUpdated();
    } catch (err) {
      setFlowError(err instanceof Error ? err.message : 'Erro ao confirmar vinculação.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCancelFlow = async () => {
    if (!flow) return;
    setIsBusy(true);
    try {
      await cancelGoogleOAuthLink(flow.flowId);
      setFlow(null);
      setStatusNotice('Solicitação de vinculação cancelada com segurança.');
    } finally {
      setIsBusy(false);
    }
  };

  const handleCopyRedirectUri = async () => {
    const uriToCopy = redirectUriInput.trim() || driveStatus?.redirectUriSuggestion;
    if (!uriToCopy) return;
    try {
      await navigator.clipboard.writeText(uriToCopy);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 2500);
    } catch {
      // ignora erro de área de transferência
    }
  };

  const handleExecuteConfirmedAction = async () => {
    if (!pendingActionConfirm) return;
    setIsBusy(true);
    setFlowError(null);
    try {
      if (pendingActionConfirm === 'validate-full') {
        const report = await runFullDriveConnectionValidation();
        setLastValidationReport(report);
        setStatusNotice(
          report.overallPassed
            ? `Validação completa aprovada em ${report.accountEmail}: pasta ${report.targetRootFolder} criada/localizada, round-trip SHA-256 exato e renovação OAuth verificada.`
            : `Validação concluída com alertas: ${report.errors.join(' | ')}`
        );
        await onDriveStateUpdated();
      } else if (pendingActionConfirm === 'test-fictitious') {
        const result = await runDriveFictitiousIncrementalTest(includeModifiedInTest);
        setLastTestResult(result);
        onTestResultReported(result);
        setStatusNotice(
          `Teste com arquivos de validação concluído: ${result.uploadedCount} enviado(s), ${result.skippedIdenticalCount} idêntico(s) preservado(s), pasta remota atualizada.`
        );
        await onDriveStateUpdated();
      } else if (pendingActionConfirm === 'authorize-real') {
        await setRealDriveBackupAuthorized(true);
        setStatusNotice('Backups reais autorizados pelo administrador na conta institucional vinculada.');
        await onDriveStateUpdated();
      } else if (pendingActionConfirm === 'disconnect') {
        await disconnectGoogleDriveAccount();
        setFlow(null);
        setLastTestResult(null);
        setLastValidationReport(null);
        setStatusNotice('Conta Google Drive desconectada e tokens removidos do cofre local.');
        await onDriveStateUpdated();
      }
    } catch (err) {
      setFlowError(err instanceof Error ? err.message : 'Erro ao executar operação administrativa.');
    } finally {
      setPendingActionConfirm(null);
      setIsBusy(false);
    }
  };

  const handleRefreshLiveQuota = async () => {
    setIsBusy(true);
    setFlowError(null);
    try {
      const live = await refreshLiveDriveQuota();
      setStatusNotice(
        `Capacidade atualizada diretamente do Google Drive (${live.accountEmail}): ${formatBytes(live.quota.totalBytes)} totais.${live.tokenRefreshed ? ' Autorização renovada automaticamente.' : ''}`
      );
      await onDriveStateUpdated();
    } catch (err) {
      setFlowError(err instanceof Error ? err.message : 'Erro ao consultar capacidade real.');
    } finally {
      setIsBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/65 p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="google-link-wizard-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-xl overflow-hidden my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-blue-600 text-white flex items-center justify-center shrink-0">
              <Cloud className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h2 id="google-link-wizard-title" className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Assistente Administrativo — Vinculação Google Drive (OAuth 2.0 Independente)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Seleção explícita da conta institucional de armazenamento (<code className="font-mono">prompt=select_account</code>) sem vínculo automático com a conta do navegador ou do AI Studio.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar assistente de vinculação Google Drive"
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5 text-xs max-h-[78vh] overflow-y-auto">
          {/* Bloqueio estrito para Porteiro: somente Gerente/Administrador */}
          {!isAdminUnlocked ? (
            <form onSubmit={handleAdminAuthSubmit} className="space-y-4">
              <div className="p-4 rounded-xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/50 flex items-start gap-3">
                <Lock className="w-5 h-5 text-amber-700 dark:text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  <div className="font-semibold text-amber-900 dark:text-amber-200">
                    Acesso restrito ao Gerente ou Administrador
                  </div>
                  <p className="text-amber-800 dark:text-amber-300 mt-1 leading-relaxed">
                    Porteiros podem acompanhar o status da portaria normalmente, mas apenas o administrador pode vincular, trocar ou desconectar a conta Google Drive institucional. Nunca informe a senha da conta Google aqui — utilize apenas o PIN administrativo local.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label htmlFor="admin-operator-name" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    Nome do gerente / administrador
                  </label>
                  <input
                    id="admin-operator-name"
                    type="text"
                    value={operatorNameInput}
                    onChange={(e) => setOperatorNameInput(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label htmlFor="admin-pin-input" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                    {adminStatus?.adminPinConfigured
                      ? 'PIN administrativo local'
                      : 'Definir PIN administrativo local (primeiro acesso)'}
                  </label>
                  <input
                    id="admin-pin-input"
                    type="password"
                    required
                    minLength={4}
                    maxLength={32}
                    placeholder="Mínimo 4 caracteres"
                    value={pinInput}
                    onChange={(e) => setPinInput(e.target.value)}
                    className="w-full px-3 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {authError && (
                <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300">
                  {authError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isUnlocking || pinInput.trim().length < 4}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
                >
                  <KeyRound className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {adminStatus?.adminPinConfigured
                      ? 'Desbloquear área administrativa'
                      : 'Salvar PIN local e continuar'}
                  </span>
                </button>
              </div>
            </form>
          ) : (
            <>
              {statusNotice && (
                <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-emerald-800 dark:text-emerald-300 flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{statusNotice}</span>
                </div>
              )}

              {flowError && (
                <div className="p-3.5 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/50 text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  <span>{flowError}</span>
                </div>
              )}

              {/* Tela de confirmação obrigatória pós-autenticação Google (antes de gravar vínculo definitivo) */}
              {flow?.status === 'awaiting_confirmation' && flow.pendingAccount ? (
                <div className="p-5 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/60 space-y-4">
                  <div className="flex items-start gap-3">
                    <UserCheck className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        Confirme a conta autenticada antes de concluir a vinculação
                      </h3>
                      <p className="text-slate-600 dark:text-slate-300 mt-0.5">
                        O Google retornou os dados reais abaixo. Verifique se este é exatamente o e-mail da conta institucional de armazenamento (e não sua conta pessoal ou de desenvolvimento).
                      </p>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">E-mail autenticado no Google</div>
                      <div className="mt-1 font-mono font-bold text-slate-900 dark:text-slate-100 break-all">
                        {flow.pendingAccount.accountEmail}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {flow.pendingAccount.accountDisplayName}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500 dark:text-slate-400">Capacidade real consultada</div>
                      <div className="mt-1 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {flow.pendingAccount.quota.isUnlimited
                          ? 'Armazenamento ilimitado'
                          : `${formatBytes(flow.pendingAccount.quota.totalBytes)} totais`}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Em uso: {formatBytes(flow.pendingAccount.quota.usedBytes)} (
                        {formatPercent(flow.pendingAccount.quota.usedPercent)})
                      </div>
                    </div>
                  </div>

                  {flow.pendingAccount.matchesExpectedEmail === false && (
                    <div className="p-3 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200 flex items-start gap-2">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>
                        Atenção: o e-mail autenticado ({flow.pendingAccount.accountEmail}) é diferente do e-mail institucional informado ({flow.pendingAccount.institutionalEmailExpected}). Clique em &ldquo;Trocar conta&rdquo; se selecionou a conta errada.
                      </span>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleCancelFlow}
                      className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handlePrepareOAuthUrl}
                      className="px-3.5 py-2 rounded-lg border border-blue-300 dark:border-blue-800 text-blue-700 dark:text-blue-300 font-medium"
                    >
                      Trocar conta
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || flow.pendingAccount.matchesExpectedEmail === false}
                      onClick={handleConfirmPendingLink}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg font-medium bg-emerald-600 hover:bg-emerald-700 text-white"
                    >
                      <CheckCircle2 className="w-4 h-4" aria-hidden="true" />
                      <span>Confirmar vinculação definitiva</span>
                    </button>
                  </div>
                </div>
              ) : null}

              {/* Status da conta vinculada (quando já confirmada) */}
              {isLinked && driveStatus && (
                <div className="p-5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-semibold">
                        <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                        <span>Conta Google institucional vinculada (ativa para todos os porteiros)</span>
                      </div>
                      <div className="mt-1 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                        {driveStatus.summary.accountEmail}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        Proteção de tokens: {driveStatus.vault.protectionMechanism} ·{' '}
                        {driveStatus.vault.autoRenewEnabled
                          ? 'Renovação automática ativa'
                          : 'Renovação manual'}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleRefreshLiveQuota}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} aria-hidden="true" />
                        <span>Consultar cota real</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setPendingActionConfirm('disconnect')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-200 dark:border-red-900/60 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30"
                      >
                        <Unlink className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Desconectar</span>
                      </button>
                    </div>
                  </div>

                  {driveStatus.summary.lastQuota && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Capacidade real</div>
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                          {driveStatus.summary.lastQuota.isUnlimited
                            ? 'Ilimitado'
                            : formatBytes(driveStatus.summary.lastQuota.totalBytes)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Espaço utilizado</div>
                        <div className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                          {formatBytes(driveStatus.summary.lastQuota.usedBytes)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Pasta destino</div>
                        <div className="font-mono text-slate-900 dark:text-slate-100 truncate mt-0.5" title={driveStatus.summary.targetRootFolder}>
                          {driveStatus.summary.targetRootFolder}
                        </div>
                        {driveStatus.summary.targetFolderId && (
                          <div className="text-[10px] font-mono text-slate-400 truncate">
                            ID: {driveStatus.summary.targetFolderId}
                          </div>
                        )}
                      </div>
                      <div>
                        <div className="text-slate-500 dark:text-slate-400">Backups reais</div>
                        <div
                          className={`font-semibold mt-0.5 ${
                            driveStatus.summary.realBackupAuthorized
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {driveStatus.summary.realBackupAuthorized
                            ? 'Autorizados pelo admin'
                            : 'Aguardando autorização (somente arquivos de teste)'}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Validação completa round-trip + testes incrementais com arquivos de teste */}
                  <div className="space-y-3 pt-2 border-t border-slate-200 dark:border-slate-700">
                    <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeModifiedInTest}
                        onChange={(e) => setIncludeModifiedInTest(e.target.checked)}
                        className="w-4 h-4 rounded accent-blue-600"
                      />
                      <span>Incluir arquivo modificado no próximo teste incremental de validação</span>
                    </label>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setPendingActionConfirm('validate-full')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-medium bg-indigo-600 hover:bg-indigo-700 text-white"
                      >
                        <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Executar validação completa (arquivos de teste)</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setPendingActionConfirm('test-fictitious')}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-medium bg-blue-600 hover:bg-blue-700 text-white"
                      >
                        <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>Testar backup incremental (arquivos de teste)</span>
                      </button>
                      {!driveStatus.summary.realBackupAuthorized && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setPendingActionConfirm('authorize-real')}
                          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg font-medium bg-emerald-600 hover:bg-emerald-700 text-white"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Confirmar e autorizar backups reais</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* Confirmação explícita antes de mutações no Google Drive */}
              {pendingActionConfirm && (
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/35 border border-amber-300 dark:border-amber-800 space-y-3">
                  <div className="flex items-start gap-2.5 text-amber-900 dark:text-amber-200">
                    <ShieldAlert className="w-5 h-5 shrink-0 mt-0.5" aria-hidden="true" />
                    <div>
                      <div className="font-semibold">
                        {pendingActionConfirm === 'validate-full' &&
                          'Executar validação completa da conexão com o Google Drive?'}
                        {pendingActionConfirm === 'test-fictitious' &&
                          'Confirmar envio de arquivos de teste incremental no Google Drive?'}
                        {pendingActionConfirm === 'authorize-real' &&
                          'Confirmar autorização administrativa para backups reais?'}
                        {pendingActionConfirm === 'disconnect' &&
                          'Confirmar desconexão da conta Google Drive vinculada?'}
                      </div>
                      <p className="mt-1 opacity-90">
                        {pendingActionConfirm === 'validate-full' &&
                          `Verifica identidade e cota real em ${driveStatus?.summary.accountEmail}, cria/localiza a pasta "${driveStatus?.summary.targetRootFolder}", realiza upload e download byte a byte (SHA-256), valida 3 casos incrementais (idêntico, novo e modificado) e testa a renovação automática do token. Nenhum dado real de moradores é enviado.`}
                        {pendingActionConfirm === 'test-fictitious' &&
                          `Serão criados/atualizados apenas arquivos de teste na subpasta "${driveStatus?.summary.targetRootFolder}_Testes" da conta ${driveStatus?.summary.accountEmail}. Nenhum dado real de moradores será enviado.`}
                        {pendingActionConfirm === 'authorize-real' &&
                          `Ao confirmar, snapshots SQLite consistentes e pastas monitoradas da portaria poderão ser enviados para ${driveStatus?.summary.accountEmail}.`}
                        {pendingActionConfirm === 'disconnect' &&
                          'Os tokens criptografados locais serão apagados e revogados, retornando o sistema ao estado Aguardando vinculação.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setPendingActionConfirm(null)}
                      className="px-3 py-1.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-900 dark:text-amber-200"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={handleExecuteConfirmedAction}
                      className="px-3.5 py-1.5 rounded-lg font-medium bg-slate-900 dark:bg-blue-600 text-white"
                    >
                      {isBusy ? 'Executando...' : 'Confirmar e prosseguir'}
                    </button>
                  </div>
                </div>
              )}

              {/* Relatório completo de validação round-trip */}
              {lastValidationReport && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-3 bg-slate-50/70 dark:bg-slate-800/40">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Relatório de Validação Completa ({lastValidationReport.runId})
                    </div>
                    <span
                      className={`px-2 py-0.5 rounded font-semibold text-[11px] ${
                        lastValidationReport.overallPassed
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300'
                      }`}
                    >
                      {lastValidationReport.overallPassed ? 'Aprovado em todas as etapas' : 'Com falhas'}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[11px]">
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        1. Identidade &amp; Pasta Destino
                      </div>
                      <div className="text-slate-600 dark:text-slate-400 mt-0.5 font-mono break-all">
                        {lastValidationReport.accountEmail} · {lastValidationReport.targetRootFolder} ({lastValidationReport.targetFolderId})
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        2. Round-Trip SHA-256 (Envio + Download)
                      </div>
                      <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                        {lastValidationReport.roundTripIntegrity.byteForByteMatch
                          ? 'Correspondência byte a byte 100% confirmada'
                          : 'Divergência detectada'} · {lastValidationReport.roundTripIntegrity.bytesSent} B / {lastValidationReport.roundTripIntegrity.bytesDownloaded} B
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        3. Incremental (3 cenários)
                      </div>
                      <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                        Idênticos preservados: <strong>{lastValidationReport.incrementalCheck.identicalPreservedCount}</strong> · Novos: <strong>{lastValidationReport.incrementalCheck.newUploadedCount}</strong> · Modificados: <strong>{lastValidationReport.incrementalCheck.modifiedUpdatedCount}</strong>
                      </div>
                    </div>
                    <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                      <div className="font-semibold text-slate-800 dark:text-slate-200">
                        4. Renovação de Token &amp; Data Remota
                      </div>
                      <div className="text-slate-600 dark:text-slate-400 mt-0.5">
                        {lastValidationReport.tokenRefreshCheck.message} · Pasta: {formatDateTimeBR(lastValidationReport.remoteFolderUpdatedAt)}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Resultado detalhado do último teste incremental */}
              {lastTestResult && (
                <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Resultado do teste incremental ({lastTestResult.runId})
                    </div>
                    <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                      Pasta atualizada em {formatDateTimeBR(lastTestResult.remoteFolderUpdatedAt)}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] text-slate-600 dark:text-slate-300">
                    <div>Enviados/Atualizados: <strong>{lastTestResult.uploadedCount}</strong></div>
                    <div>Idênticos preservados: <strong>{lastTestResult.skippedIdenticalCount}</strong></div>
                    <div>Transferido: <strong>{formatBytes(lastTestResult.bytesTransferred)}</strong></div>
                    <div>Economizado: <strong>{formatBytes(lastTestResult.bytesSavedByIncremental)}</strong></div>
                  </div>
                </div>
              )}

              {/* Formulário integrado de configuração OAuth 2.0 + vinculação / troca de conta */}
              {flow?.status !== 'awaiting_confirmation' && (
                <div className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="font-semibold text-sm text-slate-900 dark:text-slate-100">
                        {isLinked
                          ? 'Assistente OAuth integrado — Trocar ou reconfigurar Google Drive'
                          : 'Assistente OAuth integrado — Configurar e Vincular Google Drive (2 TB)'}
                      </div>
                      <p className="text-slate-600 dark:text-slate-400 leading-relaxed mt-0.5">
                        As variáveis locais (<code className="font-mono">BACKUP_MODE={localStatus?.backupMode ?? 'producao'}</code>,{' '}
                        <code className="font-mono">HOST={localStatus?.windowsAgentHost ?? '127.0.0.1'}</code>,{' '}
                        <code className="font-mono">{localStatus?.dbPathDisplay ?? 'C:/CondoGuard/Dados/portaria.db'}</code>) já estão configuradas automaticamente. Configure abaixo apenas os parâmetros OAuth 2.0 e clique em <strong>Vincular Google Drive</strong>.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowCloudConsoleGuide((v) => !v)}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-blue-700 dark:text-blue-400 font-medium hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                    >
                      {showCloudConsoleGuide ? 'Ocultar guia Google Cloud' : 'Instruções exatas Google Cloud'}
                    </button>
                  </div>

                  {showCloudConsoleGuide && (
                    <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 space-y-2 text-[11px] text-slate-700 dark:text-slate-300">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        Passo a passo exato no Google Cloud Console (sem Firebase ou APIs pagas)
                      </div>
                      <ol className="list-decimal list-inside space-y-1">
                        <li>Acesse <strong>APIs e Serviços → Biblioteca</strong> e ative <strong>Google Drive API</strong> (gratuita).</li>
                        <li>Em <strong>Tela de permissão OAuth</strong>, selecione <strong>Externo</strong> (ou Interno no Google Workspace), adicione os escopos <code className="font-mono">drive.file</code> e <code className="font-mono">drive.metadata.readonly</code> e inclua o e-mail da conta institucional de 2 TB em <strong>Usuários de teste</strong>.</li>
                        <li>Em <strong>Credenciais → Criar credenciais → ID do cliente OAuth → Aplicativo da Web</strong>, cadastre a URI de redirecionamento abaixo:</li>
                      </ol>
                      <div className="p-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 font-mono text-[11px] space-y-1 break-all">
                        <div>Atual: {redirectUriInput || driveStatus?.redirectUriSuggestion}</div>
                        <div>Windows local: {driveStatus?.windowsRedirectUriExample ?? 'http://127.0.0.1:3000/api/oauth/google/callback'}</div>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label htmlFor="oauth-client-id" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        GOOGLE_DRIVE_CLIENT_ID (indispensável)
                      </label>
                      <input
                        id="oauth-client-id"
                        type="text"
                        placeholder={
                          driveStatus?.summary.clientIdConfigured
                            ? `Configurado (${driveStatus.summary.clientIdPreview})`
                            : '123456-abc...apps.googleusercontent.com'
                        }
                        value={clientIdInput}
                        onChange={(e) => setClientIdInput(e.target.value)}
                        className="w-full px-3 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label htmlFor="oauth-client-secret" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        Client Secret OAuth (se Aplicativo da Web no Google Cloud)
                      </label>
                      <input
                        id="oauth-client-secret"
                        type="password"
                        placeholder={
                          driveStatus?.clientSecretConfigured
                            ? 'Já protegido no cofre local (preencha apenas para substituir)'
                            : 'GOCSPX-... (salvo criptografado no cofre local)'
                        }
                        value={clientSecretInput}
                        onChange={(e) => setClientSecretInput(e.target.value)}
                        className="w-full px-3 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label htmlFor="oauth-redirect-uri" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        GOOGLE_DRIVE_REDIRECT_URI (detectado automaticamente)
                      </label>
                      <div className="flex gap-1.5">
                        <input
                          id="oauth-redirect-uri"
                          type="url"
                          value={redirectUriInput}
                          onChange={(e) => setRedirectUriInput(e.target.value)}
                          className="flex-1 min-w-0 px-3 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="button"
                          onClick={handleCopyRedirectUri}
                          title="Copiar URI para o Google Cloud Console"
                          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 shrink-0"
                        >
                          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>{copiedUri ? 'Copiado!' : 'Copiar'}</span>
                        </button>
                      </div>
                    </div>
                    <div>
                      <label htmlFor="oauth-target-folder" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        GOOGLE_DRIVE_TARGET_FOLDER (criada automaticamente após login)
                      </label>
                      <input
                        id="oauth-target-folder"
                        type="text"
                        value={targetFolderInput}
                        onChange={(e) => setTargetFolderInput(e.target.value)}
                        className="w-full px-3 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="oauth-inst-email" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                        E-mail da conta institucional de armazenamento (opcional — mantém seletor <code className="font-mono">prompt=select_account</code>)
                      </label>
                      <input
                        id="oauth-inst-email"
                        type="email"
                        placeholder="ex.: backup.portaria@condominio..."
                        value={institutionalEmail}
                        onChange={(e) => setInstitutionalEmail(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>

                  {flow?.status === 'awaiting_google' ? (
                    <div className="p-4 rounded-xl bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 space-y-3">
                      <div className="font-semibold text-blue-900 dark:text-blue-200">
                        Sessão OAuth 2.0 preparada — selecione ou informe a conta institucional de 2 TB no Google
                      </div>
                      <p className="text-blue-800 dark:text-blue-300">
                        Clique no botão abaixo para abrir <code className="font-mono">accounts.google.com</code> (<code className="font-mono">prompt=select_account</code>). Após autorizar, esta janela exibe o e-mail e a cota consultada, cria automaticamente a pasta <strong>{targetFolderInput || 'CondoGuard Portaria - Backups'}</strong> e registra o identificador no banco local.
                      </p>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={handleCancelFlow}
                          className="px-3 py-2 rounded-lg border border-blue-200 dark:border-blue-800 text-blue-900 dark:text-blue-200"
                        >
                          Cancelar solicitação
                        </button>
                        <a
                          href={flow.authUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg font-semibold bg-blue-600 hover:bg-blue-700 text-white"
                        >
                          <span>Abrir página oficial do Google (Vincular Google Drive)</span>
                          <ExternalLink className="w-4 h-4" aria-hidden="true" />
                        </a>
                      </div>
                    </div>
                  ) : (
                    <div className="flex flex-wrap items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handleSaveOAuthConfigOnly}
                        className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 font-medium"
                      >
                        Salvar configuração OAuth
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={handlePrepareOAuthUrl}
                        className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white"
                      >
                        <Cloud className="w-4 h-4" aria-hidden="true" />
                        <span>{isBusy ? 'Preparando OAuth 2.0...' : 'Vincular Google Drive'}</span>
                      </button>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
