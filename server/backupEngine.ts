import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { GoogleDriveClient } from './googleDriveClient';
import type { GoogleOAuthManager } from './googleOAuthManager';
import {
  computeFileSha256,
  type LocalSqliteManager,
  type StoredExecutionRecord,
  type StoredFileVersion,
  type StoredTrackedFile,
} from './sqliteManager';

export interface EngineRealtimeSession {
  runId: string;
  status: 'idle' | 'running' | 'paused' | 'cancelling' | 'completed' | 'cancelled' | 'failed';
  origin: 'manual' | 'automatico';
  responsibleUser: string | null;
  overallProgress: number;
  currentFileProgress: number;
  currentFileName: string | null;
  totalFilesToProcess: number;
  processedFiles: number;
  remainingFiles: number;
  skippedIdenticalFiles: number;
  transferredBytes: number;
  totalBytesToTransfer: number;
  transferSpeedMBps: number;
  elapsedSeconds: number;
  etaSeconds: number;
  failures: Array<{ fileName: string; sourceFolder: string; reason: string }>;
  connectionState: 'online' | 'instavel' | 'desconectado';
  startedAt: string | null;
  queueFileIds: string[];
  currentQueueIndex: number;
  newAndModifiedCompleted: number;
}

export interface RestoreExecutionResult {
  requestId: string;
  executedAt: string;
  destinationBase: string;
  restoredCount: number;
  skippedCount: number;
  failedCount: number;
  items: Array<{
    fileId: string;
    fileName: string;
    targetPath: string;
    source: 'google_drive' | 'snapshot_local';
    sha256Verified: boolean;
    status: 'restaurado' | 'ignorado_existente' | 'falha';
    message: string;
  }>;
}

function classifyFileByExtension(ext: string, isSnapshotDir: boolean): {
  category: StoredTrackedFile['category'];
  typeLabel: string;
} {
  const cleanExt = ext.toLowerCase();
  if (isSnapshotDir || ['.sqlite', '.db', '.sqlite3', '.sql'].includes(cleanExt)) {
    return { category: 'Banco de Dados', typeLabel: cleanExt ? cleanExt.slice(1).toUpperCase() : 'SQLite' };
  }
  if (['.xlsx', '.xls', '.csv', '.ods'].includes(cleanExt)) {
    return { category: 'Planilhas', typeLabel: cleanExt.slice(1).toUpperCase() };
  }
  if (['.pdf', '.docx', '.doc', '.odt'].includes(cleanExt)) {
    return { category: 'Atas e Contratos', typeLabel: cleanExt.slice(1).toUpperCase() };
  }
  if (['.jpg', '.jpeg', '.png', '.webp', '.mp4', '.mkv', '.avi'].includes(cleanExt)) {
    return { category: 'Imagens CFTV', typeLabel: cleanExt.slice(1).toUpperCase() };
  }
  if (['.txt', '.md', '.json', '.rtf', '.log'].includes(cleanExt)) {
    return { category: 'Documentos', typeLabel: cleanExt.slice(1).toUpperCase() };
  }
  return { category: 'Outros', typeLabel: cleanExt ? cleanExt.slice(1).toUpperCase() : 'Arquivo' };
}

function guessMimeType(ext: string): string {
  switch (ext.toLowerCase()) {
    case '.json':
      return 'application/json';
    case '.txt':
    case '.log':
    case '.md':
      return 'text/plain; charset=utf-8';
    case '.csv':
      return 'text/csv; charset=utf-8';
    case '.pdf':
      return 'application/pdf';
    case '.sqlite':
    case '.db':
    case '.sqlite3':
      return 'application/x-sqlite3';
    case '.png':
      return 'image/png';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    default:
      return 'application/octet-stream';
  }
}

function makeFileId(localPath: string): string {
  const digest = crypto.createHash('sha1').update(path.resolve(localPath)).digest('hex').slice(0, 16);
  return `FILE-${digest.toUpperCase()}`;
}

function calculateNextScheduledIso(policy: {
  enabled: boolean;
  frequency: string;
  timeOfDay: string;
  daysOfWeek: number[];
}): string {
  if (!policy.enabled) return '';
  const now = new Date();
  if (policy.frequency === 'cada-6h') {
    const next = new Date(now.getTime() + 6 * 60 * 60 * 1000);
    next.setMinutes(0, 0, 0);
    return next.toISOString();
  }
  const [hhStr, mmStr] = (policy.timeOfDay || '02:00').split(':');
  const hours = Number.parseInt(hhStr, 10) || 0;
  const minutes = Number.parseInt(mmStr, 10) || 0;
  const candidate = new Date(now);
  candidate.setHours(hours, minutes, 0, 0);
  if (candidate.getTime() <= now.getTime()) {
    candidate.setDate(candidate.getDate() + 1);
  }
  const allowedDays =
    policy.frequency === 'diario'
      ? [0, 1, 2, 3, 4, 5, 6]
      : policy.frequency === 'dias-uteis'
        ? [1, 2, 3, 4, 5]
        : policy.daysOfWeek.length > 0
          ? policy.daysOfWeek
          : [1];

  for (let i = 0; i < 8; i += 1) {
    if (allowedDays.includes(candidate.getDay())) {
      return candidate.toISOString();
    }
    candidate.setDate(candidate.getDate() + 1);
  }
  return candidate.toISOString();
}

