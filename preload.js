const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('simples', {
  conta: (id, ligado) => ipcRenderer.send('simples:conta', id, ligado),
  ligarMonitor: () => ipcRenderer.send('monitor:ligar'),
});
contextBridge.exposeInMainWorld('plataforma', process.platform);

contextBridge.exposeInMainWorld('creds', {
  emails: (gameId) => ipcRenderer.invoke('cred:emails', gameId),
  get: (key) => ipcRenderer.invoke('cred:get', key),
  set: (key, email, pass) => ipcRenderer.invoke('cred:set', key, email, pass),
  remove: (key) => ipcRenderer.invoke('cred:del', key),
});

// Registro de quedas e recargas (arquivo registro.txt na pasta de dados do app).
contextBridge.exposeInMainWorld('registro', {
  add: (linha) => ipcRenderer.send('registro:add', String(linha).slice(0, 300)),
});

// Opção "Manter a tela ligada" (impede o Mac de apagar a tela).
contextBridge.exposeInMainWorld('energia', {
  manterTela: (ligado) => ipcRenderer.send('energia:tela', !!ligado),
});

// Tela cheia nativa do macOS: os botões da janela somem, então o cabeçalho tira o recuo.
contextBridge.exposeInMainWorld('aoMudarTelaCheia', (cb) => {
  ipcRenderer.on('tela-cheia', (_e, v) => cb(!!v));
});

// Monitor de memória: ids = webContentsId de cada conta (null se desligada).
contextBridge.exposeInMainWorld('memoria', {
  info: (ids) => ipcRenderer.invoke('mem:info', ids),
});

// Cor de destaque do macOS (segue a cor do Mac).
contextBridge.exposeInMainWorld('sistema', {
  aoMudarCor: (cb) => {
    ipcRenderer.on('cor', (_e, c) => cb(c));
    ipcRenderer.invoke('cor:atual').then(cb);
  },
});

// Abre a janela Monitor.
contextBridge.exposeInMainWorld('abrirMonitor', () => ipcRenderer.send('monitor:abrir'));

// Monitor preso na lateral: os dados chegam aqui e a página repassa para o painel.
contextBridge.exposeInMainWorld('monitorLateral', {
  aoMudar: (cb) => ipcRenderer.on('monitor:estado', (_e, d) => cb(d)),
  opcao: (nome, valor) => ipcRenderer.send('monitor:opcao', nome, !!valor),
  modo: (modo) => ipcRenderer.send('monitor:modo', modo),
  desligar: () => ipcRenderer.send('monitor:desligar'),
});

// Painel "Melhores hunts": botão do topo e painel preso na lateral.
contextBridge.exposeInMainWorld('huntsLateral', {
  abrir: () => ipcRenderer.send('hunts:abrir'),
  aoMudar: (cb) => ipcRenderer.on('hunts:estado', (_e, d) => cb(d)),
  pokemon: (i, uid) => ipcRenderer.send('hunts:pokemon', i, uid),
  modo: (modo) => ipcRenderer.send('hunts:modo', modo),
  fechar: () => ipcRenderer.send('hunts:fechar'),
  atualizar: () => ipcRenderer.send('hunts:atualizar'),
});

contextBridge.exposeInMainWorld('ferramentas', { abrir: () => ipcRenderer.send('ferramentas:abrir') });

contextBridge.exposeInMainWorld('conforto', {
  esconder: () => ipcRenderer.send('janela:esconder'),
  lives: () => ipcRenderer.send('lives:abrir'),
  aoAtalho: (cb) => ipcRenderer.on('atalho', (_e, tecla) => cb(tecla)),
});

// Otimizador do VALOR IDLE: lê o save de cada conta (só leitura).
contextBridge.exposeInMainWorld('valorOtim', {
  lerSaves: (ids, telas) => ipcRenderer.invoke('votim:lerSaves', ids, telas),
  estado: () => ipcRenderer.invoke('votim:estado'),
  otimizar: (conta, opc) => ipcRenderer.invoke('votim:otimizar', conta, opc),
  cancelar: (conta) => ipcRenderer.invoke('votim:cancelar', conta),
  analisar: (conta, modo) => ipcRenderer.invoke('votim:analisar', conta, modo),
  aoOtim: (cb) => ipcRenderer.on('votim:otim', (_e, conta, o) => cb(conta, o)),
});

// Atualização automática pelo GitHub.
contextBridge.exposeInMainWorld('atualizador', {
  versao: () => ipcRenderer.invoke('upd:versao'),
  verificar: () => ipcRenderer.invoke('upd:verificar'),
  instalar: () => ipcRenderer.invoke('upd:instalar'),
  aoDisponivel: (cb) => ipcRenderer.on('upd:disponivel', (_e, d) => cb(d)),
  aoProgresso: (cb) => ipcRenderer.on('upd:progresso', (_e, d) => cb(d)),
});
