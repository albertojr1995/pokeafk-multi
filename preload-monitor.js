const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('monitor', {
  aoMudar: (cb) => ipcRenderer.on('monitor:estado', (_e, d) => cb(d)),
  opcao: (nome, valor) => ipcRenderer.send('monitor:opcao', nome, !!valor),
  meta: (nivel) => ipcRenderer.send('monitor:meta', nivel),
  modo: (modo) => ipcRenderer.send('monitor:modo', modo),
  desligar: () => ipcRenderer.send('monitor:desligar'),
});
