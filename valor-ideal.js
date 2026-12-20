// Time ideal do VALOR IDLE (processo principal): busca entre todos os personagens do jogo, não só os da conta,
// para saber o que comprar. Heróis fixos são os da conta; os outros viram heróis "de compra" na raridade máxima e
// na qualidade escolhidas, montados com as tabelas do jogo (valor-motor-pagina.js). Quem luta é sempre o motor do jogo.
const motor = require('./valor-motor');
const { Cancelado, melhorDe, trocarPet, listaDeTrocas } = require('./valor-otimizacao');

const SEMENTES = { busca: [1, 2, 3], confirmar: [11, 12, 13, 14, 15, 16] };
const ORCAMENTO = { trocas: 160, refino: 260, conjuntos: 60, pets: 24, manter: 30 };
const CONJUNTOS_POR_HEROI = 12;
// Qualidade do herói (potencial do jogo) → quanto do intervalo sorteado os itens ideais usam.
const QUALIDADE_ITEM = { 60: 0.6, 75: 0.75, 90: 0.9, 98: 1 };

async function timeIdeal(conta, save, opc = {}, aviso = {}) {
  const progresso = aviso.progresso || (() => {});
  const cancelado = aviso.cancelado || (() => false);
  const C = async (fn, ...args) => { if (cancelado()) throw new Cancelado(); return (await motor.chamar(conta, fn, args)).res; };
  const obj = 'prog', prio = ['xp', 'ouro', 'baus'];
  const melhor2 = (a, b) => melhorDe([a, b], obj, prio) === b && b !== a;

  await C('carregarSave', save);
  const info = await C('idealInfo');
  const dados = await C('dadosBusca', opc.soTime ? 'atual' : 'potencial');
  const heroi = new Map(dados.herois.map(h => [h.id, h]));
  const rarMax = Math.min(Math.max(0, Number.isInteger(opc.rarMax) ? opc.rarMax : 5), info.raridades.length - 1);
  const pot = info.qualidades.some(q => q.pot === opc.pot) ? opc.pot : 75;
  const q = QUALIDADE_ITEM[pot] ?? 0.75;
  const ideais = opc.itens !== 'meus';
  // Pets: os da conta (repartidos pelo motor e refinados em luta) ou "de compra" na raridade escolhida.
  const petsIdeais = opc.pets === 'ideais';
  const rarPet = rarMax;
  // Só o time de hoje: os 5 heróis de hoje, nos níveis de hoje; mudam só itens, conjuntos, habilidades e pets.
  const soTime = !!opc.soTime;
  const nivelB = soTime ? 'atual' : 'potencial';
  const fase = Number.isInteger(opc.fase) && opc.fase >= 0 && opc.fase <= dados.faseMax + 1 ? opc.fase : dados.faseMax;
  const fixos = soTime ? dados.atual.party.filter(id => heroi.has(id)) : [...new Set((opc.fixos || []).filter(id => heroi.has(id)))].slice(0, 4);
  if (soTime && !fixos.length) throw new Error('o time de hoje está vazio');
  { const ag = new Set(); for (const id of fixos) { const a = heroi.get(id).a; if (ag.has(a)) throw new Error('heróis fixos: no máximo um de cada personagem'); ag.add(a); } }
  const agFixos = new Set(fixos.map(id => heroi.get(id).a));
  const atual = { party: dados.atual.party, eq: dados.atual.eq, ab: dados.atual.ab, pt: dados.atual.pt, nivel: nivelB };
  const nomeP = new Map(info.personagens.map(p => [p.a, p]));
  const nome = (id) => { const h = hipo.get(id) || heroi.get(id); return h ? (nomeP.get(h.a)?.nome || h.nome) : String(id); };

  let feitas = 0, etapa = '';
  const total = () => 20 + (soTime ? 0 : ORCAMENTO.trocas) + ORCAMENTO.refino + (ideais ? ORCAMENTO.manter : ORCAMENTO.conjuntos) + ORCAMENTO.pets + 12;
  const avisar = () => progresso({ etapa, feito: feitas, total: total() });

  // ---- Candidatos: para cada personagem obtível, o herói "de compra" e, se tiver, o da conta (raridade >= máxima) ----
  etapa = 'Montando os heróis';
  avisar();
  const hipo = new Map();   // id → herói hipotético
  const cand = [];
  for (const p of (soTime ? [] : info.personagens)) {
    if (agFixos.has(p.a)) continue;
    const h = await C('heroiHipo', p.a, rarMax, pot);
    hipo.set(h.id, h);
    cand.push({ id: h.id, a: p.a, hipo: true });
    const meu = dados.herois.filter(x => x.a === p.a && x.r >= rarMax).sort((x, y) => y.poderBase - x.poderBase)[0];
    if (meu) cand.push({ id: meu.id, a: p.a, hipo: false });
  }

  // ---- Kits: no modo "itens ideais", cada herói tem o próprio kit (não disputa itens com os outros) ----
  const kits = new Map();   // id → { esc, itens }
  const extraBase = { herois: [...hipo.values()], itens: [] };
  async function kitDe(id, esc) {
    const k = JSON.stringify([id, esc]);
    if (kits.has(k)) return kits.get(k);
    const itens = await C('kitIdeal', { party: [id], extra: extraBase }, id, { r: rarMax, q, ...esc });
    const v = { esc, itens };
    kits.set(k, v);
    return v;
  }
  const kitAtual = new Map();   // id → esc em uso
  const pontoPartida = new Map();
  async function partida(id) {
    if (!pontoPartida.has(id)) {
      const kp = await C('kitPorPoder', { party: [id], extra: extraBase }, id, { r: rarMax, q });
      pontoPartida.set(id, kp);
      kitAtual.set(id, { fam: kp.fam, md: kp.md, idl: kp.idl });
    }
    return pontoPartida.get(id);
  }

  // Itens que o herói da conta usa hoje, por espaço (no save).
  const doHeroi = new Map();
  for (const it of dados.itens) if (it.eq) { if (!doHeroi.has(it.eq)) doHeroi.set(it.eq, {}); doHeroi.get(it.eq)[it.s] = it.id; }
  // Pet de compra de cada herói: as linhas pelo poder (motor), com trocas de uma linha para a luta decidir.
  const petIdeal = new Map();
  async function petIdealDe(id) {
    if (!petIdeal.has(id)) petIdeal.set(id, await C('petIdeal', { party: [id], extra: extraBase, nivel: nivelB }, id, rarPet, 'x' + id));
    return petIdeal.get(id);
  }
  async function petsCfg(ids, mud, extra) {
    if (petsIdeais) {
      const pt = {};
      for (const id of ids) {
        const pi = await petIdealDe(id);
        const ln = (mud.petLn && mud.petLn[id]) || petLnAtual.get(id) || pi.pet.ln;
        extra.pets.push({ ...pi.pet, ln });
        pt[id] = pi.pet.id;
      }
      return { pt };
    }
    const pt = mud.pt || ptAtual.get(chaveTime(ids));
    return pt ? { pt } : { ptAuto: 'poder' };
  }

  async function montarCfg(party, mud = {}) {
    const ids = party.filter(Boolean);
    const herois = ids.filter(id => hipo.has(id)).map(id => hipo.get(id));
    const ab = {};
    for (const id of ids) ab[id] = (mud.ab && mud.ab[id]) || (abAtual.get(id)) || (hipo.get(id)?.ab) || heroi.get(id)?.ab;
    const extra = { herois, itens: [], pets: [] };
    const pets = await petsCfg(ids, mud, extra);
    if (!ideais) {
      // Equipamento escolhido em luta para este time (conjuntos do refino); senão, a distribuição pelo poder.
      const eqFixo = (mud.eq) || eqAtual.get(chaveTime(ids));
      if (eqFixo) return { party: ids, extra, eq: eqFixo, ab, nivel: nivelB, ...pets };
      const cfg = await C('distribuirItens', { party: ids, extra, ab, nivel: nivelB, ...pets });
      delete cfg.ptAuto;
      return Object.assign(cfg, { extra, ...(pets.ptAuto ? { pt: cfg.pt } : pets) });
    }
    const eq = {};
    for (const id of ids) {
      await partida(id);
      const esc = (mud.kit && mud.kit[id]) || kitAtual.get(id);
      const kit = await kitDe(id, esc);
      // Espaços em que fica o item que o herói já usa (rende o mesmo que o de compra).
      const man = (mud.manter && mud.manter[id]) || manterAtual.get(id) || {};
      eq[id] = {};
      for (const it of kit.itens) {
        if (man[it.s]) eq[id][it.s] = man[it.s];
        else { extra.itens.push(it); eq[id][it.s] = it.id; }
      }
    }
    return { party: ids, extra, eq, ab, nivel: nivelB, ...pets };
  }
  const manterAtual = new Map();   // id → { espaço: item da conta }
  const petLnAtual = new Map();    // id → linhas do pet de compra
  const ptAtual = new Map();       // time → pets da conta aceitos no refino
  const abAtual = new Map();
  // Só no modo "os meus itens": time (ids em ordem) → equipamento do time inteiro aceito no refino.
  const eqAtual = new Map();
  const chaveTime = (party) => party.filter(Boolean).slice().sort((a, b) => a - b).join(',');

  const cache = new Map();
  let faseRef = fase;
  let melhor = null;   // fase em que as comparações acontecem (no modo "mais forte", o chefe seguinte ao teto)
  const chaveDe = (party, mud, sementes, f) => JSON.stringify([f, party, ideais ? party.map(id => (mud?.kit?.[id]) || kitAtual.get(id) || null) : null, party.map(id => (mud?.ab?.[id]) || abAtual.get(id) || null), ideais ? null : (mud?.eq || eqAtual.get(chaveTime(party)) || null),
    ideais ? party.map(id => (mud?.manter?.[id]) || manterAtual.get(id) || null) : null,
    petsIdeais ? party.map(id => (mud?.petLn?.[id]) || petLnAtual.get(id) || null) : (mud?.pt || ptAtual.get(chaveTime(party)) || null), sementes]);
  // Muitos times de uma vez (sem mudanças de kit ou habilidade), em lotes de 30 por chamada ao motor.
  async function avalLote(parties, sementes, f, aoAndar) {
    const res = new Array(parties.length), faltam = [];
    parties.forEach((p, k) => { const c = cache.get(chaveDe(p, undefined, sementes, f)); if (c) res[k] = c.r; else faltam.push(k); });
    for (let ini = 0; ini < faltam.length; ini += 30) {
      const ks = faltam.slice(ini, ini + 30);
      const cfgs = [];
      for (const k of ks) {
        const ids = parties[k].filter(Boolean);
        if (ideais) cfgs.push(await montarCfg(ids));
        else {
          const ab = {};
          for (const id of ids) ab[id] = abAtual.get(id) || hipo.get(id)?.ab || heroi.get(id)?.ab;
          const extra = { herois: ids.filter(id => hipo.has(id)).map(id => hipo.get(id)), itens: [], pets: [] };
          const pets = await petsCfg(ids, {}, extra);
          const eqFixo = eqAtual.get(chaveTime(ids));
          cfgs.push(eqFixo ? { party: ids, extra, eq: eqFixo, ab, nivel: nivelB, ...pets } : { party: ids, extra, ab, nivel: nivelB, distribuir: true, ...pets });
        }
      }
      const rs = await C('avaliarLote', cfgs, { fase: f, sementes });
      ks.forEach((k, n) => { res[k] = rs[n]; cache.set(chaveDe(parties[k], undefined, sementes, f), { party: parties[k], r: rs[n] }); });
      feitas += ks.length;
      if (aoAndar) aoAndar(Math.min(parties.length, ini + ks.length + (parties.length - faltam.length)));
    }
    return res;
  }
  async function aval(party, mud, sementes = SEMENTES.busca, f = faseRef) {
    const chave = chaveDe(party, mud, sementes, f);
    if (cache.has(chave)) return cache.get(chave);
    const cfg = await montarCfg(party, mud);
    const r = await C('avaliar', cfg, { fase: f, sementes });
    feitas++;
    if (feitas % 3 === 0) avisar();
    const x = { party, mud, cfg, r };
    cache.set(chave, x);
    return x;
  }

  // ---- Refino em batalha: conjuntos, capacete, acessório e habilidades de cada herói do time ----
  async function refinar() {
    etapa = 'Refinando itens e habilidades';
    avisar();
    const gasto = { refino: 0, conjuntos: 0, pets: 0, manter: 0 };
    const tentarMud = async (mud, tipo = 'refino') => {
      if (gasto[tipo] >= ORCAMENTO[tipo]) return false;
      gasto[tipo]++;
      const x = await aval(melhor.party, mud);
      if (melhor2(melhor, x)) {
        melhor = x;
        if (mud.eq) eqAtual.set(chaveTime(melhor.party), mud.eq);
        for (const [id, esc] of Object.entries(mud.kit || {})) kitAtual.set(+id, esc);
        for (const [id, ab] of Object.entries(mud.ab || {})) abAtual.set(+id, ab);
        for (const [id, ln] of Object.entries(mud.petLn || {})) petLnAtual.set(+id, ln);
        if (mud.pt) ptAtual.set(chaveTime(melhor.party), mud.pt);
        return true;
      }
      return false;
    };
    for (const id of melhor.party) {
      const nomeH = (hipo.get(id) || heroi.get(id));
      const nHab = (nomeP.get(nomeH.a)?.habilidades || []).length;
      if (ideais) {
        const kp = await partida(id);
        for (const f of kp.porFamilia.slice(1, 4)) await tentarMud({ kit: { [id]: { ...kitAtual.get(id), fam: f.fam } } });
        for (const md of kp.mdOpcoes.slice(1, 5)) await tentarMud({ kit: { [id]: { ...kitAtual.get(id), md } } });
        for (const k of kp.idlOpcoes) {
          const cur = kitAtual.get(id).idl || [];
          if (cur.includes(k)) continue;
          await tentarMud({ kit: { [id]: { ...kitAtual.get(id), idl: [k, ...cur].slice(0, Math.max(1, cur.length)) } } });
        }
      }
      if (!ideais) {
        // Conjuntos com os itens da conta: a faixa mais alta de cada conjunto primeiro (6 peças, se tiver todas).
        const cfgAgora = melhor.cfg || await montarCfg(melhor.party);
        // Cada opção já é o equipamento do time inteiro: todas são comparadas com a melhor até agora.
        for (const op of (await C('conjuntos', cfgAgora, id)).slice(0, CONJUNTOS_POR_HEROI)) await tentarMud({ eq: op.eq }, 'conjuntos');
      }
      const ab0 = abAtual.get(id) || nomeH.ab;
      for (let i = 0; i < nHab; i++) for (let j = i + 1; j < nHab; j++) {
        if ((ab0[0] === i && ab0[1] === j) || (ab0[0] === j && ab0[1] === i)) continue;
        await tentarMud({ ab: { [id]: [i, j] } });
      }
      // Pet de compra: trocar uma linha por outra (as 4 melhores pelo poder).
      if (petsIdeais) for (const ln of (await petIdealDe(id)).alternativas.slice(0, 4)) await tentarMud({ petLn: { [id]: ln } }, 'pets');
    }
    // Pets da conta: as distribuições do motor e a troca de um pet por vez (3 por herói).
    if (!petsIdeais) {
      etapa = 'Escolhendo os pets';
      avisar();
      const cfgDe = async () => melhor.cfg || await montarCfg(melhor.party);
      for (const op of await C('opcoesPets', await cfgDe())) await tentarMud({ pt: op.pt }, 'pets');
      for (const id of melhor.party) {
        const base = (await C('opcoesPets', await cfgDe()))[0]?.pt || {};
        for (const p of await C('topPets', await cfgDe(), id, 3)) await tentarMud({ pt: trocarPet(base, id, p) }, 'pets');
      }
    }
    // Itens de compra: onde o item que o herói da conta já usa rende o mesmo (até 2% a menos que antes deste passo),
    // fica o dele, e não precisa comprar.
    if (ideais) {
      etapa = 'Conferindo o que você já tem';
      avisar();
      const ref0 = melhor;
      const quase = (x) => {
        const a = ref0.r, b = x.r;
        if (b.vitorias !== a.vitorias) return b.vitorias > a.vitorias;
        if (b.vitorias === b.lutas) return b.duracao <= a.duracao * 1.02;
        return b.abates >= a.abates * 0.98 && (b.abates > a.abates || b.aguenta >= a.aguenta * 0.98);
      };
      for (const id of melhor.party) {
        const seus = doHeroi.get(id);
        if (!seus || hipo.has(id)) continue;
        for (const [sl, itemId] of Object.entries(seus)) {
          if (gasto.manter >= ORCAMENTO.manter) break;
          gasto.manter++;
          const mud = { manter: { [id]: { ...(manterAtual.get(id) || {}), [sl]: itemId } } };
          const x = await aval(melhor.party, mud);
          if (quase(x)) { melhor = x; manterAtual.set(id, mud.manter[id]); }
        }
      }
    }
  }

  // ---- Composições ----
  etapa = 'Testando composições';
  avisar();
  // Ordem dos candidatos pelo poder com o kit de partida (só para começar; a luta decide).
  const poderDe = new Map();
  for (const c of cand) {
    if (ideais) await partida(c.id);
    const cfg = await montarCfg([c.id]);
    const [p] = await C('poderCom', cfg);
    poderDe.set(c.id, p?.poder || 0);
  }
  const melhorPorAg = new Map();
  for (const c of cand.slice().sort((x, y) => poderDe.get(y.id) - poderDe.get(x.id))) if (!melhorPorAg.has(c.a)) melhorPorAg.set(c.a, c);
  const funcao = (c) => nomeP.get(c.a)?.funcao;
  const ordenados = [...melhorPorAg.values()].sort((x, y) => poderDe.get(y.id) - poderDe.get(x.id));
  const vagas = 5 - fixos.length;
  const encher = (base, pool) => { const ids = [...base]; const ags = new Set(ids.map(id => heroi.get(id)?.a ?? hipo.get(id)?.a)); for (const c of pool) { if (ids.length >= 5) break; if (!ags.has(c.a)) { ids.push(c.id); ags.add(c.a); } } return ids; };
  if (opc.modo === 'forte') return await maisForte();
  const especiais = ordenados.filter(c => ['buffer', 'debuffer'].includes(funcao(c)));
  const comuns = ordenados.filter(c => !['buffer', 'debuffer'].includes(funcao(c)));
  const inicios = [encher(fixos, ordenados), encher(fixos, comuns)];
  for (const e of especiais) inicios.push(encher([...fixos, e.id], comuns));
  // Pelo menos um tanque e um curandeiro também (se couber).
  for (const f of ['tank', 'healer']) { const c = ordenados.find(x => funcao(x) === f); if (c && vagas > 0) inicios.push(encher([...fixos, c.id], ordenados)); }
  const testados = [];
  const vistos = new Set();
  for (const ids of inicios) {
    const k = ids.slice().sort().join(',');
    if (vistos.has(k) || ids.length < 5) continue;
    vistos.add(k);
    const x = await aval(ids);
    testados.push(x);
    if (!melhor || melhor2(melhor, x)) melhor = x;
  }

  etapa = 'Trocando heróis';
  avisar();
  const porHeroi = new Map();   // melhor resultado de cada herói de fora (para as alternativas)
  let trocas = 0, melhorou = true;
  while (melhorou && trocas < ORCAMENTO.trocas) {
    melhorou = false;
    const party = melhor.party;
    for (const sai of party.filter(id => !fixos.includes(id))) {
      for (const c of ordenados) {
        if (party.some(id => (heroi.get(id)?.a ?? hipo.get(id)?.a) === c.a)) continue;
        if (trocas >= ORCAMENTO.trocas) break;
        trocas++;
        const x = await aval(party.map(id => (id === sai ? c.id : id)));
        x.sai = sai; x.entra = c.id;
        const ant = porHeroi.get(c.id);
        if (!ant || melhor2(ant, x)) porHeroi.set(c.id, x);
        if (melhor2(melhor, x)) { melhor = x; melhorou = true; break; }
      }
      if (melhorou) break;
    }
  }

  await refinar();

  // ---- Confirmação: o melhor, os 3 seguintes e o time de hoje, todos com as mesmas sementes ----
  etapa = 'Confirmando';
  avisar();
  const finais = [];
  const ja = new Set();
  for (const x of [melhor, ...testados.concat([...porHeroi.values()]).sort((a, b) => (melhorDe([a, b], obj, prio) === a ? -1 : 1))]) {
    const k = x.party.slice().sort().join(',');
    if (ja.has(k)) continue;
    ja.add(k);
    finais.push(x);
    if (finais.length >= 4) break;
  }
  const conf = [];
  for (const x of finais) conf.push({ ...x, r: (await aval(x.party, x === melhor ? undefined : x.mud, SEMENTES.confirmar)).r });
  const escolhido = melhorDe(conf, obj, prio);
  const hoje = { r: await C('avaliar', atual, { fase, sementes: SEMENTES.confirmar }) };
  const cfgFinal = await montarCfg(escolhido.party);
  const descricao = await C('descreverTime', cfgFinal);
  const descHoje = await C('descreverTime', atual);

  // ---- Se ainda perde: quantos níveis a mais para todo o time ----
  let falta = null;
  if (escolhido.r.vitorias < escolhido.r.lutas) {
    etapa = 'Estimando quanto falta';
    avisar();
    for (const mais of [2, 5, 10, 15, 20, 30, 40]) {
      const r = await C('avaliar', { ...cfgFinal, mais }, { fase, sementes: SEMENTES.busca });
      if (r.vitorias === r.lutas) { falta = { niveis: mais }; break; }
    }
    if (!falta) falta = { niveis: null };
  }

  const alternativas = [...porHeroi.values()].filter(x => !escolhido.party.includes(x.entra))
    .sort((a, b) => (melhorDe([a, b], obj, prio) === a ? -1 : 1)).slice(0, 5)
    .map(x => ({ nome: nome(x.entra), hipo: hipo.has(x.entra), noLugarDe: nome(x.sai), r: x.r }));
  const rot = (await C('listaFases', Math.max(1, dados.faseMax - fase + 2))).find(f => f.fase === fase)?.rotulo || String(fase);
  const rarNome = info.raridades[rarMax]?.nome, qualNome = info.qualidades.find(x => x.pot === pot)?.nome;
  return {
    tipo: 'ideal', fase, rotulo: rot, rarMax: rarNome, qualidade: qualNome, itens: ideais ? 'ideais' : 'meus',
    fixos: fixos.map(nome), time: descricao, hoje: { r: hoje.r, time: descHoje }, recomendado: { r: escolhido.r },
    comprar: comprarDe(descricao), soTime, pets: petsIdeais ? 'ideais' : 'meus',
    trocas: soTime && !ideais && !petsIdeais ? listaDeTrocas(dados, atual, cfgFinal) : null,
    falta, alternativas, avaliacoes: feitas,
  };

  // Lista de compras: heróis, itens e pets que a conta não tem.
  function comprarDe(desc) {
    const l = [];
    for (const h of desc) {
      if (h.hipo) l.push(`${h.nome} ${h.raridade} (${h.funcao}), qualidade ${h.qualidade} ou melhor`);
      const its = h.itens.filter(it => it.hipo);
      if (its.length) l.push(`${h.nome}: ${its.map(it => `${it.nome} ${it.raridade}`).join(', ')}`);
      if (h.pet?.hipo) l.push(`${h.nome}: pet ${h.pet.raridade} com ${h.pet.linhas.join(', ')}`);
    }
    return l;
  }

  // ================= Modo "o mais forte possível" =================
  // Mede a força pelo último chefe vencido (fase 10 de cada mundo, em todas as dificuldades: CAL.N fases do jogo).
  // Empate: quem derrota mais inimigos no chefe seguinte, e depois quem aguenta mais nele.
  async function maisForte() {
    const CHEFES = [];
    for (let st = 9; st < (info.fases || 2000); st += 10) CHEFES.push(st);
    const vence = (r) => r.vitorias * 2 > r.lutas;
    const idxDe = (st) => Math.max(0, CHEFES.findIndex(c => c >= st));
    // Teto por galope e busca binária na escada de chefes. ev(st) devolve o resultado da luta na fase st.
    async function teto(ev, ini) {
      const cacheT = new Map();
      const em = async (i) => { if (!cacheT.has(i)) cacheT.set(i, await ev(CHEFES[i])); return cacheT.get(i); };
      let i = Math.min(ini, CHEFES.length - 1);
      if (vence(await em(i))) {
        let passo = 1, lo = i, hi = null;
        while (lo + passo < CHEFES.length) { if (vence(await em(lo + passo))) { lo += passo; passo *= 2; } else { hi = lo + passo; break; } }
        if (hi == null) return { i: CHEFES.length - 1, prox: null };
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (vence(await em(m))) lo = m; else hi = m; }
        return { i: lo, prox: await em(lo + 1) };
      }
      let passo = 1, hi = i, lo = null;
      while (hi - passo >= 0) { if (vence(await em(hi - passo))) { lo = hi - passo; break; } hi -= passo; passo *= 2; }
      if (lo == null) return { i: -1, prox: await em(0) };
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (vence(await em(m))) lo = m; else hi = m; }
      return { i: lo, prox: await em(hi) };
    }
    const comparar = (a, b) => (b.t.i - a.t.i) || (a.t.prox && b.t.prox ? (melhorDe([{ r: a.t.prox }, { r: b.t.prox }], obj, prio).r === a.t.prox ? -1 : 1) : 0);

    // 2) Todas as combinações (um herói por personagem) na fase de teste.
    const pool = ordenados.slice();
    const comb = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; };
    // Acima de 2.000 combinações, sai o mais fraco (pelo poder) da função que tem mais opções: assim nenhuma função
    // (tanque, curandeiro...) some inteira, porque o poder favorece quem bate.
    const cortados = [];
    while (pool.length > vagas && comb(pool.length, vagas) > 2000) {
      const cont = {};
      for (const c of pool) cont[funcao(c)] = (cont[funcao(c)] || 0) + 1;
      const maior = Math.max(...Object.values(cont));
      let j = pool.length - 1;
      while (j >= 0 && cont[funcao(pool[j])] !== maior) j--;
      cortados.push(pool[j]);
      pool.splice(j, 1);
    }
    const todas = [];
    const rec = (i, acc) => { if (acc.length === vagas) { todas.push([...fixos, ...acc.map(c => c.id)]); return; } for (let j = i; j < pool.length; j++) { acc.push(pool[j]); rec(j + 1, acc); acc.pop(); } };
    rec(0, []);
    // 3) Eliminatória chefe a chefe, começando no chefe da fase máxima da conta: quem vence (2 de 2) sobe para o
    // chefe seguinte. Os times só são ordenados no chefe em que se separam (onde ninguém, ou poucos, vencem).
    let vivos = todas.map(party => ({ party }));
    let iCh = idxDe(dados.faseMax);
    let finalistas = null;
    let rodada = 0;
    while (true) {
      rodada++;
      const [{ rotulo: rotCh }] = await C('rotulos', [CHEFES[iCh]]);
      etapa = `Eliminatória: ${vivos.length} times no chefe ${rotCh}`;
      progresso({ etapa, feito: 0, total: vivos.length });
      // Com muitos times, uma luta por time basta para eliminar; nas rodadas finais, duas.
      const sem = vivos.length > 120 ? [1] : [1, 2];
      const rs = await avalLote(vivos.map(v => v.party), sem, CHEFES[iCh], (n) => progresso({ etapa, feito: n, total: vivos.length }));
      vivos.forEach((v, k) => { v.r = rs[k]; });
      vivos.sort((a, b) => (melhorDe([a, b], obj, prio) === a ? -1 : 1));
      const venc = vivos.filter(v => v.r.vitorias === v.r.lutas);
      if (venc.length <= 15 || iCh + 1 >= CHEFES.length) { finalistas = vivos.slice(0, 15); break; }
      vivos = venc;
      iCh++;
    }
    const P = CHEFES[iCh];

    // 3) Teto dos 15 melhores; refino de itens e habilidades dos 3 primeiros; teto de novo.
    etapa = 'Medindo o teto dos melhores';
    avisar();
    const top = [];
    for (const x of finalistas) top.push({ party: x.party, t: await teto(async (st) => (await aval(x.party, undefined, SEMENTES.busca, st)).r, idxDe(P)) });
    top.sort(comparar);
    for (const cand of top.slice(0, 3)) {
      faseRef = CHEFES[Math.min(CHEFES.length - 1, cand.t.i + 1)];
      melhor = await aval(cand.party);
      await refinar();
      cand.t = await teto(async (st) => (await aval(cand.party, undefined, SEMENTES.busca, st)).r, Math.max(0, cand.t.i));
    }
    top.sort(comparar);

    // 4) Confirmação com mais sementes: teto do escolhido e do time de hoje.
    etapa = 'Confirmando';
    avisar();
    const esc = top[0];
    const tEsc = await teto(async (st) => (await aval(esc.party, undefined, SEMENTES.confirmar, st)).r, Math.max(0, esc.t.i));
    const tHoje = await teto(async (st) => C('avaliar', atual, { fase: st, sementes: SEMENTES.confirmar }), idxDe(dados.faseMax));
    const cfgFinal = await montarCfg(esc.party);
    const descricao = await C('descreverTime', cfgFinal);
    const descHoje = await C('descreverTime', atual);
    const fasesRot = [tEsc.i, tEsc.i + 1, tHoje.i, tHoje.i + 1, ...top.map(x => x.t.i)].filter(i => i >= 0 && i < CHEFES.length).map(i => CHEFES[i]);
    const rot = new Map((await C('rotulos', [...new Set(fasesRot)])).map(x => [x.fase, x.rotulo]));
    const rotI = (i) => (i < 0 ? 'nenhum chefe' : rot.get(CHEFES[i]) || String(CHEFES[i]));
    const vagasFora = (party) => party.filter(id => !esc.party.includes(id));
    const rarNome = info.raridades[rarMax]?.nome, qualNome = info.qualidades.find(x => x.pot === pot)?.nome;
    return {
      tipo: 'ideal', modo: 'forte', rarMax: rarNome, qualidade: qualNome, itens: ideais ? 'ideais' : 'meus', fixos: fixos.map(nome),
      rotulo: rotI(tEsc.i), combinacoes: todas.length, cortados: cortados.map(c => nome(c.id)),
      naoMelhora: tEsc.i < tHoje.i || (tEsc.i === tHoje.i && !(tEsc.prox && tHoje.prox && melhorDe([{ r: tHoje.prox }, { r: tEsc.prox }], obj, prio).r === tEsc.prox)),
      teto: { rotulo: rotI(tEsc.i), prox: tEsc.prox, proxRotulo: rotI(tEsc.i + 1) },
      hoje: { r: tHoje.prox || {}, teto: rotI(tHoje.i), proxRotulo: rotI(tHoje.i + 1), time: descHoje },
      recomendado: { r: tEsc.prox || {} }, time: descricao,
      comprar: comprarDe(descricao), soTime, pets: petsIdeais ? 'ideais' : 'meus',
      trocas: soTime && !ideais && !petsIdeais ? listaDeTrocas(dados, atual, cfgFinal) : null,
      alternativas: top.slice(1, 6).map(x => ({ troca: vagasFora(x.party).map(nome).join(', '), sai: esc.party.filter(id => !x.party.includes(id)).map(nome).join(', '), teto: rotI(x.t.i), r: x.t.prox || {} })),
      avaliacoes: feitas,
    };
  }

}

module.exports = { timeIdeal };
