// Otimizador de time e builds do VALOR IDLE (processo principal).
// Só lê e recomenda: nunca clica no jogo, nunca grava no save, nunca manda nada ao servidor do jogo.
// Cada conta fica isolada: o save vem só da página dela (sessão persist:valorN) e é guardado à parte.
const { app, ipcMain, session, webContents } = require('electron');
const fs = require('fs');
const path = require('path');
const saveDoJogo = require('./valor-save');
const motor = require('./valor-motor');
const otimizacao = require('./valor-otimizacao');
const { timeIdeal } = require('./valor-ideal');

const N = 4;
const contas = Array.from({ length: N }, () => ({ save: null, resumo: null, lidoEm: 0, erro: null, urls: [], motor: null }));

// Arquivos do jogo que a página da conta baixou (plano B da descoberta, se o manifesto falhar). Só leitura.
const URLS_NA_PAGINA = `performance.getEntriesByType('resource').map(e => e.name).filter(u => /\\/a\\/[^/]+\\.js$/.test(u))`;

const pasta = () => path.join(app.getPath('userData'), 'valor-otimizador');

// A página precisa ser a da conta i: mesma sessão isolada que o app abre para ela.
function paginaDaConta(i, id) {
  const wc = Number.isInteger(id) ? webContents.fromId(id) : null;
  if (!wc || wc.isDestroyed() || wc.getType() !== 'webview') return null;
  return wc.session === session.fromPartition(`persist:valor${i + 1}`) ? wc : null;
}

async function lerSave(i, id) {
  const c = contas[i];
  try {
    const wc = paginaDaConta(i, id);
    if (!wc) throw new Error('conta desligada ou ainda carregando');
    const lido = await wc.executeJavaScript(saveDoJogo.LER_NA_PAGINA);
    try { c.urls = await wc.executeJavaScript(URLS_NA_PAGINA); } catch {}
    const save = saveDoJogo.interpretar(lido);
    Object.assign(c, { save, resumo: saveDoJogo.resumir(save, lido), lidoEm: Date.now(), erro: null });
    // Cópia local da última leitura (para comparar depois e para o motor); nunca volta para o jogo.
    try {
      fs.mkdirSync(pasta(), { recursive: true });
      fs.writeFileSync(path.join(pasta(), `conta${i + 1}-save.json`), JSON.stringify(save));
    } catch {}
  } catch (e) {
    Object.assign(c, { erro: e.message, lidoEm: Date.now() });
  }
  return estado(i);
}

// Etapa 2: o motor do jogo, isolado por conta, lê a cópia do save e calcula o time atual.
async function testarMotor(i) {
  const c = contas[i];
  if (!c.save) { c.motor = null; return; }
  if (c.otim?.rodando) return;   // não troca o save do motor no meio de uma otimização
  try {
    const { res, info } = await motor.chamar(i, 'carregarSave', [c.save], c.urls);
    // Etapa 3: o time atual na fase atual, pela simulação de campanha do próprio jogo (3 sementes).
    let sim = null;
    try { sim = (await motor.chamar(i, 'simularFase', [{ sementes: [1, 2, 3] }], c.urls)).res; }
    catch (e) { sim = { erro: e.message }; }
    // Heróis da conta, para escolher os heróis em foco.
    try {
      const d = (await motor.chamar(i, 'dadosBusca', ['atual'], c.urls)).res;
      c.herois = d.herois.sort((a, b) => b.poder - a.poder).map(h => ({ id: h.id, a: h.a, r: h.r, nome: h.nome, raridade: h.raridade, lv: h.lv, funcao: h.funcaoNome }));
      const inf = (await motor.chamar(i, 'idealInfo', [], c.urls)).res;
      c.idealInfo = { raridades: inf.raridades, qualidades: inf.qualidades };
    } catch { c.herois = null; }
    c.motor = { ok: true, res, sim, arquivos: info.arquivos.length, vazios: info.vazios, avisos: info.avisos, errosCarga: info.loadErr.length,
      daLuta: Object.entries(info.daLuta || {}).map(([n, d]) => ('valor' in d ? `${n} = ${d.valor}` : n)) };
  } catch (e) {
    c.motor = { ok: false, erro: e.message };
  }
}

