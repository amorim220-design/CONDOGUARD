import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { LocalSqliteManager, resolveConfinedPath } from './sqliteManager';
import { DEFAULT_GOOGLE_DRIVE_TARGET_FOLDER, resolveRuntimeConfig } from './runtimeConfig';

function createTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'condoguard-sqlite-test-'));
}

test('resolveConfinedPath blocks path traversal and unsafe characters', () => {
  const base = '/tmp/condoguard-snapshots';
  assert.throws(() => resolveConfinedPath(base, '../secret.db'));
  assert.throws(() => resolveConfinedPath(base, '/etc/passwd'));
  assert.throws(() => resolveConfinedPath(base, 'subdir/file.sqlite'));
  assert.throws(() => resolveConfinedPath(base, 'bad name; rm -rf.sqlite'));

  const valid = resolveConfinedPath(base, 'portaria_snapshot_20261205.sqlite');
  assert.ok(valid.startsWith(path.resolve(base) + path.sep));
});

test('LocalSqliteManager preserves pre-existing SQLite database without modifying existing tables or seeding demo tables', () => {
  const tmpDir = createTempDir();
  const existingDbPath = path.join(tmpDir, 'legado_portaria.sqlite');

  const legacyDb = new DatabaseSync(existingDbPath);
  legacyDb.exec('CREATE TABLE unidades_existentes (id INTEGER PRIMARY KEY, bloco TEXT, apto TEXT);');
  legacyDb.prepare('INSERT INTO unidades_existentes (bloco, apto) VALUES (?, ?)').run('Bloco A', '101');
  legacyDb.close();

  const manager = new LocalSqliteManager({ dataDir: tmpDir, dbPath: existingDbPath });
  try {
    const status = manager.getStatus();
    assert.equal(status.existingDbPreserved, true);
    assert.equal(status.journalMode, 'WAL');
    assert.equal(status.offlineReady, true);

    const preservedTable = status.tableSummary.find((t) => t.name === 'unidades_existentes');
    assert.ok(preservedTable);
    assert.equal(preservedTable.rows, 1);

    // Garante que nenhuma tabela fictícia de demonstração seja criada
    assert.equal(status.tableSummary.find((t) => t.name === 'portaria_moradores'), undefined);
    assert.equal(status.tableSummary.find((t) => t.name === 'portaria_encomendas'), undefined);
  } finally {
    manager.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createConsistentSnapshot produces verified SQLite snapshot + sanitized environment manifest in producao mode', () => {
  const tmpDir = createTempDir();
  const manager = new LocalSqliteManager({ dataDir: tmpDir });

  try {
    const { snapshot, manifest } = manager.createConsistentSnapshot({
      triggerSource: 'manual',
      notes: 'Teste unitário de snapshot consistente',
    });

    assert.equal(snapshot.integrityStatus, 'ok');
    assert.equal(snapshot.walMode, true);
    assert.equal(snapshot.includesEnvManifest, true);
    assert.match(snapshot.sha256, /^[a-f0-9]{64}$/);
    assert.ok(snapshot.sizeBytes > 0);

    assert.equal(manifest.googleDriveIntegration.mode, 'aguardando_conexao');
    assert.equal(manifest.googleDriveIntegration.targetRootFolder, DEFAULT_GOOGLE_DRIVE_TARGET_FOLDER);
    assert.equal(manifest.googleDriveIntegration.linkedAccount, null);
    assert.equal(manifest.snapshotSha256, snapshot.sha256);
    assert.ok(manifest.watchedWindowsFolders.length > 0);

    const report = manager.verifySnapshotById(snapshot.id);
    assert.equal(report.sha256Match, true);
    assert.equal(report.sqliteIntegrityCheck.toLowerCase(), 'ok');
    assert.equal(report.manifestValid, true);
    assert.equal(report.independentFromOriginalPc, true);
    assert.equal(report.readyForProductionSwitch, true);
    assert.equal(report.warnings.length, 0);
  } finally {
    manager.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('verifySnapshotById detects file tampering via SHA-256 mismatch', () => {
  const tmpDir = createTempDir();
  const manager = new LocalSqliteManager({ dataDir: tmpDir });

  try {
    const { snapshot } = manager.createConsistentSnapshot({ triggerSource: 'cli' });
    const snapPath = resolveConfinedPath(manager.snapshotsDir, snapshot.fileName);

    fs.appendFileSync(snapPath, Buffer.from('corrupted-tail'));

    const report = manager.verifySnapshotById(snapshot.id);
    assert.equal(report.sha256Match, false);
    assert.equal(report.readyForProductionSwitch, false);
    assert.ok(report.warnings.some((w) => w.includes('SHA-256')));
  } finally {
    manager.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('resolveRuntimeConfig adapts BACKUP_MODE=real, sets C:/CondoGuard defaults on clean Windows, adapts HOST on Linux, and preserves existing legacy DB', () => {
  const cleanWinConfig = resolveRuntimeConfig(
    {
      BACKUP_MODE: 'real',
      HOST: '127.0.0.1',
      LOCALAPPDATA: 'C:\\Users\\Portaria\\AppData\\Local',
      APP_URL: 'https://condoguard.example.run.app/',
      GOOGLE_DRIVE_CLIENT_ID: '',
      GOOGLE_DRIVE_REDIRECT_URI: '',
      GOOGLE_DRIVE_TARGET_FOLDER: '',
    },
    { platform: 'win32', cwd: 'C:\\CondoGuard\\App', existsSync: () => false }
  );

  assert.equal(cleanWinConfig.backupMode, 'producao');
  assert.equal(cleanWinConfig.bindHost, '127.0.0.1');
  assert.equal(resolveRuntimeConfig({ HOST: '0.0.0.0', PORT: '3456' }, { platform: 'win32', existsSync: () => false }).bindHost, '127.0.0.1');
  assert.equal(resolveRuntimeConfig({ PORT: '3456' }, { platform: 'win32', existsSync: () => false }).googleDrive.redirectUri, 'http://127.0.0.1:3456/api/oauth/google/callback');
  assert.equal(cleanWinConfig.windowsAgentHost, '127.0.0.1');
  assert.equal(cleanWinConfig.googleDrive.targetFolder, 'CondoGuard Portaria - Backups');
  assert.equal(
    cleanWinConfig.googleDrive.redirectUri,
    'http://127.0.0.1:3000/api/oauth/google/callback'
  );
  assert.equal(cleanWinConfig.googleDrive.readyForAdminLinking, true);
  assert.equal(cleanWinConfig.directories.autoResolved, true);
  assert.equal(cleanWinConfig.directories.preservedExistingDb, false);
  assert.equal(cleanWinConfig.directories.baseDataDir, 'C:\\CondoGuard\\Dados');
  assert.equal(cleanWinConfig.directories.dbPath, 'C:\\CondoGuard\\Dados\\portaria.db');
  assert.equal(cleanWinConfig.directories.snapshotsDir, 'C:\\CondoGuard\\Snapshots');
  assert.equal(cleanWinConfig.directories.restoreStagingDir, 'C:\\CondoGuard\\Restauracao');

  // Preserva banco SQLite legado existente sem sobrescrever nem perder dados
  const legacyWinConfig = resolveRuntimeConfig(
    {
      BACKUP_MODE: 'real',
      LOCALAPPDATA: 'C:\\Users\\Portaria\\AppData\\Local',
    },
    {
      platform: 'win32',
      cwd: 'C:\\CondoGuard\\App',
      existsSync: (target) => target.endsWith('condoguard_portaria.sqlite'),
    }
  );
  assert.equal(legacyWinConfig.directories.preservedExistingDb, true);
  assert.ok(legacyWinConfig.directories.baseDataDir.includes('CondoGuardPortaria'));
  assert.ok(legacyWinConfig.directories.dbPath.endsWith('condoguard_portaria.sqlite'));

  // Em container Linux (Cloud Run), ignora caminhos Windows (C:/) e adapta HOST=127.0.0.1 para 0.0.0.0
  const linuxContainerConfig = resolveRuntimeConfig(
    {
      BACKUP_MODE: 'real',
      HOST: '127.0.0.1',
      PORTARIA_DATA_DIR: 'C:/CondoGuard/Dados',
      PORTARIA_DB_PATH: 'C:/CondoGuard/Dados/portaria.db',
      PORTARIA_SNAPSHOTS_DIR: 'C:/CondoGuard/Snapshots',
      PORTARIA_RESTORE_DIR: 'C:/CondoGuard/Restauracao',
      APP_URL: 'https://condoguard.example.run.app',
    },
    { platform: 'linux', cwd: '/app/applet', existsSync: () => false }
  );
  assert.equal(linuxContainerConfig.backupMode, 'producao');
  assert.equal(linuxContainerConfig.bindHost, '0.0.0.0');
  assert.equal(linuxContainerConfig.windowsAgentHost, '127.0.0.1');
  assert.equal(linuxContainerConfig.directories.baseDataDir, '/app/applet/data');
  assert.equal(linuxContainerConfig.directories.dbPath, '/app/applet/data/portaria.db');
});

test('LocalSqliteManager persists initial setup configuration, tracked files, and targetFolderId across reopen', () => {
  const tmpDir = createTempDir();
  const dbPath = path.join(tmpDir, 'condoguard_portaria.sqlite');
  let manager = new LocalSqliteManager({
    dataDir: tmpDir,
    dbPath,
    windowsAgentHost: '127.0.0.1',
    backupMode: 'producao',
  });

  try {
    const initial = manager.getLocalConfig();
    assert.equal(initial.initialSetupCompleted, false);
    assert.equal(initial.backupMode, 'producao');
    assert.equal(initial.googleDrivePrep.targetRootFolder, 'CondoGuard Portaria - Backups');
    assert.equal(initial.googleDrivePrep.linked, false);

    const saved = manager.saveLocalConfig({
      condominiumName: 'Residencial Jardim das Palmeiras',
      workstationName: 'PORTARIA-WIN-02',
      watchedWindowsFolders: ['C:\\Portaria\\BancoDados\\', 'C:\\Portaria\\CFTV\\'],
      targetRootFolder: 'CondoGuard Portaria - Backups',
      plannedAccountLabel: 'backup.institucional@exemplo.com.br',
      markSetupCompleted: true,
    });

    assert.equal(saved.initialSetupCompleted, true);
    manager.saveTargetFolderId('drive_root_12345');
    manager.saveGoogleDriveRedirectUri('http://127.0.0.1:3000/api/oauth/google/callback');

    manager.upsertTrackedFile({
      id: 'file-persisted-1',
      name: 'ata_teste.pdf',
      localPath: path.join(tmpDir, 'ata_teste.pdf'),
      sourceFolder: 'arquivos_portaria',
      cloudPath: 'CondoGuard Portaria - Backups/arquivos_portaria/ata_teste.pdf',
      typeLabel: 'PDF',
      extension: '.pdf',
      category: 'Atas e Contratos',
      sizeBytes: 2048,
      createdAt: '2026-12-05T10:00:00Z',
      localModifiedAt: '2026-12-05T10:00:00Z',
      lastUploadedAt: '2026-12-05T10:05:00Z',
      lastVerifiedAt: '2026-12-05T10:05:00Z',
      status: 'salvo',
      integrityStatus: 'verificado',
      versionsCount: 1,
      failureReason: null,
      isDeletedLocally: false,
      sha256: 'f'.repeat(64),
      driveFileId: 'drive_file_1',
      driveFolderId: 'drive_root_12345',
    });

    manager.close();

    // Reabre o banco para validar persistência após reinicialização
    manager = new LocalSqliteManager({
      dataDir: tmpDir,
      dbPath,
      windowsAgentHost: '127.0.0.1',
      backupMode: 'producao',
    });

    assert.equal(manager.getLinkedDriveSummary().targetFolderId, 'drive_root_12345');
    assert.equal(manager.getLinkedDriveSummary().customRedirectUri, 'http://127.0.0.1:3000/api/oauth/google/callback');
    const tracked = manager.listTrackedFilesWithVersions();
    assert.equal(tracked.length, 1);
    assert.equal(tracked[0].driveFileId, 'drive_file_1');

    const manifest = manager.buildEnvironmentManifest();
    assert.equal(manifest.googleDriveIntegration.targetRootFolder, 'CondoGuard Portaria - Backups');
    assert.deepEqual(manifest.watchedWindowsFolders, ['C:\\Portaria\\BancoDados\\', 'C:\\Portaria\\CFTV\\']);
  } finally {
    manager.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
