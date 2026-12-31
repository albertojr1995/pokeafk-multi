// Janela "Ferramentas": Box das contas, comparador e ginásios. Só lê o que o Monitor escuta.
// Nada é enviado ao jogo nem a servidor nenhum: as contas saem do próprio código do jogo, numa janela sem login.
const { app, BrowserWindow, ipcMain, clipboard } = require('electron');
const path = require('path');
const calculo = require('./hunts-calculo');
const { usarDados } = require('./calculos');
const PAGINA = require('./ferramentas-pagina');

let monitor = null;
let janela = null;

const nomeDe = (p) => p.nick || usarDados().especies[p.dex]?.[0] || `#${p.dex}`;
const especie = (dex) => usarDados().especies[dex]?.[0] || `#${dex}`;

async function chamar(expressao) {
  await calculo.rodar(PAGINA);
  return calculo.rodar(expressao);
}

// Equipe e PC de uma conta, sem repetir.
function pokesDe(i) {
  const me = monitor.conta(i)?.me;
  if (!me) return null;
  const equipe = new Set((me.party || []).map(p => p.uid));
  const todos = new Map([...(me.party || []), ...(me.box || [])].map(p => [p.uid, p]));
  return { nome: me.name, lista: [...todos.values()], equipe };
}

async function box() {
  const contas = [];
  for (let i = 0; i < 4; i++) {
    const c = pokesDe(i);
    if (!c) continue;
    const origem = new Map(c.lista.map(p => [p.uid, p]));
    const pokes = await chamar(`window.__fer.box(${JSON.stringify(c.lista)})`);
    contas.push({ conta: i, nome: c.nome, pokes: pokes.map(p => ({ ...p, nome: nomeDe(origem.get(p.uid)), equipe: c.equipe.has(p.uid) })) });
  }
  return { contas, arte: calculo.arte() };
}

// Golpes de hoje e os ideais (farm e ginásio) de um Pokémon da conta, com ou sem TM e HM.
async function golpes(conta, uid, modo, alvo) {
  if (!Object.hasOwn(PERMITE, modo)) throw new Error('filtro de golpes desconhecido');
  const p = pokesDe(Number(conta))?.lista.find(p => p.uid === uid);
  if (!p) throw new Error('esse Pokémon não está mais nesta conta: clique em Atualizar');
  return chamar(`window.__fer.golpesDe(${JSON.stringify(p)}, ${JSON.stringify(PERMITE[modo])}, ${JSON.stringify({ hunt: String(alvo?.hunt || ''), lider: String(alvo?.lider || '') })})`);
}

// Pokémon de uma conta ou das quatro. O uid ganha o número da conta para não haver dois iguais.
function reunir(conta) {
  const lista = [], contas = [];
  for (const i of conta === 'todas' ? [0, 1, 2, 3] : [Number(conta)]) {
    const c = pokesDe(i);
    if (!c) continue;
    contas.push(i);
    for (const p of c.lista) lista.push({ ...p, uid: `${i}:${p.uid}`, conta: i });
  }
  return { lista, contas };
}

// Quem luta é uma conta: valem o nível do treinador e a Faixa do Sensei dela, mesmo com Pokémon das outras.
function lutador(conta) {
  const me = monitor.conta(Number(conta))?.me;
  if (!me?.trainer?.lv) throw new Error('essa conta ainda não chegou ao jogo');
  const faixas = me.bag?.['sensei-sash'] || 0;
  return { teto: me.trainer.lv, faixa: (me.senseiSash || []).slice(0, faixas).map(uid => `${conta}:${uid}`) };
}

// Chama uma conta de luta da janela do jogo com os Pokémon reunidos.
async function naLuta(funcao, id, conta, todas, ...mais) {
  const { lista, contas } = reunir(todas ? 'todas' : conta);
  const quem = lutador(conta);
  if (!lista.length) throw new Error('essa conta ainda não chegou ao jogo');
  const porUid = new Map(lista.map(p => [p.uid, p]));
  const r = await chamar(`window.__fer.${funcao}(${[id, lista, quem, ...mais].map(v => JSON.stringify(v)).join(', ')})`);
  const meu = (uid) => { const p = porUid.get(uid); return p && { uid, conta: p.conta, dex: p.dex, nome: nomeDe(p), lv: p.lv, shiny: !!p.shiny }; };
  return { r, meu, contas, quem };
}

// O plano com nomes: a ordem de entrada, quem cada um derruba e as reservas.
const comNomes = (plano, meu) => plano && { ...plano, passos: plano.passos.map(s => ({ ...s, ...meu(s.uid) })) };