const otimPublico = (o) => o && { rodando: o.rodando, progresso: o.progresso, resultado: o.resultado, erro: o.erro, inicio: o.inicio, fim: o.fim || 0, opc: o.opc };
const estado = (i) => ({ conta: i, resumo: contas[i].resumo, lidoEm: contas[i].lidoEm, erro: contas[i].erro, motor: contas[i].motor, tela: contas[i].tela || null,
  herois: contas[i].herois || null, idealInfo: contas[i].idealInfo || null, otim: otimPublico(contas[i].otim), analise: contas[i].analise || null });

// Etapa 5: análise rápida (sem luta). A anterior fica guardada por conta, para comparar depois de aplicar as trocas.
const arqAnalise = (i) => path.join(pasta(), `conta${i + 1}-analise.json`);
function analiseAnterior(i) { try { return JSON.parse(fs.readFileSync(arqAnalise(i), 'utf8')); } catch { return null; } }
async function analisar(i, modo) {
  const c = contas[i];
  if (!c.save) throw new Error('leia o save desta conta primeiro');
  if (c.otim?.rodando) throw new Error('espere a otimização desta conta terminar');
  const r = await analisarSave(i, modo, c.save, c.urls);
  return guardarAnalise(i, r);
}
async function analisarSave(i, modo, save, urls) {
  const M = async (fn, ...a) => (await motor.chamar(i, fn, a, urls)).res;
  await M('carregarSave', save);
  const r = await M('analisarBuild', modo);
  // Cada sugestão do jogo é conferida numa luta curta do motor (conjuntos e efeitos especiais entram aqui).
  // Mapa: EXP por hora na fase atual (sem perder vitórias). Chefes: vitórias e avanço no chefe da fase máxima.
  const d = await M('dadosBusca', 'atual');
  const fase = r.modo === 'boss' ? Math.floor(d.faseMax / 10) * 10 + 9 : d.faseAtual;
  let cfg = { party: d.atual.party, eq: JSON.parse(JSON.stringify(d.atual.eq)), ab: JSON.parse(JSON.stringify(d.atual.ab)), nivel: 'atual' };
  const com = (c0, hid, eqMud, ab) => ({ ...c0, eq: { ...c0.eq, [hid]: { ...(c0.eq[hid] || {}), ...eqMud } }, ab: ab ? { ...c0.ab, [hid]: ab } : c0.ab });
  const um = (v) => v.toLocaleString('pt-BR', { maximumFractionDigits: 1 });
  const medida = (a, b) => r.modo === 'boss'
    ? `vitórias ${a.vitorias}/${a.lutas} → ${b.vitorias}/${b.lutas}, inimigos ${um(a.abates)} → ${um(b.abates)}`
    : `EXP/h ${b.xp >= a.xp ? '+' : ''}${um((b.xp / Math.max(1, a.xp) - 1) * 100)}%${b.vitorias !== a.vitorias ? `, vitórias ${a.vitorias}/${a.lutas} → ${b.vitorias}/${b.lutas}` : ''}`;
  // A sorte da luta varia uns 5% com poucas simulações. Cada sugestão é comparada sozinha com o time de hoje,
  // nas mesmas 30 lutas (peneira de 6 lutas antes, só para descartar o que piora muito). Fica a que rende
  // pelo menos 3% a mais (mapa: EXP/h sem perder vitórias; chefes: mais vitórias, ou as mesmas com 3% mais
  // inimigos ou luta 3% mais curta). No fim, tudo o que passou é medido junto.
  const sem = [1, 2, 3, 4, 5, 6];
  const SEM_CONF = Array.from({ length: 30 }, (_, k) => 101 + k);
  const FOLGA = 0.03;
  // Uma vitória a mais ou a menos em 30 lutas é sorte; contam só 2 ou mais.
  const melhorQue = (a, b, folga) => {
    const dv = b.vitorias - a.vitorias;
    if (r.modo === 'boss') return dv >= 2 || (Math.abs(dv) <= 1 && (a.vitorias > 0 ? b.duracao < a.duracao * (1 - folga) : b.abates > a.abates * (1 + folga)));
    return (dv >= 2 && b.xp >= a.xp * 0.99) || (dv >= -1 && b.xp > a.xp * (1 + folga));
  };
  const ganho = (a, b) => r.modo === 'boss' ? (b.vitorias - a.vitorias) * 100 + (b.abates / Math.max(1, a.abates) - 1) : b.xp / Math.max(1, a.xp) - 1;
  const cfg0 = cfg;
  const base6 = await M('avaliar', cfg0, { fase, sementes: sem });
  const baseConf = await M('avaliar', cfg0, { fase, sementes: SEM_CONF });
  const testa = async (t) => {
    const x = await M('avaliar', t, { fase, sementes: sem });
    const claramentePior = r.modo === 'boss'
      ? (x.vitorias < base6.vitorias - 1 || (x.vitorias === 0 && base6.vitorias === 0 && x.abates < base6.abates * 0.93))
      : (x.vitorias < base6.vitorias - 1 || x.xp < base6.xp * 0.95);
    if (claramentePior) return { ok: false, texto: medida(base6, x), g: -1 };
    const xc = await M('avaliar', t, { fase, sementes: SEM_CONF });
    return { ok: melhorQue(baseConf, xc, FOLGA), texto: medida(baseConf, xc) + ' em 30 lutas', g: ganho(baseConf, xc) };
  };
  const aprovadas = []; // { h, eq:{sl:id}, ab, g }
  for (const h of r.herois) {
    if (!h.build) continue;
    if (!h.build.habilidadesOk) {
      const v = await testa(com(cfg0, h.id, {}, h.build.ab));
      h.build.habVerif = { ok: v.ok, texto: v.texto };
      if (v.ok) aprovadas.push({ h: h.id, eq: {}, ab: h.build.ab, g: v.g, marca: () => {} });
    }
    const doJogo = h.trocas.filter(t => !t.completa);
    let kitOk = false;
    if (doJogo.length > 1) {
      const vk = await testa(com(cfg0, h.id, Object.fromEntries(doJogo.map(t => [t.sl, t.id]))));
      h.kitVerif = { ok: vk.ok, texto: vk.texto };
      if (vk.ok) { kitOk = true; aprovadas.push({ h: h.id, eq: Object.fromEntries(doJogo.map(t => [t.sl, t.id])), g: vk.g, trocas: doJogo }); }
    }
    for (const t of h.trocas) {
      const v = await testa(com(cfg0, h.id, { [t.sl]: t.id }));
      t.verif = { ok: v.ok, texto: v.texto };
      if (v.ok && !(kitOk && !t.completa)) aprovadas.push({ h: h.id, eq: { [t.sl]: t.id }, g: v.g, trocas: [t] });
    }
    if (kitOk) doJogo.forEach(t => { t.verif = { ok: true, texto: (t.verif?.ok ? t.verif.texto + '; ' : '') + 'no kit completo' }; });
  }
  // Junta as aprovadas da que mais rende para a que menos. Cada uma só entra se, somada às que já
  // entraram, ainda render pelo menos 1% a mais nas mesmas 30 lutas (trocas que sozinhas ajudam podem se anular).
  aprovadas.sort((a, b) => b.g - a.g);
  const usados = new Set(), espacos = new Set();
  let atualX = baseConf;
  for (const a of aprovadas) {
    const ids = Object.values(a.eq).filter(Boolean), sls = Object.keys(a.eq).map(sl => a.h + ':' + sl);
    const recusa = (txt) => { (a.trocas || []).forEach(t => { t.verif = { ok: false, texto: txt }; }); if (a.ab) { const h = r.herois.find(x => x.id === a.h); if (h?.build?.habVerif) h.build.habVerif = { ok: false, texto: txt }; } };
    if (ids.some(id => usados.has(id)) || sls.some(x => espacos.has(x)) || (a.ab && espacos.has(a.h + ':ab'))) { recusa('conflita com uma troca que rende mais (mesmo item ou espaço)'); continue; }
    const t = com(cfg, a.h, a.eq, a.ab);
    {
      const xt = await M('avaliar', t, { fase, sementes: SEM_CONF });
      if (!melhorQue(atualX, xt, 0.01)) { recusa(`sozinha rende, mas somada às trocas acima não acrescenta (${medida(atualX, xt)})`); continue; }
      atualX = xt;
    }
    ids.forEach(id => usados.add(id)); sls.forEach(x => espacos.add(x)); if (a.ab) espacos.add(a.h + ':ab');
    cfg = t;
  }
  // Pets: as distribuições do motor (pelo poder e com cada linha de equipe), sobre as trocas aprovadas acima,
  // nas mesmas 30 lutas. Fica a que render pelo menos 3% a mais que a melhor até agora.
  r.pets = [];
  {
    let melhorPet = null;
    for (const op of (await M('opcoesPets', cfg)).slice(1)) {
      const xt = await M('avaliar', { ...cfg, pt: op.pt }, { fase, sementes: SEM_CONF });
      if (melhorQue(melhorPet ? melhorPet.x : atualX, xt, FOLGA)) melhorPet = { pt: op.pt, x: xt };
    }
    if (melhorPet) {
      const pet = new Map(d.pets.map(p => [p.id, p])), heroiDe = new Map(d.herois.map(h => [h.id, h]));
      const P = (id) => { const p = pet.get(id); return p && { nome: p.nome, raridade: p.raridade, cor: p.cor, linhas: p.linhas }; };
      for (const [hid, id] of Object.entries(melhorPet.pt)) {
        const antes = d.atual.pt[hid] || null;
        if ((id || null) === antes) continue;
        const dono = id ? pet.get(id)?.heroi : 0;
        r.pets.push({ heroi: heroiDe.get(+hid)?.nome || hid, novo: id ? P(id) : null, antigo: antes ? P(antes) : null,
          deOnde: !id ? '' : dono && dono !== +hid ? `está com ${heroiDe.get(dono)?.nome || 'outro herói'}` : 'livre' });
      }
      r.petsVerif = medida(atualX, melhorPet.x) + ' em 30 lutas';
      cfg = { ...cfg, pt: melhorPet.pt };
    }
  }
  const rot = (await M('rotulos', [fase]))[0]?.rotulo || String(fase);
  const fim0 = baseConf;
  const fim1 = await M('avaliar', cfg, { fase, sementes: SEM_CONF });
  r.verificacao = { fase: rot, antes: fim0, depois: fim1, medida: medida(fim0, fim1) + ' em 30 lutas' };
  return r;
}
function guardarAnalise(i, r) {
  const c = contas[i];
  const ant = analiseAnterior(i);
  r.anterior = ant ? { em: ant.em, poderTime: ant.poderTime, herois: Object.fromEntries(ant.herois.map(h => [h.id, h.poder])) } : null;
  try { fs.mkdirSync(pasta(), { recursive: true }); fs.writeFileSync(arqAnalise(i), JSON.stringify({ em: r.em, poderTime: r.poderTime, herois: r.herois.map(h => ({ id: h.id, nome: h.nome, poder: h.poder })) })); } catch {}
  c.analise = r;
  return r;
}

