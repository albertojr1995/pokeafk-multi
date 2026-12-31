// Notificações (aviso grande de shiny e banners) e filtros do Mercado (processo principal).
// Só lê o que o Monitor já escuta: nada é pedido nem enviado ao jogo.
const { app, ipcMain } = require('electron');
const fs = require('fs');
const path = require('path');
const { randomUUID } = require('crypto');
const { usarDados, especie, localDe } = require('./calculos');
const { arte } = require('./hunts-calculo');
const R = require('./alertas-regras');

const ACHADO_MS = 60 * 60000;    // um anúncio não visto de novo some depois disso
const MAX_BANNERS = 30;

let monitor = null, montar = null, pesosDeIv = null, principal = null;
let cfg = null, vistos = {}, abertos = [];     // abertos: avisos na tela; os grandes (shiny e chave) ficam guardados até fechar
const fotos = [null, null, null, null], listas = [null, null, null, null];
const achados = new Map();       // id do anúncio -> anúncio
const varreduras = [{}, {}, {}, {}], conferidos = new Map();   // conferidos: espécie -> quando todas as páginas foram vistas
let leitura = null, mercadoAberto = false, sujo = false;

const arquivo = () => path.join(app.getPath('userData'), 'alertas.json');
function ler() {
  if (cfg) return cfg;
  let s = {};
  try { s = JSON.parse(fs.readFileSync(arquivo(), 'utf8')) || {}; } catch {}
  cfg = R.limparConfig(s.cfg, s.cfg?.tipos && Array.isArray(s.cfg.metas) ? { ...R.PADRAO(), ...s.cfg } : undefined);
  cfg.filtros = (Array.isArray(s.cfg?.filtros) ? s.cfg.filtros : []).map(R.limparFiltro).filter(Boolean).slice(0, R.MAX_FILTROS);
  vistos = s.vistos && typeof s.vistos === 'object' ? s.vistos : {};
  abertos = (Array.isArray(s.abertos) ? s.abertos : []).filter(a => R.FIXOS.includes(a?.tipo)).map(a => ({ ...a, stats: a.stats || [] }));
  mercadoAberto = !!s.mercadoAberto;
  return cfg;
}
function gravar() {
  sujo = false;
  const texto = JSON.stringify({ cfg: ler(), vistos, abertos: abertos.filter(a => R.FIXOS.includes(a.tipo) && !a.exemplo), mercadoAberto });
  // Grava ao lado e troca: uma queda de energia no meio não estraga o arquivo.
  try { fs.writeFileSync(arquivo() + '.novo', texto); fs.renameSync(arquivo() + '.novo', arquivo()); } catch {}
}

const mandar = (canal, dados) => { if (principal && !principal.isDestroyed()) principal.webContents.send(canal, dados); };
const enviarAvisos = () => mandar('alertas:avisos', { avisos: abertos, canto: ler().canto, arte: arte(), naturezas: R.NATUREZAS });

function avisar(i, nome, a) {
  const t = ler().tipos[a.tipo];
  if (!t.on && !a.exemplo) return null;
  const agora = Date.now();
  const novo = { ...a, id: randomUUID(), conta: i, nome, em: a.em || agora, ate: t.min ? agora + t.min * 60000 : 0 };
  abertos.push(novo);
  const pequenos = abertos.filter(x => !R.FIXOS.includes(x.tipo));
  if (pequenos.length > MAX_BANNERS) abertos.splice(abertos.indexOf(pequenos[0]), 1);
  return novo;
}

function avisarShiny(i, nome, p, exemplo) {
  const a = avisar(i, nome, { tipo: 'shiny', exemplo, em: p.caught, dex: p.dex, pokemon: p.nick || especie(p.dex), lv: p.lv, ivs: p.ivs, nature: p.nature ?? 0, sexo: p.gender || '', stats: null });
  if (!a) return;
  if (principal && !principal.isFocused()) principal.flashFrame(true);   // pisca na barra de tarefas
  // Os status saem do próprio código do jogo, que demora alguns segundos para abrir: o aviso não espera.
  Promise.resolve(montar(p)).then(r => { a.stats = r?.stats || []; }).catch(() => { a.stats = []; }).then(() => { gravar(); enviarAvisos(); });
}

function avisarChave(i, nome, n, onde, exemplo) {
  if (avisar(i, nome, { tipo: 'chave', n, onde, exemplo }) && principal && !principal.isFocused()) principal.flashFrame(true);
}

