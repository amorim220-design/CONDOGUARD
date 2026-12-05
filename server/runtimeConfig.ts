
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type BackupRuntimeMode = 'aguardando_conexao' | 'producao';

export interface ResolvedLocalDirectories {
  baseDataDir: string;
  dbPath: string;
  snapshotsDir: string;
  manifestsDir: string;
  restoreStagingDir: string;
  monitoredFilesDir: string;
  autoResolved: boolean;
  preservedExistingDb: boolean;
}

export interface GoogleDriveEnvState {
  mode: BackupRuntimeMode;
  clientIdConfigured: boolean;
  clientSecretConfigured: boolean;
  envClientId: string;
  redirectUri: string;
  targetFolder: string;
  readyForAdminLinking: boolean;
}

export interface RuntimeAgentConfig {
  backupMode: BackupRuntimeMode;
  port: number;
  bindHost: string;
  windowsAgentHost: string;
  platform: NodeJS.Platform;
  directories: ResolvedLocalDirectories;
  googleDrive: GoogleDriveEnvState;
  windowsRecommendedPaths: {
    dataDir: string;
    dbPath: string;
    snapshotsDir: string;
    restoreDir: string;
  };
}

export const DEFAULT_GOOGLE_DRIVE_TARGET_FOLDER = 'CondoGuard Portaria - Backups';
export const WINDOWS_DEFAULT_DATA_DIR = 'C:/CondoGuard/Dados';
export const WINDOWS_DEFAULT_DB_PATH = 'C:/CondoGuard/Dados/portaria.db';
export const WINDOWS_DEFAULT_SNAPSHOTS_DIR = 'C:/CondoGuard/Snapshots';
export const WINDOWS_DEFAULT_RESTORE_DIR = 'C:/CondoGuard/Restauracao';

function isWindowsDrivePath(value: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(value.trim());
}

function resolvePathForPlatform(
  rawPath: string,
  platform: NodeJS.Platform,
  cwd: string
): string {
  const trimmed = rawPath.trim();

  if (platform === 'win32') {
    return isWindowsDrivePath(trimmed)
      ? path.win32.normalize(trimmed)
      : path.win32.resolve(cwd, trimmed);
  }

  return path.posix.resolve(cwd, trimmed);
}

/**
 * Resolve automaticamente todas as configurações locais.
 * Preserva bancos existentes e utiliza caminhos compatíveis
 * com a plataforma informada, inclusive durante testes.
 */
