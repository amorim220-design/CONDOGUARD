import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { BackupEngine } from './backupEngine';
import { GoogleDriveClient } from './googleDriveClient';
import { GoogleOAuthManager } from './googleOAuthManager';
import { LocalSqliteManager } from './sqliteManager';
import { LocalTokenVault } from './tokenVault';

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'condoguard-engine-test-'));
}

function createMockDriveHarness(sqlite: LocalSqliteManager, vault: LocalTokenVault) {
  const remoteFolders = new Map<string, { id: string; name: string; parentId?: string; modifiedTime: string }>();
  const remoteFiles = new Map<
    string,
    {
      id: string;
      name: string;
      parentId: string;
      content: Buffer;
      md5Checksum: string;
      modifiedTime: string;
      appProperties: Record<string, string>;
    }
  >();
  let seq = 1;
  let folderTimestampUpdates = 0;

  const mockFetch: typeof fetch = async (input, init) => {
    const url = typeof input === 'string' ? input : input.toString();
    const method = init?.method ?? 'GET';

    if (url.startsWith('https://www.googleapis.com/drive/v3/about')) {
      return new Response(
        JSON.stringify({
          user: {
            emailAddress: 'portaria.2tb@condominio.org',
            displayName: 'Portaria 2TB',
          },
          storageQuota: {
            limit: String(2 * 1024 ** 4),
            usage: String(10 * 1024 ** 3),
            usageInDrive: String(10 * 1024 ** 3),
            usageInDriveTrash: '0',
          },
        }),
        { status: 200 }
      );
    }

    const parsed = new URL(url);

    if (parsed.origin === 'https://www.googleapis.com' && parsed.pathname === '/drive/v3/files' && method === 'GET') {
      const q = parsed.searchParams.get('q') ?? '';
      if (q.includes("mimeType = 'application/vnd.google-apps.folder'")) {
        const name = q.match(/name = '([^']+)'/)?.[1] ?? '';
        const found = Array.from(remoteFolders.values()).filter((f) => f.name === name);
        return new Response(
          JSON.stringify({
            files: found.map((f) => ({
              id: f.id,
              name: f.name,
              mimeType: 'application/vnd.google-apps.folder',
              modifiedTime: f.modifiedTime,
            })),
          }),
          { status: 200 }
        );
      }
      return new Response(JSON.stringify({ files: [] }), { status: 200 });
    }

    if (parsed.origin === 'https://www.googleapis.com' && parsed.pathname === '/drive/v3/files' && method === 'POST') {
      const body = JSON.parse(String(init?.body ?? '{}')) as { name: string; parents?: string[] };
      const id = `drive_folder_${seq++}_valid`;
      remoteFolders.set(id, {
        id,
        name: body.name,
        parentId: body.parents?.[0],
        modifiedTime: new Date().toISOString(),
      });
      return new Response(JSON.stringify({ id, name: body.name }), { status: 200 });
    }

    if (url.startsWith('https://www.googleapis.com/upload/drive/v3/files')) {
      const rawBuf = Buffer.isBuffer(init?.body) ? init.body : Buffer.from(String(init?.body ?? ''));
      const raw = rawBuf.toString('utf8');
      const boundary = '--condoguard_';
      const firstHeaderEnd = raw.indexOf('\r\n\r\n');
      const metaBoundaryIdx = raw.indexOf(`\r\n${boundary}`, firstHeaderEnd);
      const meta = JSON.parse(raw.slice(firstHeaderEnd + 4, metaBoundaryIdx)) as {
        name?: string;
        parents?: string[];
        appProperties?: Record<string, string>;
      };
      const secondHeaderEnd = raw.indexOf('\r\n\r\n', metaBoundaryIdx);
      const endIdx = raw.lastIndexOf(`\r\n${boundary}`);
      const content = Buffer.from(raw.slice(secondHeaderEnd + 4, endIdx), 'utf8');
      const md5 = crypto.createHash('md5').update(content).digest('hex');

      const existingIdMatch = url.match(/\/files\/([^?]+)/);
      const id = existingIdMatch?.[1] ?? `drive_file_${seq++}_valid`;
      const existing = existingIdMatch?.[1] ? remoteFiles.get(existingIdMatch[1]) : undefined;

      remoteFiles.set(id, {
        id,
        name: meta.name ?? existing?.name ?? 'arquivo.bin',
        parentId: meta.parents?.[0] ?? existing?.parentId ?? 'root',
        content,
        md5Checksum: md5,
        modifiedTime: new Date().toISOString(),
        appProperties: meta.appProperties ?? existing?.appProperties ?? {},
      });

      return new Response(
        JSON.stringify({
          id,
          name: meta.name ?? existing?.name ?? 'arquivo.bin',
          md5Checksum: md5,
          size: String(content.length),
          modifiedTime: new Date().toISOString(),
        }),
        { status: 200 }
      );
    }

    if (url.includes('alt=media')) {
      const id = url.match(/\/files\/([^?]+)/)?.[1] ?? '';
      const f = remoteFiles.get(id);
      if (!f) return new Response('Not found', { status: 404 });
      return new Response(new Uint8Array(f.content), { status: 200 });
    }

    if (url.startsWith('https://www.googleapis.com/drive/v3/files/')) {
      const id = url.match(/\/files\/([^?]+)/)?.[1] ?? '';
      if (method === 'PATCH') {
        folderTimestampUpdates += 1;
        return new Response(JSON.stringify({ id, modifiedTime: new Date().toISOString() }), { status: 200 });
      }
      if (remoteFolders.has(id)) {
        const f = remoteFolders.get(id)!;
        return new Response(JSON.stringify({ id: f.id, name: f.name }), { status: 200 });
      }
      if (remoteFiles.has(id)) {
        const f = remoteFiles.get(id)!;
        return new Response(
          JSON.stringify({
            id: f.id,
            name: f.name,
            size: String(f.content.length),
            md5Checksum: f.md5Checksum,
            modifiedTime: f.modifiedTime,
            appProperties: f.appProperties,
          }),
          { status: 200 }
        );
      }
    }

    return new Response('{}', { status: 200 });
  };

  const oauth = new GoogleOAuthManager({
    sqlite,
    vault,
    envClientId: 'engine-test-client.apps.googleusercontent.com',
    fetchImpl: mockFetch,
  });
  const driveClient = new GoogleDriveClient({ oauth, sqlite, fetchImpl: mockFetch });
  return {
    oauth,
    driveClient,
    remoteFiles,
    getFolderTimestampUpdates: () => folderTimestampUpdates,
  };
}

