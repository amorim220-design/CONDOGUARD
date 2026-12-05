import { useMemo, useState } from 'react';
import {
  Archive,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Cloud,
  Eye,
  FolderOpen,
  History,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import type {
  BackupFileRecord,
  FileBackupStatus,
  RemoteFolderStatus,
} from '../types/backup';
import { formatBytes, formatDateTimeBR } from '../utils/backupCalculations';
import { FileStatusIndicator, IntegrityStatusIndicator } from './StatusIndicator';

export type FilesStatusFilter = FileBackupStatus | 'todos' | 'excluidos' | 'nao-enviados';

interface FilesAndFoldersViewProps {
  files: BackupFileRecord[];
  remoteFolders: RemoteFolderStatus[];
  statusFilter: FilesStatusFilter;
  onChangeStatusFilter: (filter: FilesStatusFilter) => void;
  onSyncSingleFile: (fileId: string) => void;
  onVerifySingleFile: (fileId: string) => void;
  onQuickRestoreFile: (fileId: string, versionNumber?: number) => void;
}

type SortKey =
  | 'name'
  | 'sourceFolder'
  | 'sizeBytes'
  | 'createdAt'
  | 'localModifiedAt'
  | 'lastUploadedAt'
  | 'lastVerifiedAt'
  | 'status'
  | 'versionsCount';

export function FilesAndFoldersView({
  files,
  remoteFolders,
  statusFilter,
  onChangeStatusFilter,
  onSyncSingleFile,
  onVerifySingleFile,
  onQuickRestoreFile,
}: FilesAndFoldersViewProps) {
  const [search, setSearch] = useState('');
  const [folderFilter, setFolderFilter] = useState<string>('todas');
  const [categoryFilter, setCategoryFilter] = useState<string>('todas');
  const [sortKey, setSortKey] = useState<SortKey>('localModifiedAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(8);
  const [selectedFileId, setSelectedFileId] = useState<string | null>(null);

  const selectedFile = useMemo(
    () => files.find((f) => f.id === selectedFileId) ?? null,
    [files, selectedFileId]
  );

  const folders = useMemo(
    () => Array.from(new Set(files.map((f) => f.sourceFolder))).sort(),
    [files]
  );
  const categories = useMemo(
    () => Array.from(new Set(files.map((f) => f.category))).sort(),
    [files]
  );

  const filteredFiles = useMemo(() => {
    const q = search.trim().toLowerCase();
    return files
      .filter((file) => {
        if (statusFilter === 'excluidos') {
          if (!file.isDeletedLocally) return false;
        } else if (statusFilter === 'nao-enviados') {
          if (!['novo', 'modificado', 'pendente', 'falha'].includes(file.status)) return false;
        } else if (statusFilter !== 'todos') {
          if (file.status !== statusFilter) return false;
        }
        if (folderFilter !== 'todas' && file.sourceFolder !== folderFilter) return false;
        if (categoryFilter !== 'todas' && file.category !== categoryFilter) return false;
        if (q) {
          const haystack = `${file.name} ${file.sourceFolder} ${file.cloudPath} ${file.extension} ${file.typeLabel} ${file.failureReason ?? ''}`.toLowerCase();
          if (!haystack.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === 'asc' ? 1 : -1;
        switch (sortKey) {
          case 'sizeBytes':
          case 'versionsCount':
            return (a[sortKey] - b[sortKey]) * dir;
          case 'lastUploadedAt':
          case 'lastVerifiedAt': {
            const va = a[sortKey] ? new Date(a[sortKey]!).getTime() : 0;
            const vb = b[sortKey] ? new Date(b[sortKey]!).getTime() : 0;
            return (va - vb) * dir;
          }
          case 'createdAt':
          case 'localModifiedAt':
            return (new Date(a[sortKey]).getTime() - new Date(b[sortKey]).getTime()) * dir;
          default:
            return String(a[sortKey]).localeCompare(String(b[sortKey]), 'pt-BR') * dir;
        }
      });
  }, [files, statusFilter, folderFilter, categoryFilter, search, sortKey, sortDir]);

  const totalPages = Math.max(1, Math.ceil(filteredFiles.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const paginatedFiles = useMemo(
    () => filteredFiles.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredFiles, safePage, pageSize]
  );

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('desc');
    }
  };

  return (
    <div className="space-y-6">
      {/* Resumo de Pastas Monitoradas e Data Remota Verificada */}
      <section
        aria-label="Pastas monitoradas e data da nuvem"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Pastas locais e data remota verificada
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              A data da pasta na nuvem só é atualizada após conclusão integral e verificação SHA-256 bem-sucedida.
            </p>
          </div>
          {folderFilter !== 'todas' && (
            <button
              type="button"
              onClick={() => {
                setFolderFilter('todas');
                setPage(1);
              }}
              className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline"
            >
              Limpar filtro de pasta
            </button>
          )}
        </div>

        {remoteFolders.length === 0 ? (
          <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-800/40 text-xs text-slate-500 dark:text-slate-400">
            Nenhuma pasta catalogada ainda. Gere um snapshot local ou inicie a varredura de arquivos para mapear os diretórios reais.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
            {remoteFolders.map((folder) => {
              const isSelected = folderFilter === folder.localPath;
              return (
                <button
                  key={folder.localPath}
                  type="button"
                  onClick={() => {
                    setFolderFilter(isSelected ? 'todas' : folder.localPath);
                    setPage(1);
                  }}
                  className={`text-left p-3.5 rounded-lg border transition-colors ${
                    isSelected
                      ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/30 dark:border-blue-500/70'
                      : 'border-slate-200/80 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-xs font-semibold font-mono text-slate-900 dark:text-slate-100 truncate">
                      <FolderOpen className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" aria-hidden="true" />
                      <span className="truncate">{folder.localPath}</span>
                    </span>
                    <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                      {formatBytes(folder.totalBytes)}
                    </span>
                  </div>
                  <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                    Nuvem: {folder.cloudPath}
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Última pasta remota validada:</span>
                    <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-medium">
                      {folder.lastVerifiedCloudDate ? formatDateTimeBR(folder.lastVerifiedCloudDate) : 'Aguardando envio'}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Tabela Completa de Histórico Individual de Arquivos */}
      <section
        aria-label="Histórico individual de arquivos"
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl shadow-[0_1px_2px_rgba(15,23,42,0.04)] overflow-hidden"
      >
        {/* Barra de Pesquisa e Filtros */}
        <div className="p-4 border-b border-slate-100 dark:border-slate-800/80 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="relative flex-1 min-w-[260px] max-w-md">
              <Search
                className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
                aria-hidden="true"
              />
              <label htmlFor="files-search-input" className="sr-only">
                Pesquisar arquivo, pasta, extensão ou motivo de falha
              </label>
              <input
                id="files-search-input"
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Pesquisar por nome, pasta, caminho na nuvem ou falha..."
                className="w-full pl-9 pr-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="filter-folder-select" className="sr-only">
                Filtrar por pasta de origem
              </label>
              <select
                id="filter-folder-select"
                value={folderFilter}
                onChange={(e) => {
                  setFolderFilter(e.target.value);
                  setPage(1);
                }}
                className="text-xs px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              >
                <option value="todas">Todas as pastas</option>
                {folders.map((folder) => (
                  <option key={folder} value={folder}>
                    {folder}
                  </option>
                ))}
              </select>

              <label htmlFor="filter-category-select" className="sr-only">
                Filtrar por categoria
              </label>
              <select
                id="filter-category-select"
                value={categoryFilter}
                onChange={(e) => {
                  setCategoryFilter(e.target.value);
                  setPage(1);
                }}
                className="text-xs px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-blue-500/40"
              >
                <option value="todas">Todas as categorias</option>
                {categories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>

              <label htmlFor="filter-pagesize-select" className="sr-only">
                Itens por página
              </label>
              <select
                id="filter-pagesize-select"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                className="text-xs px-2.5 py-2 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200"
              >
                <option value={8}>8 / pág.</option>
                <option value={15}>15 / pág.</option>
                <option value={30}>30 / pág.</option>
              </select>
            </div>
          </div>

          {/* Filtros rápidos de status */}
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filtrar arquivos por status">
            {(
              [
                { id: 'todos', label: 'Todos' },
                { id: 'salvo', label: 'Salvo e verificado' },
                { id: 'novo', label: 'Novos' },
                { id: 'modificado', label: 'Modificados' },
                { id: 'identico', label: 'Idênticos' },
                { id: 'pendente', label: 'Pendentes' },
                { id: 'falha', label: 'Com falha' },
                { id: 'nao-enviados', label: 'Não enviados' },
                { id: 'excluidos', label: 'Excluídos localmente' },
              ] as Array<{ id: FilesStatusFilter; label: string }>
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => {
                  onChangeStatusFilter(btn.id);
                  setPage(1);
                }}
                className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  statusFilter === btn.id
                    ? 'bg-slate-900 text-white dark:bg-blue-600 dark:text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>
        </div>

        {/* Tabela com scroll horizontal suave para Windows desktop */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[1380px]">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 text-xs font-semibold text-slate-600 dark:text-slate-300">
                <th className="py-3 px-4">
                  <button
                    type="button"
                    onClick={() => handleSort('name')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>Arquivo e origem</span>
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-3 px-3">Localização na nuvem</th>
                <th className="py-3 px-3">Tipo</th>
                <th className="py-3 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('sizeBytes')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>Tamanho</span>
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-3 px-3">
                  <button
                    type="button"
                    onClick={() => handleSort('createdAt')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>Criação</span>
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-3 px-3">
                  <button
                    type="button"
                    onClick={() => handleSort('localModifiedAt')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>Modificado localmente</span>
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-3 px-3">
                  <button
                    type="button"
                    onClick={() => handleSort('lastUploadedAt')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>Salvo na nuvem</span>
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-3 px-3">Última verificação</th>
                <th className="py-3 px-3">
                  <button
                    type="button"
                    onClick={() => handleSort('status')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>Status</span>
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-3 px-3">Integridade</th>
                <th className="py-3 px-3 text-right">
                  <button
                    type="button"
                    onClick={() => handleSort('versionsCount')}
                    className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                  >
                    <span>Versões</span>
                    <ArrowUpDown className="w-3.5 h-3.5 text-slate-400" aria-hidden="true" />
                  </button>
                </th>
                <th className="py-3 px-3">Motivo / Observação</th>
                <th className="py-3 px-4 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
              {paginatedFiles.length === 0 ? (
                <tr>
                  <td colSpan={13} className="py-12 px-6 text-center">
                    <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      Nenhum arquivo encontrado com os filtros aplicados.
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      Ajuste o termo de busca ou redefina os filtros de pasta e status.
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setSearch('');
                        setFolderFilter('todas');
                        setCategoryFilter('todas');
                        onChangeStatusFilter('todos');
                      }}
                      className="mt-3 px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-900 dark:bg-blue-600 text-white"
                    >
                      Redefinir filtros
                    </button>
                  </td>
                </tr>
              ) : (
                paginatedFiles.map((file) => {
                  const localNewerThanCloud =
                    file.lastUploadedAt !== null &&
                    new Date(file.localModifiedAt).getTime() > new Date(file.lastUploadedAt).getTime();

                  return (
                    <tr
                      key={file.id}
                      className="hover:bg-slate-50/90 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-3 px-4 max-w-[260px]">
                        <button
                          type="button"
                          onClick={() => setSelectedFileId(file.id)}
                          className="text-left group focus-visible:outline-none focus-visible:underline"
                        >
                          <div className="font-medium text-slate-900 dark:text-slate-100 group-hover:text-blue-600 dark:group-hover:text-blue-400 truncate">
                            {file.name}
                          </div>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {file.sourceFolder}
                            {file.isDeletedLocally && (
                              <span className="ml-1.5 text-teal-700 dark:text-teal-400 font-sans font-medium">
                                · Excluído localmente
                              </span>
                            )}
                          </div>
                        </button>
                      </td>
                      <td className="py-3 px-3 max-w-[200px]">
                        <div className="font-mono text-[11px] text-slate-600 dark:text-slate-400 truncate" title={file.cloudPath}>
                          {file.cloudPath}
                        </div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap text-slate-600 dark:text-slate-300">
                        <span>{file.typeLabel}</span>
                        <span className="ml-1 font-mono text-[11px] text-slate-400">{file.extension}</span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                        {formatBytes(file.sizeBytes)}
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatDateTimeBR(file.createdAt)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div className="font-mono tabular-nums text-slate-900 dark:text-slate-100 font-medium">
                          {formatDateTimeBR(file.localModifiedAt)}
                        </div>
                        {localNewerThanCloud && (
                          <div className="text-[11px] text-orange-600 dark:text-orange-400">
                            Mais recente que a nuvem
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <div
                          className={`font-mono tabular-nums ${
                            file.lastUploadedAt
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          {formatDateTimeBR(file.lastUploadedAt)}
                        </div>
                      </td>
                      <td className="py-3 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {file.lastVerifiedAt ? formatDateTimeBR(file.lastVerifiedAt) : '—'}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <FileStatusIndicator status={file.status} compact />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <IntegrityStatusIndicator status={file.integrityStatus} />
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {file.versionsCount}
                      </td>
                      <td className="py-3 px-3 max-w-[220px]">
                        <span
                          className={`block truncate ${
                            file.status === 'falha'
                              ? 'text-red-600 dark:text-red-400 font-medium'
                              : 'text-slate-500 dark:text-slate-400'
                          }`}
                          title={file.failureReason ?? 'Sincronizado regularmente'}
                        >
                          {file.failureReason ?? (file.isDeletedLocally ? 'Preservado na nuvem por política de retenção' : '—')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedFileId(file.id)}
                          aria-label={`Abrir detalhes de ${file.name}`}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium text-blue-700 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 transition-colors"
                        >
                          <Eye className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>Detalhes</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Rodapé com paginação */}
        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500 dark:text-slate-400">
          <div className="tabular-nums">
            Exibindo{' '}
            <strong className="text-slate-800 dark:text-slate-200">
              {filteredFiles.length === 0 ? 0 : (safePage - 1) * pageSize + 1}
            </strong>{' '}
            a{' '}
            <strong className="text-slate-800 dark:text-slate-200">
              {Math.min(safePage * pageSize, filteredFiles.length)}
            </strong>{' '}
            de <strong className="text-slate-800 dark:text-slate-200">{filteredFiles.length}</strong> arquivo(s)
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Página anterior"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-2 font-mono tabular-nums text-slate-700 dark:text-slate-300">
              Página {safePage} de {totalPages}
            </span>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Próxima página"
              className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </section>

      {/* Drawer Lateral de Detalhes do Arquivo e Histórico de Versões */}
      {selectedFile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="file-detail-title"
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/45 backdrop-blur-[1px]"
          onClick={() => setSelectedFileId(null)}
        >
          <div
            className="w-full max-w-xl bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 h-full overflow-y-auto shadow-2xl flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-4 sticky top-0 bg-white dark:bg-slate-900 z-10">
              <div className="min-w-0">
                <h3
                  id="file-detail-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-100 break-all"
                >
                  {selectedFile.name}
                </h3>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span>{selectedFile.typeLabel} ({selectedFile.extension})</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatBytes(selectedFile.sizeBytes)}</span>
                  <span aria-hidden="true">·</span>
                  <FileStatusIndicator status={selectedFile.status} />
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFileId(null)}
                aria-label="Fechar detalhes do arquivo"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-6 flex-1">
              {/* Comparativo explícito: Modificação Local vs. Salvo na Nuvem */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-700/60">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <Clock className="w-3.5 h-3.5 text-orange-600 dark:text-orange-400" aria-hidden="true" />
                    <span>Última modificação local</span>
                  </div>
                  <div className="mt-1.5 text-sm font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatDateTimeBR(selectedFile.localModifiedAt)}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Data registrada no computador da portaria
                  </p>
                </div>
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                    <Cloud className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>Última transferência para a nuvem</span>
                  </div>
                  <div className="mt-1.5 text-sm font-semibold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {formatDateTimeBR(selectedFile.lastUploadedAt)}
                  </div>
                  <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                    Data em que a cópia foi salva remotamente
                  </p>
                </div>
              </div>

              {/* Ações funcionais sobre o arquivo */}
              <div className="flex flex-wrap items-center gap-2.5">
                {selectedFile.status !== 'salvo' && selectedFile.status !== 'identico' && (
                  <button
                    type="button"
                    onClick={() => onSyncSingleFile(selectedFile.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white transition-colors"
                  >
                    <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Sincronizar arquivo agora</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onVerifySingleFile(selectedFile.id)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 transition-colors"
                >
                  <ShieldCheck className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>Verificar integridade SHA-256</span>
                </button>
                {selectedFile.lastUploadedAt && (
                  <button
                    type="button"
                    onClick={() => onQuickRestoreFile(selectedFile.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Restaurar versão atual</span>
                  </button>
                )}
              </div>

              {/* Metadados completos */}
              <dl className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">Pasta de origem (Windows)</dt>
                  <dd className="font-mono text-slate-900 dark:text-slate-100 text-right break-all">
                    {selectedFile.sourceFolder}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">Localização na nuvem</dt>
                  <dd className="font-mono text-slate-900 dark:text-slate-100 text-right break-all">
                    {selectedFile.cloudPath}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">Data de criação</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatDateTimeBR(selectedFile.createdAt)}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">Última verificação</dt>
                  <dd className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {selectedFile.lastVerifiedAt ? formatDateTimeBR(selectedFile.lastVerifiedAt) : 'Pendente'}
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">Integridade</dt>
                  <dd>
                    <IntegrityStatusIndicator status={selectedFile.integrityStatus} />
                  </dd>
                </div>
                <div className="py-2.5 flex justify-between gap-4">
                  <dt className="text-slate-500 dark:text-slate-400">Presença local</dt>
                  <dd className="text-slate-900 dark:text-slate-100 font-medium inline-flex items-center gap-1.5">
                    {selectedFile.isDeletedLocally ? (
                      <>
                        <Archive className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                        <span>Excluído localmente (preservado na nuvem)</span>
                      </>
                    ) : (
                      <span>Presente no computador da portaria</span>
                    )}
                  </dd>
                </div>
                <div className="py-2.5 flex flex-col gap-1">
                  <dt className="text-slate-500 dark:text-slate-400">Assinatura SHA-256</dt>
                  <dd className="font-mono text-[11px] text-slate-700 dark:text-slate-300 break-all bg-slate-50 dark:bg-slate-800/70 p-2 rounded-md">
                    {selectedFile.sha256}
                  </dd>
                </div>
                {selectedFile.failureReason && (
                  <div className="py-2.5 flex flex-col gap-1">
                    <dt className="text-red-700 dark:text-red-400 font-medium">
                      Motivo de falha ou ausência de envio
                    </dt>
                    <dd className="text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30 p-2.5 rounded-md">
                      {selectedFile.failureReason}
                    </dd>
                  </div>
                )}
              </dl>

              {/* Histórico de versões e alterações */}
              <div>
                <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-slate-100 mb-3">
                  <History className="w-4 h-4 text-blue-600 dark:text-blue-400" aria-hidden="true" />
                  <span>Histórico de versões na nuvem ({selectedFile.versionsCount})</span>
                </div>
                {selectedFile.versions.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-4 text-center bg-slate-50 dark:bg-slate-800/40 rounded-lg">
                    Este arquivo ainda não possui versões salvas na nuvem.
                  </p>
                ) : (
                  <ol className="space-y-2.5">
                    {selectedFile.versions.map((ver) => (
                      <li
                        key={ver.versionNumber}
                        className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 flex flex-wrap items-start justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="font-semibold text-slate-900 dark:text-slate-100 font-mono">
                              Versão {ver.versionNumber}
                            </span>
                            <span className="text-slate-400" aria-hidden="true">·</span>
                            <span className="text-slate-500 dark:text-slate-400">{ver.trigger}</span>
                            <span className="text-slate-400" aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                              {formatBytes(ver.sizeBytes)}
                            </span>
                          </div>
                          <p className="text-xs text-slate-600 dark:text-slate-400">{ver.note}</p>
                          <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                            Modificado: {formatDateTimeBR(ver.localModifiedAt)} · Salvo na nuvem:{' '}
                            {formatDateTimeBR(ver.uploadedAt)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onQuickRestoreFile(selectedFile.id, ver.versionNumber)}
                          className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                        >
                          Restaurar v{ver.versionNumber}
                        </button>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
