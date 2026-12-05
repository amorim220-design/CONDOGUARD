import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  Equal,
  FilePenLine,
  FilePlus2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldQuestion,
  Lock,
  AlertTriangle,
  XCircle,
} from 'lucide-react';
import type { ExecutionResult, FileBackupStatus, IntegrityStatus } from '../types/backup';

export const FILE_STATUS_META: Record<
  FileBackupStatus,
  {
    label: string;
    shortLabel: string;
    description: string;
    textClass: string;
    iconClass: string;
    dotColor: string;
  }
> = {
  salvo: {
    label: 'Salvo e verificado',
    shortLabel: 'Salvo',
    description: 'Arquivo enviado e validado com integridade na nuvem.',
    textClass: 'text-emerald-700 dark:text-emerald-400',
    iconClass: 'text-emerald-600 dark:text-emerald-400',
    dotColor: '#16a34a',
  },
  novo: {
    label: 'Arquivo novo',
    shortLabel: 'Novo',
    description: 'Detectado localmente, aguardando primeiro envio.',
    textClass: 'text-blue-700 dark:text-blue-400',
    iconClass: 'text-blue-600 dark:text-blue-400',
    dotColor: '#2563eb',
  },
  modificado: {
    label: 'Arquivo modificado',
    shortLabel: 'Modificado',
    description: 'Alterado localmente após o último backup salvo.',
    textClass: 'text-orange-700 dark:text-orange-400',
    iconClass: 'text-orange-600 dark:text-orange-400',
    dotColor: '#ea580c',
  },
  identico: {
    label: 'Idêntico preservado',
    shortLabel: 'Idêntico',
    description: 'Sem alterações; preservado na nuvem sem necessidade de reenvio.',
    textClass: 'text-slate-600 dark:text-slate-400',
    iconClass: 'text-slate-500 dark:text-slate-400',
    dotColor: '#64748b',
  },
  falha: {
    label: 'Falha no envio',
    shortLabel: 'Falha',
    description: 'Erro durante envio ou verificação de integridade.',
    textClass: 'text-red-700 dark:text-red-400',
    iconClass: 'text-red-600 dark:text-red-400',
    dotColor: '#dc2626',
  },
  pendente: {
    label: 'Pendente',
    shortLabel: 'Pendente',
    description: 'Na fila para sincronização incremental.',
    textClass: 'text-purple-700 dark:text-purple-400',
    iconClass: 'text-purple-600 dark:text-purple-400',
    dotColor: '#9333ea',
  },
  transferindo: {
    label: 'Transferindo',
    shortLabel: 'Transferindo',
    description: 'Envio em andamento para o armazenamento em nuvem.',
    textClass: 'text-teal-700 dark:text-teal-400',
    iconClass: 'text-teal-600 dark:text-teal-400',
    dotColor: '#0d9488',
  },
};

export function FileStatusIndicator({
  status,
  compact = false,
}: {
  status: FileBackupStatus;
  compact?: boolean;
}) {
  const meta = FILE_STATUS_META[status];

  const renderIcon = () => {
    const cls = `w-4 h-4 shrink-0 ${meta.iconClass}`;
    switch (status) {
      case 'salvo':
        return <CheckCircle2 className={cls} aria-hidden="true" />;
      case 'novo':
        return <FilePlus2 className={cls} aria-hidden="true" />;
      case 'modificado':
        return <FilePenLine className={cls} aria-hidden="true" />;
      case 'identico':
        return <Equal className={cls} aria-hidden="true" />;
      case 'falha':
        return <AlertOctagon className={cls} aria-hidden="true" />;
      case 'pendente':
        return <Clock className={cls} aria-hidden="true" />;
      case 'transferindo':
        return <RefreshCw className={`${cls} animate-spin`} aria-hidden="true" />;
    }
  };

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${meta.textClass}`}
      title={meta.description}
    >
      {renderIcon()}
      <span>{compact ? meta.shortLabel : meta.label}</span>
    </span>
  );
}

export function IntegrityStatusIndicator({ status }: { status: IntegrityStatus }) {
  switch (status) {
    case 'verificado':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>SHA-256 íntegro</span>
        </span>
      );
    case 'pendente':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-purple-700 dark:text-purple-400 whitespace-nowrap">
          <ShieldQuestion className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Aguardando verificação</span>
        </span>
      );
    case 'divergente':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400 whitespace-nowrap">
          <ShieldAlert className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Hash divergente</span>
        </span>
      );
    case 'inacessivel':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400 whitespace-nowrap">
          <Lock className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
          <span>Arquivo bloqueado</span>
        </span>
      );
  }
}

export function ExecutionResultIndicator({ result }: { result: ExecutionResult }) {
  switch (result) {
    case 'concluido':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
          <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Concluído</span>
        </span>
      );
    case 'incompleto':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-orange-700 dark:text-orange-400 whitespace-nowrap">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Incompleto</span>
        </span>
      );
    case 'falha':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 dark:text-red-400 whitespace-nowrap">
          <AlertOctagon className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Com falha</span>
        </span>
      );
    case 'cancelado':
      return (
        <span className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-400 whitespace-nowrap">
          <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>Cancelado com segurança</span>
        </span>
      );
  }
}