function passo() {
  ler();
  const agora = Date.now(), quantos = abertos.length;
  let mudou = false;
  abertos = abertos.filter(a => !a.ate || a.ate > agora);
  if (abertos.length !== quantos) mudou = true;
  const { contas, meta } = monitor.estado();
  for (let i = 0; i < 4; i++) {
    const me = monitor.conta(i)?.me, r = contas[i];
    if (!me || !r?.pronto) { fotos[i] = null; listas[i] = null; continue; }
    const antes = abertos.length;
    const visto = vistos[me.name] ||= { uids: [], em: 0 };
    // Varrer o PC inteiro só quando ele muda; o relógio anda sempre.
    if (listas[i]?.party !== me.party || listas[i]?.box !== me.box) {
      listas[i] = { party: me.party, box: me.box };
      for (const p of R.shiniesNovos(visto, me, agora)) avisarShiny(i, me.name, p);
      for (const m of R.metasFeitas(me, i, cfg.metas)) { avisar(i, me.name, m); sujo = true; }
    } else visto.em = agora;
    const sessao = monitor.conta(i).sessao, chaves = R.fragmentosNovos(visto, sessao);
    if (chaves) { avisarChave(i, me.name, chaves, localDe(sessao.where)); sujo = true; }
    const d = R.foto(me, r, agora);
    for (const a of R.mudancas(fotos[i], d, cfg, meta)) avisar(i, me.name, a);
    fotos[i] = d;
    if (abertos.length !== antes) { mudou = true; sujo = true; }
  }
  if (sujo) gravar();
  if (mudou) enviarAvisos();
}

// ---- Mercado ----
function enviarMercado() {
  const agora = Date.now();
  const minhas = new Set([0, 1, 2, 3].map(i => monitor.conta(i)?.me?.name).filter(Boolean));
  for (const [id, a] of achados) if (agora - a.vistoEm > ACHADO_MS || (a.expira && a.expira <= agora)) achados.delete(id);
  const visiveis = [...achados.values()].filter(a => !minhas.has(a.vendedor));
  const preco = (a, b) => (a.gemas || 1e18) - (b.gemas || 1e18) || a.ouro - b.ouro;
  mandar('mercado:estado', {
    aberto: mercadoAberto, ligado: monitor.estado().ligado, leitura, arte: arte(), naturezas: R.NATUREZAS, max: R.MAX_FILTROS,
    filtros: ler().filtros.map(f => ({ ...f, nome: especie(f.dex), conferidoEm: conferidos.get(f.dex) || 0, achados: visiveis.filter(a => R.serve(f, a)).sort(preco) })),
  });
}

// Só com POKEAFK_DIAGNOSTICO=1: guarda o formato das últimas mensagens do Mercado e o erro da leitura, sem nomes de jogadores.
const amostras = [];
function mensagem(i, m) {
  if (process.env.POKEAFK_DIAGNOSTICO !== '1' || !/^market/.test(m.t)) return lerMensagem(i, m);
  const antes = [...achados.keys()];
  let erro = '';
  try { lerMensagem(i, m); } catch (e) { erro = String(e.stack || e); }
  const { species, ...mons } = m.mons || {};
  const lista = Array.isArray(m.list) ? m.list.map(a => ({ id: a.id, price: a.price, gems: a.gems, at: a.at, campos: Object.keys(a), dex: a.mon?.dex, shiny: a.mon?.shiny })) : typeof m.list;
  amostras.push({ em: new Date().toISOString(), conta: i + 1, t: m.t, campos: Object.keys(m), mons: m.mons && { ...mons, especies: Array.isArray(species) ? species.map(e => e.dex) : typeof species },
    lista, antes, depois: [...achados.values()].map(a => ({ id: a.id, dex: a.dex, gemas: a.gemas, vistoEm: a.vistoEm })), erro });
  try { fs.writeFileSync(path.join(app.getPath('userData'), 'diagnostico-mercado.json'), JSON.stringify(amostras.slice(-30), null, 1)); } catch {}
}

function lerMensagem(i, m) {
  const lista = R.lerMercado(m);
  if (!lista) return;
  const guardar = (l) => { const vistoEm = Date.now(); for (const a of l) if (a.shiny) achados.set(a.id, { ...a, vistoEm }); };
  // Vendido ou retirado: a busca de agora deveria trazer e não trouxe.
  const busca = R.conferirBusca(varreduras[i], m, Date.now());
  if (busca) {
    for (const [id, a] of achados) if (busca.sumiu(a)) achados.delete(id);
    for (const f of ler().filtros) if (busca.completa(f.dex)) conferidos.set(f.dex, Date.now());
  }
  guardar(lista.filter(a => !a.espera));
  leitura = { em: Date.now(), conta: i, anuncios: lista.length, shinies: lista.filter(a => a.shiny).length };
  const espera = lista.filter(a => a.espera);
  if (espera.length) setTimeout(() => { guardar(espera); enviarMercado(); }, Math.max(...espera.map(a => a.espera)) + 50);
  enviarMercado();
}

const daTela = (f) => (e, ...args) => { if (principal && e.sender === principal.webContents) return f(...args); };

