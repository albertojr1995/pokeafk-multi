// Luta de ginásio e Liga pelas regras do jogo (guia do jogo, "Sem troca de Pokémon"): ninguém troca no meio,
// o próximo só entra quando o atual desmaia, sem espécie repetida e com tempo limite.
// Função pura, sem Electron: roda dentro da janela do jogo (ferramentas-pagina.js) e no Node, para testar.
// pokes: [{ uid, dex, hp, curas, contra: [{ meu, dele, golpes, sofre }] }]: dano por segundo de cada lado contra cada inimigo e
// os golpes, um a um, como { d: dano médio de um acerto, cd: recarga, gcd: intervalo (ms), acerto, crit, esquiva, volta e passo: tempo que o
// desvio custa a quem atacou e a quem desviou, fisico, recuo: parte do dano que volta para quem usou (negativo: cura), queda: atributos
// que quem usou perde por um tempo, como { atk, spa, def, spd: o que sobra, ms }, muda e dura: níveis de atributo que o golpe
// dá ou tira de quem usa, e por quantos ms; veloz: [intervalo com +0, +1, +2 de velocidade] / o normal }. gcd é o tempo que o
// golpe ocupa, com o preparo. Golpe sem dano com "muda" é buff: sai na frente enquanto não está no máximo.
// inimigos: [{ hp, curas }]. A ordem em que o líder manda os dele muda a cada luta (visto pelo usuário), então nada aqui supõe uma.
module.exports = function criarLuta() {
  const PAUSA = 2;   // segundos até o próximo entrar em campo

  // Um Pokémon entra e fica até cair, vencer ou acabar o tempo.
  function entrar(s, p, inimigos, limite) {
    let { j, resta, t } = s, vida = 1, tempo = false;
    const derruba = [];
    while (j < inimigos.length) {
      const { meu, dele } = p.contra[j];
      const vencer = meu > 0 ? resta * inimigos[j].hp / meu : Infinity;
      const cair = dele > 0 ? vida * p.hp / dele : Infinity;
      const dura = Math.min(vencer, cair);
      if (t + dura > limite) { if (vencer < Infinity) resta -= resta * (limite - t) / vencer; t = limite; tempo = true; break; }
      t += dura + PAUSA;
      if (vencer <= cair) { vida -= cair === Infinity ? 0 : vida * vencer / cair; derruba.push(j); j++; resta = 1; }
      else { resta -= resta * cair / vencer; vida = 0; break; }
    }
    return { j, resta, t, tempo, passos: [...s.passos, { uid: p.uid, derruba, vida }], usados: [...s.usados, p.dex] };
  }

  const nota = (p, inimigos) => p.contra.reduce((a, c, j) => {
    const n = c.meu > 0 ? (c.dele > 0 ? (p.hp / c.dele) / (inimigos[j].hp / c.meu) : 9) : 0;
    return a + Math.min(3, n);
  }, 0);

  // Os que podem fazer diferença: os melhores no geral e os melhores contra cada inimigo.
  function filtrar(pokes, inimigos, geral = 14, porInimigo = 4) {
    const notas = new Map(pokes.map(p => [p, nota(p, inimigos)]));
    const fica = new Set([...pokes].sort((a, b) => notas.get(b) - notas.get(a)).slice(0, geral));
    inimigos.forEach((_, j) => {
      const n = (p) => p.contra[j].meu * p.hp / Math.max(1e-9, p.contra[j].dele);
      [...pokes].sort((a, b) => n(b) - n(a)).slice(0, porInimigo).forEach(p => fica.add(p));
    });
    return [...fica];
  }

  // Procura a melhor ordem. Vencer usando menos Pokémon é sempre melhor; perdendo, vale quem vai mais longe.
  function planejar(todos, inimigos, { limite = 180, largura = 120 } = {}) {
    const pokes = filtrar(todos, inimigos);
    const progresso = (s) => s.j + 1 - s.resta;
    const melhorQue = (a, b) => progresso(b) - progresso(a) || a.t - b.t;
    let feixe = [{ j: 0, resta: 1, t: 0, tempo: false, passos: [], usados: [] }], melhor = feixe[0], venceu = false;
    for (let vaga = 0; vaga < 6 && !venceu; vaga++) {
      const novos = new Map();
      for (const s of feixe) {
        if (s.tempo) continue;
        for (const p of pokes) {
          if (s.usados.includes(p.dex)) continue;
          const n = entrar(s, p, inimigos, limite);
          const chave = n.passos.map(x => x.uid).sort().join();
          const antes = novos.get(chave);
          if (!antes || (n.j === inimigos.length ? n.passos.at(-1).vida > (antes.passos.at(-1).vida || 0) || antes.j < n.j : melhorQue(n, antes) < 0)) novos.set(chave, n);
        }
      }
      if (!novos.size) break;
      const lista = [...novos.values()];
      const ganhos = lista.filter(s => s.j === inimigos.length);
      if (ganhos.length) { melhor = ganhos.reduce((a, b) => (b.passos.at(-1).vida > a.passos.at(-1).vida ? b : a)); venceu = true; break; }
      feixe = lista.sort(melhorQue).slice(0, largura);
      if (melhorQue(feixe[0], melhor) < 0) melhor = feixe[0];
    }
    // Vagas que sobram: reservas, do mais útil para o menos.
    const usados = [...melhor.usados], reservas = [];
    for (const p of [...todos].sort((a, b) => nota(b, inimigos) - nota(a, inimigos))) {
      if (melhor.passos.length + reservas.length >= 6) break;
      if (usados.includes(p.dex) || !(nota(p, inimigos) > 0)) continue;
      usados.push(p.dex); reservas.push(p.uid);
    }
    const total = melhor.passos.length + reservas.length;
    return {
      venceu, derrubados: Math.min(melhor.j, inimigos.length), total: inimigos.length, progresso: progresso(melhor) - (venceu ? 1 - melhor.resta : 0),
      tempo: melhor.tempo, segundos: Math.max(0, melhor.t - (venceu ? PAUSA : 0)),
      sobra: venceu && total ? (reservas.length + melhor.passos.at(-1).vida) / total : 0, passos: melhor.passos, reservas,
    };
  }

  // Dano por segundo: sempre o golpe mais forte que estiver pronto. Golpe desviado gasta o tempo e a recarga do mesmo jeito.
  // "escolha": para comparar golpes, o que eles custam a quem usa também conta.
  function ritmo(golpes, escolha) {
    if (!golpes.length) return 0;
    // Golpe que derruba o próprio ataque enfraquece os do mesmo lado enquanto a queda dura.
    const sobra = (g) => golpes.reduce((f, q) => (q.queda ? f * (1 - Math.min(1, q.queda.ms / Math.max(q.cd, q.gcd)) * (1 - (q.queda[g.fisico ? 'atk' : 'spa'] ?? 1)) * (q === g && q.cd >= q.queda.ms ? 0 : 1)) : f), 1);
    const custa = (g) => (escolha ? (1 - 0.5 * (g.recuo || 0)) * (g.queda ? ((g.queda.def ?? 1) + (g.queda.spd ?? 1) + 6) / 8 : 1) : 1);
    let livre = 1, r = 0;   // parte do tempo ainda sem golpe
    for (const g of [...golpes].sort((a, b) => b.d * b.acerto - a.d * a.acerto)) {
      const custo = g.gcd + g.esquiva * (g.volta || 0), vezes = Math.min(livre / custo, 1 / Math.max(g.cd, custo));
      r += vezes * g.d * g.acerto * (1 - g.esquiva) * sobra(g) * custa(g); livre -= vezes * custo;
      if (livre <= 1e-9) break;
    }
    return r * 1000;
  }

  function sorteio(n) { let s = n | 0; return () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  const CURA_ABAIXO = 0.4, MAX_CURAS = 4;   // regras do jogo: a IA cura abaixo de 40%, até 4 vezes por batalha
  function lado(golpes, curas, hp, vida, usadas, efeito) { return { golpes, curas, hp, vida, usadas, pronto: golpes.map(() => 0), curaEm: 0, vez: 0, nivel: { ...efeito?.nivel }, ate: efeito?.ate || 0 }; }
  // Mudanças de atributo (regras do jogo): duram 10 s, somam até +2 e -6, e repetir recomeça o tempo.
  const fator = (q, k, t) => { const n = t < q.ate ? q.nivel[k] || 0 : 0; return n >= 0 ? (2 + n) / 2 : 2 / (2 - n); };
  function mudar(q, g, t) {
    if (t >= q.ate) q.nivel = {};
    for (const k in g.muda) q.nivel[k] = Math.max(-6, Math.min(2, (q.nivel[k] || 0) + g.muda[k]));
    q.ate = t + g.dura;
  }
  const passo = (q, g, t) => g.gcd * (g.veloz && t < q.ate ? g.veloz[Math.max(0, q.nivel.spe || 0)] : 1);
  const buffa = (q, g, t) => g.muda && !g.d && Object.keys(g.muda).some(k => g.muda[k] > 0 && (t >= q.ate - g.cd || (q.nivel[k] || 0) < 2));
  function agir(eu, ele, t, sorte) {
    if (eu.curas.length && eu.usadas < MAX_CURAS && eu.vida < CURA_ABAIXO * eu.hp && eu.curaEm <= t) {
      eu.vida = Math.min(eu.hp, eu.vida + eu.curas[0].parte * eu.hp); eu.usadas++; eu.curaEm = t + eu.curas[0].cd; eu.vez = t + 1200;
      return;
    }
    const b = eu.golpes.findIndex((g, k) => eu.pronto[k] <= t && buffa(eu, g, t));
    if (b >= 0) { const g = eu.golpes[b]; eu.pronto[b] = t + g.cd; eu.vez = t + passo(eu, g, t); mudar(eu, g, t); return; }
    let i = -1, prox = Infinity;
    for (let k = 0; k < eu.golpes.length; k++) {
      if (!eu.golpes[k].d) continue;
      if (eu.pronto[k] <= t) { i = k; break; }   // já vêm do mais forte para o mais fraco
      prox = Math.min(prox, eu.pronto[k]);
    }
    if (i < 0) { eu.vez = Math.min(prox, t + 1000); return; }
    const g = eu.golpes[i];
    eu.pronto[i] = t + g.cd; eu.vez = t + passo(eu, g, t);
    if (g.esquiva && sorte() < g.esquiva) { eu.vez += g.volta || 0; ele.vez += g.passo || 0; return; }   // o alvo saiu do lugar: ir atrás dele também custa tempo
    if (sorte() >= g.acerto) return;
    const forca = fator(eu, g.fisico ? 'atk' : 'spa', t), defesa = fator(ele, g.fisico ? 'def' : 'spd', t);
    const dano = Math.min(Math.max(0, ele.vida), g.d * forca / defesa / (1 + g.crit) * (sorte() < g.crit ? 2 : 1) * (0.92 + sorte() * 0.16));
    ele.vida -= dano;
    if (g.recuo) eu.vida = Math.min(eu.hp, eu.vida - dano * g.recuo);
    if (g.muda) mudar(eu, g, t);
  }

  // Lutas sorteadas: ordem do líder, desvio, erro, crítico e variação do dano. "escolhe": quem joga põe em campo, a cada
  // desmaio, o melhor contra quem está lá; sem isso, vale a ordem do time.
  function simular(time, inimigos, { limite = 180, n = 200, escolhe = false, semente = 1 } = {}) {
    const sorte = sorteio(semente), caiu = time.map(() => 0);
    let vitorias = 0, derrubados = 0, acabou = 0;
    for (let luta = 0; luta < n; luta++) {
      const ordem = inimigos.map((_, j) => j);
      for (let i = ordem.length - 1; i > 0; i--) { const k = Math.floor(sorte() * (i + 1)); [ordem[i], ordem[k]] = [ordem[k], ordem[i]]; }
      const fila = time.map((_, i) => i);
      let t = 0, efA = null, efE = null, e = 0, a = fila.shift(), vidaE = inimigos[ordem[0]].hp, curasE = 0, vidaA = time[a].hp, curasA = 0;
      for (;;) {
        const j = ordem[e], c = time[a].contra[j];
        const eu = lado(c.golpes, time[a].curas, time[a].hp, vidaA, curasA, efA), ele = lado(c.sofre, inimigos[j].curas, inimigos[j].hp, vidaE, curasE, efE);
        eu.vez = t + sorte() * 400; ele.vez = t + sorte() * 400;
        while (eu.vida > 0 && ele.vida > 0 && t < limite * 1000) {
          if (eu.vez <= ele.vez) { t = eu.vez; if (t < limite * 1000) agir(eu, ele, t, sorte); } else { t = ele.vez; if (t < limite * 1000) agir(ele, eu, t, sorte); }
        }
        vidaA = eu.vida; curasA = eu.usadas; vidaE = ele.vida; curasE = ele.usadas;
        efA = { nivel: eu.nivel, ate: eu.ate }; efE = { nivel: ele.nivel, ate: ele.ate };   // quem fica em campo leva os atributos mudados
        if (vidaA > 0 && vidaE > 0) { acabou++; break; }
        t += PAUSA * 1000;
        if (vidaE <= 0) { derrubados++; caiu[a]++; if (++e === ordem.length) { vitorias++; break; } vidaE = inimigos[ordem[e]].hp; curasE = 0; efE = null; }
        if (vidaA <= 0) {
          if (!fila.length) break;
          let k = 0;
          if (escolhe) { const v = (i) => { const q = time[i].contra[ordem[e]]; return q.meu * time[i].hp / Math.max(1e-9, q.dele); }; fila.forEach((i, x) => { if (v(i) > v(fila[k])) k = x; }); }
          a = fila.splice(k, 1)[0]; vidaA = time[a].hp; curasA = 0; efA = null;
        }
      }
    }
    return { chance: vitorias / n, derrubados: derrubados / n, tempo: acabou > n / 2, caiu: caiu.map(x => x / n) };
  }

  // O melhor time para qualquer ordem do líder: parte dos planos para algumas ordens e troca lugares e Pokémon enquanto melhorar.
  function organizar(todos, inimigos, { limite = 180, escolhe = false, leve = false } = {}) {
    const total = inimigos.length, vale = (r) => r.chance * total + r.derrubados;
    const monta = (time) => ({ time, r: simular(time, inimigos, { limite, escolhe, n: leve ? 50 : 80 }) });
    const uteis = todos.filter(p => p.contra.some(c => c.meu > 0)), porUid = new Map(uteis.map(p => [p.uid, p])), sorte = sorteio(7), vistos = new Set();
    let melhor = null;
    for (let v = 0; v < (leve ? 2 : 6); v++) {
      const ordem = inimigos.map((_, j) => j);
      if (v === 1) ordem.reverse(); else if (v > 1) ordem.sort(() => sorte() - 0.5);
      const plano = planejar(uteis.map(p => ({ ...p, contra: ordem.map(j => p.contra[j]) })), ordem.map(j => inimigos[j]), { limite, largura: leve ? 15 : 40 });
      const time = [...plano.passos.map(s => s.uid), ...plano.reservas].map(uid => porUid.get(uid)), chave = time.map(p => p.uid).join();
      if (!time.length || vistos.has(chave)) continue;
      vistos.add(chave);
      const m = monta(time);
      if (!melhor || vale(m.r) > vale(melhor.r)) melhor = m;
    }
    if (!melhor) return { time: [], chance: 0, derrubados: 0, total, tempo: false, caiu: [] };
    if (!leve && melhor.r.chance < 0.98) {
      const banco = filtrar(uteis, inimigos, 10, 2);
      for (let volta = 0; volta < 3; volta++) {
        const antes = vale(melhor.r);
        for (let i = 0; i < melhor.time.length; i++) {
          for (let k = i + 1; k < melhor.time.length; k++) { const time = [...melhor.time]; [time[i], time[k]] = [time[k], time[i]]; const m = monta(time); if (vale(m.r) > vale(melhor.r)) melhor = m; }
          for (const p of banco) { if (melhor.time.some((q, x) => x !== i && q.dex === p.dex) || melhor.time[i].uid === p.uid) continue; const time = [...melhor.time]; time[i] = p; const m = monta(time); if (vale(m.r) > vale(melhor.r)) melhor = m; }
        }
        if (vale(melhor.r) <= antes + 0.02) break;
      }
    }
    // Outro sorteio e mais lutas: o time foi escolhido pelas lutas de cima, que por isso saem um pouco otimistas.
    return { time: melhor.time, total, ...simular(melhor.time, inimigos, { limite, escolhe, n: leve ? 100 : 400, semente: 99 }) };
  }

  // Menor nível inteiro em que `da(nivel)` é verdade, supondo que mais nível nunca atrapalha.
  function menorNivel(de, ate, da) {
    if (de > ate || !da(ate)) return null;
    while (de < ate) { const m = Math.floor((de + ate) / 2); if (da(m)) ate = m; else de = m + 1; }
    return ate;
  }

  return { planejar, filtrar, menorNivel, ritmo, simular, organizar };
};
