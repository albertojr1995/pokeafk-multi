// Otimização de time e builds de uma conta do VALOR IDLE (processo principal).
// Quem calcula é sempre o motor do jogo (valor-motor-pagina.js chama campSim, heroCalc...). Aqui fica só a busca:
// quais fases, times, itens, conjuntos e habilidades testar, e qual resultado é melhor segundo as prioridades.
// Cada avaliação é uma chamada ao motor: entre uma e outra dá para mostrar o progresso e cancelar.
const motor = require('./valor-motor');

const PRIORIDADES = ['xp', 'ouro', 'baus'];
const TOLERANCIA = 0.9;          // a primeira prioridade aceita até 90% do melhor valor dela
const MAX_FOCO = 5;
const ORCAMENTO = { trocas: 120, refino: 140, conjuntos: 60, conjuntosFinal: 30, pets: 24, petsFinal: 6 };
const CONJUNTOS_POR_HEROI = 12;
const SEMENTES = { farm: [1, 2, 3], prog: [1, 2, 3], confirmar: [11, 12, 13, 14, 15, 16] };

class Cancelado extends Error { constructor() { super('cancelado'); } }

// Pet `id` no herói `hid`; se outro herói do time usava esse pet, os dois trocam.
function trocarPet(pt, hid, id) {
  const n = { ...(pt || {}) };
  const dono = Object.keys(n).find(k => n[k] === id && +k !== hid);
  if (dono) n[dono] = (pt || {})[hid] ?? null;
  n[hid] = id;
  return n;
}

// Prioridades de farm: a primeira manda com tolerância; dentro dela, a segunda e depois a terceira.
function melhorDe(lista, obj, prio) {
  if (!lista.length) return null;
  if (obj === 'prog') {
    // Mais vitórias; vencendo todas, a luta mais curta; senão, quem avança mais na fase (abates) e depois quem aguenta mais.
    const taxa = (x) => x.r.vitorias / x.r.lutas;
    return lista.slice().sort((a, b) => (taxa(b) - taxa(a))
      || (taxa(a) === 1 ? a.r.duracao - b.r.duracao : (b.r.abates - a.r.abates) || (b.r.aguenta - a.r.aguenta)))[0];
  }
  // Farm só vale em fase que o time vence sempre; sem nenhuma, a que vence mais.
  let c = lista.filter(x => x.r.vitorias === x.r.lutas);
  if (!c.length) { const m = Math.max(...lista.map(x => x.r.vitorias / x.r.lutas)); c = lista.filter(x => x.r.vitorias / x.r.lutas === m); }
  const [p1, p2, p3] = prio;
  const b1 = Math.max(...c.map(x => x.r[p1]));
  c = c.filter(x => x.r[p1] >= TOLERANCIA * b1);
  const b2 = Math.max(...c.map(x => x.r[p2]));
  c = c.filter(x => x.r[p2] >= b2 * 0.999);
  return c.sort((a, b) => b.r[p3] - a.r[p3] || b.r[p1] - a.r[p1])[0];
}

function prioridades(opc) {
  let prio = Array.isArray(opc.prio) ? opc.prio.filter(p => PRIORIDADES.includes(p)) : [];
  for (const p of PRIORIDADES) if (!prio.includes(p)) prio.push(p);
  // "xp", "ouro" ou "baus" sozinhos viram farm com aquela prioridade primeiro.
  if (PRIORIDADES.includes(opc.obj)) prio = [opc.obj, ...prio.filter(p => p !== opc.obj)];
  if (opc.foco?.length) prio = ['xp', ...prio.filter(p => p !== 'xp')];
  return prio;
}

