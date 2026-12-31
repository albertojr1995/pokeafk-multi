// Painel "Captura": bolas jogadas em shinies, taxa própria, sorte acumulada e chance da próxima bola, por conta.
// Só lê o que o Monitor escuta; a conta é a do próprio jogo (Gerenciar captura), na janela sem login do Hunts.
// O histórico de bolas chega quando a conta entra no jogo e quando o usuário abre "Gerenciar captura": nunca pedir por ele.
const { app, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const calculo = require('./hunts-calculo');
const { usarDados } = require('./calculos');

const TENTAR_MS = 60 * 1000;         // depois de um erro
const REFAZER_MS = 10 * 60 * 1000;   // bônus que acabam com o tempo mudam a chance
const ORDENS = ['bolas', 'sorte', 'chance', 'taxa', 'nome'], QUANTOS = [5, 10, 20, 0];

let monitor = null, principal = null, cfg = null, calculando = false;
const lido = [null, null, null, null];       // { em, gasto } quando o histórico de bolas chegou
const guardado = [null, null, null, null];   // { chave, em, r, erro }
let buffs = [];                              // bônus mundiais que o jogo anunciou

const arquivo = () => path.join(app.getPath('userData'), 'captura.json');
function ler() {
  if (cfg) return cfg;
  cfg = { aberto: false, conta: 0, ordem: 'bolas', quantos: 10 };
  try { Object.assign(cfg, JSON.parse(fs.readFileSync(arquivo(), 'utf8'))); } catch {}
  return cfg;
}
function gravar(mudanca) {
  Object.assign(ler(), mudanca);
  try { fs.writeFileSync(arquivo(), JSON.stringify(cfg)); } catch {}
}

// O gasto guardado na sorte de cada shiny: { dex: gasto }. As chaves do jogo são "<dex>s".
function gastos(me) {
  const g = {};
  for (const lista of [me.catchSpent2, me.catchSpent]) {
    for (const [k, v] of Object.entries(lista || {})) if (/^\d+s$/.test(k) && v > 0) g[parseInt(k, 10)] = v;
  }
  return g;
}

function mensagem(i, m) {
  const mundo = m.t === 'worldBuffs' ? m.list : m.t === 'welcome' ? m.world : null;
  if (Array.isArray(mundo)) buffs = mundo;
  const me = monitor.conta(i)?.me;
  if (!me) return;
  if (m.t === 'dexLog') { me.dexLog = m.log; if (m.balls) me.dexBalls = m.balls; }
  else if (!m.me?.dexBalls) return;
  lido[i] = { em: Date.now(), gasto: gastos(me) };
  enviar();
}

// Todo shiny que já recebeu bola: os do histórico e os que têm sorte guardada.
function shinies(me) {
  const g = gastos(me), dexes = new Set(Object.keys(g));
  for (const [dex, b] of Object.entries(me.dexBalls || {})) if (Object.values(b?.s || {}).some(v => v?.[0] > 0)) dexes.add(dex);
  return [...dexes].map(Number).filter(dex => usarDados().especies[dex]);
}

const PAGINA = `
  window.__captura = (me, dexes, agora, buffs, caca) => {
    const c = window.__pkc;
    if (!c) return null;
    c.mundo?.(buffs);
    const nivel = c.calculadora(me), bonus = c.tag(c.bonus(me.vipUntil, me.boosts, agora, void 0, void 0, void 0, me).capture, me.discordTag);
    const vip = !!c.sorteVale(me.vipUntil, agora), por = {};
    // Onde sai cada shiny e quantos por hora: chance de um selvagem ser shiny × parte da espécie na caçada × abates/h.
    // É a conta de tempo da calculadora do jogo (uma bola por shiny que aparece). Vale a caçada de agora, se a espécie
    // sai nela; senão, a que mais dá essa espécie entre as do nível do treinador.
    const base = c.chanceShiny?.(), b = c.bonus(me.vipUntil, me.boosts, agora, void 0, void 0, void 0, me).shiny || 1;
    const vezes = c.turbo ? c.turbo(b, me.discordBoosts, agora, me) : b, onde = {};
    if (base && window.__mapa) for (const dex of dexes) {
      const todas = window.__mapa.hunts.filter(h => !h.fish).map(h => {
        const mesa = (h.slots || []).filter(s => s.on === h.table), total = mesa.reduce((a, s) => a + s.w, 0), chance = h.shinyOdds ?? base;
        const parte = total ? mesa.filter(s => s.dex === dex).reduce((a, s) => a + s.w, 0) / total : 0;
        return { h, v: chance < 1 ? Math.min(1, chance * vezes) * parte : 0 };   // chance 1: caçada especial, só de shiny
      }).filter(o => o.v > 0);
      const doNivel = todas.filter(o => o.h.recLv <= me.trainer.lv + 8);
      const o = todas.find(o => o.h.id === caca.onde) || (doNivel.length ? doNivel : todas).sort((a, b) => b.v - a.v)[0];
      if (o) onde[dex] = { nome: o.h.name, atual: o.h.id === caca.onde, shiniesHora: o.v * caca.abatesHora };
    }
    if (nivel) for (const dex of dexes) {
      const e = c.especie(dex);
      if (!e) continue;
      const { spent, rule } = c.gasto(me, c.chave(dex, true));
      por[dex] = {};
      // A captura de um shiny não muda com o nível; o jogo pede um mesmo assim.
      for (const ball of c.bolas) {
        const r = c.estimar({ dex, ball, types: e.types, level: 5, spent, boost: bonus, shiny: true, luck: vip, rule });
        if (r) por[dex][ball] = { chance: r.chanceNext, sorte: r.progress, media: r.meanRemaining, ...(nivel >= 2 && vip ? { garantia: r.guaranteedRemaining } : {}) };
      }
    }
    return { nivel, bonus, vip, por, onde };
  };`;

// Só o que a conta de captura usa: o save inteiro é grande.
function resumo(me) {
  const { party, box, dexLog, dexBalls, quests, caught, seen, ...resto } = me;
  return resto;
}
// O ritmo de abates da conta, para estimar o tempo. Sem caçada agora, o último medido; sem nenhum, um ritmo suposto.
const RITMO_SUPOSTO = 2000, ritmos = [null, null, null, null];
function cacaDe(i) {
  const r = monitor.estado().contas[i], s = monitor.conta(i)?.sessao;
  if (r?.abatesHora > 100 && s?.where) ritmos[i] = { nome: r.nome, onde: s.where, abatesHora: Math.round(r.abatesHora / 100) * 100 };
  const u = ritmos[i]?.nome === r?.nome ? ritmos[i] : null;
  return u ? { onde: u.onde, abatesHora: u.abatesHora, medido: true } : { onde: null, abatesHora: RITMO_SUPOSTO, medido: false };
}
function chaveDe(me, caca) {
  const agora = Date.now(), boosts = Object.entries(me.boosts || {}).filter(([, v]) => v > agora).map(([k]) => k);
  return JSON.stringify([shinies(me), gastos(me), me.vipUntil > agora, boosts, me.discordTag, me.liveCapture > agora, buffs, caca,
    Object.keys(me.bag || {}).filter(k => k.startsWith('capture-calculator') && me.bag[k] > 0)]);
}

async function calcular() {
  if (calculando || !ler().aberto) return;
  const i = cfg.conta, me = monitor.conta(i)?.me;
  if (!me?.trainer) return;
  const caca = cacaDe(i), chave = chaveDe(me, caca), g = guardado[i];
  if (g && g.nome === me.name && (g.erro ? Date.now() - g.em < TENTAR_MS : g.chave === chave && Date.now() - g.em < REFAZER_MS)) return;
  calculando = true;
  try {
    const conta = () => calculo.rodar(`${PAGINA}; window.__captura(${JSON.stringify(resumo(me))}, ${JSON.stringify(shinies(me))}, ${Date.now()}, ${JSON.stringify(buffs)}, ${JSON.stringify(caca)})`);
    // O Hunts pode fechar a janela de cálculo no meio: tenta mais uma vez.
    const r = await conta().catch(conta);
    if (!r) throw new Error('o cálculo de captura do jogo mudou de formato');
    guardado[i] = { nome: me.name, chave, em: Date.now(), r: { ...r, caca } };
  } catch (e) {
    guardado[i] = { nome: me.name, chave, em: Date.now(), r: g?.nome === me.name ? g.r : null, erro: e.message };
  }
  calculando = false;
  enviar();
}

function conta(i) {
  const c = monitor.conta(i);
  if (!c) return { situacao: 'desligada' };
  const me = c.me;
  if (!me?.trainer) return { situacao: 'esperando' };
  const g = guardado[i]?.nome === me.name ? guardado[i] : null, agora = gastos(me), antes = lido[i]?.gasto || {};
  const lista = shinies(me).map(dex => {
    const bolas = Object.entries(me.dexBalls?.[dex]?.s || {}).filter(([, v]) => v?.[0] > 0).map(([bola, v]) => ({ bola, jogadas: v[0], capturas: Math.min(v[0], v[1] || 0) })).sort((a, b) => b.jogadas - a.jogadas);
    const log = me.dexLog?.[dex];
    return {
      dex, nome: usarDados().especies[dex][0], bolas,
      jogadas: bolas.reduce((a, b) => a + b.jogadas, 0), capturas: bolas.reduce((a, b) => a + b.capturas, 0),
      vistos: log ? Math.max(0, (log[3] || 0) - (log[9] || 0)) : null,
      // A sorte mudou depois da última leitura do histórico: há bola que ainda não está na contagem.
      atrasado: (agora[dex] || 0) !== (antes[dex] || 0),
      chances: g?.r?.por?.[dex] || null,
      onde: g?.r?.onde?.[dex] || null,
    };
  });
  return { situacao: 'pronto', nome: me.name, lista, lidoEm: me.dexBalls ? lido[i]?.em || null : null, nivel: g?.r?.nivel ?? null, vip: g?.r?.vip, bonus: g?.r?.bonus, caca: g?.r?.caca || null, erro: g?.erro || null };
}

function enviar() {
  if (!principal || principal.isDestroyed()) return;
  const contas = ler().aberto ? [0, 1, 2, 3].map(i => (i === cfg.conta ? conta(i) : { situacao: monitor.conta(i) ? 'outra' : 'desligada', nome: monitor.conta(i)?.me?.name })) : [];
  principal.webContents.send('captura:estado', { cfg: ler(), arte: calculo.arte(), contas });
}

module.exports = function captura(m) {
  monitor = m;
  monitor.aoMensagem(mensagem);
  monitor.aoDesligar(() => { gravar({ aberto: false }); guardado.fill(null); lido.fill(null); enviar(); });
  const daTela = (f) => (e, ...args) => { if (principal && e.sender === principal.webContents) f(...args); };
  ipcMain.on('captura:abrir', daTela(() => { gravar({ aberto: !ler().aberto }); if (cfg.aberto) monitor.ligar(); enviar(); calcular(); }));
  ipcMain.on('captura:opcao', daTela((nome, valor) => {
    const vale = { conta: [0, 1, 2, 3], ordem: ORDENS, quantos: QUANTOS };
    if (!Object.hasOwn(vale, nome) || !vale[nome].includes(valor)) return;
    gravar({ [nome]: valor }); enviar(); calcular();
  }));
  app.whenReady().then(() => setInterval(() => { if (ler().aberto) { enviar(); calcular(); } }, 5000));
  app.on('browser-window-created', (_e, win) => {
    win.webContents.once('did-finish-load', () => {
      if (!win.webContents.getURL().endsWith('/index.html')) return;
      principal = win;
      win.on('closed', () => { principal = null; });
      enviar();
    });
  });
};
