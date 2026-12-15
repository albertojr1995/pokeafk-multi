// Contas do Monitor, sem Electron (dá para testar no Node). Recebe as mensagens do jogo e monta o retrato de uma conta.
let dados = require('./dados-jogo.json');

// Troca as tabelas por uma versão mais nova, tirada do jogo (ver coletar-dados.js).
function usarDados(novos) {
  if (novos?.especies && novos.precos && novos.xp && novos.cacadas && novos.incubadorasMs) dados = novos;
  return dados;
}

const CRIADOR_MS = 24 * 3600 * 1000;   // tempo do casal no Criador
const CACANDO_MS = 90 * 1000;          // sem abater nada por mais que isso: parada
const QUEDA_MS = 15 * 1000;            // o jogo troca de canal fechando a conexão: só é queda se não voltar

const novaConta = () => ({ me: null, sessao: null, sessaoEm: 0, abateEm: 0, caiuEm: 0, votoLigado: false });

// Junta a mudança da equipe ou da caixa como o jogo faz: { set, del, hp, order }.
function juntarEquipe(lista, m) {
  const fora = new Set(m.del || []);
  const nova = (lista || []).filter(p => !fora.has(p.uid));
  for (const p of m.set || []) {
    const i = nova.findIndex(x => x.uid === p.uid);
    if (i >= 0) nova[i] = p; else nova.push(p);
  }
  for (const [uid, hp] of m.hp || []) { const p = nova.find(x => x.uid === uid); if (p) p.hp = hp; }
  if (!m.order) return nova;
  const porUid = new Map(nova.map(p => [p.uid, p]));
  return m.order.map(uid => porUid.get(uid)).filter(Boolean);
}

function receber(c, m, agora = Date.now()) {
  c.caiuEm = 0;
  if (m.t === 'welcome' && m.me) {
    c.me = m.me; c.sessao = null; c.abateEm = 0; c.votoLigado = !!m.voteOn;
    c.liderUid = m.me.party?.[0]?.uid; c.troca = null;
    c.treinoBase = m.me.trainer ? { exp: m.me.trainer.exp, em: agora } : null;
  } else if (m.t === 'me' && c.me) {
    const antes = c.me.stats?.kills;
    const me = { ...c.me, ...(m.me || {}) };
    if (m.party) me.party = juntarEquipe(c.me.party, m.party);
    if (m.box) me.box = juntarEquipe(c.me.box, m.box);
    c.me = me;
    // Trocou o Pokémon principal: guarda até onde a sessão tinha ido com o anterior.
    const uid = me.party?.[0]?.uid;
    if (uid !== c.liderUid) { c.liderUid = uid; c.troca = c.sessao; }
    if (antes !== undefined && me.stats?.kills > antes) c.abateEm = agora;
    if (!c.treinoBase && me.trainer) c.treinoBase = { exp: me.trainer.exp, em: agora };
  } else if (m.t === 'analyzer' && m.s) {
    if (c.sessao && m.s.start === c.sessao.start && m.s.kills > c.sessao.kills) c.abateEm = agora;
    // Caçada nova: a conta do XP do treinador recomeça daqui.
    if (c.me?.trainer && m.s.start !== c.sessao?.start) c.treinoBase = { exp: c.me.trainer.exp, em: agora };
    c.sessao = m.s; c.sessaoEm = agora;
  }
}

// A parte da sessão de caça feita com o Pokémon principal de agora (para comparar com estimativas).
function sessaoDoLider(c) {
  const s = c.sessao, t = c.troca;
  if (!s || !t || t.start !== s.start) return s;
  return { ...s, ms: s.ms - t.ms, kills: s.kills - t.kills, monExp: (s.monExp || 0) - (t.monExp || 0) };
}

const especie = (dex) => dados.especies[dex]?.[0] || `#${dex}`;

// Nível e quanto falta para o próximo (0 a 1).
function progresso(p) {
  const curva = dados.xp[dados.especies[p.dex]?.[1]] || dados.xp.medium_fast;
  const de = curva[p.lv], ate = curva[p.lv + 1];
  return ate > de ? Math.min(1, Math.max(0, (p.exp - de) / (ate - de))) : 1;
}

// Nível do treinador e quanto falta para o próximo (0 a 1). A curva é a medium_fast (conferida com a conta real).
function progressoTreinador(t) {
  const curva = dados.xp.medium_fast;
  const de = curva[t.lv], ate = curva[t.lv + 1];
  return ate > de ? Math.min(1, Math.max(0, (t.exp - de) / (ate - de))) : 1;
}

// Saldo da sessão: loot e capturas menos o que foi gasto (o que veio de graça não conta), como o Analisador do jogo.
function saldo(s) {
  let v = 0;
  for (const [k, n] of Object.entries(s.loot || {})) v += n * (dados.precos[k]?.[0] || 0);
  for (const c of Object.values(s.caughtBy || {})) v += c.v || 0;
  for (const [k, n] of Object.entries(s.used || {})) v -= Math.max(0, n - (s.freeUsed?.[k] || 0)) * (dados.precos[k]?.[1] || 0);
  return Math.floor(v);
}