// Só o que a busca entende; o resto é descartado.
function opcoes(o = {}) {
  if (o.tipo === 'ideal') {
    return {
      tipo: 'ideal',
      modo: o.modo === 'passar' ? 'passar' : 'forte',
      fixos: Array.isArray(o.fixos) ? o.fixos.filter(Number.isInteger).slice(0, 4) : [],
      rarMax: Number.isInteger(o.rarMax) ? o.rarMax : 5,
      pot: Number.isInteger(o.pot) ? o.pot : 75,
      itens: o.itens === 'meus' ? 'meus' : 'ideais',
      pets: o.pets === 'ideais' ? 'ideais' : 'meus',
      soTime: !!o.soTime,
    };
  }
  return {
    obj: o.obj === 'prog' ? 'prog' : 'farm',
    prio: Array.isArray(o.prio) ? o.prio.filter(p => otimizacao.PRIORIDADES.includes(p)).slice(0, 3) : undefined,
    nivel: o.nivel === 'atual' ? 'atual' : 'potencial',
    foco: Array.isArray(o.foco) ? o.foco.filter(Number.isInteger).slice(0, 5) : [],
    tirar: !!o.tirar,
    soItens: !!o.soItens,
  };
}

module.exports = function valorOtimizador() {
  // ids: webContentsId da página de cada conta (null se desligada). Lê uma conta de cada vez.
  let janelaDoApp = null;
  ipcMain.handle('votim:lerSaves', async (e, ids, telas) => {
    // O que a tela de cada conta mostra agora (o app já lê para o Modo simples), para comparar com a simulação.
    (Array.isArray(telas) ? telas : []).forEach((t, i) => { if (contas[i]) contas[i].tela = t && typeof t === 'object' ? { fase: String(t.fase || ''), expMin: String(t.expMin || '') } : null; });
    // Sem a janela do app, as janelas escondidas do motor não podem segurar o app aberto.
    if (janelaDoApp !== e.sender) { janelaDoApp = e.sender; e.sender.once('destroyed', motor.fecharTodos); }
    const lista = Array.isArray(ids) ? ids : [];
    for (let i = 0; i < N; i++) await lerSave(i, lista[i]);
    for (let i = 0; i < N; i++) await testarMotor(i);   // uma conta de cada vez
    return contas.map((_c, i) => estado(i));
  });
  ipcMain.handle('votim:estado', () => contas.map((_c, i) => estado(i)));
  // Etapa 4: otimiza a conta i em segundo plano; o progresso chega por 'votim:otim'. Contas diferentes rodam em paralelo,
  // cada uma no próprio motor. A busca usa uma cópia do save, tirada no começo.
  ipcMain.handle('votim:otimizar', (e, i, o) => {
    const c = contas[i];
    if (!c) return { ok: false, erro: 'conta inválida' };
    if (!c.save) return { ok: false, erro: 'leia o save desta conta primeiro' };
    if (c.otim?.rodando) return { ok: false, erro: 'esta conta já está otimizando' };
    const opc = opcoes(o);
    const ot = c.otim = { rodando: true, cancelar: false, progresso: null, resultado: null, erro: null, inicio: Date.now(), opc };
    const enviar = () => { if (!e.sender.isDestroyed()) e.sender.send('votim:otim', i, otimPublico(ot)); };
    const rodar = opc.tipo === 'ideal' ? timeIdeal : otimizacao.otimizar;
    rodar(i, JSON.parse(JSON.stringify(c.save)), opc, { progresso: (p) => { ot.progresso = p; enviar(); }, cancelado: () => ot.cancelar })
      .then((r) => { ot.resultado = r; })
      .catch((err) => { ot.erro = err instanceof otimizacao.Cancelado ? 'cancelado' : err.message; })
      .finally(() => { ot.rodando = false; ot.fim = Date.now(); enviar(); });
    enviar();
    return { ok: true };
  });
  ipcMain.handle('votim:analisar', async (_e, i, modo) => {
    try { return { ok: true, res: await analisar(i, modo) }; } catch (e) { return { ok: false, erro: e.message }; }
  });
  ipcMain.handle('votim:cancelar', (_e, i) => { const o = contas[i]?.otim; if (o?.rodando) o.cancelar = true; return true; });
  // Para as etapas seguintes: o save da conta i, sem misturar com as outras.
  return { saveDaConta: (i) => contas[i]?.save || null };
};
module.exports.analisarSave = analisarSave;