async function otimizar(conta, save, opc = {}, aviso = {}) {
  const obj = opc.obj === 'prog' ? 'prog' : 'farm';
  // Só o time de hoje: os mesmos heróis, com os níveis de hoje; a busca mexe só em itens, conjuntos e habilidades.
  const soItens = !!opc.soItens;
  const nivel = soItens ? 'atual' : opc.nivel === 'potencial' ? 'potencial' : 'atual';
  const prio = prioridades(opc);
  const progresso = aviso.progresso || (() => {});
  const cancelado = aviso.cancelado || (() => false);
  const C = async (fn, ...args) => {
    if (cancelado()) throw new Cancelado();
    return (await motor.chamar(conta, fn, args)).res;
  };

  await C('carregarSave', save);
  const dados = await C('dadosBusca', nivel);
  const heroi = new Map(dados.herois.map(h => [h.id, h]));
  const foco = obj === 'farm' && !soItens ? [...new Set((opc.foco || []).filter(id => heroi.has(id)))] : [];
  {
    const ag = new Set();
    for (const id of foco) { const a = heroi.get(id).a; if (ag.has(a)) throw new Error('heróis em foco: no máximo um de cada personagem'); ag.add(a); }
    if (foco.length > MAX_FOCO) throw new Error(`heróis em foco: no máximo ${MAX_FOCO}`);
  }
  const tirar = obj === 'farm' && !!opc.tirar && !foco.length && prio.slice(0, 2).includes('baus');

  const atual = { party: dados.atual.party, eq: dados.atual.eq, ab: dados.atual.ab, pt: dados.atual.pt, nivel };
  // Pets dos times montados na busca: o motor reparte os pets da conta pelo poder; no farm de EXP ou de ouro, o pet
  // com a maior linha de equipe dessa prioridade vai antes (ela não muda o poder). A luta refina depois.
  const modoPet = obj === 'prog' ? 'poder' : ({ xp: 'xp', ouro: 'ouro' }[prio[0]] || 'poder');
  const cache = new Map();
  let feitas = 0;
  let etapa = '';
  const total = () => 15 * 2 + 12 + (soItens ? 0 : ORCAMENTO.trocas + 5 * 15) + ORCAMENTO.refino + ORCAMENTO.conjuntos + ORCAMENTO.conjuntosFinal + ORCAMENTO.pets + ORCAMENTO.petsFinal + (tirar ? 12 : 0) + 6 + 15 + 3;
  const avisar = (msg) => progresso({ etapa, msg, feito: feitas, total: total() });
  async function aval(cfg, fase, sementes) {
    const chave = JSON.stringify([cfg.party, cfg.eq, cfg.ab, cfg.pt || cfg.ptAuto || null, cfg.nivel, cfg.mais || 0, fase, sementes]);
    if (cache.has(chave)) return cache.get(chave);
    const r = await C('avaliar', cfg, { fase, sementes });
    feitas++;
    if (feitas % 3 === 0) avisar();
    cache.set(chave, r);
    return r;
  }
  const semBusca = SEMENTES[obj];

  // ---- 1. Fase alvo ----
  etapa = obj === 'prog' ? 'Fase máxima' : 'Escolhendo a fase';
  avisar();
  const fases = await C('listaFases', 15);
  const rotulo = new Map(fases.map(f => [f.fase, f.rotulo]));
  // Só entram heróis de no máximo uma raridade abaixo da menor raridade do time de hoje (os em foco entram sempre).
  const rarMin = Math.min(...atual.party.filter(Boolean).map(id => heroi.get(id)?.r ?? 0)) - 1;
  const porAgente = new Map();   // melhor herói de cada personagem pelo poder base (foco tem preferência)
  for (const h of dados.herois.filter(h => h.r >= rarMin).slice().sort((a, b) => b.poderBase - a.poderBase)) if (!porAgente.has(h.a)) porAgente.set(h.a, h);
  for (const id of foco) porAgente.set(heroi.get(id).a, heroi.get(id));
  const candidatos = [...porAgente.values()].sort((a, b) => b.poderBase - a.poderBase);
  const montar = async (ids) => C('distribuirItens', { party: ids, ab: atual.ab, nivel, ptAuto: modoPet });
  const encher = (base, pool) => {
    const ids = [...base], ags = new Set(ids.map(id => heroi.get(id).a));
    for (const h of pool) { if (ids.length >= 5) break; if (!ags.has(h.a)) { ids.push(h.id); ags.add(h.a); } }
    return ids;
  };

  async function varrer(cfg) {
    const lista = [];
    for (const f of fases) lista.push({ cfg, fase: f.fase, r: await aval(cfg, f.fase, semBusca) });
    return lista;
  }
  let fase = dados.faseMax;
  let varreduraAtual = null;
  if (obj === 'farm') {
    const inicial = foco.length ? await montar(encher(foco, candidatos)) : atual;
    varreduraAtual = await varrer(inicial);
    fase = melhorDe(varreduraAtual, obj, prio)?.fase ?? dados.faseAtual;
  }

  // ---- 2. Composições: um grupo por amplificador/supressor e um sem nenhum dos dois ----
  etapa = 'Testando composições';
  avisar();
  const especial = (h) => h.funcao === 'buffer' || h.funcao === 'debuffer';
  const comuns = candidatos.filter(h => !especial(h));
  const times = [atual.party.filter(Boolean)];
  if (!soItens) {
    for (const s of candidatos.filter(especial)) times.push(encher([...foco, s.id], comuns));
    times.push(encher(foco, comuns));
  }
  const pool = [];
  const testar = async (cfg) => { const r = await aval(cfg, fase, semBusca); const x = { cfg, fase, r }; pool.push(x); return x; };
  await testar(atual);
  const vistos = new Set();
  for (const ids of times) {
    const k = ids.slice().sort().join(',');
    if (vistos.has(k)) continue;
    vistos.add(k);
    await testar(await montar(ids));
  }

  // ---- 3. Trocar um herói por vez a partir do melhor, começando por quem foi melhor nos testes ----
  etapa = 'Trocando heróis';
  avisar();
  const nota = new Map();
  const ordem = pool.slice().sort((a, b) => (melhorDe([a, b], obj, prio) === a ? -1 : 1));
  ordem.forEach((x, pos) => x.cfg.party.filter(Boolean).forEach(id => { const a = heroi.get(id).a; if (!nota.has(a)) nota.set(a, pos); }));
  const fora = (party) => candidatos.filter(h => !party.some(id => id && heroi.get(id).a === h.a))
    .sort((a, b) => (nota.get(a.a) ?? 99) - (nota.get(b.a) ?? 99) || b.poderBase - a.poderBase);
  let melhor = melhorDe(pool, obj, prio);
  let trocas = 0;
  let melhorou = true;
  while (!soItens && melhorou && trocas < ORCAMENTO.trocas) {
    melhorou = false;
    const party = melhor.cfg.party.filter(Boolean);
    for (const sai of party.filter(id => !foco.includes(id))) {
      for (const entra of fora(party)) {
        if (trocas >= ORCAMENTO.trocas) break;
        trocas++;
        const x = await testar(await montar(party.map(id => (id === sai ? entra.id : id))));
        if (melhorDe([melhor, x], obj, prio) === x && x !== melhor) { melhor = x; melhorou = true; break; }
      }
      if (melhorou) break;
    }
  }

  // ---- 4. Refino em batalha: habilidades, capacetes, acessórios, conjuntos e pares habilidade + acessório ----
  etapa = 'Refinando itens e habilidades';
  avisar();
  const gasto = { refino: 0, conjuntos: 0, conjuntosFinal: 0, pets: 0, petsFinal: 0 };
  const tentarCfg = async (cfg, tipo = 'refino') => {
    if (gasto[tipo] >= ORCAMENTO[tipo]) return false;
    gasto[tipo]++;
    const x = await testar(cfg);
    if (melhorDe([melhor, x], obj, prio) === x && x !== melhor) { melhor = x; return true; }
    return false;
  };
  const com = (cfg, hid, mud) => ({ ...cfg, eq: { ...cfg.eq, [hid]: { ...(cfg.eq[hid] || {}), ...(mud.eq || {}) } }, ab: mud.ab ? { ...cfg.ab, [hid]: mud.ab } : cfg.ab });
  for (const hid of melhor.cfg.party.filter(Boolean)) {
    const h = heroi.get(hid);
    const n = h.habilidades.length;
    const pares = [];
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pares.push([i, j]);
    const notasPar = [];
    for (const ab of pares) {
      const cur = melhor.cfg.ab[hid] || h.ab;
      if ((cur[0] === ab[0] && cur[1] === ab[1]) || (cur[0] === ab[1] && cur[1] === ab[0])) continue;
      await tentarCfg(com(melhor.cfg, hid, { ab }));
      notasPar.push(ab);
    }
    const acessorios = await C('topItens', melhor.cfg, hid, 'idolo', 3);
    for (const espaco of ['habilidade', 'idolo']) {
      for (const id of await C('topItens', melhor.cfg, hid, espaco, 3)) await tentarCfg(com(melhor.cfg, hid, { eq: { [espaco]: id } }));
    }
    // Conjuntos: a faixa mais alta de cada conjunto que dá para montar (6 peças, se tiver todas) vem primeiro, depois
    // as faixas menores; cada opção já traz o equipamento do time inteiro (peças tiradas de outro herói do time são
    // repostas). Orçamento próprio, para não ficar sem teste depois das habilidades.
    for (const op of (await C('conjuntos', melhor.cfg, hid)).slice(0, CONJUNTOS_POR_HEROI)) await tentarCfg({ ...melhor.cfg, eq: op.eq }, 'conjuntos');
    // Habilidade e acessório mudam juntos (um acessório pode valer só com uma habilidade daquele tipo).
    for (const ab of notasPar.slice(0, 3)) for (const id of acessorios.slice(0, 2)) await tentarCfg(com(melhor.cfg, hid, { ab, eq: { idolo: id } }));
  }

  // ---- 4b. Pets: as distribuições do motor (a de hoje, pelo poder e com cada linha de equipe) e depois a troca
  // de um pet por vez nos heróis do time (os 3 que mais aumentam o poder de cada um). Quem decide é a luta. ----
  etapa = 'Escolhendo os pets';
  avisar();
  for (const op of await C('opcoesPets', melhor.cfg)) await tentarCfg({ ...melhor.cfg, pt: op.pt }, 'pets');
  for (const hid of melhor.cfg.party.filter(Boolean)) {
    for (const id of await C('topPets', melhor.cfg, hid, 3)) await tentarCfg({ ...melhor.cfg, pt: trocarPet(melhor.cfg.pt, hid, id) }, 'pets');
  }

  // ---- 5. Tirar itens ou heróis para o chefe ficar "à altura" (só se pedido; custa XP) ----
  if (tirar && melhor.r.aAltura === false) {
    etapa = 'Tirando itens para o chefe';
    avisar();
    const party = melhor.cfg.party.filter(Boolean);
    if (!soItens) for (const sai of party) await testar({ ...melhor.cfg, party: party.filter(id => id !== sai) }).then(x => { if (melhorDe([melhor, x], obj, prio) === x) melhor = x; });
    for (const hid of party) for (const espaco of dados.atributo) {
      const x = await testar(com(melhor.cfg, hid, { eq: { [espaco]: null } }));
      if (melhorDe([melhor, x], obj, prio) === x) melhor = x;
    }
  }

  // ---- 5b. Cada herói de fora do time, na melhor vaga para ele (no modo potencial, já nivelado) ----
  // Se algum for melhor, ele entra; os outros que chegaram perto aparecem como alternativas.
  etapa = 'Comparando os outros heróis';
  avisar();
  const alternativas = [];
  if (!soItens) {
    const party = melhor.cfg.party.filter(Boolean);
    let troca = null;
    for (const entra of fora(party)) {
      let melhorDele = null;
      for (const sai of party.filter(id => !foco.includes(id))) {
        const x = await testar(await montar(party.map(id => (id === sai ? entra.id : id))));
        x.sai = sai;
        if (!melhorDele || melhorDe([melhorDele, x], obj, prio) === x) melhorDele = x;
      }
      if (!melhorDele) continue;
      alternativas.push({ entra: entra.id, sai: melhorDele.sai, x: melhorDele });
      if (melhorDe([troca || melhor, melhorDele], obj, prio) === melhorDele && melhorDele !== melhor) troca = melhorDele;
    }
    if (troca) melhor = troca;
  }

  // ---- 5c. Conjuntos de novo, no time que ficou: as trocas de herói e de itens depois do refino mudam qual
  // conjunto vale a pena em cada um (quem entrou agora não passou pelo refino) ----
  etapa = 'Conferindo os conjuntos';
  avisar();
  // Aqui a comparação usa as sementes da confirmação: com 3 lutas, a diferença entre dois conjuntos (5 a 10%)
  // some no sorteio de cada luta.
  {
    let ref = { cfg: melhor.cfg, r: await aval(melhor.cfg, fase, SEMENTES.confirmar) };
    for (const hid of melhor.cfg.party.filter(Boolean)) {
      for (const op of (await C('conjuntos', ref.cfg, hid)).slice(0, 6)) {
        if (gasto.conjuntosFinal >= ORCAMENTO.conjuntosFinal) break;
        gasto.conjuntosFinal++;
        const cfg = { ...ref.cfg, eq: op.eq };
        const x = { cfg, r: await aval(cfg, fase, SEMENTES.confirmar) };
        if (melhorDe([ref, x], obj, prio) === x) { ref = x; melhor = await testar(cfg); }
      }
    }
    // Pets de novo no time final (quem entrou em 5b recebeu os pets pelo poder), com as mesmas sementes.
    for (const op of await C('opcoesPets', ref.cfg)) {
      if (gasto.petsFinal >= ORCAMENTO.petsFinal) break;
      gasto.petsFinal++;
      const cfg = { ...ref.cfg, pt: op.pt };
      const x = { cfg, r: await aval(cfg, fase, SEMENTES.confirmar) };
      if (melhorDe([ref, x], obj, prio) === x) { ref = x; melhor = await testar(cfg); }
    }
  }

  // ---- 6. Farm: a melhor fase para a configuração escolhida; confirma com mais sementes ----
  etapa = 'Confirmando';
  avisar();
  // Os 5 melhores candidatos e o time de hoje, todos com as mesmas sementes (mais numerosas): o resultado de
  // uma luta varia de semente para semente, e a escolha final não pode depender de sorte.
  const ranking = pool.slice().sort((a, b) => (melhorDe([a, b], obj, prio) === a ? -1 : 1));
  const unicos = [], vistosC = new Set();
  for (const x of [melhor, ...ranking]) {
    const k = JSON.stringify([x.cfg.party, x.cfg.eq, x.cfg.ab, x.cfg.pt || null]);
    if (vistosC.has(k)) continue;
    vistosC.add(k); unicos.push(x);
    if (unicos.length >= 5) break;
  }
  const finais = [];
  for (const x of unicos) finais.push({ cfg: x.cfg, fase, r: await aval(x.cfg, fase, SEMENTES.confirmar) });
  const hoje = foco.length ? null : { cfg: atual, fase, r: await aval(atual, fase, SEMENTES.confirmar) };
  let escolhido = melhorDe(finais, obj, prio);
  let mantido = false;
  if (hoje) {
    const ref = hoje.r, rec = escolhido.r;
    const pior = obj === 'prog'
      ? melhorDe([hoje, escolhido], obj, prio) === hoje
      : (rec.vitorias / rec.lutas < ref.vitorias / ref.lutas) || rec[prio[0]] < ref[prio[0]];
    if (pior) { escolhido = hoje; mantido = true; }
  }
  let final = escolhido;
  if (obj === 'farm' && !mantido) {
    const v = await varrer(escolhido.cfg);
    final = melhorDe(v, obj, prio) || escolhido;
  }
  let referencia;
  if (obj === 'farm') {
    const v = varreduraAtual && !foco.length ? varreduraAtual : await varrer(atual);
    const a = melhorDe(v, obj, prio);
    referencia = { fase: a.fase, r: await aval(atual, a.fase, SEMENTES.confirmar) };
  } else {
    referencia = { fase: dados.faseMax, r: await aval(atual, dados.faseMax, SEMENTES.confirmar) };
  }
  if (mantido) final = { cfg: atual, fase: referencia.fase };
  const confirmado = mantido ? referencia.r : await aval(final.cfg, final.fase, SEMENTES.confirmar);
  const baseAlt = await aval(escolhido.cfg, fase, semBusca);   // base das alternativas: mesma fase e sementes delas

  // ---- Passar de fase: quantos níveis a mais e quantas horas de farm (até 24 h) ----
  let falta = null;
  if (obj === 'prog' && confirmado.vitorias < confirmado.lutas) {
    etapa = 'Estimando quanto falta';
    avisar();
    const farmXp = (await aval(final.cfg, Math.max(0, dados.faseMax - 1), SEMENTES.farm)).xp;
    for (let mais = 1; mais <= 40; mais++) {
      const r = await aval({ ...final.cfg, mais }, dados.faseMax, SEMENTES.prog);
      if (r.vitorias === r.lutas) {
        const precisa = await C('xpNecessario', final.cfg, mais);
        const horas = farmXp > 0 ? Math.max(...precisa.map(p => p.falta)) / farmXp : null;
        falta = { niveis: mais, horas, xpHora: farmXp };
        break;
      }
    }
    if (!falta) falta = { niveis: null, horas: null };
  }

  // ---- Modo potencial: quanto falta para cada herói do time recomendado chegar ao nível usado na simulação ----
  let subir = null;
  if (nivel === 'potencial') {
    const L = Math.max(0, ...atual.party.filter(Boolean).map(id => heroi.get(id)?.lv || 0));
    const xpHora = referencia.r.xp;   // EXP por herói por hora no farm de hoje (cada herói do time ganha o EXP inteiro)
    subir = (await C('xpAteNivel', final.cfg, L)).filter(p => p.falta > 0).map(p => ({
      ...p, nome: heroi.get(p.id)?.nome, raridade: heroi.get(p.id)?.raridade, horas: xpHora > 0 ? p.falta / xpHora : null,
    }));
  }

  // Alternativas: as 5 melhores trocas de um herói que não entraram, comparadas com a recomendação.
  const ordenadas = alternativas.filter(a => !final.cfg.party.includes(a.entra)).sort((a, b) => (melhorDe([a.x, b.x], obj, prio) === a.x ? -1 : 1)).slice(0, 5);
  const alt = ordenadas.map(a => {
    const h = heroi.get(a.entra), s = heroi.get(a.sai);
    return { nome: h.nome, raridade: h.raridade, lv: h.lv, noLugarDe: s?.nome, r: a.x.r };
  });

  return {
    obj, prio, nivel, foco, tirar, soItens, subir, mantido, rarMin: rarMin + 1, alternativas: alt, base: obj === 'farm' ? baseAlt : null,
    fase: final.fase, rotulo: rotulo.get(final.fase) || String(final.fase),
    recomendado: { cfg: final.cfg, r: confirmado },
    atual: { cfg: atual, fase: referencia.fase, rotulo: rotulo.get(referencia.fase) || String(referencia.fase), r: referencia.r },
    falta,
    trocas: listaDeTrocas(dados, atual, final.cfg),
    time: await C('descreverTime', final.cfg),
    avaliacoes: feitas,
  };
}

