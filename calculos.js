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

// Treinador experiente: +10% de XP a cada 10 níveis completos do treinador acima do Pokémon, até +200%. Vale para cada
// um pelo nível dele: principal, Exp. Share e aluno do dojo. O XP/h medido já vem com ele: aqui é só para mostrar.
const EXPERIENTE = { niveis: 10, bonus: 0.1, max: 2 };
function treinadorExperiente(treinador, lv) {
  const acima = (treinador?.lv ?? 0) - lv;
  const passos = Math.min(Math.floor(acima / EXPERIENTE.niveis), Math.round(EXPERIENTE.max / EXPERIENTE.bonus));
  if (!(passos > 0)) return null;
  // caiEm: o nível do Pokémon em que o bônus diminui.
  return { pct: Math.round(passos * EXPERIENTE.bonus * 100), acima, caiEm: treinador.lv - passos * EXPERIENTE.niveis + 1 };
}

// Mestre do Dojo (casa): o aluno sai da equipe e da caixa e fica em me.houseDojo.mon. O XP dele só entra quando ele
// sai; até lá o Analisador traz { uid, got: ganho na sessão, all: juntado desde que entrou no dojo }.
const PARTE_DOJO = [0.5, 0.55, 0.6, 0.7];   // por espaço do Mestre; o Treino Intensivo dá 100%
const TIPOS_CASA = ['comum', 'incomum', 'rara', 'lendaria'];
const TAXA_CASA = [1e6, 2e6, 4e6, 8e6];     // por semana, na mesma ordem
const AVISO_CASA_MS = 24 * 3600 * 1000;     // avisa um dia antes, como o jogo
const chaveDojo = (uid) => 'dojo:' + uid;
const xpDoDojo = (c, uid) => (c.sessao?.dojo?.uid === uid ? c.sessao.dojo : null);

// O aluno como vai sair do dojo: com o XP juntado e no máximo no nível do treinador (igual à tela do jogo).
function alunoDoDojo(c) {
  const mon = c.me?.houseDojo?.mon;
  if (!mon) return null;
  const curva = dados.xp[dados.especies[mon.dex]?.[1]] || dados.xp.medium_fast;
  const maximo = mon.arceusSeed ? 1000 : mon.goldenCandy ? 300 : 100;
  const teto = Math.max(mon.lv, Math.min(maximo, c.me.trainer?.lv ?? maximo));
  const exp = mon.exp + (xpDoDojo(c, mon.uid)?.all || 0);
  let lv = mon.lv;
  while (lv < teto && curva[lv + 1] <= exp) lv++;
  return { ...mon, exp, lv, maximo, situacao: lv >= maximo ? 'maximo' : lv >= teto ? 'espera' : null };
}

// A semana da casa: vencida, os recursos param (o aluno do dojo deixa de aprender, a não ser no Treino Intensivo).
// null sem casa ou sem data. A renovação do jogo só cobra quando o usuário entra em casa ou usa um recurso.
function semanaDaCasa(me, agora) {
  const em = me.houseRent?.casa?.until;
  if (!me.house || me.house.fresh || !em) return null;
  const taxa = TAXA_CASA[TIPOS_CASA.indexOf(me.house.tier)] || 0;
  return { em, taxa, situacao: em <= agora ? 'venceu' : em - agora <= AVISO_CASA_MS ? 'vence' : null };
}

// Quanto do XP do principal o aluno recebe; null se não dá para saber. O espaço comprado só vale se couber na casa.
function parteDoDojo(c, agora) {
  if (c.me.houseDojoBoost?.until > agora) return 1;
  if (semanaDaCasa(c.me, agora)?.situacao === 'venceu') return 0;
  const nivel = c.me.houseDojoLv ?? 1, casa = TIPOS_CASA.indexOf(c.me.house?.tier) + 1;
  if (nivel > 1 && !casa) return null;
  return PARTE_DOJO[Math.max(1, Math.min(nivel, casa || 1, 4)) - 1];
}