test('BackupEngine exposes clean Aguardando vinculacao state before Google Drive linking', () => {
  const tmpDir = createTempDir();
  const sqlite = new LocalSqliteManager({ dataDir: tmpDir });
  const vault = new LocalTokenVault(tmpDir, { platform: 'linux' });
  const { oauth, driveClient } = createMockDriveHarness(sqlite, vault);
  const engine = new BackupEngine({ sqlite, driveClient, oauth });

  try {
    const payload = engine.getDashboardPayload();
    assert.equal(payload.quota.isConnected, false);
    assert.equal(payload.quota.totalBytes, 0);
    assert.equal(payload.quota.usedBytes, 0);
    assert.equal(payload.quota.sourceLabel, 'Aguardando vinculação');
    assert.equal(payload.executions.length, 0);
  } finally {
    sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BackupEngine performs real incremental scan -> upload -> identical skip -> modified update -> deleted preservation -> verified restore', async () => {
  const tmpDir = createTempDir();
  const monitoredDir = path.join(tmpDir, 'arquivos_portaria');
  fs.mkdirSync(monitoredDir, { recursive: true });

  const sqlite = new LocalSqliteManager({ dataDir: tmpDir, monitoredFilesDir: monitoredDir });
  const vault = new LocalTokenVault(tmpDir, { platform: 'linux' });
  const { oauth, driveClient, remoteFiles, getFolderTimestampUpdates } = createMockDriveHarness(sqlite, vault);

  vault.saveTokens({
    accessToken: 'ya29.valid',
    refreshToken: '1//refresh',
    expiresAt: Date.now() + 3600_000,
    tokenType: 'Bearer',
    scope: 'https://www.googleapis.com/auth/drive.file',
    accountEmail: 'portaria.2tb@condominio.org',
    accountDisplayName: 'Portaria 2TB',
    createdAt: new Date().toISOString(),
    lastRefreshedAt: new Date().toISOString(),
  });
  sqlite.saveConfirmedDriveLink({
    accountEmail: 'portaria.2tb@condominio.org',
    accountDisplayName: 'Portaria 2TB',
    quota: {
      totalBytes: 2 * 1024 ** 4,
      usedBytes: 10 * 1024 ** 3,
      usageInDriveBytes: 10 * 1024 ** 3,
      isUnlimited: false,
      queriedAt: new Date().toISOString(),
    },
  });
  sqlite.setRealBackupAuthorized(true);

  const engine = new BackupEngine({ sqlite, driveClient, oauth });

  try {
    const fileA = path.join(monitoredDir, 'ata_01.txt');
    const fileB = path.join(monitoredDir, 'registro_02.json');
    fs.writeFileSync(fileA, 'Conteudo inicial ata 01\n', 'utf8');
    fs.writeFileSync(fileB, '{"visitantes": 12}\n', 'utf8');

    // 1. Varredura inicial detecta arquivos novos
    const initialScanned = engine.scanWorkspace();
    assert.equal(initialScanned.length, 2);
    assert.ok(initialScanned.every((f) => f.status === 'novo'));

    // 2. Primeira execução envia ambos os arquivos e atualiza timestamp das pastas
    const firstSession = await engine.startBackup({ origin: 'manual', waitForCompletion: true });
    assert.equal(firstSession.status, 'completed', JSON.stringify(firstSession.failures));
    assert.equal(firstSession.newAndModifiedCompleted, 2);
    assert.equal(firstSession.skippedIdenticalFiles, 0);
    assert.equal(remoteFiles.size, 2);
    assert.ok(getFolderTimestampUpdates() >= 2);

    // 3. Modifica arquivo A, mantém arquivo B idêntico e cria arquivo C
    fs.writeFileSync(fileA, 'Conteudo modificado ata 01 v2\n', 'utf8');
    const fileC = path.join(monitoredDir, 'planilha_03.csv');
    fs.writeFileSync(fileC, 'bloco,unidade\nA,101\n', 'utf8');

    const secondScanned = engine.scanWorkspace();
    const recA = secondScanned.find((f) => f.name === 'ata_01.txt');
    const recB = secondScanned.find((f) => f.name === 'registro_02.json');
    const recC = secondScanned.find((f) => f.name === 'planilha_03.csv');
    assert.equal(recA?.status, 'modificado');
    assert.equal(recB?.status, 'salvo');
    assert.equal(recC?.status, 'novo');

    // 4. Segunda execução envia apenas A (modificado) e C (novo), preservando B (idêntico)
    const secondSession = await engine.startBackup({ origin: 'manual', waitForCompletion: true });
    assert.equal(secondSession.status, 'completed');
    assert.equal(secondSession.newAndModifiedCompleted, 2);
    assert.equal(secondSession.skippedIdenticalFiles, 1);
    assert.equal(remoteFiles.size, 3);

    // Versão de ata_01.txt foi incrementada para 2 e registro_02.json marcado como idêntico
    const afterSecond = engine.scanWorkspace();
    assert.equal(afterSecond.find((f) => f.name === 'ata_01.txt')?.versionsCount, 2);
    assert.equal(afterSecond.find((f) => f.name === 'registro_02.json')?.status, 'identico');

    // 5. Remove arquivo B localmente e garante preservação na nuvem + restauração verificada via SHA-256
    fs.unlinkSync(fileB);
    const afterDelete = engine.scanWorkspace();
    const deletedB = afterDelete.find((f) => f.name === 'registro_02.json')!;
    assert.equal(deletedB.isDeletedLocally, true);

    const restored = await engine.restoreFiles({
      fileIds: [deletedB.id],
      destinationMode: 'alternativa',
      customDestinationPath: 'recuperacao_teste',
      conflictPolicy: 'sobrescrever',
      actor: 'Administrador',
    });
    assert.equal(restored.restoredCount, 1);
    assert.equal(restored.failedCount, 0);
    assert.equal(restored.items[0].sha256Verified, true);
    assert.equal(restored.items[0].source, 'google_drive');
    assert.equal(fs.readFileSync(restored.items[0].targetPath, 'utf8'), '{"visitantes": 12}\n');

    // 6. Scheduler em segundo plano dispara quando dentro da janela configurada
    sqlite.saveSchedulePolicy({
      enabled: true,
      frequency: 'cada-6h',
      timeOfDay: '00:00',
      daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
      sourceFolders: [monitoredDir],
      incrementalOnly: true,
      verifyIntegrityAfterUpload: true,
      preserveDeletedInCloud: true,
      bandwidthLimitMbps: 0,
      retryOnDisconnect: true,
      maxRetries: 3,
    });
    const tickResult = await engine.tickScheduler(new Date());
    assert.equal(tickResult.triggered, true);
    assert.ok(sqlite.listSnapshots().length >= 1);
  } finally {
    sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