export class BackupEngine {
  private readonly sqlite: LocalSqliteManager;
  private readonly driveClient: GoogleDriveClient;
  private readonly oauth: GoogleOAuthManager;
  private readonly watchedRootsOverride: string[] | null;
  private activeRunPromise: Promise<void> | null = null;
  private session: EngineRealtimeSession;

  constructor(options: {
    sqlite: LocalSqliteManager;
    driveClient: GoogleDriveClient;
    oauth: GoogleOAuthManager;
    watchedRootsOverride?: string[];
  }) {
    this.sqlite = options.sqlite;
    this.driveClient = options.driveClient;
    this.oauth = options.oauth;
    this.watchedRootsOverride = options.watchedRootsOverride ?? null;
    this.session = this.createIdleSession();
  }

  private createIdleSession(): EngineRealtimeSession {
    return {
      runId: '',
      status: 'idle',
      origin: 'manual',
      responsibleUser: null,
      overallProgress: 0,
      currentFileProgress: 0,
      currentFileName: null,
      totalFilesToProcess: 0,
      processedFiles: 0,
      remainingFiles: 0,
      skippedIdenticalFiles: 0,
      transferredBytes: 0,
      totalBytesToTransfer: 0,
      transferSpeedMBps: 0,
      elapsedSeconds: 0,
      etaSeconds: 0,
      failures: [],
      connectionState: 'online',
      startedAt: null,
      queueFileIds: [],
      currentQueueIndex: 0,
      newAndModifiedCompleted: 0,
    };
  }

  getSession(): EngineRealtimeSession {
    return { ...this.session };
  }

  private getScanRoots(): Array<{ rootDir: string; label: string; isSnapshots: boolean }> {
    if (this.watchedRootsOverride && this.watchedRootsOverride.length > 0) {
      return this.watchedRootsOverride.map((dir) => ({
        rootDir: path.resolve(dir),
        label: path.basename(path.resolve(dir)) || dir,
        isSnapshots: path.resolve(dir) === path.resolve(this.sqlite.snapshotsDir),
      }));
    }

    const roots = new Map<string, { rootDir: string; label: string; isSnapshots: boolean }>();
    const addRoot = (dir: string, label: string, isSnapshots: boolean) => {
      const resolved = path.resolve(dir);
      if (!roots.has(resolved)) {
        roots.set(resolved, { rootDir: resolved, label, isSnapshots });
      }
    };

    addRoot(this.sqlite.snapshotsDir, 'BancoDados/Snapshots', true);
    addRoot(this.sqlite.monitoredFilesDir, 'ArquivosPortaria', false);

    for (const configured of this.sqlite.getWatchedFolders()) {
      // Pula caminhos específicos do Windows quando executando em Linux/container caso não existam
      if (/^[a-zA-Z]:\\/.test(configured) && process.platform !== 'win32') {
        continue;
      }
      if (fs.existsSync(configured)) {
        const resolved = path.resolve(configured);
        addRoot(resolved, path.basename(resolved) || configured, false);
      }
    }

    return Array.from(roots.values());
  }

