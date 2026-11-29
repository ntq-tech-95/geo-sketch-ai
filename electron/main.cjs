const { app, BrowserWindow, Menu, ipcMain, shell } = require('electron');
const path = require('path');

function openSafeExternalUrl(url) {
  if (typeof url === 'string' && /^https:\/\//i.test(url.trim())) {
    shell.openExternal(url.trim()).catch(() => {});
    return true;
  }
  return false;
}

const isDev = !app.isPackaged;
let mainWindow = null;
let autoUpdater = null;
let autoInstallAfterDownload = false;

try {
  ({ autoUpdater } = require('electron-updater'));
  autoUpdater.autoDownload = false;
  autoUpdater.autoInstallOnAppQuit = true;
} catch {
  autoUpdater = null;
}

function emitUpdateStatus(payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:status', payload);
  }
}

function setupAutoUpdater() {
  if (!autoUpdater) return;

  autoUpdater.on('checking-for-update', () => {
    emitUpdateStatus({ state: 'checking', message: 'Đang kiểm tra bản cập nhật mới...' });
  });
  autoUpdater.on('update-available', (info) => {
    emitUpdateStatus({
      state: 'available',
      version: info.version,
      releaseNotes: typeof info.releaseNotes === 'string' ? info.releaseNotes : '',
      message: `Đã có phiên bản mới v${info.version}`,
    });
  });
  autoUpdater.on('update-not-available', (info) => {
    emitUpdateStatus({
      state: 'up-to-date',
      version: info.version,
      message: 'Bạn đang dùng phiên bản mới nhất.',
    });
  });
  autoUpdater.on('download-progress', (prog) => {
    emitUpdateStatus({
      state: 'downloading',
      percent: Math.round(prog.percent || 0),
      message: `Đang tải bản cập nhật (${Math.round(prog.percent || 0)}%)...`,
    });
  });
  autoUpdater.on('update-downloaded', (info) => {
    emitUpdateStatus({
      state: 'downloaded',
      version: info.version,
      message: autoInstallAfterDownload
        ? `Đã tải xong v${info.version}. Đang tự động cài đặt và khởi động lại...`
        : `Đã tải xong v${info.version}. Bấm "Cài đặt & Khởi động lại" để cập nhật.`,
    });
    if (autoInstallAfterDownload) {
      autoInstallAfterDownload = false;
      setTimeout(() => {
        autoUpdater.quitAndInstall(true, true);
      }, 1000);
    }
  });
  autoUpdater.on('error', (err) => {
    emitUpdateStatus({
      state: 'error',
      message: err ? String(err.message || err) : 'Lỗi kiểm tra cập nhật',
    });
  });

  ipcMain.handle('updater:check', async (_event, feedUrl) => {
    if (isDev) {
      return { ok: false, devMode: true, currentVersion: app.getVersion() };
    }
    try {
      if (feedUrl && typeof feedUrl === 'string' && feedUrl.trim()) {
        autoUpdater.setFeedURL({ provider: 'generic', url: feedUrl.trim() });
      }
      const res = await autoUpdater.checkForUpdates();
      return { ok: true, currentVersion: app.getVersion(), updateInfo: res?.updateInfo ?? null };
    } catch (err) {
      return { ok: false, currentVersion: app.getVersion(), error: String(err?.message || err) };
    }
  });

  ipcMain.handle('updater:download', async () => {
    if (!autoUpdater || isDev) return { ok: false };
    try {
      autoInstallAfterDownload = true;
      await autoUpdater.downloadUpdate();
      return { ok: true };
    } catch (err) {
      autoInstallAfterDownload = false;
      return { ok: false, error: String(err?.message || err) };
    }
  });

  ipcMain.handle('updater:install', () => {
    if (!autoUpdater || isDev) return;
    autoUpdater.quitAndInstall(true, true);
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 700,
    title: 'GeoSketch AI — NTQ TECH',
    backgroundColor: '#020617',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      devTools: isDev,
    },
  });
  mainWindow = win;

  if (!isDev) {
    win.webContents.on('before-input-event', (event, input) => {
      const key = input.key.toLowerCase();
      const ctrlOrCmd = input.control || input.meta;
      if (
        key === 'f12' ||
        (ctrlOrCmd && input.shift && (key === 'i' || key === 'j' || key === 'c')) ||
        (ctrlOrCmd && key === 'u')
      ) {
        event.preventDefault();
      }
    });

    win.webContents.on('devtools-opened', () => {
      win.webContents.closeDevTools();
    });
  }

  win.webContents.setWindowOpenHandler(({ url }) => {
    openSafeExternalUrl(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    const allowed = isDev ? url.startsWith('http://localhost:5173') : url.startsWith('file://');
    if (!allowed) event.preventDefault();
  });

  if (isDev && process.env.VITE_DEV_SERVER_URL) {
    win.loadURL(process.env.VITE_DEV_SERVER_URL);
  } else if (isDev) {
    win.loadURL('http://localhost:5173');
  } else {
    win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  Menu.setApplicationMenu(null);
}

app.whenReady().then(() => {
  ipcMain.handle('app:open-external', (_event, url) => openSafeExternalUrl(url));
  ipcMain.handle('app:ai-post', async (_event, req) => {
    const targetUrl = typeof req?.url === 'string' ? req.url.trim() : '';
    const allowed = /^https:\/\//i.test(targetUrl) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?\//i.test(targetUrl);
    if (!allowed) {
      throw new Error('URL AI Provider không hợp lệ.');
    }
    const res = await fetch(targetUrl, {
      method: 'POST',
      headers: req?.headers && typeof req.headers === 'object' ? req.headers : { 'Content-Type': 'application/json' },
      body: typeof req?.body === 'string' ? req.body : JSON.stringify(req?.body ?? {}),
    });
    return { ok: res.ok, status: res.status, text: await res.text() };
  });
  setupAutoUpdater();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
