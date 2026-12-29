// Janela Monitor (processo principal): escuta as 4 contas e mostra os números numa janela pequena.
// Só escuta o que o jogo recebe. Fica desligado até o usuário abrir o Monitor pela primeira vez.
const { app, BrowserWindow, ipcMain, session, Notification } = require('electron');
const fs = require('fs');
const path = require('path');
const escutar = require('./escuta');
const { usarDados, novaConta, receber, retrato, avisos } = require('./calculos');
const { coletar, versaoDoJogo } = require('./coletar-dados');

const contas = [0, 1, 2, 3].map(novaConta);
const vivas = [null, null, null, null];     // webContents de cada conta ligada
const ultimos = [null, null, null, null];   // último retrato, para saber o que avisar
let janela = null;          // Monitor destacado
let principal = null;       // janela do app, onde fica o Monitor preso na lateral
let cfg = null;
const aoDesligar = [];      // quem depende da escuta (painel de hunts)
const ouvintes = [];        // quem quer as mensagens cruas (filtros do Mercado)

const arquivo = () => path.join(app.getPath('userData'), 'monitor.json');
function ler() {
  if (cfg) return cfg;
  cfg = { ligado: false, modo: 'janela', lateral: false, fixado: true, compacto: false, avisos: true, meta: 0, pos: null };
  try { Object.assign(cfg, JSON.parse(fs.readFileSync(arquivo(), 'utf8'))); } catch {}
  return cfg;
}
function gravar(mudanca) {
  Object.assign(ler(), mudanca);
  try { fs.writeFileSync(arquivo(), JSON.stringify(cfg)); } catch {}
}

// Tabelas do jogo: se o jogo publicou versão nova (Pokémon, preços, rotas), tira de novo e guarda.
const arquivoDados = () => path.join(app.getPath('userData'), 'dados-jogo.json');
let conferindo = false;
async function conferirDados() {
  if (conferindo || !ler().ligado) return;
  conferindo = true;
  try {
    const versao = await versaoDoJogo();
    // As tabelas antigas iam só até o nível 600; com a Semente de Arceus o Pokémon chega ao 1000.
    if (versao && (versao !== usarDados().versao || !(usarDados().xp?.medium_fast?.length > 1000))) {
      const novos = await coletar();
      usarDados(novos);
      fs.writeFileSync(arquivoDados(), JSON.stringify(novos));
    }
  } catch {}   // sem internet ou o jogo mudou demais: continua com as tabelas que já tem
  conferindo = false;
}

const indiceDe = (contents) => [0, 1, 2, 3].find(i => contents.session === session.fromPartition(`persist:conta${i + 1}`));

function ouvir(contents) {
  const i = indiceDe(contents);
  if (i === undefined) return false;
  return escutar(contents, {
    mensagem: (m) => {
      if (vivas[i] !== contents || !cfg.ligado) return;
      receber(contas[i], m);
      for (const f of ouvintes) { try { f(i, m); } catch {} }
    },
    fechou: () => { if (vivas[i] === contents) contas[i].caiuEm = Date.now(); },
  });
}

function registrarConta(contents) {
  const i = indiceDe(contents);
  if (i === undefined) return;
  vivas[i] = contents;
  contas[i] = novaConta(); ultimos[i] = null;
  contents.once('destroyed', () => {
    if (vivas[i] !== contents) return;
    vivas[i] = null; contas[i] = novaConta(); ultimos[i] = null;
  });
}

// Primeira vez: liga a escuta nas contas já abertas e recarrega, para receber o estado completo.
function ligar() {
  if (ler().ligado) return;
  gravar({ ligado: true });
  conferirDados();
  for (const contents of vivas) {
    if (!contents || contents.isDestroyed()) continue;
    if (ouvir(contents)) contents.reload();
  }
}

function desligar() {
  gravar({ ligado: false, lateral: false });
  for (let i = 0; i < 4; i++) { contas[i] = novaConta(); ultimos[i] = null; }
  for (const contents of vivas) { try { contents?.debugger.detach(); } catch {} }
  janela?.close();
  enviar();                 // esconde o painel lateral
  aoDesligar.forEach(f => f());
}

// Botão "Monitor" do app: na lateral, mostra e esconde; destacado, abre a janela.
function botao() {
  ligar();
  if (cfg.modo !== 'lateral') return abrirJanela();
  gravar({ lateral: !cfg.lateral });
  enviar();
}

