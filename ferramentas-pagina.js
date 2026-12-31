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
  // Só os shinies da Liga de Hoenn têm o bônus menor (guia do jogo). Os outros valem como um shiny seu: conferido numa
  // luta gravada contra a Greta (2026-12-31), em que o Heracross tinha 1.782 de HP e a conta dava 1.307.
  const SHINY_VISUAL = 1.1;
  const DESVIO = { gyms: [.1, .14, .18, .22, .26, .3, .34, .38], champion: .6, frontierBrain: .5 };
  const DESVIO_SINNOH = { gyms: [.38, .4, .42, .44, .46, .48, .5, .52], elite: .55 };
  const CEREBRO_FORTE = 4;   // a partir da Lucy, os Cérebros da Fronteira desviam mais
  const TRAVA_LIVRE_MS = 48 * 3600000;   // trocado: 24 h parado no PC, dentro da trava de 72 h

  async function preparar(id) {
    const d = await carregar();
    const time = d.times[id];
    if (!time) throw new Error('líder sem time');
    let desvio = 0;
    const ligaDeHoenn = d.regioes.some(r => r.id === 'hoenn' && (r.league || []).some(x => x.trainer === id));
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
      const stats = comBoost(esp, e.lv, { ivs: Array(6).fill(iv), shiny: e.shiny, labLevel: e.lab }, e.starSign, ligaDeHoenn ? SHINY_VISUAL : undefined);
      return { dex: e.dex, lv: e.lv, shiny: !!e.shiny, tipos: esp.types, hp: stats.hp, moves: e.moves?.length ? e.moves : golpesDoNivel(esp, e.lv), lutador: { lv: e.lv, types: esp.types, stats } };
    });
    for (const e of inimigos) e.curas = curasDe(d, e.moves);
    return { d, inimigos, desvio, limite: (d.arena?.limitMs || 180000) / 1000 };
  }
  const golpesDoNivel = (esp, lv) => [...new Set(esp.learnset.filter(([n]) => n <= lv).map(([, m]) => m))].slice(-4);

  // Os golpes de um lado contra um alvo, um a um, tirados da conta de dano do próprio jogo.
  const cacheGolpes = new WeakMap();
  const PARADO_MS = 1500;   // número do jogo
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
    const efeito = window.__efeito(m), intervalo = x().intervalo?.(lutador.stats.spe, lutador.lv) || 1200;
    const veloz = efeito.muda?.spe && x().intervalo ? [0, 1, 2].map(n => x().intervalo(lutador.stats.spe * (2 + n) / 2, lutador.lv) / intervalo) : null;
    const muda = efeito.muda ? { muda: efeito.muda, dura: efeito.dura * 1000, veloz } : {};
    if (window.__buff(m)) {
      r = { m, gcd: intervalo, cd: Math.max(intervalo, x().recarga?.(m, intervalo) || (t?.cd || 0) * 1000), acerto: 1, crit: 0, d: 0, fisico: false, recuo: 0, queda: null, ...muda };
    } else if (ritmo > 0) {
      const gcd = intervalo, cd = Math.max(gcd, x().recarga?.(m, gcd) || (t?.cd || 0) * 1000);
      const acerto = !g.accuracy ? 1 : t?.dodge ? 1 - (1 - g.accuracy / 100) * 0.5 : g.accuracy / 100;   // o jogo corta pela metade o erro dos que dá para ver
      // Preparo e investida ocupam o Pokémon; Hyper Beam e parecidos ainda deixam parado depois.
      const ocupa = Math.max(intervalo, (t?.cast || 0) * 1000 + (t?.shape === 'dash' ? (t.range || 3) / (t.speed || 16) * 1000 : 0)) + (g.effect === 'EFFECT_RECHARGE' ? PARADO_MS : 0);
      r = { m, gcd: ocupa, cd, acerto: Math.min(1, acerto), crit: 1 / 16, d: ritmo / 1000 * cd / Math.min(1, acerto), fisico: g.category === 'physical', recuo: -efeito.dreno, queda: quedaDe(t), ...muda };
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
    .map(k => ({ parte: k === 'REST' ? 1 : 0.5, cd: (d.arena.battleCd?.[k] || 30) * 1000 }));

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
      const r = ajustarGolpes(cc, porUid, treinados, rep, permite), usa = r.plano.chance >= hoje[modo].chance - 0.01 && hoje[modo].chance >= 0.02 || r.plano.chance > hoje[modo].chance + 0.02 || (hoje[modo].chance < 0.02 && r.plano.derrubados > hoje[modo].derrubados + 0.1);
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
  // Golpes que valem por outra coisa além do dano: buff, cura e dreno.
  const extra = (d, m) => !FORA.includes(d.golpes[m]?.effect) && (window.__buff(m) || window.__efeito(m).cura > 0 || window.__efeito(m).dreno > 0);
  const extrasDe = (d, p, r, permite) => [...r.sabe].filter(([m, lv]) => lv <= p.lv && !(r.porTm.has(m) && !permite.includes(r.porTm.get(m))) && extra(d, m)).map(([m]) => m);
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
  function ajustarGolpes(c, original, treinados, rep, permite) {
    const novo = new Map(treinados.map(p => [p.uid, p])), r = organizar(c, treinados), moves = new Map(r.time.map(m => [m.uid, novo.get(m.uid).moves || []]));
    const lutas = (n, semente) => luta.simular(time, c.inimigos, { limite: c.limite, escolhe: !!c.manual, n, semente });
    const vale = (o) => o.chance + o.derrubados / 12;
    let time = r.time, faltam = null;
    // Buff e cura não causam dano, e o dreno rende pouco por acerto: a escolha por dano não os vê. Cada um tenta cada vaga
    // e fica quando ganha mais lutas (os de TM ou HM, só com os botões ligados e com vantagem maior).
    // Duas voltas: um buff às vezes só compensa junto com o dreno.
    for (const { uid } of [...r.time, ...r.time]) {
      const p = original.get(uid), rp = rep(p);
      for (const m of extrasDe(c.d, p, rp, permite)) {
        const atuais = moves.get(uid);
        if (atuais.includes(m)) continue;
        let melhor = null, nota = vale(lutas(200, 5)) + (rp.porTm.has(m) ? 0.05 : 0.02);
        const antes = time;
        for (const l of atuais.length < 4 ? [[...atuais, m]] : atuais.map((_, i) => atuais.with(i, m))) {
          time = antes.map(o => (o.uid === uid ? combatente(c, { ...p, moves: l }) : o));
          const v = vale(lutas(200, 5));
          if (v > nota) { nota = v; melhor = { l, time }; }
        }
        time = melhor ? melhor.time : antes;
        if (melhor) moves.set(uid, melhor.l);
      }
    }
    // Troca que quase não muda nada não paga a Escama Coração: volta o golpe de hoje se o dano cai menos de 12% e a chance se mantém.
    for (const { uid } of r.time) {
      const p = original.get(uid), hoje = p.moves || [], lutador = montar(p).lutador;
      const dano = (l) => Math.expm1(c.inimigos.reduce((s, e) => s + Math.log1p(danoMeu(c, lutador, e.lutador, l) * 6 / e.hp), 0) / c.inimigos.length);
      const cheio = dano(moves.get(uid));
      for (;;) {
        const l = moves.get(uid), voltas = l.flatMap((m, i) => (hoje.includes(m) || extra(c.d, m) ? [] : hoje.filter(v => !l.includes(v) && serve(c.d, v)).map(v => l.with(i, v))));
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
  const FAIXAS_OUTLAND = [[300, 330], [330, 365], [365, 401]], APERTO_OUTLAND = 0.85, MELHORES = 5;
  // Farm do ranking: quanto abaixo da caçada o Pokémon entra e quantos desmaios por hora cortam a nota pela metade.
  const APERTO_FARM = 0.7, QUEDAS_PESO = 15, ALEM_FARM = 1.4, TETO_ABATES = 3050;
  function farmOutland(d, lista, permite) {
    if (!window.__pk.outland?.()?.fury || !window.__cacada) return false;
    for (const o of lista) o.outland = 0;
    const faixas = FAIXAS_OUTLAND.map(([de, ate]) => {
      const hunts = window.__mapa.hunts.filter(h => h.region === 'outland' && h.recLv >= de && h.recLv < ate);
      return { hunts, lv: Math.round(soma(hunts.map(h => h.recLv)) / Math.max(1, hunts.length)) };
    }).filter(f => f.hunts.length);
    const meio = faixas[faixas.length >> 1], itens = ['calmaria', 'xtotal'];
    for (const o of lista) o.cacaOutland = golpesPorSimulacao(d, o, { lv: meio.lv, aperto: APERTO_OUTLAND, itens, hunts: favoraveis(d, o, meio.hunts, meio.lv, APERTO_OUTLAND, (p, h) => window.__cacada(p, h, meio.lv, { xp: 1, drop: 1 }, itens), permite) }, permite);
    for (const { hunts, lv } of faixas) {
      const notas = lista.map(o => {
        const ordem = hunts.map(h => ({ h, ...simularSet(o, o.cacaOutland, h, lv, APERTO_OUTLAND, itens, 0.1) })).sort((a, b) => b.nota - a.nota).slice(0, MELHORES);
        // Para mostrar: a melhor em que ele não desmaia; se desmaia em todas, a melhor delas.
        const onde = ordem.find(q => q.quedas < 1) || ordem[0];
        if (onde?.nota) (o.ondeOutland ||= []).push({ nome: onde.h.name, niveis: onde.h.levels, dano: onde.dano });
        return soma(ordem.map(q => q.nota)) / MELHORES;
      });
      const maior = Math.max(1, ...notas);
      lista.forEach((o, i) => { o.outland += notas[i] / maior / faixas.length; });
    }
    return true;
  }
  // Buff, cura e dreno não aparecem numa conta de dano: no ranking, são testados na luta e na caçada simuladas.
  const sustenta = (d, m) => window.__buff(m) || window.__efeito(m).cura > 0 || (window.__efeito(m).dreno > 0 && d.golpes[m].power > 1);
  // Os que valem testar numa espécie: até 3 buffs ou curas e os 2 drenos mais fortes.
  function extrasMeta(d, o, lv, permite) {
    const pode = [...o.sabe].filter(([m, n]) => n <= lv && d.golpes[m] && !(o.p.porTm.has(m) && !permite.includes(o.p.porTm.get(m))) && sustenta(d, m)).map(([m]) => m);
    const sobe = (m) => window.__efeito(m).cura * 4 + soma(Object.values(window.__efeito(m).muda || {}));
    const semDano = pode.filter(m => !(d.golpes[m].power > 0)).sort((a, b) => sobe(b) - sobe(a)).slice(0, 3);
    const dreno = pode.filter(m => d.golpes[m].power > 0).sort((a, b) => d.golpes[b].power - d.golpes[a].power).slice(0, 2);
    return [...semDano, ...dreno];
  }
  // Troca um golpe por um dos extras (até duas vezes) enquanto a nota simulada subir mais de "folga".
  function melhorarCom(base, extras, nota, folga = 0.02) {
    if (!extras.length) return { moves: base, ganho: 1 };
    const inicio = nota(base);
    let atual = base, vale = inicio;
    for (let passo = 0; passo < 2; passo++) {
      let melhor = null, maior = vale * (1 + folga) + 1e-9;
      for (const m of extras) {
        if (atual.includes(m)) continue;
        for (const t of atual.length < 4 ? [[...atual, m]] : atual.map((_, i) => atual.with(i, m))) { const n = nota(t); if (n > maior) { maior = n; melhor = t; } }
      }
      if (!melhor) break;
      atual = melhor; vale = maior;
    }
    return { moves: atual, ganho: inicio > 0 ? vale / inicio : 1 };
  }
  // Um contra um na luta simulada: chance de "a" vencer "b".
  const duelar = (a, b, golpes, sofre, curasA, curasB, n) => luta.simular([{ uid: 'a', dex: 0, hp: a, curas: curasA, contra: [{ golpes, sofre }] }], [{ hp: b, curas: curasB }], { limite: 180, n, semente: 99 }).chance;
  // Farm do ranking: cada caçada é simulada golpe a golpe, como nas Hunts. Quem acerta um por vez apanha dos outros,
  // desmaia e perde abates; e cada formato pega só a parte do bando medida nas gravações.
  function campoDe(o, moves, h, lv, aperto, itens) {
    try {
      const p = { ...o.p, moves, lv: Math.max(1, Math.round(lv * aperto)) }, c = window.__campo(p, h, window.__cacada(p, h, lv, { xp: 1, drop: 1 }, itens), itens);
      return c && porFormato(c);
    } catch { return null; }
  }
  const valorDe = (c, usar, horas) => {
    const s = window.__simularCacada(c, { horas, usar });
    return { nota: s.abatesHora / (1 + s.quedasHora / QUEDAS_PESO), quedas: s.quedasHora, dano: s.dano };
  };
  const simularSet = (o, moves, h, lv, aperto, itens, horas) => {
    const c = moves.length && campoDe(o, moves, h, lv, aperto, itens);
    if (!c) return { nota: 0, quedas: 0, dano: 0 };
    const v = valorDe(c, moves.map((_, i) => i), horas);
    return { ...v, nota: v.nota * xpPorAbate(h, lv, itens) };   // o que se ganha é XP, não abate
  };
  const xpAbate = new Map();
  const xpPorAbate = (h, lv, itens) => {
    const k = h.id + lv;
    if (!xpAbate.has(k)) { const r = window.__cacada({ uid: 'x', dex: 6, lv, ivs: Array(6).fill(15), nature: 0, shiny: true, starSign: 0, moves: [53] }, h, lv, { xp: 1, drop: 1 }, itens); xpAbate.set(k, r?.killsHour > 0 ? r.xpHour / r.killsHour : 0); }
    return xpAbate.get(k);
  };
  // Os quatro golpes de farm: monta um a um, o que mais soma na simulação, e depois tenta trocar cada um.
  function golpesPorSimulacao(d, o, { lv, aperto, itens, hunts }, permite) {
    const pode = [...o.sabe].filter(([m, n]) => n <= lv && d.golpes[m] && !(o.p.porTm.has(m) && !permite.includes(o.p.porTm.get(m))) && (serve(d, m) || extra(d, m))).map(([m]) => m);
    const campos = [...new Set([0, hunts.length >> 1])].map(i => hunts[i]).filter(Boolean).map(h => campoDe(o, pode, h, lv, aperto, itens)).filter(Boolean);
    if (!campos.length) return [];
    const c = campos[0], forca = (i, area) => c.selvagens.reduce((a, v) => a + v.w * Math.min(1.5, area && c.golpes[i].area ? v.area[i] * (1 + 2 * c.golpes[i].cobre) : v.um[i]), 0) / Math.max(c.gcd, c.golpes[i].cd);
    const tops = (area, n) => pode.map((_, i) => ({ i, v: forca(i, area) })).filter(q => q.v > 0).sort((a, b) => b.v - a.v).slice(0, n).map(q => q.i);
    const cands = [...new Set([...tops(true, 9), ...tops(false, 5), ...pode.map((m, i) => (extra(d, m) ? i : -1)).filter(i => i >= 0)])];
    const nota = (set) => soma(campos.map(k => valorDe(k, set, 0.05).nota));
    let set = [], vale = 0;
    while (set.length < 4) {
      let melhor = -1, maior = -1;
      for (const i of cands) if (!set.includes(i)) { const n = nota([...set, i]); if (n > maior) { maior = n; melhor = i; } }
      if (melhor < 0) break;
      set = [...set, melhor]; vale = maior;
    }
    for (let k = 0; k < set.length; k++) for (const i of cands) {
      if (set.includes(i)) continue;
      const t = set.with(k, i), n = nota(t);
      if (n > vale * 1.01) { set = t; vale = n; }
    }
    return set.map(i => pode[i]);
  }
  // Ninguém farma onde o tipo não ajuda: os golpes são escolhidos nas duas caçadas que mais favorecem a espécie
  // (pela conta do site, que é rápida), e a nota é a das melhores caçadas dela em cada nível.
  function favoraveis(d, o, hunts, lv, aperto, conta, permite) {
    const presas = [...new Set(hunts.flatMap(h => h.slots.filter(q => q.on === h.table).map(q => q.dex)))].filter(dex => x().especie(dex));
    const campo = { lv, hunts, presas: presas.filter((_, i) => i % Math.ceil(presas.length / 12) === 0).map(dex => noNivel(dex, lv)), aperto, conta };
    const { fica } = melhorCaca(d, o, noNivel(o.dex, lv), campo, lv, permite);
    return fica.total ? fica.rende.map((v, i) => ({ v, h: hunts[i] })).sort((a, b) => b.v - a.v).slice(0, 2).map(q => q.h) : hunts.slice(0, 2);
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
    for (const o of lista) { o.sabe = aprende({ d }, o.dex).sabe; o.forte = ladoForte(o.dex); }
    // Buff, cura e dreno: cada um troca golpes se vencer mais lutas com eles, contra a amostra, no mesmo nível.
    const treino = { d, desvio: 0.4, inimigos: amostra.map(e => { const l = noNivel(e.dex, NIVEL); return { dex: e.dex, hp: l.stats.hp, lutador: l, moves: e.moves || [], curas: e.curas || [] }; }) };
    for (const o of lista) {
      const nota = (moves) => { const m = combatente(treino, { ...o.p, moves }); return soma(treino.inimigos.map((e, k) => duelar(m.hp, e.hp, m.contra[k].golpes, m.contra[k].sofre, m.curas, e.curas, 4))) / treino.inimigos.length; };
      o.moves = melhorarCom(o.moves, extrasMeta(d, o, NIVEL, permite), nota).moves;
    }
    // Ginásios: sozinho contra cada líder, luta simulada. Cada inimigo tem um nível, e o dano sofrido é posto na mesma vida.
    for (const o of lista) o.ginasios = lideres.reduce((a, c) => {
      const lvs = c.inimigos.map(e => combatente({ ...c, inimigos: [e] }, o.p && { ...o.p, moves: o.moves }, e.lv));
      const vida = lvs[0].hp, contra = lvs.map(m => ({ golpes: m.contra[0].golpes.map(g => (g.recuo ? { ...g, recuo: g.recuo * vida / m.hp } : g)), sofre: m.contra[0].sofre.map(g => ({ ...g, d: g.d * vida / m.hp })) }));
      return a + luta.simular([{ uid: 'x', dex: o.dex, hp: vida, curas: lvs[0].curas, contra }], c.inimigos, { limite: c.limite, n: 12, semente: 99 }).derrubados / c.inimigos.length;
    }, 0) / lideres.length;
    // PvP: na segunda volta, vencer quem vence muito vale mais.
    const corpos = lista.map(o => noNivel(o.dex, NIVEL)), n = lista.length, curas = lista.map(o => curasDe(d, o.moves));
    const golpesPvp = (i, j) => meusGolpes({ d, desvio: DESVIO_PVP }, corpos[i], corpos[j], lista[i].moves).map(g => ({ ...g, volta: 0, passo: 0 }));
    const ganha = lista.map(() => Array(n).fill(0.5));
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const c = duelar(corpos[i].stats.hp, corpos[j].stats.hp, golpesPvp(i, j), golpesPvp(j, i), curas[i], curas[j], 6);
      ganha[i][j] = c; ganha[j][i] = 1 - c;
    }
    let peso = Array(n).fill(1);
    for (let volta = 0; volta < 2; volta++) {
      const soma = peso.reduce((a, b) => a + b, 0);
      lista.forEach((o, i) => { o.pvp = peso.reduce((a, w, j) => a + (j === i ? 0 : w * ganha[i][j]), 0) / (soma - peso[i]); });
      peso = lista.map(o => o.pvp ** 2 + 0.01);
    }
    // Farm: os golpes de cada um são escolhidos num nível (350) e a nota vem da simulação em caçadas de todos os níveis,
    // com o Pokémon abaixo do nível da caçada (APERTO_FARM): no próprio nível quase todos batem no limite de nascimento.
    const espalhar = (l, n) => l.filter((_, i) => i % Math.ceil(l.length / n) === 0);
    const base = espalhar(cacadasDoNivel(350, true).hunts, 12);
    for (const o of lista) { o.farm = 0; o.caca = golpesPorSimulacao(d, o, { lv: 350, aperto: APERTO_FARM, itens: [], hunts: favoraveis(d, o, base, 350, APERTO_FARM, null, permite) }, permite); }
    // Nota de farm: o XP/h da melhor caçada em que ele não desmaia, com o Pokémon no nível do treinador e podendo
    // escolher caçada até ALEM_FARM acima dele. Procura da que mais paga para baixo e para quando nem no limite de
    // nascimento (TETO_ABATES) uma caçada passaria da melhor já achada.
    const todas = window.__mapa.hunts.filter(h => h.region !== 'outland' && !h.fish && h.slots?.some(q => q.on === h.table));
    for (const lv of NIVEIS_FARM) {
      const fila = todas.filter(h => h.recLv >= lv * 0.6 && h.recLv <= lv * ALEM_FARM)
        .map(h => ({ h, xp: xpPorAbate(h, lv, []) })).filter(q => q.xp > 0).sort((a, b) => b.xp - a.xp);
      const rende = lista.map(o => {
        let melhor = 0, vistas = 0;
        for (const { h, xp } of fila) {
          if (xp * TETO_ABATES <= melhor || vistas >= 25) break;
          const r = simularSet(o, o.caca, h, lv, 1, [], 0.1);
          if (r.quedas >= 1) continue;
          vistas++;
          melhor = Math.max(melhor, r.nota);
        }
        return melhor;
      });
      const maior = Math.max(1, ...rende);
      lista.forEach((o, k) => { o.farm += rende[k] / maior / NIVEIS_FARM.length; });
    }
    const temOutland = farmOutland(d, lista, permite);
    const maximo = (k) => Math.max(1e-9, ...lista.map(o => o[k]));
    const tetos = { outland: temOutland ? maximo('outland') : 1, farm: maximo('farm'), ginasios: maximo('ginasios'), pvp: maximo('pvp') };
    return lista.map(({ dex, moves, ...o }) => {
      const notas = { farm: Math.round(o.farm / tetos.farm * 100), ginasios: Math.round(o.ginasios / tetos.ginasios * 100), pvp: Math.round(o.pvp / tetos.pvp * 100), outland: temOutland ? Math.round(o.outland / tetos.outland * 100) : null };
      return { dex, moves, tipos: x().especie(dex).types, ataque: ladoForte(dex) || 'misto', golpes: moves.map(m => ficha(d, dex, o, m)),
        golpesFarm: (o.caca?.length ? o.caca : moves).map(m => ficha(d, dex, o, m)), golpesOutland: (o.cacaOutland?.length ? o.cacaOutland : o.caca?.length ? o.caca : moves).map(m => ficha(d, dex, o, m)), ondeOutland: o.ondeOutland || [], notas, nota: Math.round((notas.farm + notas.ginasios + notas.pvp) / 3) };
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
  // Todos os conjuntos de quatro golpes (ou o único, com quatro ou menos).
  function conjuntos(lista, k = 4) {
    if (lista.length <= k) return lista.length ? [lista] : [];
    const r = [], monta = (i, atual) => { if (atual.length === k) return r.push(atual); for (let j = i; j <= lista.length - (k - atual.length); j++) monta(j + 1, [...atual, lista[j]]); };
    monta(0, []);
    return r;
  }
  // Entre os que rendem quase o mesmo, fica o de menor primeiro desempate e, depois, o do segundo.
  const escolherPerto = (lista, valor, folga, primeiro, segundo) => {
    const maior = Math.max(...lista.map(valor));
    return lista.filter(o => valor(o) >= maior - folga(maior)).sort((a, b) => primeiro(a) - primeiro(b) || segundo(a) - segundo(b) || valor(b) - valor(a))[0];
  };
  const tmNovo = (r, moves) => moves.filter(m => r.porTm.has(m)).length;

  const porFormato = (c) => ({ ...c, golpes: c.golpes.map(g => ({ ...g, cobre: g.formato, esquiva: false })) });

  // Farm: uma caçada de verdade, simulada golpe a golpe com cada conjunto (dreno, buff, formato, recarga e desmaios).
  const MAX_QUEDAS = { outland: 25, outras: 2 };   // por hora, os mesmos limites das Hunts
  const itensDe = (p, h) => (h.region === 'outland' && p.lv >= 200 ? ['calmaria', 'xtotal'] : []);
  const contaSite = (p, h, moves) => window.__cacada({ ...p, moves }, h, Math.max(p.lv, h.recLv), { xp: 1, drop: 1 }, itensDe(p, h));
  const alcancaveis = (lv) => window.__mapa.hunts.filter(h => !h.fish && h.recLv <= lv + 8 && h.recLv >= lv - 120);
  function melhorCacada(p, moves) {
    let melhor = null, todas = alcancaveis(p.lv);
    if (!todas.length) todas = window.__mapa.hunts.filter(h => !h.fish && h.recLv <= p.lv + 8).sort((a, b) => b.recLv - a.recLv).slice(0, 20);
    for (const h of todas) {
      try {
        const r = contaSite(p, h, moves);
        if (!r || !window.__simular({ ...p, moves }, h, r, itensDe(p, h))) continue;
        const cai = r.quedas > (h.region === 'outland' ? MAX_QUEDAS.outland : MAX_QUEDAS.outras);
        if (!cai && (!melhor || r.xpHour > melhor.xp)) melhor = { h, xp: r.xpHour };
      } catch {}
    }
    return melhor?.h || todas[0] || null;
  }
  function farmNa(d, p, h, r0, dano, permite) {
    const hoje = (p.moves || []).filter(m => d.golpes[m]), base = dano.length ? dano : hoje;
    const r = contaSite(p, h, base);
    if (!r || !(r.killsHour > 0)) return null;
    // Candidatos: os de maior dano (por segundo e nas caçadas, em área e num alvo só), os de hoje e os que sustentam ou buffam.
    const itens = itensDe(p, h), pode = podeUsar({ d }, p, r0, permite);
    const todos = [...new Set([...pode, ...extrasDe(d, p, r0, permite), ...hoje])].filter(m => serve(d, m) || extra(d, m));
    const amplo = window.__campo({ ...p, moves: todos }, h, r, itens);
    if (!amplo) return null;
    const forca = (i, area) => amplo.selvagens.reduce((a, s) => a + s.w * Math.min(1.5, area && amplo.golpes[i].area ? s.area[i] * (1 + 2 * (amplo.golpes[i].formato)) : s.um[i]), 0) / Math.max(amplo.gcd, amplo.golpes[i].cd);
    const tops = (area, n) => todos.map((m, i) => ({ m, v: forca(i, area) })).filter(o => o.v > 0).sort((a, b) => b.v - a.v).slice(0, n).map(o => o.m);
    const cands = [...new Set([...tops(true, 9), ...tops(false, 8), ...extrasDe(d, p, r0, permite), ...hoje.filter(m => serve(d, m))])].slice(0, 16);
    // Na escolha, cada formato pega a parte do bando medida nas gravações; golpe estreito não passa por área. O que foi
    // medido já são os acertos (com as esquivas), então aqui o desvio não entra de novo.
    const campo = porFormato(window.__campo({ ...p, moves: cands }, h, r, itens));
    const medir = (moves, horas, semente = 7) => ({ moves, ...window.__simularCacada(campo, { horas, semente, usar: moves.map(m => cands.indexOf(m)) }) });
    const limite = h.region === 'outland' ? MAX_QUEDAS.outland : MAX_QUEDAS.outras;
    const nota = (o) => (o.quedasHora <= limite ? o.abatesHora : o.abatesHora * limite / o.quedasHora / 2);
    // Peneira curta em todos os conjuntos; passam os que mais matam e os que menos desmaiam entre os que matam bem.
    const peneira = conjuntos(cands).map(l => medir(l, 0.15)), topo = Math.max(...peneira.map(o => o.abatesHora));
    const passam = new Set([...[...peneira].sort((a, b) => nota(b) - nota(a)).slice(0, 25),
      ...peneira.filter(o => o.abatesHora >= topo * 0.6).sort((a, b) => a.quedasHora - b.quedasHora || a.perdidaHora - b.perdidaHora).slice(0, 25)]);
    const finalistas = [...passam].map(o => {
      const lutas = [7, 11, 13].map(semente => medir(o.moves, 1, semente)), media = (k) => soma(lutas.map(l => l[k])) / lutas.length;
      return { moves: o.moves, abatesHora: media('abatesHora'), quedasHora: media('quedasHora'), curasHora: media('curasHora'), dano: media('dano'), perdidaHora: media('perdidaHora') };
    });
    if (!finalistas.length) return null;
    // Com o nascimento dos selvagens no limite, muitos empatam: aí vale apanhar menos, que é menos poção e menos desmaio.
    const folego = (moves) => soma(moves.map(m => forca(todos.indexOf(m), true)));
    // Empate: menos poção (em faixas de 30 por hora) e, depois, mais dano de sobra, para o caso de a estimativa errar.
    const perto = (lista) => escolherPerto(lista, (o) => nota(o) * 0.9 ** tmNovo(r0, o.moves), (v) => v * 0.02, (o) => Math.round(o.curasHora / 30), (o) => -folego(o.moves));
    // O farm é para rodar as 12 horas sozinho: vale o conjunto que não desmaia (menos de 1 a cada 2 horas), se ele não
    // custar mais de 35% dos abates; o mais rápido aparece ao lado, para quem aceitar desmaiar.
    const rapido = perto(finalistas), seguros = finalistas.filter(o => o.quedasHora < 0.5 && o.abatesHora >= rapido.abatesHora * 0.65);
    const melhor = rapido.quedasHora >= 0.5 && seguros.length ? perto(seguros) : rapido;
    const deHoje = hoje.filter(m => serve(d, m) || extra(d, m));
    const antes = deHoje.length ? (() => { const c = porFormato(window.__campo({ ...p, moves: deHoje }, h, r, itens)), a = window.__simularCacada(c, { horas: 1, semente: 7 }); return { ...a, moves: deHoje }; })() : null;
    const fica = antes && deHoje.length >= melhor.moves.length && nota(antes) >= nota(melhor) * 0.98 && antes.curasHora <= melhor.curasHora + 60 && antes.quedasHora <= melhor.quedasHora + 0.5 ? antes : melhor;
    // Ordem dos golpes: buff, cura, área, os outros do mais forte para o mais fraco, e o dreno por último.
    const vez = (m) => { const i = cands.indexOf(m), g = campo.golpes[i] || {}, e = window.__efeito(m); return window.__buff(m) ? 0 : e.cura ? 1 : e.dreno > 0 ? 4 : g.area ? 2 : 3; };
    const emOrdem = (moves) => [...moves].sort((a, b) => vez(a) - vez(b) || (d.golpes[b].power || 0) - (d.golpes[a].power || 0));
    const numeros = (o) => o && { abatesHora: o.abatesHora, xpHora: r.xpHour * o.abatesHora / r.killsHour, quedasHora: o.quedasHora, curasHora: o.curasHora, vidaPorAbate: o.dano };
    const arrisca = fica === melhor && melhor !== rapido && rapido.abatesHora > melhor.abatesHora * 1.02;
    return { moves: emOrdem(fica.moves), ideal: numeros(fica), hoje: numeros(antes), rapido: arrisca ? { ...numeros(rapido), moves: emOrdem(rapido.moves) } : null };
  }

  // Ginásio: o Pokémon sozinho contra o time do líder (sem troca), ou um contra um numa amostra de todos os líderes.
  async function duelos(d, lider) {
    if (lider) return preparar(lider);
    const lista = d.regioes.flatMap(r => [...(r.gyms || []), ...(r.league || [])]).filter(g => d.times[g.trainer]?.party);
    const inimigos = [];
    for (let i = 0; i < lista.length; i += Math.ceil(lista.length / 12)) { const c = await preparar(lista[i].trainer); inimigos.push(c.inimigos[i % c.inimigos.length]); }
    return { d, inimigos, desvio: 0.3, limite: 180, solto: true };
  }
  function batalhaContra(c, p, r0, dano, permite) {
    const d = c.d, hoje = (p.moves || []).filter(m => d.golpes[m] && (serve(d, m) || extra(d, m)));
    const pode = [...new Set([...podeUsar({ d }, p, r0, permite), ...extrasDe(d, p, r0, permite), ...hoje])].filter(m => serve(d, m) || extra(d, m));
    const inteiro = combatente(c, { ...p, moves: pode });
    if (!inteiro) return null;
    // Candidatos: o melhor contra cada inimigo (cobertura), os melhores na soma, os de hoje e os que sustentam ou buffam.
    const rende = (g) => g.d * g.acerto / Math.max(g.cd, g.gcd);
    const soma = new Map();
    inteiro.contra.forEach((o, j) => o.golpes.forEach(g => soma.set(g.m, (soma.get(g.m) || 0) + Math.min(1, rende(g) * 4000 / c.inimigos[j].hp))));
    const cobre = inteiro.contra.map(o => o.golpes.filter(g => g.d).sort((a, b) => rende(b) - rende(a))[0]?.m).filter(Boolean);
    const vezes = (m) => cobre.filter(x => x === m).length;
    const cands = [...new Set([...extrasDe(d, p, r0, permite), ...[...new Set(cobre)].sort((a, b) => vezes(b) - vezes(a)).slice(0, 4),
      ...[...soma].sort((a, b) => b[1] - a[1]).slice(0, 6).map(o => o[0]), ...dano, ...hoje])].slice(0, 13);
    const medir = (moves, n) => {
      const m = combatente(c, { ...p, moves });
      if (!c.solto) { const r = luta.simular([m], c.inimigos, { limite: c.limite, n, semente: 99 }); return { moves, derruba: r.derrubados, vence: r.chance }; }
      let v = 0;
      c.inimigos.forEach((e, j) => { v += luta.simular([{ ...m, contra: [m.contra[j]] }], [e], { limite: c.limite, n: Math.ceil(n / 6), semente: 99 }).chance; });
      return { moves, derruba: v / c.inimigos.length, vence: v / c.inimigos.length };
    };
    // Cada TM novo desconta o que ele teria de trazer a mais para valer: 10%.
    const valor = (o) => (o.derruba + o.vence) * 0.9 ** tmNovo(r0, o.moves);
    const finalistas = conjuntos(cands).map(l => medir(l, c.solto ? 30 : 24)).sort((a, b) => valor(b) - valor(a)).slice(0, 15).map(o => medir(o.moves, c.solto ? 600 : 400));
    if (!finalistas.length) return null;
    const melhor = escolherPerto(finalistas, valor, () => (c.solto ? 0.01 : 0.05), (o) => tmNovo(r0, o.moves), (o) => -o.derruba);
    const antes = hoje.length ? medir(hoje, c.solto ? 600 : 400) : null;
    const fica = antes && valor(antes) >= valor(melhor) - 0.02 ? antes : melhor;
    const vez = (m) => (window.__buff(m) ? 0 : window.__efeito(m).cura ? 1 : window.__efeito(m).dreno > 0 ? 3 : 2);
    const numeros = (o) => o && { derruba: o.derruba, vence: o.vence };
    return { moves: [...fica.moves].sort((a, b) => vez(a) - vez(b)), ideal: numeros(fica), hoje: numeros(antes), total: c.solto ? null : c.inimigos.length };
  }

  // alvo: { hunt, lider } escolhe a caçada e o líder; { leve: true } fica só na conta por dano.
  async function golpesDe(p, permite, alvo = {}) {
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

    const ficha = { atuais: atuais.map(mostrar), farm: farm.map(mostrar), batalha: batalha.map(mostrar), ganhoFarm, ganhoBatalha, ataque: o.forte || 'misto' };
    if (alvo.leve) return ficha;

    // A conta por dano acima só dá candidatos; quem decide é a simulação.
    const hunt = window.__mapa.hunts.find(h => h.id === alvo.hunt) || melhorCacada(p, farm.length ? farm : deDano);
    const naCacada = hunt && farmNa(d, p, hunt, r, farm, permite);
    const lista = alcancaveis(p.lv).sort((a, b) => b.recLv - a.recLv).map(h => ({ id: h.id, nome: h.name, niveis: h.levels, regiao: h.region }));
    if (hunt && !lista.some(h => h.id === hunt.id)) lista.unshift({ id: hunt.id, nome: hunt.name, niveis: hunt.levels, regiao: hunt.region });
    const lideres = d.regioes.flatMap(rg => [...(rg.gyms || []), ...(rg.league || [])]).filter(g => d.times[g.trainer]?.party).map(g => ({ id: g.trainer, nome: g.name }));
    const contra = batalhaContra(await duelos(d, alvo.lider), p, r, batalha, permite);
    return {
      ...ficha, hunts: lista, hunt: hunt?.id || null, lideres, lider: alvo.lider || '',
      farm: naCacada ? naCacada.moves.map(mostrar) : ficha.farm, naCacada: naCacada && { nome: hunt.name, niveis: hunt.levels, regiao: hunt.region, ideal: naCacada.ideal, hoje: naCacada.hoje,
        rapido: naCacada.rapido && { ...naCacada.rapido, golpes: naCacada.rapido.moves.map(mostrar) } },
      batalha: contra ? contra.moves.map(mostrar) : ficha.batalha, naLuta: contra && { ideal: contra.ideal, hoje: contra.hoje, total: contra.total },
    };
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
    const g = await golpesDe({ ...base, moves: [] }, [], { leve: true }), farm = g.farm.map(m => m.id), batalha = g.batalha.map(m => m.id);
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
