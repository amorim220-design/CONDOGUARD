import { useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  CloudOff,
  Database,
  Download,
  FolderCheck,
  GitBranch,
  HardDrive,
  Lock,
  Moon,
  RefreshCw,
  Shield,
  ShieldCheck,
  Sliders,
  Sun,
} from 'lucide-react';
import type { CloudStorageQuota } from '../types/backup';
import type {
  AdminSessionStatus,
  DriveIntegrationStatusResponse,
  LocalAdminConfig,
  LocalEngineStatus,
  SnapshotRecord,
} from '../services/localAgentClient';
import {
  fetchEnvironmentManifest,
  verifyLocalSnapshot,
} from '../services/localAgentClient';
import { formatBytes, formatDateTimeBR, formatPercent } from '../utils/backupCalculations';

interface SettingsViewProps {
  quota: CloudStorageQuota;
  isDark: boolean;
  onToggleTheme: (dark: boolean) => void;
  localStatus: LocalEngineStatus | null;
  localConfig: LocalAdminConfig | null;
  localSnapshots: SnapshotRecord[];
  onCreateSnapshot: () => Promise<void>;
  isCreatingSnapshot: boolean;
  onOpenInitialSetup: () => void;
  onOpenNewPcRecovery: () => void;
  adminStatus: AdminSessionStatus | null;
  driveStatus: DriveIntegrationStatusResponse | null;
  onOpenGoogleLinkWizard: () => void;
}

