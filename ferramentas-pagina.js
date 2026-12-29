// Roda dentro da janela escondida com o código do jogo (sem login). Só chama as contas do próprio jogo.
const criarLuta = require('./ginasio-luta');

module.exports = `
(() => {
  if (window.__fer) return true;
  const luta = (${criarLuta.toString()})();
  const x = () => { if (!globalThis.__pkx) throw new Error('o cálculo do jogo mudou de formato'); return globalThis.__pkx; };
  const CHAVES = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const especieDe = (p) => { const esp = x().especie(p.dex); return (esp && p.form && x().comForma?.(p)) || esp; };
  // Boost do Laboratório: +1 IV por etapa até a 10 e meio IV por etapa da 11 à 20 (guia do jogo). Não muda a classe de IV.
  const boost = (n) => { const e = Number.isInteger(n) && n > 0 && n <= 20 ? n : 0; return Math.min(e, 10) + Math.max(0, e - 10) / 2; };
  const comBoost = (esp, lv, p, starSign, multShiny) =>
    x().atributos(esp, lv, p.ivs.map(v => v + boost(p.labLevel)), p.nature || 0, !!p.shiny, starSign, false, p.ivs, ...(multShiny ? [multShiny] : []));
  const montar = (p) => {
    const esp = especieDe(p);
    if (!esp) return null;
    const stats = comBoost(esp, p.lv, p, p.starSign);
    return { esp, lutador: { lv: p.lv, types: esp.types, stats }, stats };
  };
  const resumo = (p) => {
    const m = montar(p);
    if (!m) return null;
    return {
      uid: p.uid, dex: p.dex, lv: p.lv, shiny: !!p.shiny, ivs: p.ivs, nature: p.nature, starSign: p.starSign || 0, labLevel: p.labLevel || 0, form: p.form || null, base: CHAVES.map(k => m.esp.base?.[k] ?? 0), ivSoma: (p.ivs || []).reduce((a, b) => a + b, 0),
      tipos: m.lutador.types, stats: CHAVES.map(k => m.stats[k] ?? 0), poder: CHAVES.reduce((a, k) => a + (m.stats[k] || 0), 0),
    };
  };

  // Times dos líderes, golpes, TMs e regras da arena: vêm dos próprios arquivos do site.
  const ORDEM_REGIOES = ['kanto', 'johto', 'hoenn', 'frontier', 'outland', 'boreal'];   // a do MAPA do jogo; 'boreal' é Sinnoh
  const NOME_REGIAO = { frontier: 'Batalha da Fronteira' };   // no jogo: 'Arquipélago da Batalha da Fronteira'
  const ordemDe = (r) => { const i = ORDEM_REGIOES.indexOf(r.id); return i < 0 ? ORDEM_REGIOES.length : i; };
  let dados = null;
  async function carregar() {
    if (dados) return dados;
    const fila = [new URL(document.querySelector('script[type=module]').src).pathname], vistos = new Set(), fontes = new Map();
    while (fila.length && vistos.size < 80) {
      const a = fila.shift();
      if (vistos.has(a)) continue;
      vistos.add(a);
      const fonte = await (await fetch(a)).text();
      fontes.set(a, fonte);
      for (const m of fonte.matchAll(/(?:from|import\\()\\s*"\\.\\/([^"]+\\.js)"/g)) if (!/^(de|en|es|fr|it|zh-CN)-/.test(m[1])) fila.push('/assets/' + m[1]);
    }
    let times = null, regioes = null, desvioSinnoh = null;
    for (const [a, fonte] of fontes) {
      // Os arquivos de tradução também citam os treinadores: vale o que traz o time de cada um.
      if (!times && fonte.includes('as TRAINER_SIDNEY')) {
        const d = (await import(a)).default;
        if (d?.TRAINER_SIDNEY?.party) times = d;
      }
      if (!regioes && fonte.includes('gyms:[{trainer:"TRAINER_')) {
        const mod = await import(a);
        regioes = Object.values(mod).filter(v => Array.isArray(v) && v[0]?.gyms?.[0]?.trainer).sort((a, b) => b.length - a.length)[0];
      }
      // Desvio dos líderes de Sinnoh: o guia do jogo traz os oito ginásios e, logo depois, a Elite.
      const d = /=\\[(0?\\.\\d+(?:,0?\\.\\d+){7})\\],[\\w$]+=(0?\\.\\d+)[,;]/.exec(fonte);
      if (d) desvioSinnoh = { gyms: d[1].split(',').map(Number), elite: Number(d[2]) };
    }
    if (!times || !regioes) throw new Error('não achei os times dos líderes no jogo');
    regioes = [...regioes].sort((a, b) => ordemDe(a) - ordemDe(b));
    // As demais tabelas são reconhecidas pelo formato, porque os nomes internos mudam a cada versão.
    let golpes = null, taticas = null, tms = null, arena = null, casas = null;
    const outros = {};   // times da Outland, da Fronteira e de Sinnoh, que ficam fora do arquivo de treinadores
    const guardar = (id, team) => { if (id && team?.[0]?.dex && (!outros[id] || team[0].moves)) outros[id] = { party: team }; };
    for (const [a, fonte] of fontes) {
      if (!/EARTHQUAKE|tm-fire-punch|npcPickMs|case"rampage"/.test(fonte) || /\\/(de|en|es|fr|it|zh-CN)-/.test(a)) continue;
      let mod; try { mod = await import(a); } catch { continue; }
      for (const v of Object.values(mod)) {
        // A função que diz quais casas um golpe acerta, pelo formato dele.
        if (typeof v === 'function' && !casas) { const s = String(v); if (s.includes('"rampage"') && s.includes('"cone"') && s.includes('"homing"') && s.includes('meleeReach')) casas = v; }
        if (!v || typeof v !== 'object') continue;
        if (Array.isArray(v) && Array.isArray(v[0]?.team)) for (const l of v) guardar(l.trainer || l.id, l.team);
        if (v[89]?.key === 'EARTHQUAKE') { if (v[89].category) golpes ??= v; else if (v[89].shape) taticas ??= v; }
        if (v['tm-fire-punch']?.dex && Object.keys(v).length > Object.keys(tms || {}).length) tms = v;
        if (v.arena?.npcPickMs && v.arena.limitMs) arena ??= v.arena;
      }
    }
    for (const [id, team] of Object.entries(globalThis.__timesSinnoh?.() || {})) guardar(id, team);
    return (dados = { times: { ...outros, ...times }, regioes, golpes, taticas, tms, arena, casas, desvioSinnoh });
  }

  const lider = (g, tipo) => ({ retrato: g.portrait || '', ace: g.ace?.dex, tipoPokemon: g.type || '', id: g.trainer, nome: g.name, tipo, cidade: g.city || '', insignia: g.badge || null });

  // ---- Luta contra um líder ----
  // conta: { teto: nível do treinador, faixa: uids com a Faixa do Sensei }
  const SHINY_LIDER = 1.1;   // os shinies dos líderes têm bônus menor que os do jogador (guia do jogo)
  const DESVIO = { gyms: [.1, .14, .18, .22, .26, .3, .34, .38], champion: .6, frontierBrain: .5 };
  const DESVIO_SINNOH = { gyms: [.38, .4, .42, .44, .46, .48, .5, .52], elite: .55 };
  const CEREBRO_FORTE = 4;   // a partir da Lucy, os Cérebros da Fronteira desviam mais
  const TRAVA_LIVRE_MS = 48 * 3600000;   // trocado: 24 h parado no PC, dentro da trava de 72 h

  async function preparar(id) {
    const d = await carregar();
    const time = d.times[id];
    if (!time) throw new Error('líder sem time');
    let desvio = 0;
    const tabela = d.arena?.dodge?.gyms ? d.arena.dodge : DESVIO;
    for (const r of d.regioes) {
      const g = r.gyms.find(x => x.trainer === id), l = (r.league || []).findIndex(x => x.trainer === id);
      const daRegiao = r.id === 'boreal' ? d.desvioSinnoh || DESVIO_SINNOH : { gyms: tabela.gyms, elite: tabela.gyms.at(-1) };
      if (g) desvio = r.id === 'frontier' && g.badge >= CEREBRO_FORTE ? tabela.frontierBrain ?? DESVIO.frontierBrain : daRegiao.gyms[g.badge - 1] ?? daRegiao.gyms.at(-1);
      else if (l >= 0) desvio = l === r.league.length - 1 ? tabela.champion : daRegiao.elite;
    }
    const inimigos = time.party.map(e => {
      // Quem tem Boost tem IV no máximo (guia do jogo). O jogo não diz o IV dos times da Outland e dos três primeiros Cérebros: vale o máximo.
      const iv = e.lab || e.iv == null ? 31 : e.iv > 31 ? Math.round(e.iv * 31 / 255) : e.iv, esp = especieDe(e);
      const stats = comBoost(esp, e.lv, { ivs: Array(6).fill(iv), shiny: e.shiny, labLevel: e.lab }, e.starSign, SHINY_LIDER);
      return { dex: e.dex, lv: e.lv, shiny: !!e.shiny, tipos: esp.types, hp: stats.hp, moves: e.moves?.length ? e.moves : golpesDoNivel(esp, e.lv), lutador: { lv: e.lv, types: esp.types, stats } };
    });
    for (const e of inimigos) e.curas = curasDe(d, e.moves);
    return { d, inimigos, desvio, limite: (d.arena?.limitMs || 180000) / 1000 };
  }
  const golpesDoNivel = (esp, lv) => [...new Set(esp.learnset.filter(([n]) => n <= lv).map(([, m]) => m))].slice(-4);

  // Os golpes de um lado contra um alvo, um a um, tirados da conta de dano do próprio jogo.
  const cacheGolpes = new WeakMap();
  const PARADO_MS = 1500, RECUO = { EFFECT_RECOIL: 1 / 4, EFFECT_DOUBLE_EDGE: 1 / 3, EFFECT_ABSORB: -1 / 2 };   // números do jogo
  // Atributos que o golpe sempre tira de quem usa (Overheat, Close Combat, Superpower...): cada nível a menos vale 2/(2+n).
  function quedaDe(t) {
    const e = [t?.effect || []].flat().find(e => e.kind === 'stage' && e.on === 'self' && e.chance === 100 && Object.values(e.stages || {}).some(n => n < 0));
    return e ? { ms: e.ms || 10000, ...Object.fromEntries(Object.entries(e.stages).filter(([, n]) => n < 0).map(([k, n]) => [k, 2 / (2 - n)])) } : null;
  }
  function golpeEm(d, lutador, alvo, m) {
    let por = cacheGolpes.get(lutador); if (!por) cacheGolpes.set(lutador, por = new Map());
    let la = por.get(alvo); if (!la) por.set(alvo, la = new Map());
    if (la.has(m)) return la.get(m);
    const g = d.golpes?.[m], t = d.taticas?.[m], ritmo = g?.power > 0 ? x().dano(lutador, alvo, [m], { blows: true }) : 0;
    let r = null;
    if (ritmo > 0) {
      const intervalo = x().intervalo?.(lutador.stats.spe, lutador.lv) || 1200, gcd = intervalo, cd = Math.max(gcd, x().recarga?.(m, gcd) || (t?.cd || 0) * 1000);
      const acerto = !g.accuracy ? 1 : t?.dodge ? 1 - (1 - g.accuracy / 100) * 0.5 : g.accuracy / 100;   // o jogo corta pela metade o erro dos que dá para ver
      // Preparo e investida ocupam o Pokémon; Hyper Beam e parecidos ainda deixam parado depois.
      const ocupa = Math.max(intervalo, (t?.cast || 0) * 1000 + (t?.shape === 'dash' ? (t.range || 3) / (t.speed || 16) * 1000 : 0)) + (g.effect === 'EFFECT_RECHARGE' ? PARADO_MS : 0);
      r = { m, gcd: ocupa, cd, acerto: Math.min(1, acerto), crit: 1 / 16, d: ritmo / 1000 * cd / Math.min(1, acerto), fisico: g.category === 'physical', recuo: RECUO[g.effect] || 0, queda: quedaDe(t) };
    }
    la.set(m, r);
    return r;
  }
  // Tempo perdido (ms) quando o líder desvia: no automático, o Pokémon ainda anda atrás dele. O jogo não dá esse número; o do
  // automático foi acertado pelas 10 derrotas seguidas do usuário para o Wallace (desvio de 60%), que a conta dava como vitória.
  const VOLTA = { auto: 1600, manual: 600 };
  const golpesEm = (d, lutador, alvo, moves, esquiva) => moves.map(m => golpeEm(d, lutador, alvo, m)).filter(Boolean).map(g => ({ ...g, esquiva: esquiva(g.m) })).sort((a, b) => b.d * b.acerto - a.d * a.acerto);
  const meusGolpes = (c, lutador, alvo, moves) => golpesEm(c.d, lutador, alvo, moves, m => (c.d.taticas?.[m]?.dodge ? c.desvio : 0)).map(g => ({ ...g, volta: c.manual ? VOLTA.manual : VOLTA.auto }));
  // Para comparar golpes: sem o tempo perdido nos desvios, que é estimativa nossa e favorecia golpe fraco de perto.
  const danoMeu = (c, lutador, alvo, moves) => luta.ritmo(meusGolpes(c, lutador, alvo, moves).map(g => ({ ...g, volta: 0 })), true);
  // Golpes de cura, com a recarga que valem nas batalhas. A chuva, o sol e afins não entram na conta.
  const curasDe = (d, moves) => moves.map(m => d.golpes?.[m]?.key).filter(k => k && k !== 'SWALLOW' && (d.arena?.battleHeals?.moves || []).includes(k))
    .map(k => ({ parte: k === 'REST' ? 1 : k === 'LIFE_DEW' ? 0.25 : 0.5, cd: (d.arena.battleCd?.[k] || 30) * 1000 }));

  // No MANUAL dá para sair dos golpes que marcam o chão antes de cair. Conta só os que avisam a tempo de reagir e dar um
  // passo; os que grudam ou caem em cima do alvo (U-turn, Close Combat, Brave Bird, Magnet Bomb) não têm como evitar.
  // A chance é uma suposição nossa, de quem joga com atenção sem ser perfeito: o jogo não tem esse número.
  const MANUAL = { aviso: 0.4, chance: 0.4, passo: 500 };
  const daParaSair = (d, m) => { const t = d.taticas?.[m]; return !!t?.dodge && !t.follow && !t.stick && t.cast >= MANUAL.aviso && d.golpes?.[m]?.power > 0; };
  const golpesDele = (c, e, lutador) => golpesEm(c.d, e.lutador, lutador, e.moves, m => (c.manual && daParaSair(c.d, m) ? MANUAL.chance : 0)).map(g => ({ ...g, passo: MANUAL.passo }));
  function combatente(c, p, lv = p.lv, starSign = p.starSign) {
    const esp = especieDe(p);
    if (!esp) return null;
    const stats = comBoost(esp, lv, p, starSign);
    const lutador = { lv, types: esp.types, stats }, moves = p.moves || [];
    return { uid: p.uid, dex: p.dex, hp: stats.hp, curas: curasDe(c.d, moves), contra: c.inimigos.map(e => {
      const golpes = meusGolpes(c, lutador, e.lutador, moves), sofre = golpesDele(c, e, lutador);
      return { golpes, sofre, meu: luta.ritmo(golpes), dele: luta.ritmo(sofre) };
    }) };
  }
  // Quem pode entrar: até o nível do treinador (ou com a Faixa) e fora da trava de troca.
  function separar(pokes, conta) {
    const fora = { nivel: 0, trava: 0 }, podem = [];
    for (const p of pokes) {
      if (p.tradeHold && p.tradeHold - TRAVA_LIVRE_MS > Date.now()) { fora.trava++; continue; }
      if (p.lv > conta.teto) {
        if (conta.faixa.includes(p.uid)) podem.push({ ...p, lv: conta.teto, starSign: 0 }); else fora.nivel++;
        continue;
      }
      podem.push(p);
    }
    return { podem, fora };
  }

  // Quatro respostas: com os golpes de hoje ou com os certos para este líder, no automático ou no manual.
  const PASSA = 0.8, ARRISCADO = 0.5;
  const organizar = (c, lista, leve) => luta.organizar(lista.map(p => combatente(c, p)).filter(Boolean), c.inimigos, { limite: c.limite, escolhe: !!c.manual, leve });
  async function lutar(id, pokes, conta, permite = []) {
    const c = await preparar(id), cm = { ...c, manual: true }, { podem, fora } = separar(pokes, conta);
    if (!c.d.golpes) throw new Error('não achei a tabela de golpes no jogo');
    const meus = podem.map(p => combatente(c, p)).filter(Boolean), porUid = new Map(podem.map(p => [p.uid, p]));
    const reps = new Map(), rep = (p) => { if (!reps.has(p.uid)) reps.set(p.uid, repertorio(c.d, p)); return reps.get(p.uid); };
    // O time do automático também serve no manual: vale o que tiver mais chance.
    const outraVez = (cc, r, moves) => ({ ...r, ...luta.simular(r.time.map(m => combatente(cc, { ...porUid.get(m.uid), moves: moves?.get(m.uid) || porUid.get(m.uid).moves })), c.inimigos, { limite: c.limite, escolhe: !!cc.manual, n: 400, semente: 99 }) });
    const auto = organizar(c, podem), hoje = { auto, manual: maisForte(organizar(cm, podem), outraVez(cm, auto)) };
    const treinados = comGolpesCertos(c, podem, permite, rep), certos = {}, faltam = {}, golpes = { hoje: new Map(podem.map(p => [p.uid, p.moves || []])) };
    for (const [modo, cc] of [['auto', c], ['manual', cm]]) {
      const r = ajustarGolpes(cc, porUid, treinados, rep), usa = r.plano.chance >= hoje[modo].chance - 0.01 && hoje[modo].chance >= 0.02 || r.plano.chance > hoje[modo].chance + 0.02 || (hoje[modo].chance < 0.02 && r.plano.derrubados > hoje[modo].derrubados + 0.1);
      certos[modo] = usa ? r.plano : hoje[modo]; golpes[modo] = usa ? r.moves : golpes.hoje; faltam[modo] = usa ? r.faltam : null;
    }
    const mesmo = outraVez(cm, certos.auto, golpes.auto);
    if (mesmo.chance > certos.manual.chance) { certos.manual = mesmo; golpes.manual = golpes.auto; faltam.manual = faltam.auto; }
    // faltam: as trocas que já bastam para passar; as outras só aumentam a chance. Sem ela (ainda é derrota), nenhuma é marcada.
    const comGolpes = (r, moves, falta) => ({ ...publico(r, c), marcado: !!falta, passos: r.time.map((m, i) => ({ uid: m.uid, ...papel(m, c, r.caiu[i]), golpes: moves.get(m.uid).filter(g => c.d.golpes[g]).map(rep(porUid.get(m.uid)).mostrar).map((o, k) => ({ ...o, falta: !!falta?.get(m.uid)?.includes(moves.get(m.uid).filter(g => c.d.golpes[g])[k]) })),
      sai: (porUid.get(m.uid).moves || []).filter(g => c.d.golpes[g] && !moves.get(m.uid).includes(g)).map(g => c.d.golpes[g].name) })) });
    return { planos: { hoje: { auto: comGolpes(hoje.auto, golpes.hoje), manual: comGolpes(hoje.manual, golpes.hoje) }, certos: { auto: comGolpes(certos.auto, golpes.auto, faltam.auto), manual: comGolpes(certos.manual, golpes.manual, faltam.manual) } },
      fora, limite: c.limite, chanceManual: MANUAL.chance, inimigos: c.inimigos.map((e, j) => ({ dex: e.dex, lv: e.lv, shiny: e.shiny, tipos: e.tipos,
      sair: e.moves.filter(m => daParaSair(c.d, m)).map(m => ({ nome: c.d.golpes[m].name, tipo: c.d.golpes[m].type, fisico: c.d.golpes[m].category === 'physical' })),
      contra: meus.map(m => {
        const { meu, dele } = m.contra[j], vencer = meu > 0 ? e.hp / meu : Infinity, cair = dele > 0 ? m.hp / dele : Infinity;
        return { uid: m.uid, nota: vencer === Infinity ? 0 : Math.min(99, cair / vencer) };
      }).sort((a, b) => b.nota - a.nota).slice(0, 3) })) };
  }

  const maisForte = (a, b) => (a.chance - b.chance || a.derrubados - b.derrubados) > 0 ? a : b;
  // O que a tela recebe de um plano: a chance e, de cada Pokémon, contra quem ele leva vantagem.
  const publico = (r, c) => ({ chance: r.chance, passa: r.chance >= PASSA, arriscado: r.chance >= ARRISCADO, derrubados: r.derrubados, total: c.inimigos.length, tempo: r.tempo });
  const vantagem = (m, e, j) => (m.contra[j].meu > 0 ? (m.hp / Math.max(1e-9, m.contra[j].dele)) / (e.hp / m.contra[j].meu) : 0);
  const papel = (m, c, media) => ({ media, contra: c.inimigos.map((e, j) => ({ j, v: vantagem(m, e, j) })).filter(o => o.v >= 1).sort((a, b) => b.v - a.v).map(o => o.j) });
  const serve = (d, m) => d.golpes[m]?.power > 1 && !FORA.includes(d.golpes[m].effect);
  const podeUsar = (c, p, r, permite) => [...r.sabe].filter(([m, lv]) => lv <= p.lv && !(r.porTm.has(m) && !permite.includes(r.porTm.get(m))) && serve(c.d, m)).map(([m]) => m);
  // Os golpes que mais ferem estes inimigos, entre os que ele pode ter. Se os de hoje já são tão bons, ficam.
  function golpesContra(c, p, inimigos, permite, r) {
    const lutador = montar(p).lutador, lista = podeUsar(c, p, r, permite), hoje = p.moves || [];
    const peso = (moves) => inimigos.reduce((a, e) => a + Math.log1p(danoMeu(c, lutador, e.lutador, moves) * 6 / e.hp), 0);
    if (!lista.length) return hoje;
    const moves = comLadoForte(c.d, r.o.forte, lista, peso, (l) => trocar(peso, escolher(peso, l, 9), l));
    for (const m of hoje) if (moves.length < 4 && !moves.includes(m)) moves.push(m);   // vaga livre: fica com o que já tem
    return hoje.length && peso(hoje) >= peso(moves) ? hoje : moves;
  }
  // Testar golpes é caro: antes, uma peneira com o dano de cada um se soubesse tudo o que pode aprender.
  function comGolpesCertos(c, podem, permite, rep) {
    const validos = podem.filter(p => montar(p));
    const teto = validos.map(p => combatente(c, { ...p, moves: podeUsar(c, p, rep(p), permite) }));
    const fica = new Set(luta.filtrar(teto, c.inimigos).map(m => m.uid));
    return validos.map(p => (fica.has(p.uid) ? { ...p, moves: golpesContra(c, p, c.inimigos, permite, rep(p)) } : p));
  }
  // Escolhe o time com os golpes ideais e descobre quais trocas já bastam para passar.
  // Relembrar gasta Escama Coração, que é rara: parte dos golpes de hoje e põe um novo por vez, só até bastar.
  function ajustarGolpes(c, original, treinados, rep) {
    const novo = new Map(treinados.map(p => [p.uid, p])), r = organizar(c, treinados), moves = new Map(r.time.map(m => [m.uid, novo.get(m.uid).moves || []]));
    const lutas = (n, semente) => luta.simular(time, c.inimigos, { limite: c.limite, escolhe: !!c.manual, n, semente });
    let time = r.time, faltam = null;
    // Golpe de cura não causa dano, então a escolha não o vê: entra no lugar do mais fraco quando ganha mais lutas.
    for (const { uid } of r.time) {
      const p = original.get(uid), atuais = moves.get(uid), curas = [...rep(p).sabe].filter(([m, lv]) => lv <= p.lv && !rep(p).porTm.has(m) && curasDe(c.d, [m]).some(o => o.parte === 0.5)).map(([m]) => m);
      const cura = curas.find(m => (p.moves || []).includes(m)) ?? curas[0];
      if (!cura || curasDe(c.d, atuais).length) continue;
      const lutador = montar(p).lutador, peso = (l) => c.inimigos.reduce((a, e) => a + Math.log1p(danoMeu(c, lutador, e.lutador, l) * 6 / e.hp), 0);
      const l = [...(atuais.length < 4 ? atuais : atuais.map((_, i) => atuais.toSpliced(i, 1)).reduce((a, b) => (peso(b) > peso(a) ? b : a))), cura];
      const antes = lutas(200, 5), com = time;
      time = time.map(m => (m.uid === uid ? combatente(c, { ...p, moves: l }) : m));
      const agora = lutas(200, 5);
      if (agora.chance + agora.derrubados / 50 > antes.chance + antes.derrubados / 50 + 0.02) moves.set(uid, l); else time = com;
    }
    // Troca que quase não muda nada não paga a Escama Coração: volta o golpe de hoje se o dano cai menos de 12% e a chance se mantém.
    for (const { uid } of r.time) {
      const p = original.get(uid), hoje = p.moves || [], lutador = montar(p).lutador;
      const dano = (l) => Math.expm1(c.inimigos.reduce((s, e) => s + Math.log1p(danoMeu(c, lutador, e.lutador, l) * 6 / e.hp), 0) / c.inimigos.length);
      const cheio = dano(moves.get(uid));
      for (;;) {
        const l = moves.get(uid), voltas = l.flatMap((m, i) => (hoje.includes(m) || curasDe(c.d, [m]).length ? [] : hoje.filter(v => !l.includes(v) && serve(c.d, v)).map(v => l.with(i, v))));
        if (!voltas.length) break;
        const melhor = voltas.map(v => ({ v, d: dano(v) })).reduce((x, y) => (y.d > x.d ? y : x));
        if (melhor.d < cheio * 0.88) break;
        const antes = time, chance = lutas(200, 5).chance;
        time = time.map(m => (m.uid === uid ? combatente(c, { ...p, moves: melhor.v }) : m));
        if (lutas(200, 5).chance < chance - 0.03) { time = antes; break; }
        moves.set(uid, melhor.v);
      }
    }
    const ideal = time;
    if (lutas(200, 5).chance >= 0.15) {
      faltam = new Map();
      const alvo = Math.min(PASSA + 0.03, lutas(200, 5).chance - 0.03);
      for (const { uid } of r.time) {
        const p = original.get(uid), certos = moves.get(uid), lutador = montar(p).lutador;
        const peso = (l) => c.inimigos.reduce((a, e) => a + Math.log1p(danoMeu(c, lutador, e.lutador, l) * 6 / e.hp), 0);
        let atual = p.moves || [];
        while (certos.some(m => !atual.includes(m))) {
          const antes = time;
          time = time.map(m => (m.uid === uid ? combatente(c, { ...p, moves: atual }) : m));
          if (lutas(200, 5).chance >= alvo) break;
          time = antes;
          const opcoes = certos.filter(m => !atual.includes(m)).flatMap(m => (atual.length < 4 ? [[...atual, m]] : atual.map((v, i) => (certos.includes(v) ? null : atual.with(i, m))).filter(Boolean)));
          if (!opcoes.length) break;
          atual = opcoes.map(l => ({ l, v: peso(l) })).reduce((a, b) => (b.v > a.v ? b : a)).l;
        }
        faltam.set(uid, atual.filter(m => !(p.moves || []).includes(m)));
      }
    }
    time = ideal;
    return { plano: { ...r, time, ...lutas(400, 99) }, moves, faltam };
  }

  // Nível: o menor em que passa com segurança; sem isso, o menor em que ganha mais do que perde.
  const nivelSeguro = (de, ate, tentar) => luta.menorNivel(de, ate, n => tentar(n).chance >= PASSA) || luta.menorNivel(de, ate, n => tentar(n).chance >= ARRISCADO);

  // A partir de que nível o time vence no automático, com os golpes de hoje. Quem já passa do nível fica como está.
  async function nivel(id, pokes, conta) {
    const c = await preparar(id), { podem } = separar(pokes, conta), feitos = new Map();
    const tentar = (lv, leve = true) => { const k = lv + ':' + leve; if (!feitos.has(k)) feitos.set(k, luta.organizar(podem.map(p => combatente(c, p, Math.max(lv, p.lv))).filter(Boolean), c.inimigos, { limite: c.limite, leve })); return feitos.get(k); };
    if (!podem.length) return { lv: null };
    let lv = nivelSeguro(Math.min(...podem.map(p => p.lv)), 1000, tentar), r = tentar(lv || 1000, false);
    // A busca usa poucas lutas, para ser rápida: confere com mais e sobe um pouco enquanto não for seguro.
    for (let k = 0; lv && k < 6 && r.chance < PASSA && lv < 1000; k++) { lv = Math.min(1000, lv + Math.ceil(lv * 0.02)); r = tentar(lv, false); }
    return { lv, plano: { ...publico(r, c), passos: r.time.map((m, i) => ({ uid: m.uid, ...papel(m, c, r.caiu[i]) })) } };
  }

  // ---- O que comprar ----
  let arvore = null;
  // Espécies que aparecem nas caçadas, mais as evoluções delas; e o nível mínimo de cada evolução.
  function especies() {
    if (arvore) return arvore;
    const antes = new Map(), minimo = new Map(), lista = new Set();
    for (let i = 1; i <= 1000; i++) for (const ev of x().especie(i)?.evolutions || []) if (!antes.has(ev.into)) antes.set(ev.into, { dex: i, lv: /^level/.test(ev.method) ? Number(ev.param) || 1 : 1 });
    const nivelMinimo = (dex) => { if (!minimo.has(dex)) { minimo.set(dex, 1); const a = antes.get(dex); if (a) minimo.set(dex, Math.max(a.lv, nivelMinimo(a.dex))); } return minimo.get(dex); };
    const juntar = (dex) => { if (lista.has(dex) || !x().especie(dex)) return; lista.add(dex); for (const ev of x().especie(dex).evolutions || []) juntar(ev.into); };
    for (const h of window.__mapa.hunts) for (const s of h.slots || []) juntar(s.dex);
    return (arvore = { lista: [...lista], antes, nivelMinimo });
  }
  const FORA = ['EFFECT_EXPLOSION', 'EFFECT_DREAM_EATER', 'EFFECT_SNORE', 'EFFECT_OHKO', 'EFFECT_FOCUS_PUNCH', 'EFFECT_FALSE_SWIPE'];
  // Golpes que a espécie aprende por nível (contando as pré-evoluções) ou por TM: { golpe: nível mínimo }.
  function aprende(c, dex) {
    const sabe = new Map();
    for (let d = dex, n = 0; d && n < 4; d = especies().antes.get(d)?.dex, n++) for (const [lv, m] of x().especie(d).learnset) sabe.set(m, Math.min(lv, sabe.get(m) ?? Infinity));
    const porTm = new Map();   // golpe que só vem por item: 'TM' ou 'HM'
    for (const [item, t] of Object.entries(c.d.tms || {})) if (t.dex.includes(dex) && (!sabe.has(t.move) || porTm.has(t.move))) { sabe.set(t.move, 1); porTm.set(t.move, item.startsWith('hm-') ? 'HM' : 'TM'); }
    return { sabe, porTm };
  }
  // Pokémon de compra: IVs medianos e natureza neutra, para a sugestão valer para quase qualquer anúncio.
  const IV_COMPRA = 15;
  // Até quatro golpes, um por vez, sempre o que mais melhora a nota do conjunto.
  function escolher(nota, lista, quantos, extra = () => 1) {
    let opcoes = lista.map(m => ({ m, p: nota([m]) * extra(m) })).filter(o => o.p > 0).sort((a, b) => b.p - a.p).slice(0, quantos).map(o => o.m);
    const moves = [];
    while (moves.length < 4 && opcoes.length) {
      const antes = moves.length ? nota(moves) : 0;
      const { m, p } = opcoes.map(o => ({ m: o, p: antes + (nota([...moves, o]) - antes) * extra(o) })).reduce((a, b) => (b.p > a.p ? b : a));
      if (moves.length && p < antes * 1.003) break;
      moves.push(m); opcoes = opcoes.filter(o => o !== m);
    }
    return moves;
  }
  // Troca um golpe por vez enquanto melhorar: com mais opções, o resultado nunca piora por causa da ordem da escolha.
  function trocar(nota, moves, lista) {
    let atual = [...moves], valor = nota(atual);
    for (let volta = 0; volta < 8; volta++) {
      let melhor = null;
      for (const m of lista) if (!atual.includes(m)) for (let i = 0; i < Math.min(4, atual.length + 1); i++) {
        const novo = [...atual]; novo[i] = m;
        const v = nota(novo);
        if (v > (melhor?.v ?? valor * 1.003)) melhor = { v, novo };
      }
      if (!melhor) break;
      atual = melhor.novo; valor = melhor.v;
    }
    return atual;
  }
  // Atacante físico ou especial, pelos atributos da espécie; parecido nos dois (menos de 15%) é misto e usa qualquer um.
  const ladoForte = (dex) => ladoDe(x().especie(dex));
  function ladoDe(esp) {
    const { atk, spa } = esp.base;
    return atk >= spa * 1.15 ? 'physical' : spa >= atk * 1.15 ? 'special' : null;
  }
  // O dano já usa o atributo certo de cada golpe. Ainda assim, golpe do lado fraco só entra se melhorar o conjunto em 25%.
  const GANHO_MISTO = 1.25;
  function comLadoForte(d, forte, lista, nota, escolha) {
    const livre = escolha(lista);
    if (!forte || livre.every(m => d.golpes[m].category === forte)) return livre;
    const puro = escolha(lista.filter(m => d.golpes[m].category === forte));
    return puro.length && nota(livre) < nota(puro) * GANHO_MISTO ? puro : livre;
  }
  function deCompra(c, dex, shiny, teto, prontos, permite) {
    const esp = x().especie(dex), piso = especies().nivelMinimo(dex);
    if (piso > teto) return null;
    const ivs = Array(6).fill(IV_COMPRA), stats = x().atributos(esp, teto, ivs, 0, shiny, 0), lutador = { lv: teto, types: esp.types, stats };
    const { sabe, porTm } = aprende(c, dex);
    // Golpe de TM ou HM custa a mais: nas compras, só entra quando ajuda de verdade. No ranking, "permite" diz quais valem.
    const extra = (m) => (porTm.has(m) && !permite ? 0.85 : 1);
    // Nas compras o que importa é derrubar o líder a tempo, por isso o teto; no ranking, dano a mais sempre conta um pouco.
    const valor = (f) => (permite ? Math.log1p(f) : Math.min(1, f));
    const peso = (moves) => c.inimigos.reduce((a, e) => a + valor(danoMeu(c, lutador, e.lutador, moves) * 6 / e.hp), 0);
    // Golpes já escolhidos pelo ranking meta: servem para tudo, não só para este líder.
    if (prontos?.length && prontos.every(m => sabe.get(m) <= teto)) return { uid: 'meta:' + dex, dex, shiny, ivs, nature: 0, starSign: 0, moves: prontos, lv: teto, piso: Math.max(piso, ...prontos.map(m => sabe.get(m))), porTm };
    const opcoes = [...sabe].filter(([m, lv]) => lv <= teto && !(permite && porTm.has(m) && !permite.includes(porTm.get(m))) && c.d.golpes[m]?.power > 1 && !FORA.includes(c.d.golpes[m].effect)).map(([m]) => m);
    const moves = comLadoForte(c.d, ladoForte(dex), opcoes, peso, (lista) => escolher(peso, lista, 9, extra));
    if (!moves.length) return null;
    return { uid: 'compra:' + dex + (shiny ? 's' : ''), dex, shiny, ivs, nature: 0, starSign: 0, moves, lv: teto, piso: Math.max(piso, ...moves.map(m => sabe.get(m))), porTm };
  }

  // ---- Os mais fortes no geral ("meta") ----
  // Três notas de 0 a 100, com as contas do próprio jogo e todos shiny, com os mesmos IVs e no mesmo nível do que enfrentam:
  // farm (XP/h nas caçadas do nível, com golpes de caça, descontando quem apanha demais), ginásios (quanto de cada time derruba sozinho) e PvP (um contra um entre eles).
  // O 350 cobre a Fronteira; o 450 e o 495, Sinnoh inteira. A Outland fica fora daqui e tem nota própria: lá os selvagens
  // batem 4x mais forte (window.__cacada, em hunts-calculo.js), e aguentar vale tanto quanto matar rápido.
  const NIVEIS_FARM = [150, 250, 350, 450, 495], APERTO = 0.55, BANDO = 4, DESVIO_PVP = 0.6;   // o desvio é o da Arena Ranqueada
  // Farm na Outland: três faixas de nível, com o Pokémon a 85% do nível da caçada, que é como se chega lá (254 numa de 300),
  // e com a Calmaria da Fenda e o X Total ligados, como nas Hunts. Vale a média das 5 melhores caçadas de cada um em cada
  // faixa: ninguém precisa caçar onde vai mal.
  const FAIXAS_OUTLAND = [[300, 330], [330, 365], [365, 401]], APERTO_OUTLAND = 0.85, MELHORES = 5, DANO_SEGURO = 0.25;
  function farmOutland(d, lista, permite) {
    if (!window.__pk.outland?.()?.fury || !window.__cacada) return false;
    for (const o of lista) o.outland = 0;
    for (const [de, ate] of FAIXAS_OUTLAND) {
      const hunts = window.__mapa.hunts.filter(h => h.region === 'outland' && h.recLv >= de && h.recLv < ate);
      if (!hunts.length) continue;
      const lv = Math.round(soma(hunts.map(h => h.recLv)) / hunts.length), bichos = [...new Set(hunts.flatMap(h => h.slots.filter(s => s.on === h.table).map(s => s.dex)))].filter(dex => x().especie(dex));
      const campo = { lv, hunts, presas: bichos.filter((_, i) => i % Math.ceil(bichos.length / 12) === 0).map(dex => noNivel(dex, lv)), aperto: APERTO_OUTLAND, seguro: DANO_SEGURO, conta: (p, h) => window.__cacada(p, h, lv, { xp: 1, drop: 1 }, ['calmaria', 'xtotal']) };
      const notas = lista.map(o => {
        const { fica } = melhorCaca(d, o, noNivel(o.dex, lv), campo, lv, permite);
        if (!fica.total) return 0;
        o.cacaOutland = fica.moves;
        const ordem = fica.rende.map((v, i) => ({ v, h: hunts[i] })).sort((a, b) => b.v - a.v).slice(0, MELHORES);
        // Para mostrar: a melhor que não arrisca o Pokémon; se todas arriscam, a melhor delas.
        const p = { ...o.p, moves: fica.moves, lv: Math.round(lv * APERTO_OUTLAND) }, onde = ordem.map(({ h }) => ({ nome: h.name, niveis: h.levels, dano: campo.conta(p, h).hurt }));
        (o.ondeOutland ||= []).push(onde.find(q => q.dano <= DANO_SEGURO) || onde[0]);
        return soma(ordem.map(q => q.v)) / MELHORES;
      });
      const maior = Math.max(1, ...notas);
      lista.forEach((o, i) => { o.outland += notas[i] / maior / FAIXAS_OUTLAND.length; });
    }
    return true;
  }
  async function meta(permite) {
    const d = await carregar();
    if (!d.golpes) throw new Error('não achei a tabela de golpes no jogo');
    const lideres = [];
    for (const r of d.regioes) for (const g of [...(r.gyms || []), ...(r.league || [])]) if (d.times[g.trainer]?.party) lideres.push(await preparar(g.trainer));
    const todos = lideres.flatMap(l => l.inimigos);
    // Uma amostra variada, no mesmo nível, para escolher golpes que servem para tudo.
    const amostra = todos.filter((_, i) => i % Math.ceil(todos.length / 24) === 0);
    const NIVEL = 500, finais = especies().lista.filter(dex => !(x().especie(dex).evolutions || []).some(ev => x().especie(ev.into)));
    const alvos = amostra.map(e => { const l = noNivel(e.dex, NIVEL); return { hp: l.stats.hp, lutador: l }; });
    // "permite" são os golpes de item que valem: [] (padrão, só os aprendidos por nível), ['TM'], ['HM'] ou os dois.
    const lista = finais.map(dex => deCompra({ d, inimigos: alvos, desvio: 0.4 }, dex, true, NIVEL, null, permite)).filter(Boolean).map(p => ({ dex: p.dex, moves: p.moves, p }));
    for (const o of lista) o.ginasios = lideres.reduce((a, c) => {
      const lvs = c.inimigos.map(e => combatente({ ...c, inimigos: [e] }, o.p, e.lv));
      const r = luta.planejar([{ uid: 'x', dex: o.dex, hp: 1, contra: lvs.map(m => ({ meu: m.contra[0].meu, dele: m.contra[0].dele / m.hp })) }], c.inimigos, { limite: c.limite });
      return a + r.progresso / c.inimigos.length;
    }, 0) / lideres.length;
    // PvP: na segunda volta, vencer quem vence muito vale mais.
    const corpos = lista.map(o => noNivel(o.dex, NIVEL)), n = lista.length;
    const dano = lista.map((o, i) => corpos.map(alvo => danoMeu({ d, desvio: DESVIO_PVP }, corpos[i], alvo, o.moves) / alvo.stats.hp));
    // Chance de vencer: luta parelha vale perto de meio ponto, porque crítico e desvio decidem; vantagem grande vale quase um.
    const chance = (i, j) => { const a = dano[i][j] ** 3, b = dano[j][i] ** 3; return a + b > 0 ? a / (a + b) : 0.5; };
    const ganha = lista.map((_, i) => lista.map((_, j) => chance(i, j)));
    let peso = Array(n).fill(1);
    for (let volta = 0; volta < 2; volta++) {
      const soma = peso.reduce((a, b) => a + b, 0);
      lista.forEach((o, i) => { o.pvp = peso.reduce((a, w, j) => a + (j === i ? 0 : w * ganha[i][j]), 0) / (soma - peso[i]); });
      peso = lista.map(o => o.pvp ** 2 + 0.01);
    }
    // Farm: cada um com os golpes que matam mais rápido nas caçadas do nível, e não com os de duelo. Nos bandos, quem
    // decide é o golpe em área, que o jogo soma por alvo atingido; por isso testa um conjunto de área e um de alvo único.
    // No próprio nível quase todos batem no limite de nascimento dos selvagens e empatam: a conta é feita com o Pokémon
    // a 55% do nível da caçada (APERTO), onde a diferença aparece.
    for (const o of lista) { o.farm = 0; o.sabe = aprende({ d }, o.dex).sabe; o.forte = ladoForte(o.dex); }
    for (const lv of NIVEIS_FARM) {
      const campo = cacadasDoNivel(lv, true), { hunts } = campo;
      const xp = lista.map(o => {
        const { fica } = melhorCaca(d, o, noNivel(o.dex, lv), campo, lv, permite);
        if (!fica.total) return hunts.map(() => 0);
        o.caca = fica.moves;
        return fica.rende;
      });
      // Cada caçada vale o mesmo: a nota é o quanto rende perto do melhor Pokémon para ela.
      hunts.forEach((_, k) => {
        const maior = Math.max(1, ...xp.map(r => r[k]));
        lista.forEach((o, i) => { o.farm += xp[i][k] / maior / hunts.length / NIVEIS_FARM.length; });
      });
    }
    const temOutland = farmOutland(d, lista, permite);
    const maximo = (k) => Math.max(1e-9, ...lista.map(o => o[k]));
    const tetos = { outland: temOutland ? maximo('outland') : 1, farm: maximo('farm'), ginasios: maximo('ginasios'), pvp: maximo('pvp') };
    return lista.map(({ dex, moves, ...o }) => {
      const notas = { farm: Math.round(o.farm / tetos.farm * 100), ginasios: Math.round(o.ginasios / tetos.ginasios * 100), pvp: Math.round(o.pvp / tetos.pvp * 100), outland: temOutland ? Math.round(o.outland / tetos.outland * 100) : null };
      return { dex, moves, tipos: x().especie(dex).types, ataque: ladoForte(dex) || 'misto', golpes: moves.map(m => ficha(d, dex, o, m)),
        golpesFarm: (o.caca || moves).map(m => ficha(d, dex, o, m)), golpesOutland: (o.cacaOutland || o.caca || moves).map(m => ficha(d, dex, o, m)), ondeOutland: o.ondeOutland || [], notas, nota: Math.round((notas.farm + notas.ginasios + notas.pvp) / 3) };
    }).sort((a, b) => b.nota - a.nota);
  }
  // Tudo o que a tela mostra de um golpe: de onde vem, força, recarga e quanto do bando ele pega.
  const ficha = (d, dex, o, m) => ({ id: m, nome: d.golpes[m].name, tipo: d.golpes[m].type, tm: o.p.porTm.get(m) || null, area: pegaArea(m), poder: d.golpes[m].power, fisico: d.golpes[m].category === 'physical',
    recarga: d.taticas?.[m]?.cd ?? null, bando: pegaArea(m) ? Math.round(cobertura(d, m) * 100) : null, nv: o.sabe.get(m), fraco: !!o.forte && d.golpes[m].category !== o.forte, antes: !o.p.porTm.has(m) && !x().especie(dex).learnset.some(l => l[1] === m) });
  // As caçadas em volta de um nível e uma amostra dos selvagens delas.
  function cacadasDoNivel(lv, semOutland) {
    const doNivel = window.__mapa.hunts.filter(h => !(semOutland && h.region === 'outland') && h.recLv >= lv - 50 && h.recLv <= lv + 8);
    const hunts = doNivel.filter((_, i) => i % Math.ceil(doNivel.length / 25) === 0);   // amostra, para não demorar
    const bichos = [...new Set(hunts.flatMap(h => h.slots.filter(s => s.on === h.table).map(s => s.dex)))].filter(dex => x().especie(dex));
    return { lv, hunts, presas: bichos.filter((_, i) => i % Math.ceil(bichos.length / 12) === 0).map(dex => noNivel(dex, lv)) };
  }
  const soma = (l) => l.reduce((a, b) => a + b, 0);
  // Os melhores golpes de caça de um Pokémon ("o") nas caçadas do campo. "sabeAte" é o nível que limita o que ele aprende.
  // "conta" troca a conta da caçada (a da Outland), "aperto" o nível do Pokémon e "seguro" a vida que pode perder por abate.
  function melhorCaca(d, o, eu, { lv, hunts, presas, conta, aperto: apertoCampo = APERTO, seguro = 0.5 }, sabeAte, permite) {
    const caca = (moves, aperto) => { const f = rendimento(d, eu, presas, moves); return hunts.map(h => { try {
      const p = { ...o.p, moves, lv: Math.max(1, Math.round(lv * aperto)) }, r = conta ? conta(p, h) : globalThis.__pk.calcular(p, h, lv, { xp: 1, drop: 1 });
      // O jogo dá o mesmo alcance a toda área; aqui o tempo por selvagem é refeito com as casas que cada golpe pega.
      const ttk = Math.max(Math.min(2.6, r.ttk), 1.4 + (r.ttk - 1.4) / f);
      return r.xpHour * r.ttk / ttk * Math.min(1, seguro / (r.hurt * ttk / r.ttk)) || 0;
    } catch { return 0; } }); };
    const melhorDo = (lado) => [true, false].map(area => {
      const moves = golpesDeCaca(d, o, eu, presas, sabeAte, area, permite, lado), rende = moves.length ? caca(moves, apertoCampo) : [];
      return { moves, rende, total: soma(rende) };
    }).reduce((a, b) => (b.total > a.total ? b : a));
    let fica = melhorDo(null);
    // Golpe do lado fraco só entra se render 10% a mais de XP/h com o Pokémon no nível da caçada, que é o caso comum.
    if (o.forte && fica.moves.some(m => d.golpes[m].category !== o.forte)) {
      const puro = melhorDo(o.forte);
      if (puro.total && soma(caca(fica.moves, 1)) < soma(caca(puro.moves, 1)) * GANHO_MISTO) fica = puro;
    }
    return { fica, caca };
  }

  // ---- Golpes ideais de um Pokémon que a conta já tem ----
  // Mesma escolha do ranking, mas com o Pokémon de verdade (nível, IVs, natureza, Boost, estrelas e forma). Entra o que ele
  // sabe hoje, o que relembra (por nível, contando as pré-evoluções, e TM/HM que já soube) e, se "permite" deixar, TM e HM novos.
  function repertorio(d, p) {
    const { sabe, porTm } = aprende({ d }, p.dex);
    const atuais = (p.moves || []).filter(m => d.golpes[m]), sabia = (p.tmMoves || []).filter(m => d.golpes[m] && !atuais.includes(m));
    const itens = new Map(porTm);   // a origem que a tela mostra
    for (const m of [...atuais, ...sabia]) { sabe.set(m, Math.min(p.lv, sabe.get(m) ?? p.lv)); porTm.delete(m); }
    const o = { dex: p.dex, p: { ...p, porTm }, sabe, forte: ladoDe(especieDe(p)) };
    const mostrar = (m) => ({ ...ficha(d, p.dex, o, m), tm: itens.get(m) || null, status: !(d.golpes[m].power > 0), tem: atuais.includes(m), sabia: sabia.includes(m) });
    return { sabe, porTm, atuais, o, mostrar };
  }
  async function golpesDe(p, permite) {
    const d = await carregar(), m0 = montar(p);
    if (!d.golpes) throw new Error('não achei a tabela de golpes no jogo');
    if (!m0) throw new Error('não achei esse Pokémon no jogo');
    const eu = m0.lutador, r = repertorio(d, p), { atuais, o, mostrar } = r;
    const deDano = atuais.filter(m => serve(d, m));

    // Farm: as caçadas do nível dele; se não há nenhuma (o jogo tem um vão depois do 700), as mais altas abaixo dele.
    const perto = Math.max(...window.__mapa.hunts.map(h => h.recLv || 0).filter(n => n <= p.lv + 8), 1);
    const campo = cacadasDoNivel(perto < p.lv - 50 ? perto : p.lv);
    let farm = [], ganhoFarm = null;
    if (campo.hunts.length) {
      const { fica, caca } = melhorCaca(d, o, eu, campo, p.lv, permite);
      const rende = (moves, aperto) => (moves.length ? soma(caca(moves, aperto)) : 0);
      farm = fica.moves;
      const hoje = rende(deDano, 1), ideal = rende(farm, 1);
      // Os de hoje já são tão bons quanto os escolhidos: não vale trocar.
      if (hoje >= ideal && rende(deDano, APERTO) >= fica.total) farm = deDano;
      ganhoFarm = hoje > 0 ? Math.max(0, (farm === deDano ? hoje : ideal) / hoje - 1) : null;
    }

    // Ginásios: uma amostra dos Pokémon de todos os líderes, no nível dele, com a chance média de desvio.
    const times = d.regioes.flatMap(r => [...(r.gyms || []), ...(r.league || [])]).flatMap(g => d.times[g.trainer]?.party || []);
    const alvos = times.filter((_, i) => i % Math.ceil(times.length / 24) === 0).map(e => noNivel(e.dex, p.lv));
    const c = { d, desvio: 0.4 };
    const peso = (moves) => alvos.reduce((a, e) => a + Math.log1p(danoMeu(c, eu, e, moves) * 6 / e.stats.hp), 0);
    const pode = podeUsar(c, p, r, permite);
    let batalha = pode.length ? comLadoForte(d, o.forte, pode, peso, (lista) => trocar(peso, escolher(peso, lista, 9), lista)) : [];
    const pesoHoje = deDano.length ? peso(deDano) : 0;
    if (pesoHoje && pesoHoje >= peso(batalha)) batalha = deDano;
    const forca = (moves) => Math.expm1(peso(moves) / alvos.length);   // dano médio, na mesma medida da escolha
    const ganhoBatalha = pesoHoje ? Math.max(0, forca(batalha) / forca(deDano) - 1) : null;

    return { atuais: atuais.map(mostrar), farm: farm.map(mostrar), batalha: batalha.map(mostrar), ganhoFarm, ganhoBatalha, ataque: o.forte || 'misto' };
  }
  // ---- Quanto cada IV pesa numa espécie, para o filtro recomendado do Mercado ----
  // IV e natureza passam na evolução: a conta é feita com a forma final (ou com a escolhida em "alvo").
  function finaisDe(dex, visto = new Set()) {
    if (visto.has(dex) || !x().especie(dex)) return [];
    visto.add(dex);
    const r = (x().especie(dex).evolutions || []).flatMap(ev => finaisDe(ev.into, visto));
    return r.length ? [...new Set(r)] : [dex];
  }
  const NIVEL_PESO = 250;
  async function pesosDeIv(dex, alvo) {
    const finais = finaisDe(dex), total = (n) => soma(CHAVES.map(k => x().especie(n).base[k]));
    if (!finais.length) throw new Error('não achei esse Pokémon no jogo');
    const final = finais.includes(alvo) ? alvo : finais.reduce((a, b) => (total(b) > total(a) ? b : a));
    const d = await carregar(), base = { uid: 'x', dex: final, lv: NIVEL_PESO, shiny: true, ivs: Array(6).fill(IV_COMPRA), nature: 0, starSign: 0 };
    const g = await golpesDe({ ...base, moves: [] }, []), farm = g.farm.map(m => m.id), batalha = g.batalha.map(m => m.id);
    const times = d.regioes.flatMap(r => [...(r.gyms || []), ...(r.league || [])]).flatMap(o => d.times[o.trainer]?.party || []);
    const alvos = times.filter((_, i) => i % Math.ceil(times.length / 24) === 0).map(e => ({ l: noNivel(e.dex, NIVEL_PESO), moves: e.moves?.length ? e.moves : golpesDoNivel(x().especie(e.dex), NIVEL_PESO) }));
    const campo = cacadasDoNivel(NIVEL_PESO), log = (v) => (v > 0 ? Math.log(v) : 0);
    // Em logaritmo, para somar ganhos em porcentagem: [ginásios e PvP, caçadas]. Imune a um lado não entra.
    const notas = (ivs, nature) => {
      const p = { ...base, ivs, nature }, eu = montar(p).lutador;
      const luta1 = soma(alvos.map(e => log(danoMeu({ d, desvio: 0.4 }, eu, e.l, batalha)) - log(luta.ritmo(golpesEm(d, e.l, eu, e.moves, () => 0), true) / eu.stats.hp))) / alvos.length;
      const caca = (aperto) => soma(campo.hunts.map(h => { try { const r = globalThis.__pk.calcular({ ...p, moves: farm, lv: Math.round(NIVEL_PESO * aperto) }, h, NIVEL_PESO, { xp: 1, drop: 1 }); return r.xpHour * Math.min(1, 0.5 / r.hurt) || 0; } catch { return 0; } }));
      return [luta1, farm.length ? log(caca(APERTO)) + log(caca(1)) : 0];
    };
    const zero = notas(Array(6).fill(0), 0);
    const ganhos = CHAVES.map((_, i) => notas(Array(6).fill(0).with(i, 31), 0).map((v, k) => Math.max(0, v - zero[k])));
    const parte = [0, 1].map(k => soma(ganhos.map(g => g[k])));
    const pesos = ganhos.map(g => soma(g.map((v, k) => (parte[k] > 0 ? v / parte[k] : 0))));
    const meio = Array(6).fill(IV_COMPRA), neutra = notas(meio, 0);
    const naturezas = Array.from({ length: 25 }, (_, n) => ({ n, v: soma(notas(meio, n).map((v, k) => (parte[k] > 0 ? (v - neutra[k]) / parte[k] : 0))) }));
    return { final, finais, pesos, ataque: g.ataque, natureza: naturezas.reduce((a, b) => (b.v > a.v + 1e-9 ? b : a)).n };
  }
  // O jogo só devolve dano "em área" para os golpes que acertam vários alvos (cone, círculo, área e feixe).
  const areas = new Map();
  function pegaArea(m) {
    if (!areas.has(m)) areas.set(m, [143, 94, 6, 376].some(dex => x().dano(noNivel(149, 100), noNivel(dex, 100), [m], { blows: true, area: true }) > 0));
    return areas.get(m);
  }
  // Chance de o golpe pegar cada um dos outros selvagens do bando, pelas casas que ele acerta no próprio jogo.
  // Supõe o bando em volta do Pokémon, quase todo encostado (peso por distância), com a mira num deles.
  const cobertos = new Map();
  function cobertura(d, m) {
    if (cobertos.has(m)) return cobertos.get(m);
    const PESO = [0, 0.6 / 8, 0.25 / 16, 0.15 / 24], lugares = [];
    for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (a || b) lugares.push([a, b, PESO[Math.max(Math.abs(a), Math.abs(b))]]);
    let pega = 0, total = 0;
    try {
      for (const [a, b, w] of lugares) {
        const acerta = new Set(d.casas(d.taticas[m], 50, 50, 50 + a, 50 + b).map(c => c[0] + ',' + c[1]));
        if (!acerta.size) continue;   // fora do alcance: ele anda antes de usar
        total += w;
        pega += w * lugares.reduce((s, [p, q, v]) => s + (acerta.has((50 + p) + ',' + (50 + q)) ? v : 0), 0);
      }
    } catch { total = 0; }
    const r = total ? pega / total : 0.65;   // 0.65 é o valor fixo do jogo
    cobertos.set(m, r);
    return r;
  }
  // Quanto o conjunto rende a mais ou a menos do que o jogo estima, que supõe 0.65 para qualquer área.
  function alcance(d, eu, presas, moves) {
    let com = 0, sem = 0;
    for (const m of moves) { const f = presas.reduce((a, p) => a + x().dano(eu, p, [m], { blows: true, area: true }) / p.stats.hp, 0); com += f * (1 + cobertura(d, m) * (BANDO - 1)); sem += f * (1 + 0.65 * (BANDO - 1)); }
    return sem ? com / sem : 1;
  }
  // O jogo usa o maior entre o dano num alvo só (todos os golpes) e o dano em área; aqui, a área entra com o alcance real,
  // também nos conjuntos mistos, onde um golpe de área estreita parecia melhor do que é.
  function rendimento(d, eu, presas, moves) {
    if (!moves.some(pegaArea)) return 1;
    const a = alcance(d, eu, presas, moves);
    let com = 0, sem = 0;
    for (const p of presas) {
      const um = x().dano(eu, p, moves, { blows: true }), area = x().dano(eu, p, moves, { blows: true, area: true }) * (1 + 0.65 * (BANDO - 1));
      com += Math.max(um, area * a) / p.stats.hp; sem += Math.max(um, area) / p.stats.hp;
    }
    return sem ? com / sem : 1;
  }
  // Até quatro golpes que derrubam mais rápido, em média, os selvagens da amostra.
  function golpesDeCaca(d, o, eu, presas, lv, area, permite, lado) {
    const ritmo = (moves) => (area ? alcance(d, eu, presas, moves) : 1) / presas.reduce((a, p) => a + Math.min(100, p.stats.hp / Math.max(1e-6, x().dano(eu, p, moves, { blows: true, area }))), 0);
    const pode = [...o.sabe].filter(([m, n]) => n <= lv && !(o.p.porTm.has(m) && !permite.includes(o.p.porTm.get(m))) && d.golpes[m]?.power > 1 && !FORA.includes(d.golpes[m].effect) && (!lado || d.golpes[m].category === lado)).map(([m]) => m);
    const moves = escolher(ritmo, area ? pode.filter(pegaArea) : pode, 7);
    // Sobrou espaço: completa com os melhores de alvo único do lado forte, para quando sobra um selvagem só.
    if (area && moves.length && moves.length < 4) {
      const forte = o.forte, sozinho = (q) => 1 / presas.reduce((a, p) => a + Math.min(100, p.stats.hp / Math.max(1e-6, x().dano(eu, p, q, { blows: true }))), 0);
      const resto = pode.filter(m => !pegaArea(m) && (!forte || d.golpes[m].category === forte)).sort((a, b) => sozinho([b]) - sozinho([a])).slice(0, 7);
      while (moves.length < 4 && resto.length) {
        const m = resto.reduce((a, b) => (sozinho([...moves, b]) > sozinho([...moves, a]) ? b : a));
        moves.push(m); resto.splice(resto.indexOf(m), 1);
      }
    }
    return moves;
  }
  function noNivel(dex, lv) {
    const esp = x().especie(dex), ivs = Array(6).fill(IV_COMPRA);
    return { lv, types: esp.types, stats: x().atributos(esp, lv, ivs, 0, true, 0) };
  }
  const META = 20;   // quantos do topo do ranking contam como meta

  async function compras(id, pokes, conta, ranking) {
    const c = await preparar(id);
    if (!c.d.golpes) throw new Error('não achei a tabela de golpes no jogo');
    const { podem } = separar(pokes, conta), teto = conta.teto;
    const base = luta.filtrar(podem.map(p => combatente(c, p)).filter(Boolean), c.inimigos, 9, 1);
    const tentar = (novos) => luta.organizar([...base, ...novos], c.inimigos, { limite: c.limite, leve: true });
    const melhor = (a, b) => b.r.chance - a.r.chance || b.r.derrubados - a.r.derrubados, vence = (o) => o.r.chance >= PASSA;
    const saida = (p, lv, r) => ({ uid: p.uid, dex: p.dex, shiny: p.shiny, lv, tipos: x().especie(p.dex).types, basta: (r?.chance || 0) >= PASSA, chance: r?.chance || 0, derrubados: r?.derrubados || 0,
      meta: posicao.get(p.dex) || null, ataque: ladoForte(p.dex) || 'misto', golpes: p.moves.map(m => ({ nome: c.d.golpes[m].name, tipo: c.d.golpes[m].type, fisico: c.d.golpes[m].category === 'physical', tm: p.porTm.get(m) || null })), ordem: r ? r.time.map(m => m.uid) : [] });
    const posicao = new Map(ranking.map((o, i) => [o.dex, { ...o, lugar: i + 1, meta: i < META }]));
    const tenho = new Set(pokes.filter(p => p.shiny).map(p => p.dex));
    const grupo = (candidatos, porMeta) => {
      const opcoes = candidatos.filter(Boolean).map(p => ({ p, m: combatente(c, p) }));
      const provas = opcoes.map(o => ({ ...o, r: tentar([o.m]) })).sort(melhor);
      const vencem = provas.filter(vence).slice(0, porMeta ? 8 : 6).map(o => {
        const lv = nivelSeguro(o.p.piso, teto, n => tentar([combatente(c, o.p, n)])) || teto;
        return saida(o.p, lv, tentar([combatente(c, o.p, lv)]));
      }).sort((a, b) => b.basta - a.basta || (porMeta ? posicao.get(a.dex).lugar - posicao.get(b.dex).lugar : a.lv - b.lv) || b.chance - a.chance);
      if (vencem.length) return { itens: [...vencem.slice(0, 3), ...provas.filter(o => !vence(o)).slice(0, Math.max(0, 3 - vencem.length)).map(o => saida(o.p, teto, o.r))], juntos: null };
      // Nenhum resolve sozinho: os três que, juntos, levam o time mais longe.
      const trio = [];
      while (trio.length < 3) {
        const prox = opcoes.filter(o => !trio.some(t => t.p.dex === o.p.dex)).map(o => ({ ...o, r: tentar([...trio.map(t => t.m), o.m]) })).sort(melhor)[0];
        if (!prox) break;
        trio.push(prox);
      }
      if (!trio.length) return { itens: [], juntos: null };
      const no = (n) => tentar(trio.map(t => combatente(c, t.p, Math.max(n, t.p.piso))));
      const lv = nivelSeguro(1, teto, no) || teto, r = no(lv);
      return { itens: trio.map(t => ({ ...saida(t.p, Math.max(lv, t.p.piso), null) })), juntos: { venceu: r.chance >= ARRISCADO, chance: r.chance, derrubados: r.derrubados, total: r.total, ordem: r.time.map(m => m.uid) } };
    };
    return {
      metas: grupo(ranking.slice(0, META).filter(o => !tenho.has(o.dex)).map(o => { const p = deCompra(c, o.dex, true, teto, o.moves); return p && { ...p, uid: 'meta:' + o.dex }; }), true),
      shinies: grupo(ranking.map(o => deCompra(c, o.dex, true, teto)), false), iv: IV_COMPRA, teto,
    };
  }

  window.__fer = {
    box: (pokes) => pokes.map(resumo).filter(Boolean),
    async ginasios() {
      const { times, regioes } = await carregar();
      return regioes.map(r => ({
        id: r.id, nome: NOME_REGIAO[r.id] || r.name, total: (r.gyms || []).length + (r.league || []).length,
        lideres: [...(r.gyms || []).map(g => lider(r.id === 'frontier' ? { ...g, type: '' } : g, 'Ginásio')), ...(r.league || []).map(g => lider(g, 'Liga'))].filter(l => times[l.id]?.party)
          .map(l => ({ ...l, time: times[l.id].party.map(e => ({ dex: e.dex, lv: e.lv, shiny: !!e.shiny, tipos: especieDe(e)?.types || [] })) })),
      }));
    },
    lutar,
    nivel,
    compras,
    meta,
    golpesDe,
    pesosDeIv,
  };
  return true;
})()
`;
