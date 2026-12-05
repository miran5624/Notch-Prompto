const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  start: (s) => ipcRenderer.invoke('start', s),
  closeOverlay: () => ipcRenderer.send('close-overlay'),
  openSettings: () => ipcRenderer.send('open-settings'),
  getDisplays: () => ipcRenderer.invoke('displays'),
  modelStatus: () => ipcRenderer.invoke('model-status'),
  modelDownload: () => ipcRenderer.invoke('model-download'),
  modelImport: () => ipcRenderer.invoke('model-import'),
  onModelProgress: (fn) => ipcRenderer.on('model-progress', (_, p) => fn(p)),
  onSettings: (fn) => ipcRenderer.on('settings', (_, s) => fn(s)),
  onCmd: (fn) => ipcRenderer.on('cmd', (_, c) => fn(c))
});