// O que mudar à mão no jogo, na ordem: time, depois habilidades e itens de cada herói do time recomendado.
// Cada passo vem em partes (herói, espaço, item novo, item que sai, de onde vem) para o painel montar a tela;
// `texto` fica como resumo em uma linha.
function listaDeTrocas(dados, atual, nova) {
  const heroi = new Map(dados.herois.map(h => [h.id, h]));
  const item = new Map(dados.itens.map(i => [i.id, i]));
  const H = (id) => { const h = heroi.get(id); return h ? { id, nome: h.nome, raridade: h.raridade, cor: h.cor || '', lv: h.lv } : { id, nome: `herói ${id}` }; };
  const I = (id) => { const i = item.get(id); return i ? { id, nome: i.nome || i.nm, raridade: i.raridade, cor: i.cor || '', conjunto: i.conjNome || '' } : { id, nome: `item ${id}` }; };
  const nomeH = (id) => { const h = H(id); return h.raridade ? `${h.nome} (${h.raridade}, nv ${h.lv})` : h.nome; };
  const nomeI = (id) => { const i = I(id); return i.raridade ? `${i.nome} (${i.raridade})` : i.nome; };
  const espacoNome = (e) => dados.nomesEspaco?.[e] || e;
  const pet = new Map((dados.pets || []).map(p => [p.id, p]));
  const P = (id) => { const p = pet.get(id); return p ? { id, nome: p.nome, raridade: p.raridade, cor: p.cor || '', linhas: p.linhas || [] } : { id, nome: `pet ${id}` }; };
  const lista = [];
  const antes = atual.party.filter(Boolean), depois = nova.party.filter(Boolean);
  const saem = antes.filter(id => !depois.includes(id)), entram = depois.filter(id => !antes.includes(id));
  entram.forEach((id, k) => lista.push({ tipo: 'time', entra: H(id), sai: saem[k] ? H(saem[k]) : null,
    texto: saem[k] ? `Pôr ${nomeH(id)} no time no lugar de ${nomeH(saem[k])}` : `Pôr ${nomeH(id)} no time` }));
  saem.slice(entram.length).forEach(id => lista.push({ tipo: 'time', entra: null, sai: H(id), texto: `Tirar ${nomeH(id)} do time` }));
  for (const hid of depois) {
    const h = heroi.get(hid);
    const ab0 = atual.ab[hid] || h.ab, ab1 = nova.ab?.[hid] || ab0;
    if (ab0.slice().sort().join() !== ab1.slice().sort().join()) {
      const novas = ab1.map(i => h.habilidades[i]), velhas = ab0.map(i => h.habilidades[i]);
      lista.push({ tipo: 'habilidade', heroi: H(hid), nova: novas, antes: velhas, texto: `${nomeH(hid)}: habilidades ${novas.join(' + ')} (antes ${velhas.join(' + ')})` });
    }
    // Pet: o de hoje (no save) e o recomendado.
    if (nova.pt && Object.prototype.hasOwnProperty.call(nova.pt, hid)) {
      const antesP = h.pt || null, novoP = nova.pt[hid] || null;
      if (antesP !== novoP) {
        const dono = novoP ? (pet.get(novoP)?.heroi || 0) : 0;
        const deOnde = dono && dono !== hid ? H(dono) : null;
        lista.push({ tipo: 'pet', heroi: H(hid), espaco: 'pet', espacoNome: 'Pet', antigo: antesP ? P(antesP) : null, novo: novoP ? P(novoP) : null, deOnde,
          texto: novoP ? `${nomeH(hid)}: pet ${P(novoP).nome} (${P(novoP).raridade})${deOnde ? ` (está com ${nomeH(dono)})` : ''}` : `${nomeH(hid)}: tirar o pet` });
      }
    }
    for (const espaco of dados.espacos) {
      // O que o herói tem hoje nesse espaço (no save), esteja ele no time ou não.
      const antesId = dados.itens.find(i => i.eq === hid && i.s === espaco)?.id || null;
      const novoId = (nova.eq[hid] || {})[espaco] ?? null;
      if ((antesId || null) === (novoId || null)) continue;
      const base = { tipo: 'item', heroi: H(hid), espaco, espacoNome: espacoNome(espaco), antigo: antesId ? I(antesId) : null };
      if (!novoId) { lista.push({ ...base, novo: null, deOnde: null, texto: `${nomeH(hid)}: tirar ${nomeI(antesId)} (${espacoNome(espaco)})` }); continue; }
      const origem = item.get(novoId)?.eq;
      const deOnde = origem && origem !== hid ? H(origem) : null;
      lista.push({ ...base, novo: I(novoId), deOnde,
        texto: `${nomeH(hid)}: equipar ${nomeI(novoId)} em ${espacoNome(espaco)}${deOnde ? ` (está com ${nomeH(origem)})` : ' (do inventário)'}` });
    }
  }
  return lista;
}

module.exports = { otimizar, Cancelado, PRIORIDADES, melhorDe, trocarPet, listaDeTrocas };
