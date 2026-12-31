const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('fer', {
  box: () => ipcRenderer.invoke('fer:box'),
  golpes: (conta, uid, modo, alvo) => ipcRenderer.invoke('fer:golpes', conta, uid, modo, alvo),
  especies: () => ipcRenderer.invoke('fer:especies'),
  montar: (p) => ipcRenderer.invoke('fer:montar', p),
  ginasios: () => ipcRenderer.invoke('fer:ginasios'),
  lutar: (id, conta, todas, modo) => ipcRenderer.invoke('fer:lutar', id, conta, todas, modo),
  nivel: (id, conta, todas) => ipcRenderer.invoke('fer:nivel', id, conta, todas),
  compras: (id, conta, todas) => ipcRenderer.invoke('fer:compras', id, conta, todas),
  meta: (modo) => ipcRenderer.invoke('fer:meta', modo),
  copiar: (r) => ipcRenderer.invoke('fer:copiar', r),
});
