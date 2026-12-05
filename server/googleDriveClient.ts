import crypto from 'node:crypto';
import fs from 'node:fs';
import {
  GOOGLE_DRIVE_ABOUT_ENDPOINT,
  parseGoogleDriveQuota,
  type GoogleOAuthManager,
  type ParsedDriveQuota,
} from './googleOAuthManager';
import {
  computeFileSha256,
  resolveConfinedPath,
  type EnvironmentManifest,
  type LocalSqliteManager,
  type SnapshotRecord,
} from './sqliteManager';

export interface DriveRemoteFileItem {
  id: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
  md5Checksum: string | null;
  modifiedTime: string;
  localSha256: string | null;
  condoguardKind: string | null;
}

export interface FictitiousIncrementalTestResult {
  runId: string;
  executedAt: string;
  accountEmail: string;
  targetTestFolder: string;
  targetFolderId: string;
  totalFilesEvaluated: number;
  uploadedCount: number;
  skippedIdenticalCount: number;
  verifiedCount: number;
  failedCount: number;
  bytesTransferred: number;
  bytesSavedByIncremental: number;
  remoteFolderUpdatedAt: string | null;
  items: Array<{
    name: string;
    action: 'enviado' | 'preservado_identico' | 'atualizado' | 'falha';
    sizeBytes: number;
    sha256: string;
    remoteMd5Match: boolean;
    driveFileId: string | null;
  }>;
}

export interface DriveConnectionValidationReport {
  runId: string;
  executedAt: string;
  overallPassed: boolean;
  accountEmail: string;
  accountDisplayName: string;
  quota: ParsedDriveQuota;
  targetRootFolder: string;
  targetFolderId: string;
  readWriteVerified: boolean;
  roundTripIntegrity: {
    fileName: string;
    driveFileId: string;
    originalSha256: string;
    downloadedSha256: string;
    bytesSent: number;
    bytesDownloaded: number;
    byteForByteMatch: boolean;
    remoteMd5Match: boolean;
  };
  incrementalCheck: {
    identicalPreservedCount: number;
    newUploadedCount: number;
    modifiedUpdatedCount: number;
    bytesTransferred: number;
    bytesSavedByIncremental: number;
    items: Array<{
      name: string;
      caseType: 'identico' | 'novo' | 'modificado';
      action: 'preservado_identico' | 'enviado' | 'atualizado' | 'falha';
      sizeBytes: number;
      sha256: string;
      remoteMd5Match: boolean;
      driveFileId: string | null;
    }>;
  };
  tokenRefreshCheck: {
    tested: boolean;
    refreshed: boolean;
    message: string;
  };
  remoteFolderUpdatedAt: string | null;
  errors: string[];
}

export interface RemoteBackupDiscoveryItem {
  id: string;
  name: string;
  kind: 'sqlite_snapshot' | 'environment_manifest';
  sizeBytes: number;
  modifiedTime: string;
  md5Checksum: string | null;
  localSha256: string | null;
  snapshotId: string | null;
}

type FetchLike = typeof fetch;

const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';
const SAFE_DRIVE_ID_RE = /^[a-zA-Z0-9_-]{8,128}$/;

function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function computeBufferMd5(buf: Buffer): string {
  return crypto.createHash('md5').update(buf).digest('hex');
}

export function computeBufferSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

/**
 * Cliente Google Drive API v3 (escopos mínimos drive.file + drive.metadata.readonly).
 * - Consulta cota real dinamicamente (zero valores fixos no código).
 * - Preserva arquivos idênticos sem retransmissão.
 * - Atualiza data/metadados da pasta remota somente após conclusão e verificação integral.
 */
export class GoogleDriveClient {
  private readonly oauth: GoogleOAuthManager;
  private readonly sqlite: LocalSqliteManager;
  private readonly fetchImpl: FetchLike;