function retrato(c, agora = Date.now()) {
  const me = c.me;
  if (!me) return { pronto: false };
  const s = c.sessao;
  const caiu = c.caiuEm > 0 && agora - c.caiuEm >= QUEDA_MS;
  const cacando = !caiu && c.abateEm > 0 && agora - c.abateEm < CACANDO_MS;
  // Entre um Analisador e outro, o relógio continua andando.
  const ms = s ? s.ms + (cacando ? Math.min(agora - c.sessaoEm, 120000) : 0) : 0;
  const porHora = (v) => (ms > 0 ? v / (Math.max(ms, 60000) / 3600000) : 0);

  const todos = [...(me.party || []), ...(me.box || [])];
  // O principal é o primeiro da equipe. A sessão de caça continua apontando o anterior depois de uma troca.
  const lider = me.party?.[0];
  const pokemon = (p, xp) => p && {
    nome: p.nick || especie(p.dex), lv: p.lv, shiny: !!p.shiny,
    pct: progresso(p), xp, xpHora: porHora(xp),
  };

  const ovos = (me.eggs || []).filter(o => o.inc)
    .map(o => ({ id: o.id, nome: especie(o.dex), prontoEm: o.incAt + (dados.incubadorasMs[o.inc] || 0) }))
    .sort((a, b) => a.prontoEm - b.prontoEm);
  const casais = [me.daycare, me.castleDaycare, ...Object.values(me.castleDaycares || {})].filter(x => x?.at);

  // XP do treinador: ganho desde o começo da caçada (ou da abertura), por hora de relógio.
  const t = me.trainer, base = c.treinoBase;
  const treinadorXp = t && base ? Math.max(0, t.exp - base.exp) : 0;
  const treinadorMs = base ? agora - base.em : 0;
  const treinador = t && {
    lv: t.lv, pct: progressoTreinador(t), xp: treinadorXp,
    xpHora: treinadorMs >= 60000 ? treinadorXp / (treinadorMs / 3600000) : 0,
  };

  const liq = s ? saldo(s) : 0;
  const xp = s?.monExp || 0;
  return {
    pronto: true,
    em: agora,
    sessaoId: s?.start ?? null,
    nome: me.name,
    estado: caiu ? 'caiu' : cacando ? 'cacando' : 'parada',
    ms,
    local: s ? (dados.cacadas[s.where] || s.where) : null,
    saldo: liq, saldoHora: porHora(liq),
    xp, xpHora: porHora(xp),
    abates: s?.kills || 0,
    capturas: s?.nCaught || 0,
    afkBall: me.bag?.['afk-ball'] || 0,
    shinies: s?.shinySeen || 0,
    shiniesCapturados: s?.shinyCaught || 0,
    treinador, treinadorXp: treinador?.xp || 0, treinadorXpHora: treinador?.xpHora || 0,
    lider: pokemon(lider, xp),
    expShare: (me.expShare || []).filter(uid => uid !== lider?.uid)
      .map(uid => pokemon(todos.find(p => p.uid === uid), s?.shareBy?.[uid] || 0)).filter(Boolean),
    ovos,
    ovosParados: (me.eggs || []).filter(o => !o.inc).length,
    casalEm: casais.length ? Math.min(...casais.map(x => x.at + CRIADOR_MS)) : null,
    voto: c.votoLigado ? { liberado: (me.voteNext || 0) <= agora, em: me.voteNext || 0 } : null,
  };
}

// O que mudou de um retrato para o outro e merece aviso.
function avisos(antes, depois) {
  const lista = [];
  if (!antes?.pronto || !depois.pronto) return lista;
  // Só compara shinies dentro da mesma sessão: ao recarregar, a contagem volta a chegar do zero.
  if (antes.sessaoId !== null && antes.sessaoId === depois.sessaoId) {
    if (depois.shiniesCapturados > antes.shiniesCapturados) lista.push('Shiny capturado!');
    else if (depois.shinies > antes.shinies) lista.push('Apareceu um shiny');
  }
  // Contagens regressivas: avisa só quando o horário passa entre um retrato e outro.
  const venceu = (em) => em > antes.em && em <= depois.em;
  for (const o of depois.ovos) if (venceu(o.prontoEm)) lista.push(`Ovo de ${o.nome} pronto`);
  if (depois.casalEm && venceu(depois.casalEm)) lista.push('O casal no Criador terminou');
  if (antes.voto && !antes.voto.liberado && depois.voto?.liberado) lista.push('Voto no TopIdle liberado');
  if (antes.estado !== 'caiu' && depois.estado === 'caiu') lista.push('A conta caiu');
  return lista;
}

module.exports = { usarDados, novaConta, receber, retrato, avisos, juntarEquipe, sessaoDoLider };