module.exports = function alertas(m, montarPokemon, p) {
  pesosDeIv = p;
  monitor = m; montar = montarPokemon;
  monitor.aoMensagem(mensagem);
  monitor.aoDesligar(() => { fotos.fill(null); listas.fill(null); enviarMercado(); });

  ipcMain.on('alertas:fechar', daTela((id) => { abertos = id === 'banners' ? abertos.filter(a => R.FIXOS.includes(a.tipo)) : abertos.filter(a => a.id !== id); gravar(); enviarAvisos(); }));
  ipcMain.on('alertas:ligar', daTela(() => { monitor.ligar(); enviarMercado(); }));
  ipcMain.on('alertas:exemplo', daTela((tipo) => {
    if (tipo === 'shiny') avisarShiny(0, 'Exemplo', { dex: 4, lv: 25, ivs: [31, 28, 19, 30, 22, 31], nature: 15, shiny: true, gender: 'm', caught: Date.now() }, true);
    else if (tipo === 'chave') avisarChave(0, 'Exemplo', 1, 'Rota para Outland North (Outland)', true);
    else avisar(0, 'Exemplo', { tipo: 'afkball', titulo: 'AFK Ball acabando', texto: `Restam ${ler().limiteAfk}`, exemplo: true });
    enviarAvisos();
  }));
  ipcMain.handle('alertas:config', daTela(() => {
    const { filtros, ...c } = ler();
    return { ...c, ligado: monitor.estado().ligado, arte: arte() };
  }));
  ipcMain.handle('alertas:salvar', daTela((novo) => {
    const antes = ler();
    cfg = R.limparConfig(novo, antes);
    listas.fill(null);   // confere as metas novas já no próximo segundo
    gravar(); enviarAvisos();
  }));
  // Pokémon de uma conta para escolher a meta: equipe primeiro, depois os de nível mais alto.
  ipcMain.handle('alertas:pokes', daTela((i) => {
    const me = [0, 1, 2, 3].includes(i) ? monitor.conta(i)?.me : null;
    if (!me) return null;
    const equipe = new Set((me.party || []).map(p => p.uid));
    const todos = new Map([...(me.party || []), ...(me.box || [])].map(p => [p.uid, p]));
    return [...todos.values()].map(p => ({ uid: p.uid, dex: p.dex, lv: p.lv, shiny: !!p.shiny, nome: p.nick || especie(p.dex), especie: especie(p.dex), equipe: equipe.has(p.uid) }))
      .sort((a, b) => b.equipe - a.equipe || b.lv - a.lv);
  }));

  ipcMain.on('mercado:abrir', daTela(() => { ler(); mercadoAberto = !mercadoAberto; if (mercadoAberto) monitor.ligar(); gravar(); enviarMercado(); }));
  ipcMain.on('mercado:salvar', daTela((f) => {
    const limpo = R.limparFiltro(f);
    if (!limpo) return;
    const l = ler().filtros, i = l.findIndex(x => x.id === limpo.id);
    if (i >= 0) l[i] = limpo;
    else if (l.length < R.MAX_FILTROS) l.push({ ...limpo, id: randomUUID() });
    gravar(); enviarMercado();
  }));
  ipcMain.on('mercado:remover', daTela((id) => { cfg.filtros = ler().filtros.filter(f => f.id !== id); gravar(); enviarMercado(); }));
  ipcMain.handle('mercado:especies', daTela(() => Object.entries(usarDados().especies).map(([dex, v]) => [Number(dex), v[0]])));

  // IVs mínimos para um Pokémon valer a compra, pela conta do próprio jogo. Vale até fechar o app.
  const prontos = new Map();
  ipcMain.handle('mercado:recomendar', daTela(async (dex, alvo) => {
    const k = `${dex}:${alvo || ''}`;
    try {
      if (!usarDados().especies[dex]) throw new Error('não achei esse Pokémon');
      if (!prontos.has(k)) {
        const r = await pesosDeIv(dex, alvo), ivs = R.ivsMinimos(r.pesos, r.ataque);
        prontos.set(k, { ivs, pesos: r.pesos, umEm: R.umEmCada(ivs), natureza: r.natureza, ataque: r.ataque, final: r.final, finais: r.finais.map(n => [n, especie(n)]) });
      }
      return prontos.get(k);
    } catch (e) { return { erro: e.message }; }
  }));

  app.whenReady().then(() => {
    ler();
    setInterval(passo, 1000);
    setInterval(gravar, 60000);          // guarda até quando cada conta foi vista
    setInterval(enviarMercado, 60000);   // tira os anúncios velhos
  });
  app.on('before-quit', () => { if (cfg) gravar(); });
  app.on('browser-window-created', (_e, win) => {
    win.webContents.on('did-finish-load', () => {
      if (!win.webContents.getURL().endsWith('/index.html')) return;
      if (principal !== win) win.on('closed', () => { principal = null; });
      principal = win;
      win.on('focus', () => win.flashFrame(false));
      enviarAvisos(); enviarMercado();
    });
  });
};