function mudarModo(modo) {
  gravar({ modo, lateral: modo === 'lateral' });
  if (modo === 'lateral') janela?.close(); else abrirJanela();
  enviar();
}

function abrirJanela() {
  if (janela) { janela.show(); janela.focus(); return; }
  janela = new BrowserWindow({
    width: 430, height: 680, minWidth: 340, minHeight: 220,
    ...(cfg.pos || {}),
    title: 'Monitor PokeAFK · IDLEhub',
    icon: path.join(__dirname, 'build', 'icon.png'),
    backgroundColor: '#14141b',
    alwaysOnTop: cfg.fixado,
    autoHideMenuBar: true,
    fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, 'preload-monitor.js'), contextIsolation: true, nodeIntegration: false },
  });
  janela.setMenuBarVisibility(false);
  janela.loadFile(path.join(__dirname, 'monitor.html'));
  janela.webContents.on('did-finish-load', enviar);
  janela.on('close', () => gravar({ pos: janela.getBounds() }));
  janela.on('closed', () => { janela = null; });
}

const retratos = () => contas.map((c, i) => (vivas[i] ? retrato(c, Date.now(), ler().meta) : { desligada: true }));

function enviar() {
  const estado = { contas: retratos(), cfg: ler(), arte: require('./hunts-calculo').arte() };
  for (const win of [janela, principal]) {
    if (win && !win.isDestroyed()) win.webContents.send('monitor:estado', estado);
  }
}

function passo() {
  if (!ler().ligado) return;
  const agora = retratos();
  agora.forEach((r, i) => {
    for (const texto of avisos(ultimos[i], r)) {
      if (cfg.avisos && Notification.isSupported()) new Notification({ title: `C${i + 1} · ${r.nome}`, body: texto }).show();
    }
    ultimos[i] = r;
  });
  enviar();
}

// O que o painel de hunts usa: o que a escuta já recebeu de cada conta.
const api = { ligar, estado: () => ({ ligado: ler().ligado, meta: ler().meta, contas: retratos(), arte: require('./hunts-calculo').arte() }), conta: (i) => (ler().ligado && vivas[i] ? contas[i] : null), aoDesligar: (f) => aoDesligar.push(f), aoMensagem: (f) => ouvintes.push(f) };

module.exports = function monitor() {
  ler();
  app.on('web-contents-created', (_e, contents) => {
    if (contents.getType() !== 'webview') return;
    // A sessão da conta já está definida; a escuta entra antes de o jogo conectar.
    registrarConta(contents);
    if (cfg.ligado) ouvir(contents);
  });
  ipcMain.on('monitor:abrir', botao);
  // Modo simples: liga a escuta (se ainda não estava) sem abrir janela nem mexer na lateral.
  ipcMain.on('monitor:ligar', () => { ligar(); enviar(); });
  ipcMain.on('monitor:modo', (_e, modo) => { if (modo === 'janela' || modo === 'lateral') mudarModo(modo); });
  ipcMain.on('monitor:opcao', (_e, nome, valor) => {
    if (!['fixado', 'compacto', 'avisos'].includes(nome)) return;
    gravar({ [nome]: !!valor });
    if (nome === 'fixado') janela?.setAlwaysOnTop(!!valor);
    enviar();
  });
  // Meta de nível (0 = sem meta), a mesma para as 4 contas.
  ipcMain.on('monitor:meta', (_e, nivel) => {
    if (!Number.isInteger(nivel) || nivel < 0 || nivel > 1000) return;
    gravar({ meta: nivel });
    enviar();
  });
  ipcMain.on('monitor:desligar', desligar);
  app.whenReady().then(() => {
    try {
      const salvos = JSON.parse(fs.readFileSync(arquivoDados(), 'utf8'));
      if (salvos.geradoEm >= usarDados().geradoEm) usarDados(salvos);
    } catch {}
    setInterval(passo, 1000);
    setTimeout(conferirDados, 20 * 1000);
    setInterval(conferirDados, 6 * 60 * 60 * 1000);
  });
  // Fechar a janela principal fecha o app, mesmo com o Monitor aberto.
  app.on('browser-window-created', (_e, win) => {
    win.webContents.once('did-finish-load', () => {
      if (!win.webContents.getURL().endsWith('/index.html')) return;
      principal = win;
      win.on('closed', () => { principal = null; janela?.close(); });
      enviar();             // reabre o painel lateral como estava
    });
  });
  return api;
};
