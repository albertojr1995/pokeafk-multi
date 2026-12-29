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
  limpar: (ids) => ipcRenderer.invoke('mem:limpar', ids),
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
  meta: (nivel) => ipcRenderer.send('monitor:meta', nivel),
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

// Notificações na tela e a aba delas nas Configurações.
contextBridge.exposeInMainWorld('alertasApp', {
  aoMudar: (cb) => ipcRenderer.on('alertas:avisos', (_e, d) => cb(d)),
  fechar: (id) => ipcRenderer.send('alertas:fechar', id),
  exemplo: (tipo) => ipcRenderer.send('alertas:exemplo', tipo),
  ligar: () => ipcRenderer.send('alertas:ligar'),
  config: () => ipcRenderer.invoke('alertas:config'),
  salvar: (c) => ipcRenderer.invoke('alertas:salvar', c),
  pokes: (i) => ipcRenderer.invoke('alertas:pokes', i),
});

// Filtros do Mercado: botão do topo e painel na lateral.
contextBridge.exposeInMainWorld('mercadoApp', {
  aoMudar: (cb) => ipcRenderer.on('mercado:estado', (_e, d) => cb(d)),
  abrir: () => ipcRenderer.send('mercado:abrir'),
  salvar: (f) => ipcRenderer.send('mercado:salvar', f),
  remover: (id) => ipcRenderer.send('mercado:remover', id),
  especies: () => ipcRenderer.invoke('mercado:especies'),
  recomendar: (dex, alvo) => ipcRenderer.invoke('mercado:recomendar', dex, alvo),
});

// Captura de shiny: painel na lateral.
contextBridge.exposeInMainWorld('capturaApp', {
  aoMudar: (cb) => ipcRenderer.on('captura:estado', (_e, d) => cb(d)),
  abrir: () => ipcRenderer.send('captura:abrir'),
  opcao: (nome, valor) => ipcRenderer.send('captura:opcao', nome, valor),
});

contextBridge.exposeInMainWorld('conforto', {
  aoAtalho: (cb) => ipcRenderer.on('atalho', (_e, tecla) => cb(tecla)),
});

// Controle pelo celular: comandos que chegam dele, a situação de cada conta e a tela de Configurações.
contextBridge.exposeInMainWorld('controleCelular', {
  aoComando: (cb) => ipcRenderer.on('celular:comando', (_e, acao, contas) => cb(acao, contas)),
  situacao: (i, s) => ipcRenderer.send('celular:situacao', i, s),
  aoMudar: (cb) => ipcRenderer.on('celular:pc', (_e, d) => cb(d)),
  ver: () => ipcRenderer.invoke('celular:ver'),
  ligar: (ligado) => ipcRenderer.invoke('celular:ligar', !!ligado),
  codigo: () => ipcRenderer.invoke('celular:codigo'),
  remover: (id) => ipcRenderer.invoke('celular:remover', id),
});

// Atualização automática pelo GitHub.
contextBridge.exposeInMainWorld('atualizador', {
  versao: () => ipcRenderer.invoke('upd:versao'),
  verificar: () => ipcRenderer.invoke('upd:verificar'),
  instalar: () => ipcRenderer.invoke('upd:instalar'),
  aoDisponivel: (cb) => ipcRenderer.on('upd:disponivel', (_e, d) => cb(d)),
  aoProgresso: (cb) => ipcRenderer.on('upd:progresso', (_e, d) => cb(d)),
});