function receber(c, m, agora = Date.now()) {
  c.caiuEm = 0;
  if (m.t === 'welcome' && m.me) {
    c.me = m.me; c.sessao = null; c.entrou = null; c.abateEm = 0; c.votoLigado = !!m.voteOn;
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
  } else if (m.t === 'entered' && m.hunt) {
    // Entrou numa caçada pelo mapa. O Analisador só chega de 30 em 30 s, e até o primeiro abate ainda traz a caçada anterior:
    // já mostra a nova, zerada, e ignora a sessão velha enquanto ela não ganhar abates.
    const s = c.sessao || c.entrou?.velha;
    if (s?.where === m.hunt) { c.sessao = s; c.entrou = null; }
    else { c.entrou = { onde: m.hunt, velha: s || null }; c.sessao = null; c.abateEm = 0; }
  } else if (m.t === 'left') {
    // Saiu para o mapa aberto: sem caçada nova para mostrar, volta a valer a última sessão.
    if (c.entrou) { c.sessao = c.entrou.velha; c.entrou = null; }
  } else if (m.t === 'analyzer' && m.s) {
    // A primeira que chega depois da entrada pode trazer abates antigos ainda não vistos; se subir de novo, é lá que ele caça.
    if (c.entrou && m.s.where !== c.entrou.onde) {
      const { velha, conferida } = c.entrou;
      if (!conferida || m.s.start === velha.start && m.s.kills <= velha.kills) { c.entrou.velha = m.s; c.entrou.conferida = true; return; }
    }
    if (c.entrou) { c.entrou = null; if (m.s.kills > 0) c.abateEm = agora; }
    if (c.sessao && m.s.start === c.sessao.start && m.s.kills > c.sessao.kills) c.abateEm = agora;
    // Caçada nova: a conta do XP do treinador recomeça daqui.
    if (c.me?.trainer && m.s.start !== c.sessao?.start) c.treinoBase = { exp: c.me.trainer.exp, em: agora };
    if (m.s.start !== c.sessao?.start) c.shareBase = {};
    c.sessao = m.s; c.sessaoEm = agora;
  }
  marcarShare(c, m.t === 'welcome', agora);
  // Quando o XP do principal e dos do Exp. Share mudou pela última vez: a contagem da meta anda a partir daí.
  const antes = c.expDe || {};
  c.expDe = {};
  const lider = c.me?.party?.[0]?.uid, share = c.me?.expShare || [];
  for (const p of [...(c.me?.party || []), ...(c.me?.box || [])]) {
    if (p.uid !== lider && !share.includes(p.uid)) continue;
    c.expDe[p.uid] = antes[p.uid]?.exp === p.exp ? antes[p.uid] : { exp: p.exp, em: agora };
  }
  const aluno = alunoDoDojo(c);
  if (aluno) c.expDe[aluno.uid] = antes[aluno.uid]?.exp === aluno.exp ? antes[aluno.uid] : { exp: aluno.exp, em: agora };
}

// Anota quando cada Pokémon entrou no Exp. Share (ou no dojo) e quanto XP ele já tinha, para medir o XP/h só desde então.
// exato: a entrada foi vista (ou ele não tinha XP nenhum). Sem isso, o ritmo só vale depois de um tempo de medida própria.
function marcarShare(c, abriu, agora) {
  if (!c.me) return;
  if (abriu || !c.shareBase) { c.shareBase = {}; c.shareVisto = null; }
  const aluno = c.me.houseDojo?.mon?.uid;
  const lista = [...(c.me.expShare || []), ...(aluno ? [chaveDojo(aluno)] : [])];
  for (const uid of Object.keys(c.shareBase)) if (!lista.includes(uid)) delete c.shareBase[uid];
  if (c.sessao) {
    for (const uid of lista) {
      if (c.shareBase[uid]) continue;
      const xp = (aluno && uid === chaveDojo(aluno) ? xpDoDojo(c, aluno)?.got : c.sessao.shareBy?.[uid]) || 0;
      const entrou = !!c.shareVisto && !c.shareVisto.has(uid);
      c.shareBase[uid] = { xp, em: agora, exato: entrou || xp === 0 };
    }
  }
  c.shareVisto = new Set(lista);
}

