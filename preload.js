const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('api', {
  start: (s) => ipcRenderer.invoke('start', s),
  closeOverlay: () => ipcRenderer.send('close-overlay'),
  openSettings: () => ipcRenderer.send('open-settings'),
  setCaptureProtection: (enabled) => ipcRenderer.send('set-capture-protection', enabled),
  toggleCollapse: () => ipcRenderer.send('toggle-collapse'),
  dragStart: () => ipcRenderer.send('drag-start'),
  dragMove: () => ipcRenderer.send('drag-move'),
  dragEnd: () => ipcRenderer.send('drag-end'),
  getDisplays: () => ipcRenderer.invoke('displays'),
  modelStatus: () => ipcRenderer.invoke('model-status'),
  modelDownload: () => ipcRenderer.invoke('model-download'),
  modelImport: () => ipcRenderer.invoke('model-import'),
  onModelProgress: (fn) => ipcRenderer.on('model-progress', (_, p) => fn(p)),
  onSettings: (fn) => ipcRenderer.on('settings', (_, s) => fn(s)),
  onCmd: (fn) => ipcRenderer.on('cmd', (_, c) => fn(c)),
  onOverlayState: (fn) => ipcRenderer.on('overlay-state', (_, st) => fn(st))
});