  constructor(options: {
    oauth: GoogleOAuthManager;
    sqlite: LocalSqliteManager;
    fetchImpl?: FetchLike;
  }) {
    this.oauth = options.oauth;
    this.sqlite = options.sqlite;
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  private async authorizedFetch(url: string, init?: RequestInit): Promise<Response> {
    const { accessToken } = await this.oauth.ensureValidAccessToken();
    const headers = new Headers(init?.headers);
    headers.set('Authorization', `Bearer ${accessToken}`);
    return this.fetchImpl(url, { ...init, headers });
  }

  async queryLiveQuotaAndProfile(): Promise<{
    accountEmail: string;
    accountDisplayName: string;
    quota: ParsedDriveQuota;
    tokenRefreshed: boolean;
  }> {
    const { accessToken, refreshed } = await this.oauth.ensureValidAccessToken();
    const res = await this.fetchImpl(GOOGLE_DRIVE_ABOUT_ENDPOINT, {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    const json = (await res.json()) as {
      user?: { emailAddress?: string; displayName?: string };
      storageQuota?: {
        limit?: string;
        usage?: string;
        usageInDrive?: string;
        usageInDriveTrash?: string;
      };
      error?: { message?: string };
    };

    if (!res.ok || !json.user?.emailAddress) {
      throw new Error(
        json.error?.message || 'Não foi possível consultar a cota real da conta no Google Drive.'
      );
    }

    const quota = parseGoogleDriveQuota(json.storageQuota);
    this.sqlite.updateDriveQuotaCache({
      totalBytes: quota.totalBytes,
      usedBytes: quota.usedBytes,
      usageInDriveBytes: quota.usageInDriveBytes,
      isUnlimited: quota.isUnlimited,
      queriedAt: quota.queriedAt,
    });

    return {
      accountEmail: json.user.emailAddress.trim(),
      accountDisplayName: (json.user.displayName ?? json.user.emailAddress).trim(),
      quota,
      tokenRefreshed: refreshed,
    };
  }

  private async findChildByName(
    name: string,
    parentId?: string,
    onlyFolder = false
  ): Promise<DriveRemoteFileItem | null> {
    const clauses = [`name = '${escapeDriveQueryValue(name)}'`, 'trashed = false'];
    if (parentId) {
      if (!SAFE_DRIVE_ID_RE.test(parentId)) {
        throw new Error('ID de pasta Google Drive inválido.');
      }
      clauses.push(`'${parentId}' in parents`);
    } else {
      clauses.push("'root' in parents");
    }
    if (onlyFolder) {
      clauses.push("mimeType = 'application/vnd.google-apps.folder'");
    }

    const params = new URLSearchParams({
      q: clauses.join(' and '),
      fields: 'files(id,name,mimeType,size,md5Checksum,modifiedTime,appProperties)',
      pageSize: '10',
    });

    const res = await this.authorizedFetch(`${DRIVE_FILES_API}?${params.toString()}`);
    const data = (await res.json()) as {
      files?: Array<{
        id: string;
        name: string;
        mimeType: string;
        size?: string;
        md5Checksum?: string;
        modifiedTime?: string;
        appProperties?: Record<string, string>;
      }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      throw new Error(data.error?.message || 'Erro ao consultar pasta no Google Drive.');
    }

    const first = data.files?.[0];
    if (!first) return null;
    return {
      id: first.id,
      name: first.name,
      mimeType: first.mimeType,
      sizeBytes: Number(first.size ?? 0) || 0,
      md5Checksum: first.md5Checksum ?? null,
      modifiedTime: first.modifiedTime ?? new Date().toISOString(),
      localSha256: first.appProperties?.localSha256 ?? null,
      condoguardKind: first.appProperties?.condoguardKind ?? null,
    };
  }

  async ensureTargetRootFolder(): Promise<{ folderId: string; folderName: string }> {
    const summary = this.sqlite.getLinkedDriveSummary();
    if (!summary.linked) {
      throw new Error('Vincule e confirme uma conta Google Drive institucional antes de acessar a pasta raiz.');
    }

    const savedId = this.sqlite.getTargetFolderId();
    if (savedId && SAFE_DRIVE_ID_RE.test(savedId)) {
      try {
        const checkRes = await this.authorizedFetch(
          `${DRIVE_FILES_API}/${savedId}?fields=id,name,trashed`
        );
        if (checkRes.ok) {
          const meta = (await checkRes.json()) as { id?: string; name?: string; trashed?: boolean };
          if (meta.id && !meta.trashed) {
            return {
              folderId: meta.id,
              folderName: meta.name || summary.targetRootFolder,
            };
          }
        }
      } catch {
        // recria/localiza abaixo se inacessível
      }
    }

    const resolvedId = await this.ensureFolderHierarchy(summary.targetRootFolder);
    this.sqlite.saveTargetFolderId(resolvedId);
    return {
      folderId: resolvedId,
      folderName: summary.targetRootFolder,
    };
  }

  async ensureSubfolder(parentId: string, name: string): Promise<string> {
    if (!SAFE_DRIVE_ID_RE.test(parentId)) {
      throw new Error('Identificador da pasta pai no Google Drive inválido.');
    }
    const existing = await this.findChildByName(name, parentId, true);
    if (existing) {
      return existing.id;
    }

    const createRes = await this.authorizedFetch(`${DRIVE_FILES_API}?fields=id,name`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name,
        mimeType: 'application/vnd.google-apps.folder',
        parents: [parentId],
        appProperties: { condoguardManaged: 'true' },
      }),
    });
    const created = (await createRes.json()) as { id?: string; error?: { message?: string } };
    if (!createRes.ok || !created.id) {
      throw new Error(created.error?.message || `Falha ao criar subpasta "${name}" no Google Drive.`);
    }
    return created.id;
  }

