// Painel "Melhores hunts" (processo principal): para o Pokémon ativo de cada conta, indica a caçada de mais XP,
// a de mais dinheiro e a melhor nos dois juntos. Só lê o que o Monitor escuta; quem troca de caçada é o usuário.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const calculo = require('./hunts-calculo');
const { usarDados, sessaoDoLider } = require('./calculos');

const REFAZER_MS = 30 * 60 * 1000;   // mesmo sem mudança na conta, recalcula (o jogo pode ter mudado)
const TENTAR_MS = 5 * 60 * 1000;     // depois de um erro
const OCIOSA_MS = 60 * 1000;         // a janela de cálculo fecha sozinha para não gastar memória

const guardado = [null, null, null, null];   // { chave, em, lista, erro } de cada conta
let monitor = null;
let janela = null;        // painel destacado
let principal = null;     // janela do app
let cfg = null;
let calculando = false;
let ociosa = null;

const arquivo = () => path.join(app.getPath('userData'), 'hunts.json');
function ler() {
  if (cfg) return cfg;
  cfg = { aberto: false, modo: 'lateral', fixado: true, pos: null };
  try { Object.assign(cfg, JSON.parse(fs.readFileSync(arquivo(), 'utf8'))); } catch {}
  return cfg;
}
function gravar(mudanca) {
  Object.assign(ler(), mudanca);
  try { fs.writeFileSync(arquivo(), JSON.stringify(cfg)); } catch {}
}

const pokemonAtivo = (conta) => conta.me.party?.[0];

// Muda quando muda algo que altera as caçadas liberadas ou os números.
function chaveDe(me, p) {
  return JSON.stringify([p.uid, p.lv, p.moves, me.trainer?.lv, Object.keys(me.bag || {}).filter(k => k.endsWith('-pass')),
    me.badges, me.badgesBy, me.boosts, me.vipUntil > Date.now()]);
}

async function calcular() {
  if (calculando || !ler().aberto) return;
  for (let i = 0; i < 4; i++) {
    const conta = monitor.conta(i);
    if (!conta?.me?.trainer) continue;
    const p = pokemonAtivo(conta);
    if (!p) continue;
    const chave = chaveDe(conta.me, p);
    const g = guardado[i];
    if (g && g.chave === chave && Date.now() - g.em < (g.erro ? TENTAR_MS : REFAZER_MS)) continue;
    calculando = true;
    clearTimeout(ociosa);
    try {
      guardado[i] = { chave, uid: p.uid, em: Date.now(), lista: await calculo.estimar(conta.me, p.uid) };
    } catch (e) {
      guardado[i] = { chave, uid: p.uid, em: Date.now(), erro: e.message };
    }
    calculando = false;
    ociosa = setTimeout(() => calculo.fechar(), OCIOSA_MS);
    enviar();
  }
}

function conta(i) {
  const c = monitor.conta(i);
  if (!c) return { situacao: 'desligada' };
  const me = c.me;
  const p = me?.trainer && pokemonAtivo(c);
  if (!p) return { situacao: 'esperando' };
  const g = guardado[i];
  const base = { nome: me.name, pokemon: p.nick || usarDados().especies[p.dex]?.[0] || `#${p.dex}`, lv: p.lv };
  if (!g || g.uid !== p.uid) return { ...base, situacao: 'calculando' };
  if (g.erro) return { ...base, situacao: 'erro', erro: g.erro };
  const sessao = sessaoDoLider(c);   // o ritmo do Pokémon anterior não serve para o atual
  const f = calculo.ajuste(g.lista, sessao);
  const melhores = calculo.escolher(g.lista);
  const atual = c.sessao && g.lista.find(h => h.id === c.sessao.where);
  // Abateu bastante e não ganhou XP: está no nível máximo dele.
  const semXp = sessao?.kills >= 50 && !sessao.monExp;
  const agora = atual ? calculo.ajustar(atual, f) : null;
  return {
    ...base,
    situacao: melhores ? 'pronto' : 'nenhuma',
    medido: f.medido,
    semXp,
    atual: agora && semXp ? { ...agora, xpHora: 0 } : agora,
    xp: calculo.ajustar(melhores?.xp, f),
    dinheiro: calculo.ajustar(melhores?.dinheiro, f),
    ambos: calculo.ajustar(melhores?.ambos, f),
  };
}

function enviar() {
  const estado = { cfg: ler(), contas: [0, 1, 2, 3].map(conta) };
  for (const win of [janela, principal]) {
    if (win && !win.isDestroyed()) win.webContents.send('hunts:estado', estado);
  }
}

function abrirJanela() {
  if (janela) { janela.show(); janela.focus(); return; }
  janela = new BrowserWindow({
    width: 400, height: 720, minWidth: 320, minHeight: 240,
    ...(cfg.pos || {}),
    title: 'Melhores hunts PokeAFK · IDLEhub',
    icon: path.join(__dirname, 'build', 'icon.png'),
    backgroundColor: '#14141b',
    alwaysOnTop: cfg.fixado,
    autoHideMenuBar: true,
    fullscreenable: false,
    webPreferences: { preload: path.join(__dirname, 'preload-hunts.js'), contextIsolation: true, nodeIntegration: false },
  });
  janela.setMenuBarVisibility(false);
  janela.loadFile(path.join(__dirname, 'hunts.html'));
  janela.webContents.on('did-finish-load', enviar);
  janela.on('close', () => gravar({ pos: janela.getBounds() }));
  janela.on('closed', () => { janela = null; if (principal && cfg.modo === 'janela') { gravar({ aberto: false }); enviar(); } });
}

function abrir() {
  monitor.ligar();
  gravar({ aberto: true });
  if (cfg.modo === 'janela') abrirJanela();
  enviar();
  calcular();
}

function fechar() {
  if (!ler().aberto) return;
  gravar({ aberto: false });
  janela?.close();
  enviar();
  clearTimeout(ociosa);
  calculo.fechar();
}

module.exports = function hunts(m) {
  monitor = m;
  monitor.aoDesligar(() => { fechar(); guardado.fill(null); });
  // Botão "Hunts" do app: na lateral, mostra e esconde; destacado, abre ou traz a janela.
  ipcMain.on('hunts:abrir', () => (ler().aberto && cfg.modo === 'lateral' ? fechar() : abrir()));
  ipcMain.on('hunts:fechar', fechar);
  ipcMain.on('hunts:atualizar', () => { guardado.fill(null); enviar(); calcular(); });
  ipcMain.on('hunts:modo', (_e, modo) => {
    if (modo !== 'janela' && modo !== 'lateral') return;
    gravar({ modo, aberto: true });
    if (modo === 'janela') abrirJanela(); else janela?.close();
    enviar();
  });
  app.whenReady().then(() => {
    ler();
    setInterval(() => { if (ler().aberto) { enviar(); calcular(); } }, 5000);
  });
  app.on('browser-window-created', (_e, win) => {
    win.webContents.once('did-finish-load', () => {
      if (!win.webContents.getURL().endsWith('/index.html')) return;
      principal = win;
      // Sem a janela principal o app fecha: as janelas de hunts não podem segurá-lo aberto.
      win.on('closed', () => { principal = null; janela?.close(); calculo.fechar(); });
      if (ler().aberto && cfg.modo === 'janela') abrirJanela();
      enviar();
    });
  });
};
