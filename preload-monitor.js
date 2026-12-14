const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('monitor', {
  aoMudar: (cb) => ipcRenderer.on('monitor:estado', (_e, d) => cb(d)),
  opcao: (nome, valor) => ipcRenderer.send('monitor:opcao', nome, !!valor),
  modo: (modo) => ipcRenderer.send('monitor:modo', modo),
  desligar: () => ipcRenderer.send('monitor:desligar'),
});