// Ritmo atual, com a mesma conta do Analisador do jogo: o ganho desde o marco de 10 minutos atrás (ou o mais antigo).
// O jogo manda os marcos em pace.marks, [ms, XP do treinador, XP total, XP do principal, { uid: XP }], e recomeça a lista
// quando o principal ou os bônus mudam. null enquanto não há 20 s de medida ou se o formato for outro.
const RITMO_JANELA_MS = 10 * 60 * 1000, RITMO_MINIMO_MS = 20 * 1000;
function ritmoAtual(s) {
  const marcos = s?.pace?.marks;
  if (!marcos?.length) return null;
  let de = marcos[0];
  for (const m of marcos) if (m[0] <= s.ms - RITMO_JANELA_MS) de = m;
  if (!(s.ms - de[0] >= RITMO_MINIMO_MS)) return null;
  const porHora = (agora, antes, ms) => { const v = Math.max(0, agora - antes) / (ms / 3600000); return Number.isFinite(v) ? v : null; };
  const share = {};
  for (const [uid, xp] of Object.entries({ ...s.shareBy, ...(s.dojo ? { [chaveDojo(s.dojo.uid)]: s.dojo.got } : {}) })) {
    // Quem entrou depois do marco é medido desde o primeiro marco em que aparece.
    const m = de[4]?.[uid] !== undefined ? de : de[4] && marcos.find(x => x[0] >= de[0] && x[4]?.[uid] !== undefined);
    if (m && s.ms - m[0] >= RITMO_MINIMO_MS) share[uid] = porHora(xp, m[4][uid], s.ms - m[0]);
  }
  return { uid: s.pace.uid, treinador: porHora(s.exp, de[1], s.ms - de[0]), principal: porHora(s.monExp || 0, de[3], s.ms - de[0]), share };
}

const SHARE_MEDIDA_MS = 3 * 60 * 1000;   // sem a hora de entrada, espera esse tempo de medida própria

// A parte da sessão de caça feita com o Pokémon principal de agora (para comparar com estimativas).
function sessaoDoLider(c) {
  const s = c.sessao, t = c.troca;
  if (!s || !t || t.start !== s.start) return s;
  return { ...s, ms: s.ms - t.ms, kills: s.kills - t.kills, monExp: (s.monExp || 0) - (t.monExp || 0) };
}

// A região de uma caçada, pelo começo do id dela ('boreal' é Sinnoh). Ordem do mapa do jogo.
const REGIOES = { kanto: 'Kanto', johto: 'Johto', hoenn: 'Hoenn', frontier: 'Batalha da Fronteira', outland: 'Outland', boreal: 'Sinnoh', orre: 'Orre', nightmare: 'Nightmare' };
const regiaoDe = (id) => REGIOES[String(id ?? '').split('-')[0]] || null;
function localDe(id) {
  const nome = dados.cacadas[id] || id, regiao = regiaoDe(id);
  return regiao && !nome.includes(regiao) ? `${nome} (${regiao})` : nome;
}

const especie = (dex) => dados.especies[dex]?.[0] || `#${dex}`;

// Nível e quanto falta para o próximo (0 a 1).
function progresso(p) {
  const curva = dados.xp[dados.especies[p.dex]?.[1]] || dados.xp.medium_fast;
  const de = curva[p.lv], ate = curva[p.lv + 1];
  return ate > de ? Math.min(1, Math.max(0, (p.exp - de) / (ate - de))) : 1;
}