async function lutar(id, conta, todas, modo = '') {
  if (!Object.hasOwn(PERMITE, modo)) throw new Error('filtro de golpes desconhecido');
  const { r, meu, contas, quem } = await naLuta('lutar', id, conta, todas, PERMITE[modo]);
  const nomear = ({ auto, manual }) => ({ auto: comNomes(auto, meu), manual: comNomes(manual, meu) });
  return {
    contas, teto: quem.teto, fora: r.fora, limite: r.limite, chanceManual: r.chanceManual, planos: { hoje: nomear(r.planos.hoje), certos: nomear(r.planos.certos) },
    inimigos: r.inimigos.map(e => ({ ...e, nome: especie(e.dex), contra: e.contra.map(o => ({ ...meu(o.uid), nota: o.nota })) })),
  };
}

async function nivel(id, conta, todas) {
  const { r, meu, quem } = await naLuta('nivel', id, conta, todas);
  return { lv: r.lv, teto: quem.teto, plano: comNomes(r.plano, meu) };
}

const PERMITE = { '': [], tm: ['TM'], hm: ['HM'], tmhm: ['TM', 'HM'] };   // quais golpes de item valem

async function compras(id, conta, todas) {
  const { r, meu } = await naLuta('compras', id, conta, todas);
  const novos = new Map(r.shinies.itens.map(p => [p.uid, { ...p, nome: especie(p.dex), compra: true }]));
  const ordem = (uids) => uids.map(uid => novos.get(uid) || meu(uid));
  const grupo = (g) => ({ itens: g.itens.map(p => ({ ...p, nome: especie(p.dex), ordem: ordem(p.ordem) })), juntos: g.juntos && { ...g.juntos, ordem: ordem(g.juntos.ordem) } });
  return { iv: r.iv, teto: r.teto, shinies: grupo(r.shinies) };
}

// Status e tipos de um Pokémon, pelas contas do próprio jogo.
async function montar(p) {
  const [r] = await chamar(`window.__fer.box(${JSON.stringify([p])})`);
  return r && { ...r, nome: especie(p.dex) };
}

const resposta = (f) => async (_e, ...args) => {
  try { return { ok: true, dados: await f(...args) }; }
  catch (e) { return { ok: false, erro: e.message }; }
};

function abrir() {
  monitor.ligar();
  if (janela) { janela.show(); janela.focus(); return; }
  janela = new BrowserWindow({
    width: 1180, height: 860, minWidth: 700, minHeight: 500,
    title: 'Ferramentas PokeAFK · IDLEhub',
    icon: path.join(__dirname, 'build', 'icon.png'),
    backgroundColor: '#14141b',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload-ferramentas.js'), contextIsolation: true, nodeIntegration: false },
  });
  janela.setMenuBarVisibility(false);
  janela.loadFile(path.join(__dirname, 'ferramentas.html'));
  janela.on('closed', () => { janela = null; });
}

module.exports = function ferramentas(m) {
  monitor = m;
  ipcMain.on('ferramentas:abrir', abrir);
  ipcMain.handle('fer:box', resposta(box));
  ipcMain.handle('fer:golpes', resposta(golpes));
  ipcMain.handle('fer:especies', resposta(() => Object.entries(usarDados().especies).map(([dex, v]) => [Number(dex), v[0]])));
  ipcMain.handle('fer:montar', resposta(montar));
  ipcMain.handle('fer:ginasios', resposta(() => chamar('window.__fer.ginasios()')));
  ipcMain.handle('fer:lutar', resposta(lutar));
  ipcMain.handle('fer:nivel', resposta(nivel));
  ipcMain.handle('fer:compras', resposta(compras));
  ipcMain.handle('fer:copiar', async (e, r) => {
    if (e.sender !== janela?.webContents || !r) return false;
    const area = { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
    clipboard.writeImage(await e.sender.capturePage(area));
    return true;
  });
  // Sem a janela principal o app fecha: esta não pode segurá-lo aberto.
  app.on('browser-window-created', (_e, win) => {
    win.webContents.once('did-finish-load', () => {
      if (win.webContents.getURL().endsWith('/index.html')) win.on('closed', () => { janela?.close(); calculo.fechar(); });
    });
  });
  return { montar, pesosDeIv: (dex, alvo) => chamar(`window.__fer.pesosDeIv(${Number(dex)}, ${Number(alvo) || 0})`) };
};
