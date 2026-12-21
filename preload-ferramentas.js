const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fer', {
  box: () => ipcRenderer.invoke('fer:box'),
  especies: () => ipcRenderer.invoke('fer:especies'),
  montar: (p) => ipcRenderer.invoke('fer:montar', p),
  ginasios: () => ipcRenderer.invoke('fer:ginasios'),
  lutar: (id, conta) => ipcRenderer.invoke('fer:lutar', id, conta),
  copiar: (r) => ipcRenderer.invoke('fer:copiar', r),
});