  async ensureFolderHierarchy(folderPath: string, rootParentId?: string): Promise<string> {
    const segments = folderPath
      .split('/')
      .map((s) => s.trim())
      .filter((s) => s.length > 0)
      .slice(0, 8);

    if (segments.length === 0) {
      throw new Error('Caminho de pasta destino no Google Drive inválido.');
    }

    let currentParentId: string | undefined = rootParentId;
    for (const seg of segments) {
      const existing = await this.findChildByName(seg, currentParentId, true);
      if (existing) {
        currentParentId = existing.id;
        continue;
      }

      const body: Record<string, unknown> = {
        name: seg,
        mimeType: 'application/vnd.google-apps.folder',
        appProperties: { condoguardManaged: 'true' },
      };
      if (currentParentId) {
        body.parents = [currentParentId];
      }

      const createRes = await this.authorizedFetch(`${DRIVE_FILES_API}?fields=id,name`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const created = (await createRes.json()) as { id?: string; error?: { message?: string } };
      if (!createRes.ok || !created.id) {
        throw new Error(created.error?.message || `Falha ao criar pasta "${seg}" no Google Drive.`);
      }
      currentParentId = created.id;
    }

    return currentParentId!;
  }

  async listChildren(folderId: string): Promise<DriveRemoteFileItem[]> {
    if (!SAFE_DRIVE_ID_RE.test(folderId)) {
      throw new Error('Identificador de pasta inválido.');
    }
    const params = new URLSearchParams({
      q: `'${folderId}' in parents and trashed = false`,
      fields: 'files(id,name,mimeType,size,md5Checksum,modifiedTime,appProperties)',
      pageSize: '200',
    });

    const res = await this.authorizedFetch(`${DRIVE_FILES_API}?${params.toString()}`);
    const data = (await res.json()) as {
      files?: Array<{
        id: string;
        name: string;
        mimeType: string;
        size?: string;
        md5Checksum?: string;
        modifiedTime?: string;
        appProperties?: Record<string, string>;
      }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(data.error?.message || 'Erro ao listar arquivos no Google Drive.');
    }

    return (data.files ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      mimeType: f.mimeType,
      sizeBytes: Number(f.size ?? 0) || 0,
      md5Checksum: f.md5Checksum ?? null,
      modifiedTime: f.modifiedTime ?? new Date().toISOString(),
      localSha256: f.appProperties?.localSha256 ?? null,
      condoguardKind: f.appProperties?.condoguardKind ?? null,
    }));
  }

  private async uploadMultipartFile(input: {
    existingFileId?: string;
    parentFolderId: string;
    fileName: string;
    mimeType: string;
    content: Buffer;
    appProperties: Record<string, string>;
  }): Promise<{ id: string; md5Checksum: string | null; size: number; modifiedTime: string }> {
    const boundary = `condoguard_${crypto.randomBytes(8).toString('hex')}`;
    const metadata = input.existingFileId
      ? { name: input.fileName, appProperties: input.appProperties }
      : { name: input.fileName, parents: [input.parentFolderId], appProperties: input.appProperties };

    const preamble = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(
        metadata
      )}\r\n--${boundary}\r\nContent-Type: ${input.mimeType}\r\n\r\n`,
      'utf8'
    );
    const epilogue = Buffer.from(`\r\n--${boundary}--`, 'utf8');
    const body = Buffer.concat([preamble, input.content, epilogue]);

    const url = input.existingFileId
      ? `${DRIVE_UPLOAD_API}/${input.existingFileId}?uploadType=multipart&fields=id,name,md5Checksum,size,modifiedTime`
      : `${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id,name,md5Checksum,size,modifiedTime`;

    const res = await this.authorizedFetch(url, {
      method: input.existingFileId ? 'PATCH' : 'POST',
      headers: {
        'Content-Type': `multipart/related; boundary=${boundary}`,
      },
      body,
    });

    const data = (await res.json()) as {
      id?: string;
      md5Checksum?: string;
      size?: string;
      modifiedTime?: string;
      error?: { message?: string };
    };
    if (!res.ok || !data.id) {
      throw new Error(data.error?.message || `Falha no envio de "${input.fileName}" ao Google Drive.`);
    }

    return {
      id: data.id,
      md5Checksum: data.md5Checksum ?? null,
      size: Number(data.size ?? input.content.length) || input.content.length,
      modifiedTime: data.modifiedTime ?? new Date().toISOString(),
    };
  }

  async uploadLocalFile(input: {
    localPath: string;
    cloudFileName: string;
    parentFolderId: string;
    existingDriveFileId?: string | null;
    mimeType?: string;
    sha256?: string;
    condoguardKind?: string;
  }): Promise<{
    driveFileId: string;
    md5Match: boolean;
    sizeBytes: number;
    sha256: string;
    modifiedTime: string;
  }> {
    if (!fs.existsSync(input.localPath)) {
      throw new Error(`Arquivo local inacessível para envio: ${input.cloudFileName}`);
    }
    const content = fs.readFileSync(input.localPath);
    const sha256 = input.sha256 ?? computeBufferSha256(content);
    const md5 = computeBufferMd5(content);

    const uploaded = await this.uploadMultipartFile({
      existingFileId:
        input.existingDriveFileId && SAFE_DRIVE_ID_RE.test(input.existingDriveFileId)
          ? input.existingDriveFileId
          : undefined,
      parentFolderId: input.parentFolderId,
      fileName: input.cloudFileName,
      mimeType: input.mimeType ?? 'application/octet-stream',
      content,
      appProperties: {
        condoguardKind: input.condoguardKind ?? 'portaria_file',
        localSha256: sha256,
        verifiedAt: new Date().toISOString(),
      },
    });

    const md5Match = !uploaded.md5Checksum || uploaded.md5Checksum === md5;
    if (!md5Match) {
      throw new Error(`Divergência de integridade MD5 detectada após envio de ${input.cloudFileName}.`);
    }

    return {
      driveFileId: uploaded.id,
      md5Match,
      sizeBytes: content.length,
      sha256,
      modifiedTime: uploaded.modifiedTime,
    };
  }

  async downloadFileBytes(driveFileId: string): Promise<Buffer> {
    if (!SAFE_DRIVE_ID_RE.test(driveFileId)) {
      throw new Error('Identificador de arquivo no Google Drive inválido.');
    }
    const res = await this.authorizedFetch(`${DRIVE_FILES_API}/${driveFileId}?alt=media`);
    if (!res.ok) {
      throw new Error(`Falha ao baixar arquivo (${driveFileId}) do Google Drive (HTTP ${res.status}).`);
    }
    return Buffer.from(await res.arrayBuffer());
  }

  async verifyRemoteFileMetadata(driveFileId: string): Promise<{
    exists: boolean;
    trashed: boolean;
    sizeBytes: number;
    md5Checksum: string | null;
    localSha256: string | null;
    modifiedTime: string | null;
  }> {
    if (!SAFE_DRIVE_ID_RE.test(driveFileId)) {
      throw new Error('Identificador remoto inválido.');
    }
    const res = await this.authorizedFetch(
      `${DRIVE_FILES_API}/${driveFileId}?fields=id,name,size,md5Checksum,modifiedTime,appProperties,trashed`
    );
    if (!res.ok) {
      return {
        exists: false,
        trashed: false,
        sizeBytes: 0,
        md5Checksum: null,
        localSha256: null,
        modifiedTime: null,
      };
    }
    const data = (await res.json()) as {
      trashed?: boolean;
      size?: string;
      md5Checksum?: string;
      modifiedTime?: string;
      appProperties?: Record<string, string>;
    };
    return {
      exists: !data.trashed,
      trashed: Boolean(data.trashed),
      sizeBytes: Number(data.size ?? 0) || 0,
      md5Checksum: data.md5Checksum ?? null,
      localSha256: data.appProperties?.localSha256 ?? null,
      modifiedTime: data.modifiedTime ?? null,
    };
  }

  async markFolderVerifiedTimestamp(folderId: string, verifiedAtIso: string): Promise<void> {
    if (!SAFE_DRIVE_ID_RE.test(folderId)) return;
    await this.authorizedFetch(`${DRIVE_FILES_API}/${folderId}?fields=id,modifiedTime`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appProperties: {
          condoguardManaged: 'true',
          lastVerifiedBackupAt: verifiedAtIso,
        },
        description: `CondoGuard Portaria — Último backup verificado com sucesso em ${verifiedAtIso}`,
      }),
    });
  }

  /**
   * Validação completa da conexão institucional com arquivos exclusivos de teste:
   * 1. Identidade e capacidade real (about.get).
   * 2. Criação/localização da pasta raiz permanente "CondoGuard Portaria - Backups".
   * 3. Teste de leitura/escrita + upload + download de retorno + comparação SHA-256 byte a byte.
   * 4. Teste incremental (1 idêntico preservado, 1 novo enviado, 1 modificado atualizado).
   * 5. Validação de renovação do token OAuth.
   * Nunca lê nem transmite documentos reais da portaria antes da autorização administrativa.
   */
  async runFullConnectionValidation(): Promise<DriveConnectionValidationReport> {
    const runId = `VAL-${Date.now()}`;
    const executedAt = new Date().toISOString();
    const errors: string[] = [];

    const liveProfile = await this.queryLiveQuotaAndProfile();
    const { folderId: rootFolderId, folderName: rootFolderName } = await this.ensureTargetRootFolder();

    // 1. Subpasta dedicada de validação round-trip (leitura + escrita + download + hash)
    const validationFolderId = await this.ensureSubfolder(rootFolderId, '_Validacao_Conexao');
    const probeFileName = 'condoguard_validacao_conexao.json';
    const probeContent = Buffer.from(
      JSON.stringify(
        {
          sistema: 'CondoGuard Portaria',
          tipo: 'validacao_roundtrip_exclusiva_teste',
          runId,
          executedAt,
          contaInstitucional: liveProfile.accountEmail,
          pastaRaiz: rootFolderName,
          pastaRaizId: rootFolderId,
        },
        null,
        2
      ),
      'utf8'
    );
    const probeSha256 = computeBufferSha256(probeContent);
    const probeMd5 = computeBufferMd5(probeContent);

    const existingValidationChildren = await this.listChildren(validationFolderId);
    const existingProbe = existingValidationChildren.find((item) => item.name === probeFileName);

    const uploadedProbe = await this.uploadMultipartFile({
      existingFileId: existingProbe?.id,
      parentFolderId: validationFolderId,
      fileName: probeFileName,
      mimeType: 'application/json',
      content: probeContent,
      appProperties: {
        condoguardKind: 'connection_validation_probe',
        localSha256: probeSha256,
        verifiedAt: executedAt,
      },
    });

    const probeRemoteMd5Match =
      !uploadedProbe.md5Checksum || uploadedProbe.md5Checksum === probeMd5;
    if (!probeRemoteMd5Match) {
      errors.push('Divergência de MD5 remoto no arquivo de teste round-trip.');
    }

    const downloadedBytes = await this.downloadFileBytes(uploadedProbe.id);
    const downloadedSha256 = computeBufferSha256(downloadedBytes);
    const byteForByteMatch =
      Buffer.compare(probeContent, downloadedBytes) === 0 && downloadedSha256 === probeSha256;
    if (!byteForByteMatch) {
      errors.push('Conteúdo baixado na validação round-trip divergiu do arquivo enviado.');
    }

    // 2. Subpasta dedicada ao teste incremental real (1 idêntico, 1 novo, 1 modificado)
    const incrementalFolderId = await this.ensureSubfolder(rootFolderId, '_Validacao_Incremental');
    let remoteIncFiles = await this.listChildren(incrementalFolderId);

    const stableFileName = 'validacao_identico_base.json';
    const stableContent = Buffer.from(
      JSON.stringify(
        {
          sistema: 'CondoGuard Portaria',
          papel: 'Arquivo estavel de controle incremental (deve ser preservado sem reenvio)',
          versaoBase: 1,
        },
        null,
        2
      ),
      'utf8'
    );
    const stableSha256 = computeBufferSha256(stableContent);
    const stableMd5 = computeBufferMd5(stableContent);

    const existingStable = remoteIncFiles.find((f) => f.name === stableFileName);
    if (
      !existingStable ||
      (existingStable.localSha256 !== stableSha256 && existingStable.md5Checksum !== stableMd5)
    ) {
      await this.uploadMultipartFile({
        existingFileId: existingStable?.id,
        parentFolderId: incrementalFolderId,
        fileName: stableFileName,
        mimeType: 'application/json',
        content: stableContent,
        appProperties: {
          condoguardKind: 'incremental_validation_baseline',
          localSha256: stableSha256,
        },
      });
      remoteIncFiles = await this.listChildren(incrementalFolderId);
    }

    const modifiedFileName = 'validacao_modificado.txt';
    const modifiedBaseline = remoteIncFiles.find((f) => f.name === modifiedFileName);
    let existingModifiedId = modifiedBaseline?.id;
    if (!existingModifiedId) {
      const initialMod = await this.uploadMultipartFile({
        parentFolderId: incrementalFolderId,
        fileName: modifiedFileName,
        mimeType: 'text/plain',
        content: Buffer.from('CondoGuard Validacao Incremental — versao inicial antes da alteracao\n', 'utf8'),
        appProperties: {
          condoguardKind: 'incremental_validation_modified_seed',
          localSha256: 'seed',
        },
      });
      existingModifiedId = initialMod.id;
      remoteIncFiles = await this.listChildren(incrementalFolderId);
    }

    const newFileName = `validacao_novo_${Date.now()}.json`;
    const newContent = Buffer.from(
      JSON.stringify(
        {
          runId,
          executedAt,
          papel: 'Arquivo novo para validacao incremental real',
        },
        null,
        2
      ),
      'utf8'
    );
    const modifiedNewContent = Buffer.from(
      `CondoGuard Validacao Incremental — alterado em ${executedAt} (${runId})\n`,
      'utf8'
    );

    const incrementalItems: DriveConnectionValidationReport['incrementalCheck']['items'] = [];
    let identicalPreservedCount = 0;
    let newUploadedCount = 0;
    let modifiedUpdatedCount = 0;
    let incBytesTransferred = 0;
    let incBytesSaved = 0;

    // Caso A: idêntico -> preservado sem reenvio
    const currentStableRemote = remoteIncFiles.find((f) => f.name === stableFileName);
    const stableIsIdentical =
      Boolean(currentStableRemote) &&
      currentStableRemote!.sizeBytes === stableContent.length &&
      (currentStableRemote!.localSha256 === stableSha256 ||
        currentStableRemote!.md5Checksum === stableMd5);
    if (stableIsIdentical) {
      identicalPreservedCount += 1;
      incBytesSaved += stableContent.length;
      incrementalItems.push({
        name: stableFileName,
        caseType: 'identico',
        action: 'preservado_identico',
        sizeBytes: stableContent.length,
        sha256: stableSha256,
        remoteMd5Match: true,
        driveFileId: currentStableRemote!.id,
      });
    } else {
      errors.push('O arquivo de controle idêntico não foi reconhecido como idêntico no Drive.');
      incrementalItems.push({
        name: stableFileName,
        caseType: 'identico',
        action: 'falha',
        sizeBytes: stableContent.length,
        sha256: stableSha256,
        remoteMd5Match: false,
        driveFileId: currentStableRemote?.id ?? null,
      });
    }

    // Caso B: arquivo novo -> enviado
    const newSha256 = computeBufferSha256(newContent);
    const newMd5 = computeBufferMd5(newContent);
    try {
      const upNew = await this.uploadMultipartFile({
        parentFolderId: incrementalFolderId,
        fileName: newFileName,
        mimeType: 'application/json',
        content: newContent,
        appProperties: {
          condoguardKind: 'incremental_validation_new',
          localSha256: newSha256,
        },
      });
      const md5Ok = !upNew.md5Checksum || upNew.md5Checksum === newMd5;
      if (md5Ok) {
        newUploadedCount += 1;
        incBytesTransferred += newContent.length;
      } else {
        errors.push(`Divergência MD5 no novo arquivo de teste ${newFileName}.`);
      }
      incrementalItems.push({
        name: newFileName,
        caseType: 'novo',
        action: md5Ok ? 'enviado' : 'falha',
        sizeBytes: newContent.length,
        sha256: newSha256,
        remoteMd5Match: md5Ok,
        driveFileId: upNew.id,
      });
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Falha ao enviar novo arquivo de teste.');
      incrementalItems.push({
        name: newFileName,
        caseType: 'novo',
        action: 'falha',
        sizeBytes: newContent.length,
        sha256: newSha256,
        remoteMd5Match: false,
        driveFileId: null,
      });
    }

    // Caso C: arquivo modificado -> atualizado no Drive
    const modSha256 = computeBufferSha256(modifiedNewContent);
    const modMd5 = computeBufferMd5(modifiedNewContent);
    try {
      const upMod = await this.uploadMultipartFile({
        existingFileId: existingModifiedId,
        parentFolderId: incrementalFolderId,
        fileName: modifiedFileName,
        mimeType: 'text/plain',
        content: modifiedNewContent,
        appProperties: {
          condoguardKind: 'incremental_validation_modified',
          localSha256: modSha256,
        },
      });
      const md5Ok = !upMod.md5Checksum || upMod.md5Checksum === modMd5;
      if (md5Ok) {
        modifiedUpdatedCount += 1;
        incBytesTransferred += modifiedNewContent.length;
      } else {
        errors.push(`Divergência MD5 no arquivo modificado de teste ${modifiedFileName}.`);
      }
      incrementalItems.push({
        name: modifiedFileName,
        caseType: 'modificado',
        action: md5Ok ? 'atualizado' : 'falha',
        sizeBytes: modifiedNewContent.length,
        sha256: modSha256,
        remoteMd5Match: md5Ok,
        driveFileId: upMod.id,
      });
    } catch (err) {
      errors.push(err instanceof Error ? err.message : 'Falha ao atualizar arquivo modificado de teste.');
      incrementalItems.push({
        name: modifiedFileName,
        caseType: 'modificado',
        action: 'falha',
        sizeBytes: modifiedNewContent.length,
        sha256: modSha256,
        remoteMd5Match: false,
        driveFileId: null,
      });
    }

    // 3. Verificação da renovação automática do token OAuth
    let tokenRefreshCheck: DriveConnectionValidationReport['tokenRefreshCheck'];
    const vaultStatus = this.oauth.getVaultPublicStatus();
    if (vaultStatus.hasRefreshToken) {
      try {
        const refreshedResult = await this.oauth.ensureValidAccessToken({ forceRefresh: true });
        tokenRefreshCheck = {
          tested: true,
          refreshed: refreshedResult.refreshed,
          message: refreshedResult.refreshed
            ? 'Renovação automática via refresh token OAuth 2.0 validada com sucesso.'
            : 'Token de acesso validado sem necessidade de troca.',
        };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Falha ao testar renovação do token OAuth.';
        errors.push(msg);
        tokenRefreshCheck = { tested: true, refreshed: false, message: msg };
      }
    } else {
      tokenRefreshCheck = {
        tested: false,
        refreshed: false,
        message: 'Refresh token ausente no cofre atual; recomenda-se reautenticar com acesso offline caso expire.',
      };
    }

    const overallPassed =
      errors.length === 0 &&
      byteForByteMatch &&
      probeRemoteMd5Match &&
      identicalPreservedCount >= 1 &&
      newUploadedCount >= 1 &&
      modifiedUpdatedCount >= 1;

    let remoteFolderUpdatedAt: string | null = null;
    if (overallPassed) {
      remoteFolderUpdatedAt = new Date().toISOString();
      await this.markFolderVerifiedTimestamp(validationFolderId, remoteFolderUpdatedAt);
      await this.markFolderVerifiedTimestamp(incrementalFolderId, remoteFolderUpdatedAt);
      await this.markFolderVerifiedTimestamp(rootFolderId, remoteFolderUpdatedAt);
    }

    const report: DriveConnectionValidationReport = {
      runId,
      executedAt,
      overallPassed,
      accountEmail: liveProfile.accountEmail,
      accountDisplayName: liveProfile.accountDisplayName,
      quota: liveProfile.quota,
      targetRootFolder: rootFolderName,
      targetFolderId: rootFolderId,
      readWriteVerified: probeRemoteMd5Match && byteForByteMatch,
      roundTripIntegrity: {
        fileName: probeFileName,
        driveFileId: uploadedProbe.id,
        originalSha256: probeSha256,
        downloadedSha256,
        bytesSent: probeContent.length,
        bytesDownloaded: downloadedBytes.length,
        byteForByteMatch,
        remoteMd5Match: probeRemoteMd5Match,
      },
      incrementalCheck: {
        identicalPreservedCount,
        newUploadedCount,
        modifiedUpdatedCount,
        bytesTransferred: incBytesTransferred,
        bytesSavedByIncremental: incBytesSaved,
        items: incrementalItems,
      },
      tokenRefreshCheck,
      remoteFolderUpdatedAt,
      errors,
    };

    this.sqlite.saveLastDriveValidation(report);
    this.sqlite.recordActivity({
      type: 'verificacao',
      title: overallPassed
        ? 'Validação completa do Google Drive aprovada (arquivos de teste)'
        : 'Validação completa do Google Drive concluída com alertas',
      detail: `Conta: ${liveProfile.accountEmail} | Pasta: ${rootFolderName} (${rootFolderId}) | Round-trip SHA-256: ${
        byteForByteMatch ? 'idêntico' : 'divergente'
      } | Incremental: ${identicalPreservedCount} preservado, ${newUploadedCount} novo, ${modifiedUpdatedCount} modificado.`,
      actor: liveProfile.accountEmail,
      status: overallPassed ? 'sucesso' : 'aviso',
    });

    return report;
  }

  /**
   * Executa validação incremental controlada no Google Drive exclusivamente com arquivos de teste.
   */
  async runFictitiousIncrementalTest(options?: {
    simulateModifiedFile?: boolean;
  }): Promise<FictitiousIncrementalTestResult> {
    const summary = this.sqlite.getLinkedDriveSummary();
    if (!summary.linked || !summary.accountEmail) {
      throw new Error('Vincule e confirme uma conta Google Drive institucional antes de executar testes.');
    }

    const { folderId: rootFolderId, folderName } = await this.ensureTargetRootFolder();
    const folderId = await this.ensureSubfolder(rootFolderId, '_Validacao_Incremental');
    const existingRemote = await this.listChildren(folderId);
    const runStamp = new Date().toISOString();
    const runId = `TST-${Date.now()}`;

    const testFiles = [
      {
        name: 'teste_registro_visitantes.json',
        mimeType: 'application/json',
        content: Buffer.from(
          JSON.stringify(
            {
              aviso: 'ARQUIVO EXCLUSIVO DE TESTE DE VALIDACAO - SEM DADOS REAIS',
              controle: 'CondoGuard Portaria Incremental Probe v1',
            },
            null,
            2
          ),
          'utf8'
        ),
      },
      {
        name: 'teste_ocorrencias_turno.txt',
        mimeType: 'text/plain',
        content: Buffer.from(
          options?.simulateModifiedFile
            ? `CondoGuard Portaria - Teste Incremental Modificado (${runStamp})\nSem dados reais de portaria.\n`
            : 'CondoGuard Portaria - Teste Incremental Estavel v1\nSem dados reais de portaria.\n',
          'utf8'
        ),
      },
      {
        name: 'teste_manifesto_ambiente.json',
        mimeType: 'application/json',
        content: Buffer.from(
          JSON.stringify(
            {
              ambiente: 'validacao_teste',
              targetRootFolder: folderName,
              targetFolderId: rootFolderId,
            },
            null,
            2
          ),
          'utf8'
        ),
      },
    ];

    const items: FictitiousIncrementalTestResult['items'] = [];
    let uploadedCount = 0;
    let skippedIdenticalCount = 0;
    let verifiedCount = 0;
    let failedCount = 0;
    let bytesTransferred = 0;
    let bytesSavedByIncremental = 0;

    for (const file of testFiles) {
      const sha256 = computeBufferSha256(file.content);
      const md5 = computeBufferMd5(file.content);
      const remote = existingRemote.find((r) => r.name === file.name);

      const isIdentical =
        Boolean(remote) &&
        remote!.sizeBytes === file.content.length &&
        (remote!.localSha256 === sha256 || remote!.md5Checksum === md5);

      if (isIdentical) {
        skippedIdenticalCount += 1;
        verifiedCount += 1;
        bytesSavedByIncremental += file.content.length;
        items.push({
          name: file.name,
          action: 'preservado_identico',
          sizeBytes: file.content.length,
          sha256,
          remoteMd5Match: true,
          driveFileId: remote!.id,
        });
        continue;
      }

      try {
        const uploaded = await this.uploadMultipartFile({
          existingFileId: remote?.id,
          parentFolderId: folderId,
          fileName: file.name,
          mimeType: file.mimeType,
          content: file.content,
          appProperties: {
            condoguardKind: 'validation_test',
            localSha256: sha256,
            verifiedAt: runStamp,
          },
        });
        const remoteMd5Match = !uploaded.md5Checksum || uploaded.md5Checksum === md5;
        if (!remoteMd5Match) {
          failedCount += 1;
        } else {
          uploadedCount += 1;
          verifiedCount += 1;
          bytesTransferred += file.content.length;
        }
        items.push({
          name: file.name,
          action: !remoteMd5Match ? 'falha' : remote ? 'atualizado' : 'enviado',
          sizeBytes: file.content.length,
          sha256,
          remoteMd5Match,
          driveFileId: uploaded.id,
        });
      } catch {
        failedCount += 1;
        items.push({
          name: file.name,
          action: 'falha',
          sizeBytes: file.content.length,
          sha256,
          remoteMd5Match: false,
          driveFileId: null,
        });
      }
    }

    let remoteFolderUpdatedAt: string | null = null;
    if (failedCount === 0) {
      remoteFolderUpdatedAt = new Date().toISOString();
      await this.markFolderVerifiedTimestamp(folderId, remoteFolderUpdatedAt);
    }

    return {
      runId,
      executedAt: runStamp,
      accountEmail: summary.accountEmail,
      targetTestFolder: `${folderName}/_Validacao_Incremental`,
      targetFolderId: folderId,
      totalFilesEvaluated: testFiles.length,
      uploadedCount,
      skippedIdenticalCount,
      verifiedCount,
      failedCount,
      bytesTransferred,
      bytesSavedByIncremental,
      remoteFolderUpdatedAt,
      items,
    };
  }

  /**
   * Envia um snapshot consistente SQLite + manifesto sanitizado para o Google Drive.
   * Bloqueado se a administração ainda não confirmou autorização de backups reais.
   */
  async syncSnapshotToDrive(snapshotId: string): Promise<{
    snapshotId: string;
    skippedIdentical: boolean;
    driveSnapshotFileId: string;
    driveManifestFileId: string;
    remoteFolderUpdatedAt: string;
  }> {
    const summary = this.sqlite.getLinkedDriveSummary();
    if (!summary.linked || !summary.realBackupAuthorized) {
      throw new Error(
        'Envio real bloqueado: confirme primeiro a autorização administrativa para backups reais.'
      );
    }

    const snap = this.sqlite.listSnapshots().find((s) => s.id === snapshotId);
    if (!snap) {
      throw new Error('Snapshot SQLite não encontrado para envio ao Google Drive.');
    }

    const snapPath = resolveConfinedPath(this.sqlite.snapshotsDir, snap.fileName);
    const manifestPath = resolveConfinedPath(this.sqlite.snapshotsDir, snap.manifestFileName);
    if (!fs.existsSync(snapPath) || !fs.existsSync(manifestPath)) {
      throw new Error('Arquivos locais do snapshot/manifesto não localizados em disco.');
    }

    const snapBuf = fs.readFileSync(snapPath);
    const manifestBuf = fs.readFileSync(manifestPath);
    const snapSha256 = computeFileSha256(snapPath);
    const snapMd5 = computeBufferMd5(snapBuf);
    const manifestSha256 = computeBufferSha256(manifestBuf);

    const { folderId: rootFolderId } = await this.ensureTargetRootFolder();
    const bancoId = await this.ensureSubfolder(rootFolderId, 'BancoDados');
    const folderId = await this.ensureSubfolder(bancoId, 'Snapshots');
    const existing = await this.listChildren(folderId);

    const remoteSnap = existing.find((f) => f.name === snap.fileName);
    const remoteManifest = existing.find((f) => f.name === snap.manifestFileName);

    let driveSnapshotFileId: string;
    let skippedIdentical = false;
    if (
      remoteSnap &&
      remoteSnap.sizeBytes === snapBuf.length &&
      (remoteSnap.localSha256 === snapSha256 || remoteSnap.md5Checksum === snapMd5)
    ) {
      driveSnapshotFileId = remoteSnap.id;
      skippedIdentical = true;
    } else {
      const uploadedSnap = await this.uploadMultipartFile({
        existingFileId: remoteSnap?.id,
        parentFolderId: folderId,
        fileName: snap.fileName,
        mimeType: 'application/x-sqlite3',
        content: snapBuf,
        appProperties: {
          condoguardKind: 'sqlite_snapshot',
          snapshotId: snap.id,
          localSha256: snapSha256,
        },
      });
      if (uploadedSnap.md5Checksum && uploadedSnap.md5Checksum !== snapMd5) {
        throw new Error('Divergência de integridade MD5 detectada após upload do snapshot SQLite.');
      }
      driveSnapshotFileId = uploadedSnap.id;
    }

    let driveManifestFileId: string;
    if (remoteManifest && remoteManifest.localSha256 === manifestSha256) {
      driveManifestFileId = remoteManifest.id;
    } else {
      const uploadedManifest = await this.uploadMultipartFile({
        existingFileId: remoteManifest?.id,
        parentFolderId: folderId,
        fileName: snap.manifestFileName,
        mimeType: 'application/json',
        content: manifestBuf,
        appProperties: {
          condoguardKind: 'environment_manifest',
          snapshotId: snap.id,
          localSha256: manifestSha256,
        },
      });
      driveManifestFileId = uploadedManifest.id;
    }

    const updatedAt = new Date().toISOString();
    await this.markFolderVerifiedTimestamp(folderId, updatedAt);
    this.sqlite.markSnapshotSyncedToDrive(snap.id);

    return {
      snapshotId: snap.id,
      skippedIdentical,
      driveSnapshotFileId,
      driveManifestFileId,
      remoteFolderUpdatedAt: updatedAt,
    };
  }

  async listRemoteBackups(): Promise<RemoteBackupDiscoveryItem[]> {
    const params = new URLSearchParams({
      q: "trashed = false and (name contains 'portaria_snapshot_' or name contains 'environment_manifest_')",
      fields: 'files(id,name,mimeType,size,md5Checksum,modifiedTime,appProperties)',
      orderBy: 'modifiedTime desc',
      pageSize: '50',
    });

    const res = await this.authorizedFetch(`${DRIVE_FILES_API}?${params.toString()}`);
    const data = (await res.json()) as {
      files?: Array<{
        id: string;
        name: string;
        size?: string;
        md5Checksum?: string;
        modifiedTime?: string;
        appProperties?: Record<string, string>;
      }>;
      error?: { message?: string };
    };
    if (!res.ok) {
      throw new Error(data.error?.message || 'Não foi possível localizar backups no Google Drive.');
    }

    return (data.files ?? []).map((f) => ({
      id: f.id,
      name: f.name,
      kind: f.name.endsWith('.json') ? 'environment_manifest' : 'sqlite_snapshot',
      sizeBytes: Number(f.size ?? 0) || 0,
      modifiedTime: f.modifiedTime ?? new Date().toISOString(),
      md5Checksum: f.md5Checksum ?? null,
      localSha256: f.appProperties?.localSha256 ?? null,
      snapshotId: f.appProperties?.snapshotId ?? null,
    }));
  }

  async downloadRecoveryPackage(input: {
    snapshotFileId: string;
    snapshotFileName: string;
    manifestFileId?: string;
    manifestFileName?: string;
  }): Promise<{
    snapshot: SnapshotRecord;
    report: ReturnType<LocalSqliteManager['verifySnapshotById']>;
  }> {
    if (!SAFE_DRIVE_ID_RE.test(input.snapshotFileId)) {
      throw new Error('Identificador de arquivo remoto inválido.');
    }

    const cleanSnapName = input.snapshotFileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const cleanManifestName = (
      input.manifestFileName || cleanSnapName.replace(/\.sqlite$/, '.manifest.json')
    ).replace(/[^a-zA-Z0-9._-]/g, '_');

    const snapBuf = await this.downloadFileBytes(input.snapshotFileId);
    const snapTarget = resolveConfinedPath(this.sqlite.snapshotsDir, cleanSnapName);
    fs.writeFileSync(snapTarget, snapBuf);

    let manifestSnapshotId = `REC-${Date.now()}`;
    if (input.manifestFileId && SAFE_DRIVE_ID_RE.test(input.manifestFileId)) {
      try {
        const manBuf = await this.downloadFileBytes(input.manifestFileId);
        const manText = manBuf.toString('utf8');
        const manTarget = resolveConfinedPath(this.sqlite.snapshotsDir, cleanManifestName);
        fs.writeFileSync(manTarget, manText, 'utf8');
        const parsed = JSON.parse(manText) as Partial<EnvironmentManifest>;
        if (parsed.snapshotId) manifestSnapshotId = parsed.snapshotId;
      } catch {
        // Mantém ID gerado
      }
    }

    const sha256 = computeFileSha256(snapTarget);
    const registered = this.sqlite.registerDownloadedSnapshot({
      id: manifestSnapshotId,
      fileName: cleanSnapName,
      manifestFileName: cleanManifestName,
      sizeBytes: snapBuf.length,
      sha256,
      integrityStatus: 'ok',
      notes: 'Snapshot baixado do Google Drive institucional para validação de recuperação',
    });

    const report = this.sqlite.verifySnapshotById(registered.id);
    return { snapshot: registered, report };
  }
}
