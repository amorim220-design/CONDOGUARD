/**
 * CondoGuard Portaria — Shell Desktop Offline para Windows (Electron)
 *
 * Inicia o agente local Express + SQLite vinculado estritamente em 127.0.0.1
 * (sem depender de internet, servidores externos ou serviços pagos)
 * e mantém o agendador ativo em segundo plano na bandeja do sistema (System Tray).
 */
const { app, BrowserWindow, Menu, Tray, nativeImage, shell } = require('electron');
const { spawn } = require('node:child_process');
const path = require('node:path');
const http = require('node:http');

const LOCAL_HOST = '127.0.0.1';
const LOCAL_PORT = Number(process.env.PORT || 3000);
const APP_URL = `http://${LOCAL_HOST}:${LOCAL_PORT}`;

let agentProcess = null;
let mainWindow = null;
let systemTray = null;
let isQuitting = false;

function waitForLocalAgent(url, retries = 30) {
  return new Promise((resolve, reject) => {
    const attempt = (remaining) => {
      http
        .get(`${url}/api/local/status`, (res) => {
          res.resume();
          resolve();
        })
        .on('error', () => {
          if (remaining <= 0) {
            reject(new Error('Tempo esgotado aguardando inicialização do agente local SQLite.'));
            return;
          }
          setTimeout(() => attempt(remaining - 1), 350);
        });
    };
    attempt(retries);
  });
}

function startLocalAgent() {
  const fs = require('node:fs');
  const legacyUserDataDir = path.join(app.getPath('userData'), 'data');
  const legacyDb = path.join(legacyUserDataDir, 'condoguard_portaria.sqlite');
  const defaultWinDb = 'C:/CondoGuard/Dados/portaria.db';
  const useLegacy = !fs.existsSync(defaultWinDb) && fs.existsSync(legacyDb);
  const serverEntry = path.join(__dirname, '..', 'server.mjs');

  agentProcess = spawn(process.execPath, [serverEntry], {
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
      NODE_ENV: 'production',
      BACKUP_MODE: process.env.BACKUP_MODE || 'producao',
      HOST: LOCAL_HOST,
      WINDOWS_AGENT_HOST: LOCAL_HOST,
      PORT: String(LOCAL_PORT),
      PORTARIA_DATA_DIR:
        process.env.PORTARIA_DATA_DIR || (useLegacy ? legacyUserDataDir : 'C:/CondoGuard/Dados'),
      PORTARIA_DB_PATH:
        process.env.PORTARIA_DB_PATH || (useLegacy ? legacyDb : defaultWinDb),
      PORTARIA_SNAPSHOTS_DIR:
        process.env.PORTARIA_SNAPSHOTS_DIR ||
        (useLegacy ? path.join(legacyUserDataDir, 'snapshots') : 'C:/CondoGuard/Snapshots'),
      PORTARIA_RESTORE_DIR:
        process.env.PORTARIA_RESTORE_DIR ||
        (useLegacy ? path.join(legacyUserDataDir, 'restauracao') : 'C:/CondoGuard/Restauracao'),
    },
    cwd: path.join(__dirname, '..'),
    stdio: 'inherit',
  });
}

function createSystemTray() {
  try {
    const trayIcon = nativeImage.createEmpty();
    systemTray = new Tray(trayIcon);
    systemTray.setToolTip('CondoGuard Portaria — Agente Local e Backups em Segundo Plano');
    const contextMenu = Menu.buildFromTemplate([
      {
        label: 'Abrir Central de Backup',
        click: () => {
          if (mainWindow) {
            mainWindow.show();
            mainWindow.focus();
          }
        },
      },
      { type: 'separator' },
      {
        label: 'Encerrar Agente Local',
        click: () => {
          isQuitting = true;
          app.quit();
        },
      },
    ]);
    systemTray.setContextMenu(contextMenu);
    systemTray.on('double-click', () => {
      if (mainWindow) {
        mainWindow.show();
        mainWindow.focus();
      }
    });
  } catch {
    // Segue sem bandeja caso ambiente gráfico não suporte Tray
  }
}

async function createWindow() {
  startLocalAgent();
  await waitForLocalAgent(APP_URL);
  createSystemTray();

  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    title: 'CondoGuard Portaria — Central de Backup',
    autoHideMenuBar: true,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Ao fechar a janela, mantém o agente local e os backups agendados ativos em segundo plano
  mainWindow.on('close', (event) => {
    if (!isQuitting && systemTray) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  // Abre exclusivamente a página oficial de autenticação Google no navegador padrão do Windows
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://accounts.google.com/')) {
      void shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  await mainWindow.loadURL(APP_URL);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) { mainWindow.show(); mainWindow.focus(); }
  });
  app.whenReady().then(createWindow).catch((error) => {
    require('electron').dialog.showErrorBox('CondoGuard Portaria', String(error));
    app.quit();
  });
}

app.on('before-quit', () => {
  isQuitting = true;
  if (agentProcess && !agentProcess.killed) {
    agentProcess.kill('SIGTERM');
  }
});

app.on('window-all-closed', () => {
  if (isQuitting) {
    app.quit();
  }
});
