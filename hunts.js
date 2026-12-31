// Painel "Melhores hunts" (processo principal): para o Pokémon ativo de cada conta, indica a caçada de mais XP,
// a de mais dinheiro e a melhor nos dois juntos. Só lê o que o Monitor escuta; quem troca de caçada é o usuário.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const calculo = require('./hunts-calculo');
const { usarDados, sessaoDoLider, REGIOES } = require('./calculos');

const REFAZER_MS = 30 * 60 * 1000;   // mesmo sem mudança na conta, recalcula (o jogo pode ter mudado)
const TENTAR_MS = 5 * 60 * 1000;     // depois de um erro
const LARGURA_TABELA = 860;            // a janela destacada abre larga para a tabela completa
const OCIOSA_MS = 60 * 1000;         // a janela de cálculo fecha sozinha para não gastar memória

const guardado = [null, null, null, null];   // { chave, em, lista, erro } de cada conta
const escolhido = [null, null, null, null];   // Pokémon escolhido no painel; null = o principal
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

// O principal (primeiro da equipe) ou o que o usuário escolheu no painel, enquanto estiver na equipe.
const pokemonVisto = (conta, i) => conta.me.party?.find(p => p.uid === escolhido[i]) || conta.me.party?.[0];
const nomeDe = (p) => p.nick || usarDados().especies[p.dex]?.[0] || `#${p.dex}`;

// Muda quando muda algo que altera as caçadas liberadas ou os números.
function chaveDe(me, p) {
  return JSON.stringify([p.uid, p.lv, p.moves, me.trainer?.lv, Object.keys(me.bag || {}).filter(k => k.endsWith('-pass')),
    me.badges, me.badgesBy, me.boosts, me.vipUntil > Date.now(), p.ivs, p.nature, p.form, p.starSign, p.labLevel, p.arceusSeed,
    // Missões abrem a Fronteira, a Outland, Sinnoh e algumas caçadas; a roupa abre as de mergulho.
    me.outfit, me.quests?.flags, Object.values(me.quests?.entries || {}).map(q => (q.doneAt ? 1 : -(q.stage || 0)))]);
}

async function calcular() {
  if (calculando || !ler().aberto) return;
  for (let i = 0; i < 4; i++) {
    const conta = monitor.conta(i);
    if (!conta?.me?.trainer) continue;
    const p = pokemonVisto(conta, i);
    if (!p) continue;
    const chave = chaveDe(conta.me, p);
    const g = guardado[i];
    if (g && g.chave === chave && Date.now() - g.em < (g.erro ? TENTAR_MS : REFAZER_MS)) continue;
    calculando = true;
    clearTimeout(ociosa);
    try {
      guardado[i] = { chave, uid: p.uid, em: Date.now(), ...await calculo.estimar(conta.me, p.uid) };
    } catch (e) {
      guardado[i] = { chave, uid: p.uid, em: Date.now(), erro: e.message };
    }
    calculando = false;
    ociosa = setTimeout(() => calculo.fechar(), OCIOSA_MS);
    enviar();
  }
}

// ---- Caçadas testadas: o ritmo real de cada Pokémon em cada caçada ----
// Fica em hunts.json, por Pokémon. Vale com os mesmos golpes, por 30 dias e até 15 níveis acima de quando foi medido.
const VERSAO_TESTE = 3;   // subir quando a estimativa mudar: a razão guardada é em relação a ela
const TESTE_DIAS = 30, TESTE_NIVEIS = 15;
let gravarTesteEm = 0;
const golpesDe = (p) => [...(p.moves || [])].sort((a, b) => a - b).join();
function anotarTeste(p, lista, sessao) {
  const m = calculo.medir(lista, sessao);
  if (!m) return;
  const testes = ler().testes || (cfg.testes = {}), dele = testes[p.uid] || (testes[p.uid] = {});
  dele[sessao.where] = { ...m, v: VERSAO_TESTE, lv: p.lv, golpes: golpesDe(p), em: Date.now() };
  for (const uid of Object.keys(testes)) for (const id of Object.keys(testes[uid])) if (Date.now() - testes[uid][id].em > TESTE_DIAS * 86400000) delete testes[uid][id];
  if (Date.now() - gravarTesteEm > 60000) { gravarTesteEm = Date.now(); gravar({}); }
}
function testesDe(p) {
  return Object.fromEntries(Object.entries(ler().testes?.[p.uid] || {}).filter(([, t]) => t.v === VERSAO_TESTE && t.golpes === golpesDe(p)
    && p.lv - t.lv <= TESTE_NIVEIS && Date.now() - t.em <= TESTE_DIAS * 86400000));
}

