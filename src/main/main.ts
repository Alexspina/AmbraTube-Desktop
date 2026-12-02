import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { app, BrowserWindow, session } from 'electron';
import { registerIpcHandlers, syncPolicyFromRemoteUrl } from './ipcHandlers.js';
import { LanSyncServer } from './lanSyncServer.js';
import { ParentalStore } from './storage.js';
import { YouTubeService } from './youtubeService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const AD_BLOCK_PATTERNS = [
  'doubleclick.net',
  'googlesyndication.com',
  'googleadservices.com',
  'adservice.google.',
  'pagead2.googlesyndication.com',
  '/pagead/',
  '/api/stats/ads',
  '/ptracking',
  '/get_midroll_info'
];

let mainWindow: BrowserWindow | null = null;
let store: ParentalStore;
let lanServer: LanSyncServer;

function createMainWindow(): BrowserWindow {
  const iconPath = path.resolve(__dirname, '..', 'dist', 'icon.png');
  const preloadPath = path.join(__dirname, 'preload.cjs');

  const win = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#14110F',
    title: 'AmbraTube',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      sandbox: false
    }
  });

  // Anti-escape: never allow child tabs/popups or external navigation out of AmbraTube
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (event, targetUrl) => {
    const isLocalApp =
      targetUrl.startsWith('http://localhost:') ||
      targetUrl.startsWith('file://');
    if (!isLocalApp) {
      event.preventDefault();
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void win.loadURL(devUrl);
  } else {
    void win.loadFile(path.resolve(__dirname, '..', 'dist', 'index.html'));
  }

  win.on('closed', () => {
    mainWindow = null;
  });

  return win;
}

function setupNetworkProtections(): void {
  const ses = session.defaultSession;

  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    const lower = details.url.toLowerCase();
    const isAd = AD_BLOCK_PATTERNS.some((pattern) => lower.includes(pattern));
    if (isAd) {
      callback({ cancel: true });
      return;
    }
    callback({});
  });

  // Fix YouTube embed Error 153 when loaded from Electron file:// origin
  ses.webRequest.onBeforeSendHeaders(
    { urls: ['*://*.youtube-nocookie.com/*', '*://*.youtube.com/*'] },
    (details, callback) => {
      const headers = { ...details.requestHeaders };
      if (!headers['Referer'] || headers['Referer'].startsWith('file://')) {
        headers['Referer'] = 'https://www.youtube-nocookie.com/';
      }
      callback({ requestHeaders: headers });
    }
  );
}

app.whenReady().then(async () => {
  const statePath = path.join(app.getPath('userData'), 'ambratube-state.json');
  store = new ParentalStore(statePath);
  lanServer = new LanSyncServer(store);
  const yt = new YouTubeService();

  setupNetworkProtections();
  registerIpcHandlers(store, yt, lanServer, () => mainWindow);

  if (store.isLanServerEnabled()) {
    await lanServer.start(store.getLanServerPort());
  }

  if (store.isAutoSyncOnStartup() && store.getRemoteConfigUrl()) {
    syncPolicyFromRemoteUrl(store, store.getRemoteConfigUrl()).catch(() => {
      // Silent startup skip when offline
    });
  }

  mainWindow = createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      mainWindow = createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

app.on('before-quit', () => {
  if (lanServer) {
    void lanServer.stop();
  }
});
