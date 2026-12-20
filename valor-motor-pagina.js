// Roda dentro da janela do motor, depois dos arquivos do jogo. Só chama funções do próprio jogo
// (rebuildMaps, heroCalc, campSim, rkSnapTeam, xpFrontMul, campRwMul...); nenhuma regra de batalha é escrita aqui.
// A janela não tem rede nem acesso ao save real: o save chega como cópia, e cada simulação começa de uma cópia nova.
(() => {
  const tentar = (f) => { try { return f(); } catch (e) { return { erro: String(e && e.message || e).slice(0, 200) }; } };
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  let original = null;   // cópia intocada do save desta conta

  function usarSave(save) {
    if (save) original = JSON.stringify(save);
    if (!original) throw new Error('save não carregado');
    S = JSON.parse(original);
    rebuildMaps();
  }

  // ---------------- Pets ----------------
  // O jogo acha o pet de cada herói (campo `pt`) pelo `petMap`, que mora num arquivo de interface que o motor não
  // carrega. Aqui ele lê os pets da cópia do save (S.pets); quem aplica os bônus é o próprio jogo (petApply).
  const petDoSave = (id) => (typeof id === 'string' && S && S.pets && Object.prototype.hasOwnProperty.call(S.pets, id) ? S.pets[id] : null);
  window.petMap = { get: (id) => petDoSave(id) };
  // A "foto" do time para a campanha, como o servidor do jogo monta (campTeamPack): cada herói leva o seu pet
  // (um pet por herói) e os modificadores de recompensa que a campanha guarda (CAMP_MD_KEEP: EXP, ouro e os de pet).
  function fotos(time) {
    const pack = rkPackTeam(time);
    const usados = new Set();
    formationOrder(time).slice(0, 5).forEach((h, k) => {
      const p = petDoSave(h.pt);
      if (!p || !pack[k] || usados.has(h.pt) || petBad(p)) return;
      usados.add(h.pt);
      pack[k].pt = petTrustOf(p);
    });
    return rkSnapTeam(pack, typeof CAMP_MD_KEEP === 'object' && CAMP_MD_KEEP ? CAMP_MD_KEEP : undefined).snaps;
  }

  // Bônus de recompensa da conta que o jogo aplica depois da luta (boosts e VIP, do save).
  // Eventos e bênçãos vêm do servidor e não estão no save: entram como "sem evento".
  function bonusDaConta(agora) {
    return campRwOf({ bst: S.bst || {}, vip: S.vipEnd || 0 }, null, null, agora);
  }

  const funcoes = {
    // Põe a cópia do save no estado do jogo e devolve o que o próprio jogo calcula do time atual.
    carregarSave(save) {
      usarSave(save);
      const time = (S.party || []).map(id => {
        const h = id == null ? null : heroMap.get(id);
        if (!h) return null;
        const c = tentar(() => heroCalc(h));
        return {
          id: h.id,
          nome: tentar(() => heroName(h)),
          funcao: tentar(() => heroRole(h)),
          raridade: tentar(() => RAR[h.r]?.name ?? h.r),
          nivel: h.lv,
          poder: num(c?.power),
          erro: c?.erro || null,
        };
      });
      return {
        time,
        poderTime: num(tentar(() => partyPower())),
        faseAtual: tentar(() => stageLabel(S.prog.cur)),
        faseMax: tentar(() => stageLabel(S.prog.max)),
        treinando: (S.prog.farm || 0) > 0,
      };
    },

    // Simula o time atual numa fase, com a simulação de campanha do próprio jogo, uma luta por semente.
    // Por hora = recompensa da luta (com os ajustes do jogo) × lutas por hora (duração da luta + fim da luta).
    simularFase(opc = {}) {
      usarSave();
      const fase = Number.isInteger(opc.fase) ? opc.fase : S.prog.cur;
      const sementes = Array.isArray(opc.sementes) && opc.sementes.length ? opc.sementes : [1, 2, 3];
      const agora = Date.now();
      const lutas = sementes.map(sd => {
        usarSave();
        const baus0 = Object.assign({}, S.chests);
        const r = campSim(fotos(partyHeroes()), sd, fase);
        const baus = {};
        for (const k in S.chests) if (S.chests[k] > (baus0[k] || 0)) baus[k] = S.chests[k] - (baus0[k] || 0);
        return { semente: sd, venceu: !!r.win, segundos: r.t, comFim: r.d, abates: r.k, mortes: r.deaths, ouro: r.g, xp: r.x, km: r.km, baus };
      });
      usarSave();
      const bonus = bonusDaConta(agora);
      const multXp = xpFrontMul(fase, S.prog.max) * campRwMul('xp', bonus);
      const multOuro = campRwMul('gold', bonus);
      const media = (f) => lutas.reduce((a, l) => a + f(l), 0) / lutas.length;
      const duracao = media(l => l.comFim);
      return {
        fase, rotulo: stageLabel(fase), faseMax: S.prog.max,
        lutas,
        vitorias: lutas.filter(l => l.venceu).length,
        duracao,
        xpHora: duracao > 0 ? media(l => l.xp) * multXp * 3600 / duracao : 0,
        ouroHora: duracao > 0 ? media(l => l.ouro) * multOuro * 3600 / duracao : 0,
        multXp, multOuro,
        bonus: { vip: !!bonus.vip, boostXp: !!bonus.bst.xp, boostOuro: !!bonus.bst.gold },
      };
    },
  };

  // ---------------- Etapa 4: otimização ----------------
  // Configuração candidata: { party: [ids], eq: { heroiId: { espaço: itemId|null } }, ab: { heroiId: [i, j] }, nivel: 'atual'|'potencial' }.
  // As mudanças seguem as mesmas regras de inventário do jogo (stEquip/stAbOk): um item vale para um herói só,
  // tirar de outro herói libera o espaço dele, 5 heróis de personagens diferentes, 2 habilidades distintas.
  const ATRIBUTO = ['arma', 'mouse', 'mousepad', 'teclado'];   // arma, peitoral, calça, bota
  const PESO_BAU = { vermelho: 1000, dourado: 100, azul: 10, branco: 1 };

  function equipar(h, espaco, id) {
    const atual = h.eq[espaco] ? itemMap.get(h.eq[espaco]) : null;
    if (id == null) { if (atual && atual.eq === h.id) { atual.eq = 0; atual.pn = 0; } delete h.eq[espaco]; return; }
    const it = itemMap.get(id);
    if (!it || it.s !== espaco) return;
    if (it.eq && it.eq !== h.id) { const dono = heroMap.get(it.eq); if (dono && dono.eq && dono.eq[espaco] === it.id) delete dono.eq[espaco]; }
    if (atual && atual !== it) { atual.eq = 0; atual.pn = 0; }
    h.eq[espaco] = it.id; it.eq = h.id;
  }

  function aplicar(cfg = {}) {
    usarSave();
    // Time ideal: heróis e itens que a conta não tem, montados com as tabelas do jogo, entram só nesta cópia.
    if (cfg.extra) {
      for (const h of cfg.extra.herois || []) S.heroes.push(JSON.parse(JSON.stringify(h)));
      for (const it of cfg.extra.itens || []) S.items.push(Object.assign(JSON.parse(JSON.stringify(it)), { eq: 0 }));
      rebuildMaps();
    }
    const base = (S.party || []).map(id => heroMap.get(id)).filter(Boolean);
    if (Array.isArray(cfg.party)) {
      const vistos = new Set(), party = [];
      for (const id of cfg.party.slice(0, 5)) {
        const h = heroMap.get(id);
        if (h && !vistos.has(h.a)) { vistos.add(h.a); party.push(id); }
      }
      while (party.length < 5) party.push(null);
      S.party = party;
    }
    for (const [hid, espacos] of Object.entries(cfg.eq || {})) {
      const h = heroMap.get(+hid);
      if (!h) continue;
      h.eq = h.eq || {};
      for (const [espaco, id] of Object.entries(espacos)) equipar(h, espaco, id == null ? null : +id);
    }
    for (const [hid, ab] of Object.entries(cfg.ab || {})) {
      const h = heroMap.get(+hid), n = h ? AGENTS[h.a].abil.length : 0;
      if (h && Array.isArray(ab) && ab.length === 2 && ab[0] !== ab[1] && ab.every(x => Number.isInteger(x) && x >= 0 && x < n)) h.ab = [ab[0], ab[1]];
    }
    // Potencial: todos do time no nível do herói de maior nível do time base (só dentro da simulação).
    if (cfg.nivel === 'potencial') {
      const L = Math.max(0, ...base.map(h => h.lv));
      for (const h of partyHeroes()) h.lv = Math.max(h.lv, Math.min(L, teto(h)));
    }
    // Níveis a mais para todo o time (estimativa de quanto falta para passar de fase).
    if (Number.isInteger(cfg.mais) && cfg.mais > 0) for (const h of partyHeroes()) h.lv += cfg.mais;
    // Pets: os de compra (Time ideal) entram só nesta cópia; depois, quem usa cada pet.
    if (cfg.extra && cfg.extra.pets) {
      S.pets = S.pets || {};
      for (const p of cfg.extra.pets) S.pets[p.id] = { sp: p.sp, r: p.r, ln: p.ln.slice() };
    }
    if (cfg.pt) atribuirPets(cfg.pt);
    else if (cfg.ptAuto) atribuirPets(petsPorModo(partyHeroes(), cfg.ptAuto));
    return partyHeroes();
  }

  // ---- Pets: quem usa cada um ----
  // Um pet por herói e um herói por pet (como o ptFix do jogo). pt: { heroiId: petId | null }.
  function atribuirPets(pt) {
    for (const [hid, id] of Object.entries(pt || {})) {
      const h = heroMap.get(+hid);
      if (!h) continue;
      if (id && petDoSave(id)) {
        for (const o of S.heroes) if (o && o !== h && o.pt === id) delete o.pt;
        h.pt = id;
      } else delete h.pt;
    }
  }
  const petsValidos = () => Object.keys(S.pets || {}).filter(id => !ou(() => petBad(S.pets[id]), 'inválido'));
  const ptDoTime = () => Object.fromEntries(partyHeroes().map(h => [h.id, petDoSave(h.pt) ? h.pt : null]));
  // Ganho de poder (relativo) de cada pet em cada herói do time, sem pet como base. O poder do jogo conta as linhas
  // do próprio herói (dano, vida, redução de dano, cura, escudo, crítico, dano em chefes); as de equipe (EXP, ouro,
  // movimento) não mudam o poder e são tratadas à parte.
  function ganhosPets(time, ids) {
    const antes = time.map(h => h.pt);
    for (const h of time) delete h.pt;
    const base = time.map(h => poder(h));
    const g = time.map((h, k) => { const m = {}; for (const id of ids) { h.pt = id; m[id] = poder(h) / Math.max(1, base[k]) - 1; } delete h.pt; return m; });
    time.forEach((h, k) => { if (antes[k]) h.pt = antes[k]; });
    return g;
  }
  // Distribuição gulosa: o par herói-pet de maior ganho primeiro. `forcar` põe antes um pet num herói.
  function gulosaPets(time, ids, g, forcar) {
    const pt = {}, usados = new Set();
    if (forcar) { pt[forcar.h] = forcar.id; usados.add(forcar.id); }
    const pares = [];
    time.forEach((h, k) => { if (pt[h.id] === undefined) for (const id of ids) pares.push([g[k][id], h.id, id]); });
    pares.sort((a, b) => b[0] - a[0]);
    for (const [ga, hid, id] of pares) { if (pt[hid] !== undefined || usados.has(id) || !(ga > 0)) continue; pt[hid] = id; usados.add(id); }
    for (const h of time) if (pt[h.id] === undefined) pt[h.id] = null;
    return pt;
  }
  // O pet com a maior linha de equipe `linha` (xp, gold, ms) vai no herói que menos perde com ele; o resto, guloso.
  function petsComLinha(time, ids, g, linha) {
    const val = (id) => { const p = S.pets[id]; return p.ln.includes(linha) ? petVal(linha, p.r) : 0; };
    const melhor = ids.filter(id => val(id) > 0).sort((a, b) => val(b) - val(a))[0];
    if (!melhor) return null;
    let k0 = 0, perda = Infinity;
    time.forEach((h, k) => { const p = Math.max(0, ...ids.map(id => g[k][id])) - g[k][melhor]; if (p < perda) { perda = p; k0 = k; } });
    return gulosaPets(time, ids, g, { h: time[k0].id, id: melhor });
  }
  // Modo automático: 'poder' (guloso) ou com a linha de equipe da prioridade ('xp' → EXP, 'ouro' → ouro).
  function petsPorModo(time, modo) {
    const ids = petsValidos();
    if (!ids.length) return Object.fromEntries(time.map(h => [h.id, null]));
    const g = ganhosPets(time, ids);
    const linha = { xp: 'xp', ouro: 'gold' }[modo];
    return (linha && petsComLinha(time, ids, g, linha)) || gulosaPets(time, ids, g);
  }
  const fmtPct = (v) => String(Math.round(v * 1000) / 10).replace('.', ',');
  const linhaPet = (k, r) => `${ou(() => PET_LINE_TXT[k], k) || k} +${fmtPct(petVal(k, r))}%`;
  function petInfo(id) {
    const p = petDoSave(id);
    if (!p) return null;
    return { id, nome: ou(() => PET_NAMES[p.sp], 'Pet') || 'Pet', r: p.r, raridade: RAR[p.r]?.name ?? String(p.r), cor: RAR[p.r]?.color || '',
      ln: p.ln.slice(), linhas: p.ln.map(k => linhaPet(k, p.r)), equipe: p.ln.filter(k => PET.TEAM[k]), hipo: /^x/.test(id) };
  }
  // Pet de compra: a espécie não muda os bônus (petMake sorteia a espécie e as linhas à parte).
  function petInfoDe(id) {
    const i = petInfo(id);
    if (i && i.hipo) i.nome = 'Pet (qualquer espécie)';
    return i;
  }

  const poder = (h) => heroCalc(h).power;
  // Nome que o jogo mostra (inm): o `nm` do save é o nome interno ("Espada Longa" aparece como "Espada Alada").
  const nomeItem = (it) => { if (!it) return ''; try { return inm(it.nm) || it.nm || ''; } catch { return it.nm || ''; } };
  // Nível máximo da raridade do herói (do próprio jogo).
  const teto = (h) => (RAR[h.r] && Number.isFinite(RAR[h.r].cap) ? RAR[h.r].cap : Infinity);

  function avaliar(cfg, opc = {}) {
    const fase = Number.isInteger(opc.fase) ? opc.fase : (usarSave(), S.prog.cur);
    const sementes = opc.sementes || [1, 2];
    const agora = Date.now();
    const lutas = [];
    let poderTime = 0, aAltura = null;
    for (const sd of sementes) {
      const time = aplicar(cfg);
      if (!time.length) throw new Error('time vazio');
      poderTime = partyPower();
      aAltura = tentar(() => bossWorthy(fase));
      // Farm repetido: sem a primeira vitória (baú garantido) e com todos os baús prontos, para medir a chance de cada um.
      S.prog.firsts = Object.assign({}, S.prog.firsts, { ['c' + fase]: 1, ['w' + fase]: 1 });
      for (const k of Object.keys(S.cd || {})) S.cd[k] = 0;
      const baus0 = Object.assign({}, S.chests);
      const r = campSim(fotos(time), sd, fase);
      const baus = {};
      for (const k in S.chests) if (S.chests[k] > (baus0[k] || 0)) baus[k] = 1;
      lutas.push({ venceu: !!r.win, d: r.d, t: r.t, x: r.x, g: r.g, k: r.k, mortes: r.deaths, baus });
    }
    usarSave();
    const bonus = bonusDaConta(agora);
    const media = (f) => lutas.reduce((a, l) => a + f(l), 0) / lutas.length;
    const duracao = media(l => l.d);
    const porHora = duracao > 0 ? 3600 / duracao : 0;
    const bausHora = {};
    let notaBaus = 0;
    for (const k of Object.keys(PESO_BAU)) {
      const p = media(l => (l.baus[k] ? 1 : 0));
      if (!p) continue;
      // Cada baú tem recarga (do próprio jogo): não sai mais de um por recarga.
      const v = Math.min(porHora * p, 3600 / campChestCd(k, fase));
      bausHora[k] = v;
      notaBaus += v * PESO_BAU[k];
    }
    return {
      fase, vitorias: lutas.filter(l => l.venceu).length, lutas: lutas.length, duracao,
      xp: duracao > 0 ? media(l => l.x) * xpFrontMul(fase, S.prog.max) * campRwMul('xp', bonus) * porHora : 0,
      ouro: duracao > 0 ? media(l => l.g) * campRwMul('gold', bonus) * porHora : 0,
      baus: notaBaus, bausHora, mortes: media(l => l.mortes), abates: media(l => l.k), aguenta: media(l => l.t), poderTime, aAltura,
    };
  }

  // Itens livres para o time: os que não estão num herói do time (ficam no inventário ou em heróis de fora).
  function livres(espaco) {
    const doTime = new Set(partyHeroes().map(h => h.id));
    return S.items.filter(it => it.s === espaco && !(it.eq && doTime.has(it.eq)));
  }

  function eqDoTime() {
    const eq = {};
    // Todos os espaços, com null nos vazios: assim um espaço esvaziado continua vazio ao reaplicar.
    for (const h of partyHeroes()) eq[h.id] = Object.fromEntries(SLOTS.map(k => [k, h.eq[k] || null]));
    return eq;
  }

  // Guarda e restaura quem usa cada item (mais barato que recarregar o save a cada opção).
  function guardarEq() {
    return { itens: S.items.filter(Boolean).map(it => [it, it.eq, it.pn]), herois: S.heroes.filter(Boolean).map(h => [h, Object.assign({}, h.eq)]) };
  }
  function restaurarEq(g) {
    for (const [it, eq, pn] of g.itens) { it.eq = eq; it.pn = pn; }
    for (const [h, eq] of g.herois) h.eq = Object.assign({}, eq);   // cópia: o guardado pode ser restaurado de novo
  }

  // Conjuntos que dá para montar num herói, a partir do estado atual: as melhores peças de cada conjunto por
  // espaço, em 2, 4 e 6 peças (o jogo usa só a faixa mais alta, com a força pela raridade média das peças).
  // Entram também peças que estão em outro herói do time: ele perde a peça e o espaço dele é preenchido de novo
  // com o melhor item livre. Cada opção traz o equipamento do time inteiro e o poder do time com ela.
  // Ordem: a faixa mais alta de cada conjunto primeiro (pelo poder), depois as outras (pelo poder). O estado volta
  // ao que era.
  function opcoesConjunto(hid) {
    const h = heroMap.get(hid);
    if (!h) return [];
    const doTime = new Set(partyHeroes().map(x => x.id));
    const nota = (it) => [it.r, it.eq === h.id ? 2 : (!it.eq || !doTime.has(it.eq) ? 1 : 0)];
    const melhorQue = (a, b) => { const na = nota(a), nb = nota(b); return na[0] !== nb[0] ? na[0] > nb[0] : na[1] > nb[1]; };
    // Em cada espaço, a peça de cada conjunto que mais dá poder ao herói sozinha (na dúvida, a que já é dele ou a
    // livre, para não tirar de outro herói do time). A raridade entra pelo poder e pela força do bônus.
    const porConj = {};
    const g0 = guardarEq();
    for (const it of S.items) {
      if (!it || !SLOTS.includes(it.s)) continue;
      const k = setKeyOf(it);
      if (!k || !SETS[k]?.t) continue;
      equipar(h, it.s, it.id);
      const cand = { it, p: poder(h), r: it.r, pref: nota(it)[1] };
      restaurarEq(g0);
      const c = porConj[k] = porConj[k] || {};
      const ant = c[it.s];
      if (!ant || cand.p > ant.p * 1.001 || (cand.p >= ant.p * 0.999 && cand.pref > ant.pref)) c[it.s] = cand;
    }
    for (const c of Object.values(porConj)) for (const s of Object.keys(c)) c[s] = c[s].it;
    const montarOpcao = (pecas) => {
      const g = guardarEq();
      const roubados = new Set();
      for (const it of pecas) {
        const dono = it.eq && it.eq !== h.id ? heroMap.get(it.eq) : null;
        equipar(h, it.s, it.id);
        if (dono && doTime.has(dono.id)) roubados.add(dono);
      }
      // Quem perdeu uma peça fica com o melhor item livre naquele espaço (pelo poder dele).
      for (const d of roubados) for (const espaco of SLOTS) {
        if (d.eq[espaco]) continue;
        let melhor = null;
        for (const it of livres(espaco)) {
          equipar(d, espaco, it.id);
          const p = poder(d);
          if (!melhor || p > melhor.p) melhor = { id: it.id, p };
          equipar(d, espaco, null);
        }
        if (melhor) equipar(d, espaco, melhor.id);
      }
      const r = { eq: eqDoTime(), poder: partyPower(), mexeEmOutros: roubados.size > 0 };
      restaurarEq(g);
      return r;
    };
    const topo = [], resto = [];
    for (const [k, pecas] of Object.entries(porConj)) {
      const lista = Object.values(pecas).sort((a, b) => (melhorQue(a, b) ? -1 : 1));
      const tiers = SET_TIERS.filter(t => SETS[k].t[t] && lista.length >= t).sort((a, b) => b - a);
      tiers.forEach((n, i) => {
        // Com menos peças que o conjunto inteiro, ficam de preferência as de atributo: capacete e acessório têm
        // modificadores e efeitos próprios, que um item de fora do conjunto pode trazer.
        const escolha = n >= lista.length ? lista : lista.slice()
          .sort((a, b) => (ATRIBUTO.includes(b.s) - ATRIBUTO.includes(a.s)) || (melhorQue(a, b) ? -1 : 1)).slice(0, n);
        const op = Object.assign({ k, nome: SETS[k].n || k, n }, montarOpcao(escolha));
        (i === 0 ? topo : resto).push(op);
      });
    }
    const porPoder = (a, b) => b.poder - a.poder;
    return [...topo.sort(porPoder), ...resto.sort(porPoder)];
  }

  Object.assign(funcoes, {
    dadosBusca(nivel) {
      usarSave();
      const L = Math.max(0, ...partyHeroes().map(h => h.lv));
      const herois = S.heroes.filter(Boolean).map(h => {
        const copia = Object.assign({}, h, { eq: {} });
        if (nivel === 'potencial') copia.lv = Math.max(copia.lv, Math.min(L, teto(copia)));
        const ag = AGENTS[h.a];
        return {
          id: h.id, a: h.a, nome: ag.name, funcao: ag.role, funcaoNome: ROLES[ag.role]?.name || ag.role,
          r: h.r, raridade: RAR[h.r]?.name ?? String(h.r), cor: RAR[h.r]?.color || '', lv: h.lv, ab: h.ab.slice(),
          habilidades: ag.abil.map(x => x.n), poderBase: poder(copia), poder: poder(h), pt: petDoSave(h.pt) ? h.pt : null,
        };
      });
      const itens = S.items.filter(Boolean).map(it => ({ id: it.id, s: it.s, r: it.r, nm: it.nm, nome: nomeItem(it), raridade: RAR[it.r]?.name ?? String(it.r), cor: RAR[it.r]?.color || '', eq: it.eq || 0, pn: it.pn || 0, conj: ou(() => setKeyOf(it), '') || '', conjNome: ou(() => SETS[setKeyOf(it)]?.n, '') || '' }));
      return {
        herois, itens, espacos: SLOTS.slice(), atributo: ATRIBUTO.slice(), nomesEspaco: Object.fromEntries(SLOTS.map(sl => [sl, ou(() => SLOT_NAME[sl], sl) || sl])),
        atual: { party: S.party.slice(), eq: eqDoTime(), ab: Object.fromEntries(partyHeroes().map(h => [h.id, h.ab.slice()])), pt: ptDoTime() },
        pets: petsValidos().map(id => Object.assign(petInfo(id), { heroi: (S.heroes.find(h => h && h.pt === id) || {}).id || 0 })),
        faseMax: S.prog.max, faseAtual: S.prog.cur,
      };
    },

    listaFases(n = 15) {
      usarSave();
      const fases = [];
      for (let s = S.prog.max; s >= 0 && fases.length < n; s--) fases.push({ fase: s, rotulo: stageLabel(s) });
      return fases;
    },

    avaliar(cfg, opc) { return avaliar(cfg, opc); },

    // Vários times numa chamada só (menos idas e voltas). distribuir: os itens da conta são repartidos antes.
    avaliarLote(lista, opc) {
      return lista.map(c => {
        let cfg = c;
        if (c.distribuir) { cfg = funcoes.distribuirItens(c); cfg.extra = c.extra; }
        return avaliar(cfg, opc);
      });
    },

    // Modo potencial: EXP que cada herói do time recomendado precisa para chegar ao nível L (curva do jogo, xpReq).
    xpAteNivel(cfg, L) {
      const time = aplicar(Object.assign({}, cfg, { nivel: 'atual', mais: 0 }));
      return time.map(h => {
        let falta = 0;
        const alvo = Math.min(L, teto(h));
        const t = { lv: h.lv, r: h.r };
        for (; t.lv < alvo; t.lv++) falta += xpReq(t);
        return { id: h.id, nivel: h.lv, alvo, falta: Math.max(0, falta - (h.lv < alvo ? (h.xp || 0) : 0)) };
      });
    },

    // EXP que cada herói do time precisa para subir `mais` níveis (curva do próprio jogo, xpReq).
    xpNecessario(cfg, mais) {
      const time = aplicar(Object.assign({}, cfg, { mais: 0 }));
      return time.map(h => {
        let falta = -(h.xp || 0);
        const t = { lv: h.lv, r: h.r };
        for (let i = 0; i < mais; i++) { falta += xpReq(t); t.lv++; }
        return { id: h.id, falta: Math.max(0, falta) };
      });
    },

    // Itens de atributo por ganho relativo (método guloso por rodadas, só com itens livres);
    // um item por herói em cada rodada e, na disputa, quem ganha mais. Depois preenche espaços vazios.
    distribuirItens(cfg) {
      aplicar(cfg);
      const time = partyHeroes();
      for (let rodada = 0; rodada < 20; rodada++) {
        const propostas = [];
        for (const h of time) {
          const antes = poder(h);
          let melhor = null;
          for (const espaco of ATRIBUTO) {
            const atual = h.eq[espaco] || null;
            for (const it of livres(espaco)) {
              equipar(h, espaco, it.id);
              const g = poder(h) / Math.max(1, antes) - 1;
              if (!melhor || g > melhor.g) melhor = { h, espaco, id: it.id, g };
              equipar(h, espaco, atual);
            }
            if (atual) equipar(h, espaco, atual);
          }
          if (melhor && melhor.g > 0.0005) propostas.push(melhor);
        }
        if (!propostas.length) break;
        propostas.sort((a, b) => b.g - a.g);
        const usados = new Set();
        let mudou = false;
        for (const p of propostas) {
          if (usados.has(p.id) || !livres(p.espaco).some(it => it.id === p.id)) continue;
          equipar(p.h, p.espaco, p.id);
          usados.add(p.id);
          mudou = true;
        }
        if (!mudou) break;
      }
      for (const h of time) for (const espaco of SLOTS) {
        if (h.eq[espaco]) continue;
        let melhor = null;
        for (const it of livres(espaco)) {
          equipar(h, espaco, it.id);
          const p = poder(h);
          if (!melhor || p > melhor.p) melhor = { id: it.id, p };
          equipar(h, espaco, null);
        }
        if (melhor) equipar(h, espaco, melhor.id);
      }
      // Conjuntos completos (6 peças) não saem daqui: este método põe uma peça por vez e só nos 4 espaços de
      // atributo, e a 5ª peça não ativa nada. Eles são testados em luta no refino (conjuntos()).
      return { party: S.party.slice(), eq: eqDoTime(), ab: cfg.ab || {}, nivel: cfg.nivel, pt: ptDoTime() };
    },

    // Candidatos para testar em batalha num espaço de um herói (pelo ganho de força, só para escolher quem testar).
    topItens(cfg, hid, espaco, k = 3) {
      aplicar(cfg);
      const h = heroMap.get(hid);
      if (!h) return [];
      const atual = h.eq[espaco] || null;
      const lista = [];
      for (const it of livres(espaco)) {
        if (it.id === atual) continue;
        equipar(h, espaco, it.id);
        lista.push({ id: it.id, p: poder(h) });
        equipar(h, espaco, atual);
      }
      return lista.sort((a, b) => b.p - a.p).slice(0, k).map(x => x.id);
    },

    // Conjuntos que dá para montar num herói (ver opcoesConjunto).
    conjuntos(cfg, hid) {
      aplicar(cfg);
      return opcoesConjunto(hid);
    },

    // Distribuições de pets para testar em luta: a de agora, a gulosa pelo poder e uma com o melhor pet de cada
    // linha de equipe (EXP, ouro, movimento) no herói que menos perde com ele. Cada uma traz o time inteiro.
    opcoesPets(cfg) {
      const time = aplicar(cfg);
      const ids = petsValidos();
      if (!ids.length) return [];
      const g = ganhosPets(time, ids);
      const ops = [{ nome: 'atual', pt: ptDoTime() }, { nome: 'poder', pt: gulosaPets(time, ids, g) }];
      for (const linha of Object.keys(PET.TEAM)) { const pt = petsComLinha(time, ids, g, linha); if (pt) ops.push({ nome: linha, pt }); }
      const vistos = new Set();
      return ops.filter(o => { const k = JSON.stringify(o.pt); if (vistos.has(k)) return false; vistos.add(k); return true; });
    },

    // Os k pets que mais aumentam o poder de um herói (fora o que ele já usa), para trocas uma a uma em luta.
    topPets(cfg, hid, k = 3) {
      const time = aplicar(cfg);
      const i = time.findIndex(h => h.id === hid);
      if (i < 0) return [];
      const ids = petsValidos().filter(id => id !== time[i].pt);
      const g = ganhosPets([time[i]], ids)[0];
      return ids.sort((a, b) => g[b] - g[a]).slice(0, k);
    },

    // Pet "de compra" para um herói, na raridade r: as linhas do próprio herói que mais aumentam o poder dele
    // (as de equipe não mudam o poder). Traz também trocas de uma linha por outra, pelo poder, para a luta decidir.
    petIdeal(cfg, hid, r, id) {
      aplicar(cfg);
      const h = heroMap.get(hid);
      if (!h) throw new Error('herói não encontrado: ' + hid);
      r = clamp(r | 0, 0, PET.SC.length - 1);
      const n = PET.NL[r], proprias = PET_LINES.filter(k => !PET.TEAM[k]);
      S.pets = S.pets || {};
      const medir = (ln) => { S.pets[id] = { sp: PET.SPECIES[0], r, ln }; h.pt = id; return poder(h); };
      const ln = [];
      for (let k = 0; k < n; k++) {
        let melhor = null;
        for (const x of proprias) { if (ln.includes(x)) continue; const p = medir([...ln, x]); if (!melhor || p > melhor.p) melhor = { x, p }; }
        if (melhor) ln.push(melhor.x);
      }
      const alt = [];
      for (let i = 0; i < ln.length; i++) for (const x of proprias) {
        if (ln.includes(x)) continue;
        const l2 = ln.slice(); l2[i] = x;
        alt.push({ ln: l2, p: medir(l2) });
      }
      return { pet: { id, sp: PET.SPECIES[0], r, ln }, alternativas: alt.sort((a, b) => b.p - a.p).map(a => a.ln) };
    },
  });

  // ---------------- Etapa 5: análise de build rápida (sem luta) ----------------
  // Usa o avaliador de build do próprio jogo: bldScore (atributos, prioridade da build, capacete, acessório e
  // conjuntos), a build recomendada de cada personagem (bldSpec, da BUILD_TAB) e o escolhedor de itens do jogo
  // para essa build (bldPickEq). Modo 'map' (mapa/farm) ou 'boss' (chefes).
  function analisarBuild(modo) {
    modo = modo === 'boss' ? 'boss' : 'map';
    usarSave();
    const time = partyHeroes();
    const nomeSlot = (sl) => SLOT_NAME[sl] || sl;
    const descr = (it) => it ? { nome: nomeItem(it), raridade: RAR[it.r]?.name, conjunto: SETS[setKeyOf(it)]?.n || '', linhas: ou(() => itemLines(it), []) } : null;
    const nomeMod = (k) => ABIL_MODS[k]?.name || k;
    const nomeIdolo = (k) => { const d = IDOLS[k]?.d || k; return d.replace(/\s*\+?\{v\}\s*(de\s)?/, ' ').replace(/\s+/g, ' ').trim(); };
    // Itens já no time ficam presos ao herói que os usa; cada herói, na ordem, pega os seus (como o jogo faz).
    const presos = new Set(), usadosConj = new Set();
    for (const h of time) for (const sl of SLOTS) if (h.eq[sl]) presos.add(h.eq[sl]);
    const herois = [];
    for (const h of time) {
      const ag = AGENTS[h.a];
      const spec = ou(() => bldSpec(h, modo), null);
      const tab = ou(() => bldTab(h), null);
      const poder0 = heroCalc(h).power;
      const nota0 = ou(() => bldScore(h, modo), null);
      // Quanto rende cada ponto de atributo agora (atributo no teto rende ~0).
      const porPonto = Object.fromEntries(STATS.map((st, k) => { const b0 = h.b[k]; h.b[k] = b0 + 10; const p = heroCalc(h).power; h.b[k] = b0; return [st, (p - poder0) / 10]; }));
      const maxPP = Math.max(1e-9, ...Object.values(porPonto));
      const capAtual = h.eq.habilidade && itemMap.get(h.eq.habilidade);
      const idlAtual = h.eq.idolo && itemMap.get(h.eq.idolo);
      const x = {
        id: h.id, nome: ag.name, funcao: ROLES[ag.role]?.name, raridade: RAR[h.r]?.name, lv: h.lv, poder: poder0,
        habilidades: h.ab.map(k => ag.abil[k]?.n),
        conjuntos: ou(() => bldWornTxt(h), '') || 'nenhum',
        rende: STATS.map(st => ({ nome: STAT_NAME[st], rel: Math.round(porPonto[st] / maxPP * 100) })).sort((a, b) => b.rel - a.rel),
        trocas: [], semBuild: !spec,
      };
      if (spec) {
        const own = new Set(SLOTS.map(sl => h.eq[sl]).filter(Boolean));
        const excl = new Set([...presos].filter(id => !own.has(id)));
        const eqNovo = ou(() => bldPickEq(h, modo, excl, spec.ab), null) || Object.assign({}, h.eq);
        const novo = Object.assign({}, h, { eq: eqNovo, ab: spec.ab.slice() });
        const nota1 = bldScore(novo, modo), poder1 = heroCalc(novo).power;
        for (const id of own) presos.delete(id);
        for (const sl of SLOTS) if (eqNovo[sl]) presos.add(eqNovo[sl]);
        x.eqNovo = eqNovo;
        x.build = {
          modo, ab: spec.ab.slice(), porque: tab?.why || '', ganhoMedido: spec.m || '',
          habilidades: spec.ab.map(k => ag.abil[k]?.n), habilidadesOk: spec.ab.slice().sort().join() === h.ab.slice().sort().join(),
          atributos: spec.st.map(st => ({ nome: STAT_NAME[st], rel: Math.round(porPonto[st] / maxPP * 100) })),
          conjunto: ou(() => bldSetTxt(spec), ''), pecas: ou(() => bldSetTiers(spec, bldSetCount(h)), 0), pecasMax: spec.set.length > 1 ? 3 : 3,
          capacete: spec.rel.map(nomeMod), capaceteHoje: capAtual?.md ? Object.keys(capAtual.md).map(nomeMod) : [],
          acessorio: spec.idol.map(nomeIdolo), acessorioHoje: idlAtual?.idl ? idlAtual.idl.map(e => nomeIdolo(e.k)) : [],
          nota0, nota1, poder1, conjuntosDepois: ou(() => bldWornTxt(novo), '') || 'nenhum',
        };
        for (const sl of SLOTS) {
          if ((eqNovo[sl] || 0) === (h.eq[sl] || 0)) continue;
          const it = eqNovo[sl] ? itemMap.get(eqNovo[sl]) : null, atual = h.eq[sl] ? itemMap.get(h.eq[sl]) : null;
          const dono = it && it.eq && it.eq !== h.id ? heroMap.get(it.eq) : null;
          const noTime = dono && time.includes(dono);
          const so = Object.assign({}, h, { eq: Object.assign({}, h.eq, { [sl]: eqNovo[sl] }) });
          if (!eqNovo[sl]) delete so.eq[sl];
          const c0 = bldSetCount(h), c1 = bldSetCount(so);
          const quebra = Object.keys(c0).filter(kk => SETS[kk] && Math.floor(Math.min(6, c0[kk]) / 2) > Math.floor(Math.min(6, c1[kk] || 0) / 2))
            .map(kk => `${SETS[kk].n} (${c0[kk]}) → (${c1[kk] || 0})`);
          x.trocas.push({ sl, id: eqNovo[sl] || null, espaco: nomeSlot(sl), de: descr(atual), para: descr(it), quebra,
            deOnde: !it ? '' : dono ? (noTime ? `hoje com ${AGENTS[dono.a].name}, que também troca de item` : `está com ${AGENTS[dono.a].name} (fora do time)`) : 'do inventário' });
        }
      }
      // Além das sugestões do jogo: itens livres que fecham uma faixa de um conjunto que o herói já usa
      // (ex.: voltar ao Alado 6). Cada um é conferido na luta como as outras trocas.
      {
        const c0 = bldSetCount(h);
        const jaTem = new Set(x.trocas.map(t => t.sl + ':' + t.id));
        for (const kk of Object.keys(c0)) {
          if (!SETS[kk] || c0[kk] >= 6 || c0[kk] % 2 === 0) continue;
          for (const sl of SLOTS) {
            const cur = h.eq[sl] && itemMap.get(h.eq[sl]);
            if (cur && setKeyOf(cur) === kk) continue;
            const cand = S.items.filter(it => it.s === sl && setKeyOf(it) === kk && !presos.has(it.id) && !usadosConj.has(it.id) && !(it.eq && it.eq !== h.id && time.some(o => o.id === it.eq)))
              .sort((a, b) => b.r - a.r || heroCalc(Object.assign({}, h, { eq: Object.assign({}, h.eq, { [sl]: b.id }) })).power - heroCalc(Object.assign({}, h, { eq: Object.assign({}, h.eq, { [sl]: a.id }) })).power)[0];
            if (!cand || jaTem.has(sl + ':' + cand.id)) continue;
            const dono = cand.eq && cand.eq !== h.id ? heroMap.get(cand.eq) : null;
            usadosConj.add(cand.id);
            x.trocas.push({ sl, id: cand.id, espaco: nomeSlot(sl), de: descr(cur), para: descr(cand), quebra: [], completa: `${SETS[kk].n} (${c0[kk]}) → (${c0[kk] + 1})`,
              deOnde: dono ? `está com ${AGENTS[dono.a].name} (fora do time)` : 'do inventário' });
          }
        }
      }
      herois.push(x);
    }
    return { em: Date.now(), modo, poderTime: time.reduce((a, h) => a + heroCalc(h).power, 0), herois };
  }

  // ---------------- Time ideal: heróis e itens que a conta não tem ----------------
  // O jogo sorteia os atributos (genHero) e os itens (genItem). Aqui eles são montados com as mesmas tabelas
  // (RAR, ROLE_W, ITEM_FAMILIES, ABIL_MODS, IDOLS...) numa qualidade fixa escolhida, em vez de sorteados.
  const ou = (f, d) => { try { const v = f(); return v == null ? d : v; } catch { return d; } };
  const ID_HIPO = 900000000;
  let seqItem = 0;
  const familiasOk = () => Object.keys(ITEM_FAMILIES).filter(f => SLOTS.every(sl => ITEM_FAMILIES[f][sl] && ITEM_GEN[sl].includes(ITEM_FAMILIES[f][sl][0])));

  // Atributos-base com a qualidade (potencial do jogo, heroPot) pedida: os atributos garantidos em 100 da raridade
  // ficam nos atributos que mais pesam para a função do herói; os outros sobem juntos até chegar ao potencial.
  function atributosHipo(a, r, pot) {
    const R = RAR[r], cap = R.cap, w = ROLE_W[AGENTS[a].role];
    const ordem = STATS.map((st, i) => [i, w[st]]).sort((x, y) => y[1] - x[1]).map(x => x[0]);
    const piso = HERO_STAT_FLOOR[r] || 1;
    const mk = (q) => { const b = STATS.map(() => Math.round(piso + q * (cap - piso))); ordem.slice(0, R.h || 0).forEach(i => { b[i] = Math.max(b[i], 100); }); return b; };
    if (pot >= 100) return mk(1);
    let lo = 0, hi = 1;
    for (let k = 0; k < 30; k++) { const m = (lo + hi) / 2; if (heroPot({ a, r, b: mk(m) }) >= pot) hi = m; else lo = m; }
    return mk(hi);
  }

  function itemHipo(slot, r, q, esc) {
    const R = RAR[r];
    const it = { id: ID_HIPO + 1000000 + (++seqItem), s: slot, r, nm: esc.nm, lk: false, eq: 0, hipo: 1 };
    const fator = 0.85 + 0.3 * q;   // o jogo sorteia de 85% a 115% do valor de referência
    if (slot === 'habilidade') {
      it.md = {};
      for (const k of (esc.md || []).slice(0, ABIL_MOD_COUNT[r])) { const v = ABIL_MODS[k].vals[r]; it.md[k] = k === 'extraHits' ? v : Math.round(v * fator * 1e3) / 1e3; }
    } else if (slot === 'idolo') {
      it.idl = (esc.idl || []).slice(0, idolN(r)).map(k => ({ k, v: Math.round(IDOLS[k].base * IDOL_SCALE[r] * fator * 1e3) / 1e3 }));
    } else {
      const v = Math.round(R.imin + q * (R.imax - R.imin));
      it.st = Object.fromEntries((esc.st || []).slice(0, R.lines[1]).map(k => [k, v]));
    }
    return it;
  }

  // Linhas de atributo de um item de atributo: as que mais aumentam o poder do herói (heroCalc), uma de cada vez.
  function melhoresLinhas(h, slot, r, q, nm) {
    const n = RAR[r].lines[1], escolhidas = [];
    const opcoes = itemStatsOf(slot).slice();
    for (let k = 0; k < n; k++) {
      let melhor = null;
      for (const st of opcoes) {
        if (escolhidas.includes(st)) continue;
        const it = itemHipo(slot, r, q, { nm, st: [...escolhidas, st] });
        S.items.push(it); itemMap.set(it.id, it);
        const antes = h.eq[slot]; h.eq[slot] = it.id;
        const p = heroCalc(h).power;
        h.eq[slot] = antes; S.items.pop(); itemMap.delete(it.id);
        if (!melhor || p > melhor.p) melhor = { st, p };
      }
      if (melhor) escolhidas.push(melhor.st);
    }
    return escolhidas;
  }

  Object.assign(funcoes, {
    analisarBuild(modo) { return analisarBuild(modo); },

    idealInfo() {
      usarSave();
      return {
        personagens: agDropPool().map(a => ({ a, nome: AGENTS[a].name, funcao: AGENTS[a].role, funcaoNome: ROLES[AGENTS[a].role]?.name, habilidades: AGENTS[a].abil.map(x => x.n) })),
        raridades: RAR.slice(0, R_TOP + 1).map((x, r) => ({ r, nome: x.name })),
        qualidades: POT_TIERS.filter(t => t[0] >= 60).map(t => ({ pot: t[0], nome: t[1] })),
        familias: familiasOk().map(f => ({ k: f, nome: SETS[f]?.n || f, papel: SETS[f]?.papel || '' })),
        mods: Object.keys(ABIL_MODS), idolos: IDOL_GEN.slice(), fases: CAL.N,
      };
    },

    rotulos(lista) { return (lista || []).map(s => ({ fase: s, rotulo: stageLabel(s) }));
    },

    // Um herói "de compra": personagem a, raridade r, qualidade pot (do jogo), nível 1 (o modo nivelado sobe na simulação).
    heroiHipo(a, r, pot) {
      const role = AGENTS[a].role;
      const h = { id: ID_HIPO + a * 10 + r, a, r, b: atributosHipo(a, r, pot), lv: 1, xp: 0, txp: 0, ab: DEFAULT_ABIL[role].slice(), eq: {}, lk: false, hipo: 1 };
      return Object.assign(h, { pot: heroPot(h), qualidade: potTier(heroPot(h)).n });
    },

    // Kit de itens ideais para um herói: conjunto por espaço (fams[espaço]), capacete com os modificadores md,
    // acessório com os efeitos idl; nos itens de atributo, as linhas que mais aumentam o poder do herói.
    kitIdeal(cfg, hid, esc) {
      aplicar(cfg);
      const h = heroMap.get(hid);
      if (!h) throw new Error('herói não encontrado: ' + hid);
      const r = esc.r, q = esc.q;
      const itens = [];
      for (const slot of SLOTS) {
        const fam = (esc.fams && esc.fams[slot]) || esc.fam;
        const nm = ITEM_FAMILIES[fam][slot][0];
        if (slot === 'habilidade') itens.push(itemHipo(slot, r, q, { nm, md: esc.md || [] }));
        else if (slot === 'idolo') itens.push(itemHipo(slot, r, q, { nm, idl: esc.idl || [] }));
        else itens.push(itemHipo(slot, r, q, { nm, st: melhoresLinhas(h, slot, r, q, nm) }));
      }
      return itens;
    },

    // Ponto de partida do kit de um herói, só pelo poder (heroCalc): o conjunto, os modificadores do capacete e os
    // efeitos do acessório que mais aumentam o poder. A luta decide depois, no refino; aqui só se escolhe por onde começar.
    kitPorPoder(cfg, hid, esc) {
      const r = esc.r, q = esc.q;
      const combos = (lista, k) => { const out = []; const rec = (i, acc) => { if (acc.length === k) { out.push(acc.slice()); return; } for (let j = i; j < lista.length; j++) { acc.push(lista[j]); rec(j + 1, acc); acc.pop(); } }; rec(0, []); return out; };
      const vestir = (h, itens) => { for (const it of itens) { S.items.push(it); itemMap.set(it.id, it); h.eq[it.s] = it.id; } };
      const porFamilia = [];
      for (const fam of familiasOk()) {
        const itens = funcoes.kitIdeal(cfg, hid, { r, q, fam, md: [], idl: [] });
        const h = heroMap.get(hid);
        vestir(h, itens);
        porFamilia.push({ fam, poder: heroCalc(h).power });
      }
      porFamilia.sort((x, y) => y.poder - x.poder);
      const fam = porFamilia[0].fam;
      const base = funcoes.kitIdeal(cfg, hid, { r, q, fam, md: [], idl: [] });
      const h = heroMap.get(hid);
      vestir(h, base);
      const medir = (slot, esc2) => { const it = itemHipo(slot, r, q, Object.assign({ nm: ITEM_FAMILIES[fam][slot][0] }, esc2)); S.items.push(it); itemMap.set(it.id, it); const antes = h.eq[slot]; h.eq[slot] = it.id; const p = heroCalc(h).power; h.eq[slot] = antes; return p; };
      const md = combos(Object.keys(ABIL_MODS), ABIL_MOD_COUNT[r]).map(c => ({ c, p: medir('habilidade', { md: c }) })).sort((x, y) => y.p - x.p);
      const idl = combos(IDOL_GEN, idolN(r)).map(c => ({ c, p: medir('idolo', { idl: c }) })).sort((x, y) => y.p - x.p);
      return { fam, md: md[0].c, idl: idl[0].p > idl[idl.length - 1].p ? idl[0].c : [], porFamilia, mdOpcoes: md.map(x => x.c), idlOpcoes: IDOL_GEN.slice() };
    },

    // Poder de um herói com um kit (sem luta): só para escolher os pontos de partida da busca.
    poderCom(cfg) { const t = aplicar(cfg); return t.map(h => ({ id: h.id, poder: heroCalc(h).power })); },

    // Descrição do time de uma configuração, com os textos do próprio jogo (itemLines, SETS, potTier).
    descreverTime(cfg) {
      const time = aplicar(cfg);
      return time.map(h => {
        const ag = AGENTS[h.a];
        return {
          id: h.id, nome: ag.name, funcao: ROLES[ag.role]?.name, raridade: RAR[h.r]?.name, cor: RAR[h.r]?.color || '', hipo: !!h.hipo, lv: h.lv,
          qualidade: potTier(heroPot(h)).n, pot: heroPot(h), poder: heroCalc(h).power,
          habilidades: h.ab.map(i => ag.abil[i]?.n),
          pet: petInfoDe(h.pt),
          conjuntos: ou(() => heroSets(h).filter(x => x.tier).map(x => `${SETS[x.k]?.n || x.k} (${x.tier} peças)`), []),
          faixas: ou(() => heroSets(h).filter(x => x.tier).map(x => ({ nome: SETS[x.k]?.n || x.k, n: x.tier })), []),
          itens: SLOTS.map(sl => { const it = h.eq[sl] && itemMap.get(h.eq[sl]); return it ? { espaco: SLOT_NAME[sl], nome: nomeItem(it), raridade: RAR[it.r]?.name, cor: RAR[it.r]?.color || '', conjunto: SETS[setKeyOf(it)]?.n || '', linhas: ou(() => itemLines(it), []), hipo: !!it.hipo, id: it.id } : { espaco: SLOT_NAME[sl], vazio: true }; }),
        };
      });
    },
  });

  window.__otimizador = {
    chamar(fn, args) {
      if (!Object.prototype.hasOwnProperty.call(funcoes, fn)) return { ok: false, err: 'função desconhecida: ' + fn };
      try { return { ok: true, res: funcoes[fn](...args) }; }
      catch (e) {
        // Nome que só a luta usa e não veio nos arquivos carregados: o processo principal procura e tenta de novo.
        const falta = e instanceof ReferenceError && /^([\w$]+) is not defined$/.exec(e.message)?.[1];
        return { ok: false, falta: falta || null, err: String(e && e.stack || e).slice(0, 800) };
      }
    },
  };
})();