  private collectFilesRecursively(
    rootDir: string,
    currentDir: string,
    results: Array<{ fullPath: string; relPath: string }>
  ): void {
    if (!fs.existsSync(currentDir)) return;
    const entries = fs.readdirSync(currentDir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isSymbolicLink()) continue;
      const fullPath = path.join(currentDir, entry.name);
      if (entry.isDirectory()) {
        this.collectFilesRecursively(rootDir, fullPath, results);
      } else if (entry.isFile()) {
        if (entry.name.endsWith('.tmp') || entry.name.startsWith('.')) continue;
        const relPath = path.relative(rootDir, fullPath).split(path.sep).join('/');
        results.push({ fullPath, relPath });
      }
    }
  }

  /**
   * Varre os diretórios reais em disco, calcula SHA-256 de cada arquivo e classifica
   * incrementalmente (novo, modificado, salvo/idêntico, excluído localmente).
   */
  scanWorkspace(): StoredTrackedFile[] {
    const driveSummary = this.sqlite.getLinkedDriveSummary();
    const targetRootFolder = driveSummary.targetRootFolder;
    const existingList = this.sqlite.listTrackedFilesWithVersions();
    const existingByPath = new Map<string, StoredTrackedFile>();
    for (const item of existingList) {
      existingByPath.set(path.resolve(item.localPath), item);
    }

    const seenPaths = new Set<string>();
    const folderAggregates = new Map<
      string,
      { cloudPath: string; filesCount: number; totalBytes: number; pendingCount: number; failedCount: number }
    >();

    for (const root of this.getScanRoots()) {
      const discovered: Array<{ fullPath: string; relPath: string }> = [];
      this.collectFilesRecursively(root.rootDir, root.rootDir, discovered);

      const baseSourceFolder = root.label;
      if (!folderAggregates.has(baseSourceFolder)) {
        folderAggregates.set(baseSourceFolder, {
          cloudPath: `${targetRootFolder}/${baseSourceFolder}`,
          filesCount: 0,
          totalBytes: 0,
          pendingCount: 0,
          failedCount: 0,
        });
      }

      for (const item of discovered) {
        const absPath = path.resolve(item.fullPath);
        seenPaths.add(absPath);

        const stat = fs.statSync(absPath);
        const sha256 = computeFileSha256(absPath);
        const ext = path.extname(item.relPath);
        const { category, typeLabel } = classifyFileByExtension(ext, root.isSnapshots);
        const relDir = path.dirname(item.relPath);
        const sourceFolder =
          relDir && relDir !== '.' ? `${baseSourceFolder}/${relDir}` : baseSourceFolder;
        const cloudPath = `${targetRootFolder}/${sourceFolder}/${path.basename(item.relPath)}`;

        const existing = existingByPath.get(absPath);
        const id = existing?.id ?? makeFileId(absPath);
        const localModifiedAt = stat.mtime.toISOString();
        const createdAt = existing?.createdAt ?? stat.birthtime.toISOString();

        let status: StoredTrackedFile['status'] = 'novo';
        let integrityStatus: StoredTrackedFile['integrityStatus'] = 'pendente';
        let versionsCount = existing?.versionsCount ?? 0;
        let lastUploadedAt = existing?.lastUploadedAt ?? null;
        let lastVerifiedAt = existing?.lastVerifiedAt ?? null;
        let failureReason = existing?.failureReason ?? null;

        if (existing && existing.lastUploadedAt !== null) {
          const uploadedSha256 = existing.versions[0]?.sha256 ?? existing.sha256;
          if (uploadedSha256 === sha256) {
            status = existing.status === 'identico' ? 'identico' : 'salvo';
            integrityStatus = existing.integrityStatus === 'verificado' ? 'verificado' : 'pendente';
            failureReason = null;
          } else {
            status = 'modificado';
            integrityStatus = 'pendente';
            failureReason = null;
          }
        } else if (existing?.status === 'falha') {
          status = 'falha';
        }

        this.sqlite.upsertTrackedFile({
          id,
          name: path.basename(item.relPath),
          sourceFolder,
          localPath: absPath,
          cloudPath,
          typeLabel,
          extension: ext || '',
          category,
          sizeBytes: stat.size,
          createdAt,
          localModifiedAt,
          lastUploadedAt,
          lastVerifiedAt,
          status,
          integrityStatus,
          versionsCount,
          failureReason,
          isDeletedLocally: false,
          sha256,
          driveFileId: existing?.driveFileId ?? null,
          driveFolderId: existing?.driveFolderId ?? null,
        });

        const agg = folderAggregates.get(sourceFolder) ?? {
          cloudPath: `${targetRootFolder}/${sourceFolder}`,
          filesCount: 0,
          totalBytes: 0,
          pendingCount: 0,
          failedCount: 0,
        };
        agg.filesCount += 1;
        agg.totalBytes += stat.size;
        if (['novo', 'modificado', 'pendente', 'transferindo'].includes(status)) {
          agg.pendingCount += 1;
        }
        if (status === 'falha') {
          agg.failedCount += 1;
        }
        folderAggregates.set(sourceFolder, agg);
      }
    }

    // Preserva em nuvem arquivos previamente salvos que foram apagados localmente
    for (const existing of existingList) {
      const absPath = path.resolve(existing.localPath);
      if (!seenPaths.has(absPath) && existing.lastUploadedAt !== null && !existing.isDeletedLocally) {
        this.sqlite.upsertTrackedFile({
          ...existing,
          isDeletedLocally: true,
        });
      }
    }

    const existingFolders = new Map(
      this.sqlite.listRemoteFolders().map((folder) => [folder.localPath, folder])
    );

    for (const [localPath, agg] of folderAggregates.entries()) {
      const prev = existingFolders.get(localPath);
      this.sqlite.upsertRemoteFolder({
        localPath,
        cloudPath: agg.cloudPath,
        driveFolderId: prev?.driveFolderId ?? null,
        filesCount: agg.filesCount,
        totalBytes: agg.totalBytes,
        lastVerifiedCloudDate: prev?.lastVerifiedCloudDate ?? '',
        pendingCount: agg.pendingCount,
        failedCount: agg.failedCount,
      });
    }

    return this.sqlite.listTrackedFilesWithVersions();
  }

  /**
   * Inicia um backup incremental real (ou retorna imediatamente após disparo assíncrono).
   * Para execução síncrona em testes ou CLI, passe waitForCompletion: true.
   */
  async startBackup(options?: {
    origin?: 'manual' | 'automatico';
    responsibleUser?: string | null;
    waitForCompletion?: boolean;
  }): Promise<EngineRealtimeSession> {
    if (this.session.status === 'running' || this.session.status === 'paused') {
      throw new Error('Já existe um processo de backup em andamento.');
    }

    const driveSummary = this.sqlite.getLinkedDriveSummary();
    if (!driveSummary.linked || !driveSummary.accountEmail) {
      throw new Error(
        'Aguardando vinculação: vincule a conta Google Drive institucional na Área Administrativa antes de enviar backups.'
      );
    }
    if (!driveSummary.realBackupAuthorized) {
      throw new Error(
        'Envio real aguardando autorização administrativa explícita na Área Administrativa.'
      );
    }

    const files = this.scanWorkspace();
    const toProcess = files.filter(
      (f) => !f.isDeletedLocally && ['novo', 'modificado', 'pendente', 'falha'].includes(f.status)
    );
    const identicalFiles = files.filter(
      (f) => !f.isDeletedLocally && f.lastUploadedAt !== null && (f.status === 'salvo' || f.status === 'identico')
    );

    const runId = `RUN-${Date.now()}`;
    const startedAt = new Date().toISOString();
    const totalBytesToTransfer = toProcess.reduce((acc, f) => acc + f.sizeBytes, 0);

    this.session = {
      runId,
      status: 'running',
      origin: options?.origin ?? 'manual',
      responsibleUser: options?.responsibleUser ?? driveSummary.accountEmail,
      overallProgress: toProcess.length === 0 ? 100 : 0,
      currentFileProgress: 0,
      currentFileName: toProcess[0]?.name ?? null,
      totalFilesToProcess: toProcess.length,
      processedFiles: 0,
      remainingFiles: toProcess.length,
      skippedIdenticalFiles: identicalFiles.length,
      transferredBytes: 0,
      totalBytesToTransfer,
      transferSpeedMBps: 0,
      elapsedSeconds: 0,
      etaSeconds: 0,
      failures: [],
      connectionState: 'online',
      startedAt,
      queueFileIds: toProcess.map((f) => f.id),
      currentQueueIndex: 0,
      newAndModifiedCompleted: 0,
    };

    this.activeRunPromise = this.executeBackupLoop(toProcess, identicalFiles, files).finally(() => {
      this.activeRunPromise = null;
    });

    if (options?.waitForCompletion) {
      await this.activeRunPromise;
    }

    return this.getSession();
  }

  private async executeBackupLoop(
    toProcess: StoredTrackedFile[],
    identicalFiles: StoredTrackedFile[],
    allScannedFiles: StoredTrackedFile[]
  ): Promise<void> {
    const startMs = Date.now();
    const startedAt = this.session.startedAt ?? new Date().toISOString();
    const failures: Array<{ fileName: string; sourceFolder: string; reason: string }> = [];
    const folderIdsToVerify = new Set<string>();
    const touchedSourceFolders = new Set<string>();

    try {
      const { folderId: rootFolderId } = await this.driveClient.ensureTargetRootFolder();
      folderIdsToVerify.add(rootFolderId);

      // Marca arquivos idênticos explicitamente como preservados sem retransmissão
      for (const ident of identicalFiles) {
        this.sqlite.upsertTrackedFile({
          ...ident,
          status: 'identico',
        });
      }

      for (let idx = 0; idx < toProcess.length; idx += 1) {
        while (this.session.status === 'paused') {
          await new Promise((r) => setTimeout(r, 150));
        }
        if (this.session.status === 'cancelling') {
          break;
        }

        const file = toProcess[idx];
        this.session.currentQueueIndex = idx;
        this.session.currentFileName = file.name;
        this.session.currentFileProgress = 15;

        this.sqlite.upsertTrackedFile({
          ...file,
          status: 'transferindo',
          failureReason: null,
        });

        try {
          const folderHierarchyId = await this.driveClient.ensureFolderHierarchy(
            file.sourceFolder,
            rootFolderId
          );
          folderIdsToVerify.add(folderHierarchyId);
          touchedSourceFolders.add(file.sourceFolder);

          const uploaded = await this.driveClient.uploadLocalFile({
            localPath: file.localPath,
            cloudFileName: file.name,
            parentFolderId: folderHierarchyId,
            existingDriveFileId: file.driveFileId,
            mimeType: guessMimeType(file.extension),
            sha256: file.sha256,
            condoguardKind:
              file.sourceFolder === 'BancoDados/Snapshots' ? 'sqlite_snapshot' : 'portaria_file',
          });

          const verifiedAt = new Date().toISOString();
          const nextVersionNumber = file.versionsCount + 1;
          const note =
            file.versionsCount === 0
              ? 'Primeiro envio verificado no Google Drive (SHA-256 + MD5)'
              : 'Atualização incremental verificada no Google Drive';

          const versionEntry: StoredFileVersion = {
            versionNumber: nextVersionNumber,
            uploadedAt: verifiedAt,
            localModifiedAt: file.localModifiedAt,
            sizeBytes: uploaded.sizeBytes,
            sha256: uploaded.sha256,
            trigger: this.session.origin === 'automatico' ? 'Automático' : 'Manual',
            note,
            driveFileId: uploaded.driveFileId,
          };

          this.sqlite.upsertTrackedFile({
            ...file,
            status: 'salvo',
            integrityStatus: 'verificado',
            lastUploadedAt: verifiedAt,
            lastVerifiedAt: verifiedAt,
            versionsCount: nextVersionNumber,
            failureReason: null,
            driveFileId: uploaded.driveFileId,
            driveFolderId: folderHierarchyId,
          });
          this.sqlite.addFileVersion(file.id, versionEntry);

          if (file.sourceFolder === 'BancoDados/Snapshots' && file.name.endsWith('.sqlite')) {
            const snap = this.sqlite.listSnapshots().find((s) => s.fileName === file.name);
            if (snap) {
              this.sqlite.markSnapshotSyncedToDrive(snap.id);
            }
          }

          this.session.transferredBytes += uploaded.sizeBytes;
          this.session.newAndModifiedCompleted += 1;
          this.session.currentFileProgress = 100;
        } catch (err) {
          const reason = err instanceof Error ? err.message : 'Erro desconhecido ao enviar arquivo.';
          failures.push({
            fileName: file.name,
            sourceFolder: file.sourceFolder,
            reason,
          });
          this.sqlite.upsertTrackedFile({
            ...file,
            status: 'falha',
            integrityStatus: 'divergente',
            failureReason: reason,
          });
          this.session.failures = [...failures];
        }

        this.session.processedFiles = idx + 1;
        this.session.remainingFiles = Math.max(0, toProcess.length - (idx + 1));
        this.session.elapsedSeconds = Math.max(1, Math.round((Date.now() - startMs) / 1000));
        this.session.transferSpeedMBps = Number(
          (this.session.transferredBytes / (1024 * 1024) / Math.max(0.5, (Date.now() - startMs) / 1000)).toFixed(2)
        );
        this.session.overallProgress =
          toProcess.length > 0 ? Math.round(((idx + 1) / toProcess.length) * 100) : 100;
      }

      const endedAt = new Date().toISOString();
      const wasCancelled = this.session.status === 'cancelling';
      const result: StoredExecutionRecord['result'] = wasCancelled
        ? 'cancelado'
        : failures.length > 0 && this.session.newAndModifiedCompleted === 0 && toProcess.length > 0
          ? 'falha'
          : failures.length > 0
            ? 'incompleto'
            : 'concluido';

      const integrityVerified = result === 'concluido' && failures.length === 0;
      let remoteFolderUpdated = false;

      // REGRA OBRIGATÓRIA: Atualiza a data das pastas remotas SOMENTE após conclusão e verificação integral
      if (result === 'concluido' && integrityVerified) {
        for (const folderId of folderIdsToVerify) {
          await this.driveClient.markFolderVerifiedTimestamp(folderId, endedAt);
        }
        const existingFolders = this.sqlite.listRemoteFolders();
        for (const folder of existingFolders) {
          if (touchedSourceFolders.has(folder.localPath) || toProcess.length === 0) {
            this.sqlite.upsertRemoteFolder({
              ...folder,
              lastVerifiedCloudDate: endedAt,
            });
          }
        }
        remoteFolderUpdated = true;
        this.session.status = 'completed';
        this.session.overallProgress = 100;
      } else if (wasCancelled) {
        this.session.status = 'cancelled';
      } else {
        this.session.status = 'failed';
      }

      const datasetTotalBytes = allScannedFiles
        .filter((f) => !f.isDeletedLocally)
        .reduce((acc, f) => acc + f.sizeBytes, 0);

      const executionRecord: StoredExecutionRecord = {
        id: this.session.runId,
        startedAt,
        endedAt,
        durationSeconds: Math.max(1, Math.round((Date.now() - startMs) / 1000)),
        origin: this.session.origin,
        responsibleUser: this.session.responsibleUser,
        filesAnalyzed: allScannedFiles.filter((f) => !f.isDeletedLocally).length,
        newAndModifiedFiles: this.session.newAndModifiedCompleted,
        identicalPreservedFiles: identicalFiles.length,
        failedFiles: failures.length,
        transferredBytes: this.session.transferredBytes,
        datasetTotalBytes,
        result,
        integrityVerified,
        remoteFolderUpdated,
        summaryNote:
          result === 'concluido'
            ? `Backup incremental concluído: ${this.session.newAndModifiedCompleted} arquivo(s) enviado(s) e ${identicalFiles.length} idêntico(s) preservado(s) sem reenvio.`
            : result === 'cancelado'
              ? 'Execução cancelada pelo operador antes da conclusão integral. Data remota preservada.'
              : `Execução encerrada com ${failures.length} falha(s). Data remota preservada sem alteração.`,
        failures,
      };

      this.sqlite.recordExecution(executionRecord);
      this.sqlite.recordActivity({
        type: 'backup',
        title:
          result === 'concluido'
            ? `Backup incremental concluído (${this.session.newAndModifiedCompleted} enviado(s))`
            : result === 'cancelado'
              ? 'Backup incremental cancelado'
              : 'Backup incremental concluído com falhas',
        detail: executionRecord.summaryNote,
        actor: this.session.responsibleUser || 'Agente Local',
        status: result === 'concluido' ? 'sucesso' : result === 'cancelado' ? 'aviso' : 'erro',
      });

      this.scanWorkspace();
      await this.driveClient.queryLiveQuotaAndProfile().catch(() => {});
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha geral no motor de backup.';
      this.session.status = 'failed';
      this.session.connectionState = 'desconectado';
      this.session.failures = [{ fileName: 'Execução Geral', sourceFolder: '-', reason: msg }];
      this.sqlite.recordExecution({
        id: this.session.runId,
        startedAt,
        endedAt: new Date().toISOString(),
        durationSeconds: Math.max(1, Math.round((Date.now() - startMs) / 1000)),
        origin: this.session.origin,
        responsibleUser: this.session.responsibleUser,
        filesAnalyzed: allScannedFiles.length,
        newAndModifiedFiles: this.session.newAndModifiedCompleted,
        identicalPreservedFiles: identicalFiles.length,
        failedFiles: 1,
        transferredBytes: this.session.transferredBytes,
        datasetTotalBytes: allScannedFiles.reduce((acc, f) => acc + f.sizeBytes, 0),
        result: 'falha',
        integrityVerified: false,
        remoteFolderUpdated: false,
        summaryNote: msg,
        failures: [{ fileName: 'Execução Geral', sourceFolder: '-', reason: msg }],
      });
    }
  }

  pauseBackup(): EngineRealtimeSession {
    if (this.session.status === 'running') {
      this.session.status = 'paused';
    }
    return this.getSession();
  }

  resumeBackup(): EngineRealtimeSession {
    if (this.session.status === 'paused') {
      this.session.status = 'running';
    }
    return this.getSession();
  }

  cancelBackup(): EngineRealtimeSession {
    if (this.session.status === 'running' || this.session.status === 'paused') {
      this.session.status = 'cancelling';
    }
    return this.getSession();
  }

  async syncSingleFile(fileId: string, actor?: string | null): Promise<StoredTrackedFile> {
    const driveSummary = this.sqlite.getLinkedDriveSummary();
    if (!driveSummary.linked || !driveSummary.realBackupAuthorized) {
      throw new Error(
        'Envio real bloqueado: vincule a conta institucional e confirme a autorização administrativa.'
      );
    }

    const file = this.sqlite.getTrackedFileById(fileId);
    if (!file) {
      throw new Error('Arquivo não localizado no inventário.');
    }
    if (file.isDeletedLocally || !fs.existsSync(file.localPath)) {
      throw new Error('Arquivo local inacessível ou removido do disco.');
    }

    const currentSha256 = computeFileSha256(file.localPath);
    if (file.lastUploadedAt !== null && file.sha256 === currentSha256 && file.driveFileId) {
      const preserved: StoredTrackedFile = {
        ...file,
        status: 'identico',
        integrityStatus: 'verificado',
        lastVerifiedAt: new Date().toISOString(),
      };
      this.sqlite.upsertTrackedFile(preserved);
      return this.sqlite.getTrackedFileById(fileId)!;
    }

    const { folderId: rootFolderId } = await this.driveClient.ensureTargetRootFolder();
    const folderHierarchyId = await this.driveClient.ensureFolderHierarchy(
      file.sourceFolder,
      rootFolderId
    );
    const uploaded = await this.driveClient.uploadLocalFile({
      localPath: file.localPath,
      cloudFileName: file.name,
      parentFolderId: folderHierarchyId,
      existingDriveFileId: file.driveFileId,
      mimeType: guessMimeType(file.extension),
      sha256: currentSha256,
    });

    const verifiedAt = new Date().toISOString();
    await this.driveClient.markFolderVerifiedTimestamp(folderHierarchyId, verifiedAt);

    const nextVersion = file.versionsCount + 1;
    this.sqlite.upsertTrackedFile({
      ...file,
      sha256: currentSha256,
      sizeBytes: uploaded.sizeBytes,
      status: 'salvo',
      integrityStatus: 'verificado',
      lastUploadedAt: verifiedAt,
      lastVerifiedAt: verifiedAt,
      versionsCount: nextVersion,
      failureReason: null,
      driveFileId: uploaded.driveFileId,
      driveFolderId: folderHierarchyId,
    });
    this.sqlite.addFileVersion(file.id, {
      versionNumber: nextVersion,
      uploadedAt: verifiedAt,
      localModifiedAt: file.localModifiedAt,
      sizeBytes: uploaded.sizeBytes,
      sha256: currentSha256,
      trigger: 'Manual',
      note: 'Sincronização unitária concluída com verificação SHA-256 e MD5',
      driveFileId: uploaded.driveFileId,
    });
    this.sqlite.recordActivity({
      type: 'backup',
      title: `Arquivo sincronizado: ${file.name}`,
      detail: `Envio unitário verificado para ${file.cloudPath}.`,
      actor: actor || driveSummary.accountEmail || 'Administrador',
      status: 'sucesso',
    });

    this.scanWorkspace();
    return this.sqlite.getTrackedFileById(fileId)!;
  }

  async verifySingleFile(fileId: string): Promise<StoredTrackedFile> {
    const file = this.sqlite.getTrackedFileById(fileId);
    if (!file) {
      throw new Error('Arquivo não localizado no inventário.');
    }

    const nowIso = new Date().toISOString();
    let integrityStatus: StoredTrackedFile['integrityStatus'] = 'verificado';
    let status = file.status;
    let failureReason: string | null = null;

    if (!file.isDeletedLocally) {
      if (!fs.existsSync(file.localPath)) {
        integrityStatus = 'inacessivel';
        failureReason = 'Arquivo local inacessível no caminho monitorado.';
      } else {
        const currentSha = computeFileSha256(file.localPath);
        if (currentSha !== file.sha256) {
          integrityStatus = 'divergente';
          status = 'modificado';
          failureReason = 'Conteúdo local alterado desde a última varredura.';
        }
      }
    }

    if (integrityStatus === 'verificado' && file.driveFileId && this.sqlite.getLinkedDriveSummary().linked) {
      const remote = await this.driveClient.verifyRemoteFileMetadata(file.driveFileId);
      if (!remote.exists) {
        integrityStatus = 'divergente';
        status = 'falha';
        failureReason = 'Arquivo não localizado na pasta remota do Google Drive.';
      } else if (remote.localSha256 && remote.localSha256 !== file.sha256) {
        integrityStatus = 'divergente';
        failureReason = 'Divergência de hash SHA-256 entre o inventário local e os metadados remotos.';
      }
    }

    this.sqlite.upsertTrackedFile({
      ...file,
      status,
      integrityStatus,
      lastVerifiedAt: nowIso,
      failureReason,
    });

    this.sqlite.recordActivity({
      type: 'verificacao',
      title: `Verificação SHA-256: ${file.name}`,
      detail:
        integrityStatus === 'verificado'
          ? 'Integridade local e metadados confirmados com sucesso.'
          : failureReason || 'Divergência detectada durante verificação.',
      actor: 'Verificador de Integridade',
      status: integrityStatus === 'verificado' ? 'sucesso' : 'aviso',
    });

    return this.sqlite.getTrackedFileById(fileId)!;
  }

  private resolveSafeRestoreDirectory(
    destinationMode: 'original' | 'alternativa',
    customDestinationPath: string
  ): string {
    const baseRestore = path.resolve(this.sqlite.restoreStagingDir);
    fs.mkdirSync(baseRestore, { recursive: true });
    if (destinationMode === 'original') {
      return baseRestore;
    }

    const cleanCustom = customDestinationPath
      .trim()
      .replace(/^([a-zA-Z]:)?[\\/]+/, '')
      .replace(/\.\./g, '')
      .replace(/[<>:"|?*]/g, '_');

    if (!cleanCustom) {
      return baseRestore;
    }
    const target = path.resolve(baseRestore, cleanCustom);
    if (!target.startsWith(baseRestore + path.sep) && target !== baseRestore) {
      throw new Error('Diretório alternativo de restauração fora do escopo permitido.');
    }
    fs.mkdirSync(target, { recursive: true });
    return target;
  }

  async restoreFiles(input: {
    fileIds: string[];
    destinationMode: 'original' | 'alternativa';
    customDestinationPath?: string;
    conflictPolicy: 'manter-ambos' | 'sobrescrever' | 'ignorar';
    actor?: string | null;
  }): Promise<RestoreExecutionResult> {
    if (!Array.isArray(input.fileIds) || input.fileIds.length === 0) {
      throw new Error('Selecione ao menos um arquivo para restaurar.');
    }

    const requestId = `RST-${Date.now()}`;
    const executedAt = new Date().toISOString();
    const altBaseDir = this.resolveSafeRestoreDirectory(
      input.destinationMode,
      input.customDestinationPath ?? ''
    );

    const items: RestoreExecutionResult['items'] = [];
    let restoredCount = 0;
    let skippedCount = 0;
    let failedCount = 0;

    for (const fileId of input.fileIds) {
      const file = this.sqlite.getTrackedFileById(fileId);
      if (!file) {
        failedCount += 1;
        items.push({
          fileId,
          fileName: fileId,
          targetPath: '-',
          source: 'snapshot_local',
          sha256Verified: false,
          status: 'falha',
          message: 'Arquivo não encontrado no catálogo.',
        });
        continue;
      }

      try {
        let content: Buffer;
        let source: 'google_drive' | 'snapshot_local';

        if (file.driveFileId && this.sqlite.getLinkedDriveSummary().linked) {
          content = await this.driveClient.downloadFileBytes(file.driveFileId);
          source = 'google_drive';
        } else if (fs.existsSync(file.localPath)) {
          content = fs.readFileSync(file.localPath);
          source = 'snapshot_local';
        } else {
          throw new Error('Arquivo indisponível localmente e sem cópia remota vinculada.');
        }

        const downloadedSha = crypto.createHash('sha256').update(content).digest('hex');
        const sha256Verified = downloadedSha === file.sha256;
        if (!sha256Verified) {
          throw new Error('Falha na verificação de integridade SHA-256 do arquivo restaurado.');
        }

        let targetPath: string;
        if (input.destinationMode === 'original' && fs.existsSync(path.dirname(file.localPath))) {
          targetPath = path.resolve(file.localPath);
        } else {
          const safeName = path.basename(file.name).replace(/[^a-zA-Z0-9._ -]/g, '_');
          targetPath = path.resolve(altBaseDir, safeName);
        }

        if (fs.existsSync(targetPath)) {
          if (input.conflictPolicy === 'ignorar') {
            skippedCount += 1;
            items.push({
              fileId: file.id,
              fileName: file.name,
              targetPath,
              source,
              sha256Verified,
              status: 'ignorado_existente',
              message: 'Arquivo já existente no destino; preservado conforme política.',
            });
            continue;
          }
          if (input.conflictPolicy === 'manter-ambos') {
            const parsed = path.parse(targetPath);
            targetPath = path.join(parsed.dir, `${parsed.name}_restaurado_${Date.now()}${parsed.ext}`);
          }
        }

        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        fs.writeFileSync(targetPath, content);
        restoredCount += 1;
        items.push({
          fileId: file.id,
          fileName: file.name,
          targetPath,
          source,
          sha256Verified,
          status: 'restaurado',
          message:
            source === 'google_drive'
              ? 'Baixado do Google Drive e validado via SHA-256.'
              : 'Restaurado do cofre local com SHA-256 verificado.',
        });
      } catch (err) {
        failedCount += 1;
        items.push({
          fileId: file.id,
          fileName: file.name,
          targetPath: altBaseDir,
          source: 'snapshot_local',
          sha256Verified: false,
          status: 'falha',
          message: err instanceof Error ? err.message : 'Erro ao restaurar arquivo.',
        });
      }
    }

    this.sqlite.recordActivity({
      type: 'restauracao',
      title: `Restauração concluída (${restoredCount} arquivo(s))`,
      detail: `Destino: ${altBaseDir} | Restaurados: ${restoredCount} | Ignorados: ${skippedCount} | Falhas: ${failedCount}.`,
      actor: input.actor || 'Operador Portaria',
      status: failedCount > 0 ? 'aviso' : 'sucesso',
    });

    this.scanWorkspace();
    return {
      requestId,
      executedAt,
      destinationBase: altBaseDir,
      restoredCount,
      skippedCount,
      failedCount,
      items,
    };
  }

  /**
   * Avalia e dispara o agendamento automático em segundo plano (independente da UI aberta).
   */
  async tickScheduler(now: Date = new Date()): Promise<{ triggered: boolean; reason: string }> {
    const policy = this.sqlite.getSchedulePolicy();
    if (!policy.enabled) {
      return { triggered: false, reason: 'Agendamento desabilitado.' };
    }

    const lastRunMs = policy.lastScheduledRunAt ? new Date(policy.lastScheduledRunAt).getTime() : 0;
    let shouldTrigger = false;

    if (policy.frequency === 'cada-6h') {
      if (!lastRunMs || now.getTime() - lastRunMs >= 6 * 60 * 60 * 1000) {
        shouldTrigger = true;
      }
    } else {
      const [hhStr, mmStr] = (policy.timeOfDay || '02:00').split(':');
      const targetHour = Number.parseInt(hhStr, 10) || 0;
      const targetMin = Number.parseInt(mmStr, 10) || 0;
      const allowedDays =
        policy.frequency === 'diario'
          ? [0, 1, 2, 3, 4, 5, 6]
          : policy.frequency === 'dias-uteis'
            ? [1, 2, 3, 4, 5]
            : policy.daysOfWeek.length > 0
              ? policy.daysOfWeek
              : [1];

      const scheduledToday = new Date(now);
      scheduledToday.setHours(targetHour, targetMin, 0, 0);

      if (
        allowedDays.includes(now.getDay()) &&
        now.getTime() >= scheduledToday.getTime() &&
        (!lastRunMs || lastRunMs < scheduledToday.getTime())
      ) {
        shouldTrigger = true;
      }
    }

    if (!shouldTrigger) {
      return { triggered: false, reason: 'Ainda fora da janela agendada.' };
    }

    const stampIso = now.toISOString();
    this.sqlite.markScheduleExecuted(stampIso);
    this.sqlite.createConsistentSnapshot({
      triggerSource: 'automatico',
      notes: `Snapshot agendado automaticamente (${policy.frequency} às ${policy.timeOfDay})`,
    });

    const driveSummary = this.sqlite.getLinkedDriveSummary();
    if (
      driveSummary.linked &&
      driveSummary.realBackupAuthorized &&
      this.session.status !== 'running' &&
      this.session.status !== 'paused'
    ) {
      await this.startBackup({
        origin: 'automatico',
        responsibleUser: 'Agendador Automático (Segundo Plano)',
        waitForCompletion: true,
      });
      return { triggered: true, reason: 'Snapshot local e backup incremental em nuvem executados.' };
    }

    this.scanWorkspace();
    this.sqlite.recordActivity({
      type: 'agendamento',
      title: 'Snapshot local agendado concluído',
      detail: driveSummary.linked
        ? 'Snapshot SQLite gerado; aguardando autorização administrativa para envio ao Google Drive.'
        : 'Snapshot SQLite gerado localmente; Google Drive aguardando vinculação.',
      actor: 'Agendador Automático',
      status: 'info',
    });

    return { triggered: true, reason: 'Snapshot local agendado gerado.' };
  }

  getDashboardPayload(envClientId?: string) {
    const driveSummary = this.sqlite.getLinkedDriveSummary(envClientId);
    const localConfig = this.sqlite.getLocalConfig(envClientId);
    const localStatus = this.sqlite.getStatus(envClientId);
    const files = this.sqlite.listTrackedFilesWithVersions();
    const executions = this.sqlite.listExecutions(100);
    const remoteFolders = this.sqlite.listRemoteFolders();
    const activities = this.sqlite.listActivities(150);
    const policy = this.sqlite.getSchedulePolicy();

    const isConnected = driveSummary.linked;
    const totalBytes = isConnected && driveSummary.lastQuota ? driveSummary.lastQuota.totalBytes : 0;
    const usedBytes = isConnected && driveSummary.lastQuota ? driveSummary.lastQuota.usedBytes : 0;

    const quota = {
      totalBytes,
      usedBytes,
      providerName: 'Google Drive',
      accountEmail: driveSummary.accountEmail,
      isConnected,
      lastQueriedAt: driveSummary.lastQuota?.queriedAt ?? '',
      sourceLabel: isConnected
        ? driveSummary.lastQuota
          ? 'Google Drive API v3 — Cota real consultada'
          : 'Google Drive conectado — clique para atualizar cota'
        : 'Aguardando vinculação',
    };

    const schedule = {
      enabled: policy.enabled,
      frequency: policy.frequency,
      timeOfDay: policy.timeOfDay,
      daysOfWeek: policy.daysOfWeek,
      sourceFolders: policy.sourceFolders,
      incrementalOnly: policy.incrementalOnly,
      verifyIntegrityAfterUpload: policy.verifyIntegrityAfterUpload,
      preserveDeletedInCloud: policy.preserveDeletedInCloud,
      bandwidthLimitMbps: policy.bandwidthLimitMbps,
      retryOnDisconnect: policy.retryOnDisconnect,
      maxRetries: policy.maxRetries,
      nextScheduledAt: calculateNextScheduledIso(policy),
    };

    return {
      quota,
      files,
      executions,
      remoteFolders,
      activities,
      timeSeries: this.sqlite.getDailyTimeSeries(usedBytes),
      schedule,
      session: this.getSession(),
      localStatus,
      localConfig,
      driveSummary,
      vault: this.oauth.getVaultPublicStatus(),
    };
  }
}
