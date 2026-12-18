const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronOverlay', {
  setIgnoreMouse: (ignore) => ipcRenderer.send('set-ignore-mouse', !!ignore),
  onCommand: (cb) => {
    ipcRenderer.removeAllListeners('overlay-command');
    ipcRenderer.on('overlay-command', (_ev, cmd) => cb(cmd));
  },
  onActiveWindow: (cb) => {
    ipcRenderer.removeAllListeners('overlay-active-window');
    ipcRenderer.on('overlay-active-window', (_ev, rect) => cb(rect));
  },
  onPhrasesConfig: (cb) => {
    ipcRenderer.removeAllListeners('overlay-phrases-config');
    ipcRenderer.on('overlay-phrases-config', (_ev, cfg) => cb(cfg));
  },
  sendState: (state) => ipcRenderer.send('overlay-state', state),
});

contextBridge.exposeInMainWorld('phrasesApi', {
  load: () => ipcRenderer.invoke('phrases-load'),
  save: (cfg) => ipcRenderer.invoke('phrases-save', cfg),
});
