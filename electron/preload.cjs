const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('geoSketchDesktop', {
  platform: process.platform,
  isElectron: true,
  openExternal: (url) => ipcRenderer.invoke('app:open-external', url),
  aiPost: (req) => ipcRenderer.invoke('app:ai-post', req),
  checkForUpdates: (feedUrl) => ipcRenderer.invoke('updater:check', feedUrl),
  downloadUpdate: () => ipcRenderer.invoke('updater:download'),
  installUpdate: () => ipcRenderer.invoke('updater:install'),
  onUpdateStatus: (cb) => {
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('updater:status', listener);
    return () => ipcRenderer.removeListener('updater:status', listener);
  },
});