// As melhores de cada região, na ordem do mapa, e o que falta para abrir as trancadas.
function porRegiao(g, lista) {
  const ordem = Object.keys(REGIOES), lugar = (r) => (ordem.includes(r.id) ? ordem.indexOf(r.id) : ordem.length);
  return [...(g.regioes || [])].sort((a, b) => lugar(a) - lugar(b)).map(r => {
    const m = calculo.escolher(lista.filter(h => h.regiao === r.id));
    return { ...r, nome: REGIOES[r.id] || r.id, melhores: m };
  });
}

function conta(i) {
  const c = monitor.conta(i);
  if (!c) return { situacao: 'desligada' };
  const me = c.me;
  const p = me?.trainer && pokemonVisto(c, i);
  if (!p) return { situacao: 'esperando' };
  const g = guardado[i];
  const principalUid = me.party[0].uid;
  const base = {
    nome: me.name, pokemon: nomeDe(p), lv: p.lv, dex: p.dex,
    equipe: me.party.map(x => ({ uid: x.uid, dex: x.dex, shiny: !!x.shiny, nome: nomeDe(x), lv: x.lv, visto: x.uid === p.uid, principal: x.uid === principalUid })),
  };
  if (!g || g.uid !== p.uid) return { ...base, situacao: 'calculando' };
  if (g.erro) return { ...base, situacao: 'erro', erro: g.erro };
  // O ritmo medido é o do principal: não serve para ajustar nem comparar outro Pokémon.
  const lider = p.uid === principalUid;
  const sessao = lider ? sessaoDoLider(c) : null;
  if (lider) anotarTeste(p, g.lista, sessao);
  // A escolha vem depois do ajuste: uma caçada testada que rendeu menos perde o lugar.
  const { lista, medido } = calculo.aplicar(g.lista, testesDe(p));
  const melhores = calculo.escolher(lista);
  const atual = lider && c.sessao && lista.find(h => h.id === c.sessao.where);
  // Abateu bastante e não ganhou XP: está no nível máximo dele.
  const semXp = sessao?.kills >= 50 && !sessao.monExp;
  return {
    ...base,
    situacao: melhores ? 'pronto' : 'nenhuma',
    medido,
    lider,
    bonusXp: g.bonusXp,
    semTravas: g.semTravas,
    semFuria: g.semFuria,
    semLuta: g.semLuta,
    // Os itens da Outland que a conta tem e os que já estão valendo.
    itens: { calmaria: { tem: me.bag?.['arceus-blessing'] || 0, ativo: me.blessUntil > Date.now() }, xtotal: { tem: me.bag?.['x-all'] || 0, ativo: p.xBuffs?.all > Date.now() } },
    regioes: porRegiao(g, lista),
    comparacao: calculo.comparar(g.lista, sessao),
    tabela: calculo.tabela(lista, p.lv),
    semXp,
    atual: atual ? (semXp ? { ...atual, xpHora: 0 } : atual) : null,
    xp: melhores?.xp,
    dinheiro: melhores?.dinheiro,
    ambos: melhores?.ambos,
  };
}

function enviar() {
  const estado = { cfg: ler(), arte: calculo.arte(), contas: [0, 1, 2, 3].map(i => conta(i)) };
  for (const win of [janela, principal]) {
    if (win && !win.isDestroyed()) win.webContents.send('hunts:estado', estado);
  }
}

function abrirJanela() {
  if (janela) { janela.show(); janela.focus(); return; }
  janela = new BrowserWindow({
    height: 720, minWidth: 320, minHeight: 240,
    ...(cfg.pos || {}),
    width: Math.max(cfg.pos?.width || 0, LARGURA_TABELA),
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
  ipcMain.on('hunts:pokemon', (_e, i, uid) => {
    if (![0, 1, 2, 3].includes(i) || typeof uid !== 'string') return;
    const lider = monitor.conta(i)?.me?.party?.[0]?.uid;
    escolhido[i] = uid === lider ? null : uid;   // o principal segue as trocas feitas no jogo
    enviar();
    calcular();
  });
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
