// Luta de ginásio e Liga pelas regras do jogo (guia do jogo, "Sem troca de Pokémon"): ninguém troca no meio,
// o próximo só entra quando o atual desmaia, sem espécie repetida e com tempo limite.
// Função pura, sem Electron: roda dentro da janela do jogo (ferramentas-pagina.js) e no Node, para testar.
// pokes: [{ uid, dex, hp, contra: [{ meu, dele }] }], com o dano por segundo de cada lado contra cada inimigo.
// inimigos: [{ hp }], na ordem do líder.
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

  // Menor nível inteiro em que `da(nivel)` é verdade, supondo que mais nível nunca atrapalha.
  function menorNivel(de, ate, da) {
    if (de > ate || !da(ate)) return null;
    while (de < ate) { const m = Math.floor((de + ate) / 2); if (da(m)) ate = m; else de = m + 1; }
    return ate;
  }

  return { planejar, filtrar, menorNivel };
};