// Tempo até o Pokémon chegar ao nível da meta, ganhando `xp` a cada `ms` de caçada.
// ms: 0 se já chegou; null se ainda não há ritmo medido (menos de `minimo` de caçada ou sem ganhar XP).
function ateMeta(c, p, meta, { xp, ms, minimo = 60000 }, cacando, agora) {
  const alvo = (dados.xp[dados.especies[p.dex]?.[1]] || dados.xp.medium_fast)[meta];
  if (!meta || !alvo) return null;
  if (p.lv >= meta) return { nivel: meta, ms: 0 };
  if (!(ms >= minimo) || !(xp > 0)) return { nivel: meta, ms: null, semXp: ms >= minimo };
  const de = c.expDe?.[p.uid];
  const passou = cacando && de ? Math.min(agora - de.em, 120000) : 0;
  return { nivel: meta, ms: Math.max(1000, (alvo - p.exp) / (xp / ms) - passou) };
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

function retrato(c, agora = Date.now(), meta = 0) {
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
    nome: p.nick || especie(p.dex), dex: p.dex, lv: p.lv, shiny: !!p.shiny,
    pct: progresso(p), xp, xpHora: porHora(xp), experiente: treinadorExperiente(me.trainer, p.lv),
  };

  const ovos = (me.eggs || []).filter(o => o.inc)
    .map(o => ({ id: o.id, dex: o.dex, nome: especie(o.dex), prontoEm: o.incAt + (dados.incubadorasMs[o.inc] || 0) }))
    .sort((a, b) => a.prontoEm - b.prontoEm);
  const casais = [me.daycare, me.castleDaycare, ...Object.values(me.castleDaycares || {})].filter(x => x?.at);

  // XP do treinador: ganho desde o começo da caçada (ou da abertura), por hora de relógio.
  const t = me.trainer, base = c.treinoBase;
  const treinadorXp = t && base ? Math.max(0, t.exp - base.exp) : 0;
  const treinadorMs = base ? agora - base.em : 0;
  // Sem o ritmo atual do jogo, vale a média.
  const ritmo = ritmoAtual(s);
  const treinador = t && {
    lv: t.lv, pct: progressoTreinador(t), xp: treinadorXp,
    xpHora: ritmo?.treinador ?? (treinadorMs >= 60000 ? treinadorXp / (treinadorMs / 3600000) : 0),
  };

  // O principal conta só o XP e o tempo desde que assumiu a caçada.
  const sl = sessaoDoLider(c), principal = pokemon(lider, sl?.monExp || 0);
  if (principal) {
    const msLider = sl ? ms - (s.ms - sl.ms) : 0;
    const atual = !ritmo?.uid || ritmo.uid === lider.uid ? ritmo?.principal ?? null : null;
    principal.atual = atual !== null;
    principal.xpHora = atual ?? (msLider > 0 ? principal.xp / (Math.max(msLider, 60000) / 3600000) : 0);
    principal.meta = ateMeta(c, lider, meta, atual !== null ? { xp: atual, ms: 3600000 } : { xp: principal.xp, ms: sl?.ms }, cacando, agora);
  }

  // XP/h e meta desde que entrou no Exp. Share ou no dojo; null enquanto não há medida confiável.
  const medir = (p, bruto, xp, b, atual) => {
    p.atual = atual != null;
    if (p.atual) {
      p.xpHora = atual;
      p.meta = ateMeta(c, bruto, meta, { xp: atual, ms: 3600000 }, cacando, agora);
      return p;
    }
    const ms = b ? agora - b.em : 0;
    p.xpHora = !b || ms < (b.exato ? 0 : SHARE_MEDIDA_MS) ? null : Math.max(0, xp - b.xp) / (Math.max(ms, 60000) / 3600000);
    p.meta = ateMeta(c, bruto, meta, { xp: b ? xp - b.xp : 0, ms: b ? c.sessaoEm - b.em : 0, minimo: b?.exato ? 60000 : SHARE_MEDIDA_MS }, cacando, agora);
    return p;
  };
  const aluno = alunoDoDojo(c);
  let dojo = null;
  if (aluno) {
    const got = xpDoDojo(c, aluno.uid)?.got || 0;
    dojo = medir(pokemon(aluno, got), aluno, got, c.shareBase?.[chaveDojo(aluno.uid)], ritmo?.share[chaveDojo(aluno.uid)]);
    dojo.parte = parteDoDojo(c, agora);
    dojo.situacao = aluno.situacao;
    if (!dojo.parte && dojo.parte !== null && !aluno.situacao) dojo.situacao = 'vencida';
    if (aluno.situacao === 'maximo' || dojo.parte === 0) { dojo.xpHora = 0; dojo.experiente = null; }
    if (dojo.situacao || meta > aluno.maximo) dojo.meta = aluno.lv >= meta ? dojo.meta : null;
  }

  const liq = s ? saldo(s) : 0;
  const xp = s?.monExp || 0;
  return {
    pronto: true,
    em: agora,
    sessaoId: s?.start ?? null,
    nome: me.name,
    estado: caiu ? 'caiu' : cacando ? 'cacando' : 'parada',
    ms,
    local: s ? localDe(s.where) : c.entrou ? localDe(c.entrou.onde) : null,
    saldo: liq, saldoHora: porHora(liq),
    xp, xpHora: principal?.atual ? principal.xpHora : porHora(xp),
    abates: s?.kills || 0,
    capturas: s?.nCaught || 0,
    afkBall: me.bag?.['afk-ball'] || 0,
    shinies: s?.shinySeen || 0,
    shiniesCapturados: s?.shinyCaught || 0,
    treinador, treinadorXp: treinador?.xp || 0, treinadorXpHora: treinador?.xpHora || 0,
    lider: principal,
    expShare: (me.expShare || []).filter(uid => uid !== lider?.uid)
      .map(uid => {
        const xp = s?.shareBy?.[uid] || 0;
        const bruto = todos.find(x => x.uid === uid), p = pokemon(bruto, xp);
        return p && medir(p, bruto, xp, c.shareBase?.[uid], ritmo?.share[uid]);
      }).filter(Boolean),
    dojo,
    ovos,
    ovosParados: (me.eggs || []).filter(o => !o.inc).length,
    // Detalhes do modo simples
    equipe: (me.party || []).map(p => ({ dex: p.dex, nome: p.nick || especie(p.dex), lv: p.lv, shiny: !!p.shiny, pct: progresso(p) })),
    abatesHora: porHora(s?.kills || 0),
    loot: Object.entries(s?.loot || {}).map(([k, n]) => ({ item: k, n, valor: n * (dados.precos[k]?.[0] || 0) }))
      .sort((a, b) => b.valor - a.valor).slice(0, 6),
    gasto: Object.entries(s?.used || {}).reduce((t, [k, n]) => t + Math.max(0, n - (s.freeUsed?.[k] || 0)) * (dados.precos[k]?.[1] || 0), 0),
    casais: casais.map(x => x.at + CRIADOR_MS),
    casalEm: casais.length ? Math.min(...casais.map(x => x.at + CRIADOR_MS)) : null,
    casa: semanaDaCasa(me, agora),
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
  if (depois.casa && venceu(depois.casa.em - AVISO_CASA_MS)) lista.push('A semana da casa vence em 1 dia');
  if (depois.casa && venceu(depois.casa.em)) lista.push('A semana da casa venceu');
  if (antes.voto && !antes.voto.liberado && depois.voto?.liberado) lista.push('Voto no TopIdle liberado');
  if (antes.estado !== 'caiu' && depois.estado === 'caiu') lista.push('A conta caiu');
  return lista;
}

module.exports = { treinadorExperiente, ritmoAtual, usarDados, especie, novaConta, receber, retrato, avisos, juntarEquipe, sessaoDoLider, REGIOES, AVISO_CASA_MS, localDe };