export function resolveRuntimeConfig(
  env: Record<string, string | undefined> = process.env,
  options?: {
    platform?: NodeJS.Platform;
    cwd?: string;
    existsSync?: (target: string) => boolean;
  }
): RuntimeAgentConfig {
  const platform = options?.platform ?? process.platform;
  const platformPath = platform === 'win32'
    ? path.win32
    : path.posix;

  const cwd = options?.cwd ?? process.cwd();
  const pathExists = options?.existsSync ?? fs.existsSync;

  const rawMode = (env.BACKUP_MODE ?? 'producao').trim().toLowerCase();

  const backupMode: BackupRuntimeMode =
    rawMode === 'aguardando_conexao' ||
    rawMode === 'aguardando_vinculacao' ||
    rawMode === 'waiting'
      ? 'aguardando_conexao'
      : 'producao';

  const parsedPort = Number.parseInt(env.PORT ?? '3000', 10);

  const port =
    Number.isFinite(parsedPort) &&
    parsedPort > 0 &&
    parsedPort <= 65535
      ? parsedPort
      : 3000;

  const windowsAgentHost =
    env.WINDOWS_AGENT_HOST?.trim() || '127.0.0.1';

  const explicitHost = env.HOST?.trim();

  const runningInCloudContainer =
    platform !== 'win32' &&
    Boolean(env.APP_URL?.trim()) &&
    env.APP_URL!.includes('.run.app');

  const bindHost =
    platform === 'win32'
      ? '127.0.0.1'
      : runningInCloudContainer &&
        (!explicitHost || explicitHost === '127.0.0.1')
        ? '0.0.0.0'
        : explicitHost || '0.0.0.0';

  const usableEnvDir = (val?: string): string | null => {
    const clean = (val ?? '').trim();

    if (!clean) return null;

    if (platform !== 'win32' && isWindowsDrivePath(clean)) {
      return null;
    }

    return clean;
  };

  const explicitDataDir = usableEnvDir(env.PORTARIA_DATA_DIR);
  const explicitDbPath = usableEnvDir(env.PORTARIA_DB_PATH);
  const explicitSnapshotsDir = usableEnvDir(env.PORTARIA_SNAPSHOTS_DIR);
  const explicitRestoreDir = usableEnvDir(env.PORTARIA_RESTORE_DIR);

  // Detecta bancos existentes sem modificar seus dados.
  const legacyCwdDataDir = platformPath.resolve(cwd, 'data');

  const legacyCwdSqlite = platformPath.join(
    legacyCwdDataDir,
    'condoguard_portaria.sqlite'
  );

  const legacyCwdPortariaDb = platformPath.join(
    legacyCwdDataDir,
    'portaria.db'
  );

  const winAppDataDir =
    platform === 'win32' && env.LOCALAPPDATA?.trim()
      ? path.win32.join(
          env.LOCALAPPDATA.trim(),
          'CondoGuardPortaria',
          'data'
        )
      : null;

  const winAppDataSqlite = winAppDataDir
    ? path.win32.join(
        winAppDataDir,
        'condoguard_portaria.sqlite'
      )
    : null;

  let baseDataDir: string;
  let dbPath: string;
  let preservedExistingDb = false;

  if (explicitDataDir) {
    baseDataDir = resolvePathForPlatform(
      explicitDataDir,
      platform,
      cwd
    );
  } else if (platform === 'win32') {
    const defaultWinDbExists = pathExists(WINDOWS_DEFAULT_DB_PATH);

    if (
      !defaultWinDbExists &&
      winAppDataSqlite &&
      pathExists(winAppDataSqlite)
    ) {
      baseDataDir = winAppDataDir!;
      preservedExistingDb = true;
    } else if (
      !defaultWinDbExists &&
      pathExists(legacyCwdSqlite)
    ) {
      baseDataDir = legacyCwdDataDir;
      preservedExistingDb = true;
    } else {
      baseDataDir = path.win32.normalize(WINDOWS_DEFAULT_DATA_DIR);
    }
  } else {
    baseDataDir = legacyCwdDataDir;
  }

  if (explicitDbPath) {
    dbPath = resolvePathForPlatform(
      explicitDbPath,
      platform,
      cwd
    );

    preservedExistingDb = pathExists(dbPath);
  } else if (platform === 'win32') {
    const candidateInBasePortariaDb = path.win32.join(
      baseDataDir,
      'portaria.db'
    );

    const candidateInBaseLegacyDb = path.win32.join(
      baseDataDir,
      'condoguard_portaria.sqlite'
    );

    if (
      pathExists(candidateInBaseLegacyDb) &&
      !pathExists(candidateInBasePortariaDb)
    ) {
      dbPath = candidateInBaseLegacyDb;
      preservedExistingDb = true;
    } else {
      dbPath = candidateInBasePortariaDb;
      preservedExistingDb = pathExists(dbPath);
    }
  } else {
    if (
      pathExists(legacyCwdSqlite) &&
      !pathExists(legacyCwdPortariaDb)
    ) {
      dbPath = legacyCwdSqlite;
      preservedExistingDb = true;
    } else {
      dbPath = platformPath.join(baseDataDir, 'portaria.db');
      preservedExistingDb = pathExists(dbPath);
    }
  }

  const snapshotsDir = explicitSnapshotsDir
    ? resolvePathForPlatform(
        explicitSnapshotsDir,
        platform,
        cwd
      )
    : platform === 'win32'
      ? path.win32.normalize(WINDOWS_DEFAULT_SNAPSHOTS_DIR)
      : platformPath.join(baseDataDir, 'snapshots');

  const manifestsDir = usableEnvDir(env.PORTARIA_MANIFESTS_DIR)
    ? resolvePathForPlatform(
        usableEnvDir(env.PORTARIA_MANIFESTS_DIR)!,
        platform,
        cwd
      )
    : snapshotsDir;

  const restoreStagingDir = explicitRestoreDir
    ? resolvePathForPlatform(
        explicitRestoreDir,
        platform,
        cwd
      )
    : platform === 'win32'
      ? path.win32.normalize(WINDOWS_DEFAULT_RESTORE_DIR)
      : platformPath.join(baseDataDir, 'restauracao');

  const monitoredFilesDir = usableEnvDir(env.PORTARIA_MONITORED_DIR)
    ? resolvePathForPlatform(
        usableEnvDir(env.PORTARIA_MONITORED_DIR)!,
        platform,
        cwd
      )
    : platformPath.join(baseDataDir, 'arquivos_portaria');

  const clientId =
    (env.GOOGLE_DRIVE_CLIENT_ID ?? '').trim();

  const clientSecret =
    (env.GOOGLE_DRIVE_CLIENT_SECRET ?? '').trim();

  const explicitRedirectUri =
    (env.GOOGLE_DRIVE_REDIRECT_URI ?? '').trim();

  const appUrl =
    (env.APP_URL ?? '').trim().replace(/\/+$/, '');

  const redirectUri =
    explicitRedirectUri ||
    (
      platform === 'win32'
        ? `http://127.0.0.1:${port}/api/oauth/google/callback`
        : appUrl
          ? `${appUrl}/api/oauth/google/callback`
          : ''
    );

  const rawTargetFolder =
    (env.GOOGLE_DRIVE_TARGET_FOLDER ?? '').trim();

  const targetFolder =
    rawTargetFolder || DEFAULT_GOOGLE_DRIVE_TARGET_FOLDER;

  return {
    backupMode,
    port,
    bindHost,
    windowsAgentHost,
    platform,
    directories: {
      baseDataDir,
      dbPath,
      snapshotsDir,
      manifestsDir,
      restoreStagingDir,
      monitoredFilesDir,
      autoResolved: !explicitDataDir && !explicitDbPath,
      preservedExistingDb,
    },
    googleDrive: {
      mode: backupMode,
      clientIdConfigured: clientId.length > 0,
      clientSecretConfigured: clientSecret.length > 0,
      envClientId: clientId,
      redirectUri,
      targetFolder,
      readyForAdminLinking: true,
    },
    windowsRecommendedPaths: {
      dataDir: WINDOWS_DEFAULT_DATA_DIR,
      dbPath: WINDOWS_DEFAULT_DB_PATH,
      snapshotsDir: WINDOWS_DEFAULT_SNAPSHOTS_DIR,
      restoreDir: WINDOWS_DEFAULT_RESTORE_DIR,
    },
  };
}

export function getSuggestedWindowsBaseDir(): string {
  if (process.platform === 'win32') {
    return WINDOWS_DEFAULT_DATA_DIR;
  }

  const localAppData =
    process.env.LOCALAPPDATA ||
    path.join(os.homedir(), 'AppData', 'Local');

  return path.join(
    localAppData,
    'CondoGuardPortaria',
    'data'
  );
}