export function SettingsView({
  quota,
  isDark,
  onToggleTheme,
  localStatus,
  localConfig,
  localSnapshots,
  onCreateSnapshot,
  isCreatingSnapshot,
  onOpenInitialSetup,
  onOpenNewPcRecovery,
  adminStatus,
  driveStatus,
  onOpenGoogleLinkWizard,
}: SettingsViewProps) {
  const usedPercent =
    quota.isConnected && quota.totalBytes > 0 ? (quota.usedBytes / quota.totalBytes) * 100 : 0;
  const availableBytes =
    quota.isConnected && quota.totalBytes > 0 ? Math.max(0, quota.totalBytes - quota.usedBytes) : 0;

  const [massEditThreshold, setMassEditThreshold] = useState(35);
  const [retentionDays, setRetentionDays] = useState(180);
  const [verifyNotice, setVerifyNotice] = useState<string | null>(null);
  const [showSecurityDetails, setShowSecurityDetails] = useState(false);

  const isLinked = Boolean(driveStatus?.summary.linked);
  const isRealAuthorized = Boolean(driveStatus?.summary.realBackupAuthorized);
  const isAdmin = Boolean(adminStatus?.isAdminAuthenticated);
  const targetRootFolder =
    driveStatus?.summary.targetRootFolder ??
    localConfig?.googleDrivePrep.targetRootFolder ??
    'CondoGuard Portaria - Backups';
  const targetFolderId = driveStatus?.summary.targetFolderId ?? null;

  const handleDownloadManifest = async () => {
    try {
      const manifest = await fetchEnvironmentManifest();
      const blob = new Blob([JSON.stringify(manifest, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `environment_manifest_${manifest.snapshotId}.json`;
      a.click();
      URL.revokeObjectURL(url);
      setVerifyNotice(
        'Manifesto sanitizado de ambiente baixado (sem senhas, tokens ou chaves privadas).'
      );
    } catch {
      setVerifyNotice('Não foi possível exportar o manifesto do agente local.');
    }
  };

  const handleVerifySnapshot = async (snapshotId: string) => {
    try {
      const report = await verifyLocalSnapshot(snapshotId);
      setVerifyNotice(
        report.readyForProductionSwitch
          ? `Snapshot ${snapshotId} validado: SHA-256 íntegro e PRAGMA integrity_check = ${report.sqliteIntegrityCheck.toUpperCase()}.`
          : `Alerta no snapshot ${snapshotId}: ${report.warnings.join(' ')}`
      );
    } catch {
      setVerifyNotice(`Não foi possível verificar o snapshot ${snapshotId}.`);
    }
  };

  return (
    <div className="space-y-6">
      {/* Área Administrativa: Vinculação Independente Google Drive (OAuth 2.0 prompt=select_account) */}
      <section
        aria-label="Área administrativa e vinculação Google Drive"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            {isLinked ? (
              <Cloud className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" aria-hidden="true" />
            ) : (
              <CloudOff className="w-5 h-5 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" aria-hidden="true" />
            )}
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Área administrativa — Vinculação independente do Google Drive (OAuth 2.0)
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1 max-w-2xl leading-relaxed">
                {isLinked
                  ? `Conta institucional vinculada: ${driveStatus?.summary.accountEmail}. Permanece ativa no computador independentemente de qual porteiro esteja no turno, com tokens protegidos em cofre criptografado e renovação automática.`
                  : 'Aguardando vinculação com a conta Google Drive institucional de armazenamento. Ao clicar em Vincular Google Drive, será aberta a página oficial do Google com prompt=select_account para escolher a conta da portaria sem vínculo automático com a conta do navegador ou do AI Studio.'}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onOpenGoogleLinkWizard}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap"
            >
              {!isAdmin && <Lock className="w-3.5 h-3.5" aria-hidden="true" />}
              {isAdmin && <Cloud className="w-3.5 h-3.5" aria-hidden="true" />}
              <span>
                {isLinked ? 'Gerenciar Google Drive e validação' : 'Vincular Google Drive'}
              </span>
            </button>
            <button
              type="button"
              onClick={onOpenInitialSetup}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Sliders className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Assistente inicial</span>
            </button>
            <button
              type="button"
              onClick={() => setShowSecurityDetails((v) => !v)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <span>{showSecurityDetails ? 'Ocultar detalhes' : 'Detalhes de segurança'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-slate-100 dark:border-slate-800 text-xs">
          <div>
            <div className="text-slate-500 dark:text-slate-400">Conta Google vinculada</div>
            <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100 truncate">
              {isLinked ? driveStatus?.summary.accountEmail : 'Aguardando vinculação'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Proteção &amp; Renovação</div>
            <div className="mt-1 font-semibold text-emerald-700 dark:text-emerald-400">
              {isLinked && driveStatus?.vault.autoRenewEnabled
                ? 'Cofre AES-256-GCM · Renovação automática'
                : 'Tokens isolados (zero credenciais no Git)'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Estado dos envios em nuvem</div>
            <div
              className={`mt-1 font-semibold ${
                isRealAuthorized
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : 'text-amber-700 dark:text-amber-400'
              }`}
            >
              {isRealAuthorized
                ? 'Produção autorizada pelo administrador'
                : isLinked
                  ? 'Aguardando autorização de produção (arquivos de teste ativos)'
                  : `Aguardando vinculação (BACKUP_MODE=${localStatus?.backupMode ?? 'producao'})`}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Controle de acesso atual</div>
            <div className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
              {isAdmin ? 'Administrador autenticado' : 'Porteiro (configuração bloqueada)'}
            </div>
          </div>
        </div>

        {showSecurityDetails && (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3 text-xs">
            <div className="font-semibold text-slate-900 dark:text-slate-100">
              Garantias de independência entre a conta do Google AI Studio e a conta institucional da portaria
            </div>
            <ol className="list-decimal list-inside space-y-1.5 text-slate-600 dark:text-slate-300">
              <li>
                OAuth 2.0 com PKCE e <code className="font-mono">prompt=select_account consent</code> força o seletor de contas e a opção <strong>&ldquo;Usar outra conta&rdquo;</strong>, impedindo o uso silencioso da sessão do navegador ou da conta de desenvolvimento.
              </li>
              <li>
                Antes de gravar o vínculo, o e-mail retornado pelo Google e a capacidade real (<code className="font-mono">storageQuota</code>) são exibidos para confirmação explícita do administrador.
              </li>
              <li>
                Os tokens ficam protegidos no cofre local do agente Windows (nunca no código-fonte, manifesto ou GitHub), e backups reais dos documentos da portaria só iniciam após confirmação administrativa separada.
              </li>
            </ol>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
              <span className="text-slate-500 dark:text-slate-400">
                Configuração inicial: {localConfig?.initialSetupCompleted ? 'Concluída no SQLite local' : 'Padrão automático ativo'} · HOST={localStatus?.windowsAgentHost ?? '127.0.0.1'}
              </span>
              <button
                type="button"
                onClick={onOpenNewPcRecovery}
                className="text-blue-700 dark:text-blue-400 font-medium hover:underline"
              >
                Abrir assistente de recuperação em novo computador →
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Capacidade real do Google Drive e Pasta Destino */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <Database className="w-5 h-5 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Capacidade real do Google Drive e pasta de destino
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Todos os indicadores consultam diretamente a API oficial <code className="font-mono">drive/v3/about</code> da conta vinculada, sem valores fixos ou fictícios.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenGoogleLinkWizard}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
          >
            <FolderCheck className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" aria-hidden="true" />
            <span>{isLinked ? 'Atualizar cota e validar conexão' : 'Conectar conta Google Drive'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs">
          <div>
            <div className="text-slate-500 dark:text-slate-400">Capacidade total</div>
            <div className="mt-1 font-mono font-bold text-slate-900 dark:text-slate-100">
              {quota.isConnected && quota.totalBytes > 0 ? formatBytes(quota.totalBytes) : 'Aguardando vinculação'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Espaço utilizado</div>
            <div className="mt-1 font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
              {quota.isConnected && quota.totalBytes > 0
                ? `${formatBytes(quota.usedBytes)} (${formatPercent(usedPercent)})`
                : 'Aguardando vinculação'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Espaço disponível</div>
            <div className="mt-1 font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
              {quota.isConnected && quota.totalBytes > 0 ? formatBytes(availableBytes) : 'Aguardando vinculação'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Pasta raiz de destino</div>
            <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100 truncate" title={targetRootFolder}>
              {targetRootFolder}
            </div>
            {targetFolderId && (
              <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                ID: {targetFolderId}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* Arquitetura Local Offline, SQLite (WAL) e Snapshots Consistentes */}
      <section
        aria-label="Banco SQLite local e snapshots consistentes"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-5"
      >
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <HardDrive className="w-5 h-5 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" aria-hidden="true" />
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Armazenamento local SQLite (WAL), modo offline e snapshots consistentes
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 max-w-2xl">
                Opera localmente no Windows sem servidores externos ou Firebase. Snapshots usam <code className="font-mono">VACUUM INTO</code> transacional sem interromper o uso da portaria.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadManifest}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Exportar manifesto (.json)</span>
            </button>
            <button
              type="button"
              disabled={isCreatingSnapshot}
              onClick={onCreateSnapshot}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white transition-colors whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isCreatingSnapshot ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{isCreatingSnapshot ? 'Gerando snapshot...' : 'Gerar snapshot consistente agora'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 p-4 rounded-lg bg-slate-50 dark:bg-slate-800/60 text-xs">
          <div>
            <div className="text-slate-500 dark:text-slate-400">Banco local</div>
            <div className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
              {localStatus ? `${localStatus.engine} · ${localStatus.journalMode}` : 'SQLite local'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Operação offline</div>
            <div className="mt-1 font-semibold text-emerald-700 dark:text-emerald-400">
              {localStatus?.offlineReady ? 'Ativa (100% independente)' : 'Verificando...'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Tamanho do banco</div>
            <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {localStatus ? formatBytes(localStatus.dbSizeBytes) : '—'}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Snapshots consistentes</div>
            <div className="mt-1 font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {localSnapshots.length} arquivo(s)
            </div>
          </div>
        </div>

        {verifyNotice && (
          <div className="p-3 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{verifyNotice}</span>
          </div>
        )}

        {localSnapshots.length > 0 && (
          <div className="overflow-x-auto border border-slate-200/80 dark:border-slate-800 rounded-lg">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-slate-600 dark:text-slate-300">
                  <th className="py-2.5 px-3">Snapshot SQLite</th>
                  <th className="py-2.5 px-3">Criado em</th>
                  <th className="py-2.5 px-3 text-right">Tamanho</th>
                  <th className="py-2.5 px-3">SHA-256</th>
                  <th className="py-2.5 px-3">Integridade</th>
                  <th className="py-2.5 px-3 text-right">Ação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {localSnapshots.slice(0, 5).map((snap) => (
                  <tr key={snap.id}>
                    <td className="py-2.5 px-3 font-mono font-medium text-slate-900 dark:text-slate-100">
                      <div>{snap.fileName}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-sans">
                        Manifesto: {snap.manifestFileName}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {formatDateTimeBR(snap.createdAt)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                      {formatBytes(snap.sizeBytes)}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      {snap.sha256.slice(0, 14)}…
                    </td>
                    <td className="py-2.5 px-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        <span>SQLite {snap.integrityStatus.toUpperCase()}</span>
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleVerifySnapshot(snap.id)}
                        className="text-blue-700 dark:text-blue-400 font-medium hover:underline"
                      >
                        Validar agora
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <GitBranch className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
            <span>
              Repositório GitHub Privado preparado: <code className="font-mono">.gitignore</code> bloqueia bancos reais, fotos, documentos, senhas e tokens OAuth.
            </span>
          </span>
          <span className="font-mono text-slate-600 dark:text-slate-300">Custo fixo adicional: R$ 0,00</span>
        </div>
      </section>

      {/* Preferências de Segurança, Retenção e Aparência */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100">
            <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            <span>Política de alertas e proteção contra alterações em massa</span>
          </div>

          <div className="space-y-3 text-xs">
            <div>
              <label htmlFor="mass-edit-limit" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Sensibilidade de alerta para alterações em massa suspeitas (arquivos em 5 min)
              </label>
              <input
                id="mass-edit-limit"
                type="number"
                min={5}
                max={500}
                value={massEditThreshold}
                onChange={(e) => setMassEditThreshold(Number(e.target.value) || 35)}
                className="w-36 px-3 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>

            <div>
              <label htmlFor="retention-days" className="block font-medium text-slate-700 dark:text-slate-300 mb-1">
                Retenção mínima de arquivos excluídos localmente na nuvem (dias)
              </label>
              <input
                id="retention-days"
                type="number"
                min={30}
                max={3650}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Number(e.target.value) || 180)}
                className="w-36 px-3 py-2 font-mono rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>
        </section>

        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 shadow-[0_1px_2px_rgba(15,23,42,0.04)] space-y-4">
          <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Aparência e conforto visual (Windows Desktop)
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Alterne entre o tema claro corporativo e o tema escuro otimizado para postos de portaria em turno noturno.
          </p>
          <div className="flex items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => onToggleTheme(false)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border transition-colors ${
                !isDark
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Sun className="w-4 h-4" aria-hidden="true" />
              <span>Tema claro</span>
            </button>
            <button
              type="button"
              onClick={() => onToggleTheme(true)}
              className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg text-xs font-medium border transition-colors ${
                isDark
                  ? 'bg-blue-600 border-blue-600 text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Moon className="w-4 h-4" aria-hidden="true" />
              <span>Tema escuro</span>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
