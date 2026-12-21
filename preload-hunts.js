const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('hunts', {
  aoMudar: (cb) => ipcRenderer.on('hunts:estado', (_e, d) => cb(d)),
  pokemon: (i, uid) => ipcRenderer.send('hunts:pokemon', i, uid),
  modo: (modo) => ipcRenderer.send('hunts:modo', modo),
  fechar: () => ipcRenderer.send('hunts:fechar'),
  atualizar: () => ipcRenderer.send('hunts:atualizar'),
});
