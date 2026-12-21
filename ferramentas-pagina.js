// Roda dentro da janela escondida com o código do jogo (sem login). Só chama as contas do próprio jogo.
module.exports = `
(() => {
  if (window.__fer) return true;
  const x = () => { if (!globalThis.__pkx) throw new Error('o cálculo do jogo mudou de formato'); return globalThis.__pkx; };
  const CHAVES = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
  const montar = (p) => {
    const esp = x().especie(p.dex);
    if (!esp) return null;
    const stats = x().atributos(esp, p.lv, p.ivs, p.nature || 0, !!p.shiny, p.starSign);
    return { esp, lutador: { lv: p.lv, types: esp.types, stats }, stats };
  };
  const resumo = (p) => {
    const m = montar(p);
    if (!m) return null;
    return {
      uid: p.uid, dex: p.dex, lv: p.lv, shiny: !!p.shiny, ivs: p.ivs, nature: p.nature, starSign: p.starSign || 0, base: CHAVES.map(k => m.esp.base?.[k] ?? 0), ivSoma: (p.ivs || []).reduce((a, b) => a + b, 0),
      tipos: m.lutador.types, stats: CHAVES.map(k => m.stats[k] ?? 0), poder: CHAVES.reduce((a, k) => a + (m.stats[k] || 0), 0),
    };
  };

  // Times dos líderes: vêm dos próprios arquivos do site.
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
      for (const m of fonte.matchAll(/(?:from|import\\()\\s*"\\.\\/([^"]+\\.js)"/g)) fila.push('/assets/' + m[1]);
    }
    let times = null, regioes = null;
    for (const [a, fonte] of fontes) {
      // Os arquivos de tradução também citam os treinadores: vale o que traz o time de cada um.
      if (!times && fonte.includes('as TRAINER_SIDNEY')) {
        const d = (await import(a)).default;
        if (d?.TRAINER_SIDNEY?.party) times = d;
      }
      if (!regioes && fonte.includes('gyms:[{trainer:"TRAINER_')) {
        const mod = await import(a);
        regioes = Object.values(mod).find(v => Array.isArray(v) && v[0]?.gyms?.[0]?.trainer);
      }
    }
    if (!times || !regioes) throw new Error('não achei os times dos líderes no jogo');
    return (dados = { times, regioes });
  }

  const lider = (g, tipo) => ({ retrato: g.portrait || '', ace: g.ace?.dex, tipoPokemon: g.type || '', id: g.trainer, nome: g.name, tipo, cidade: g.city || '', insignia: g.badge || null });

  window.__fer = {
    box: (pokes) => pokes.map(resumo).filter(Boolean),
    async ginasios() {
      const { times, regioes } = await carregar();
      return regioes.map(r => ({
        id: r.id, nome: r.name,
        lideres: [...(r.gyms || []).map(g => lider(g, 'Ginásio')), ...(r.league || []).map(g => lider(g, 'Liga'))].filter(l => times[l.id]?.party)
          .map(l => ({ ...l, time: times[l.id].party.map(e => ({ dex: e.dex, lv: e.lv, shiny: !!e.shiny, tipos: x().especie(e.dex)?.types || [] })) })),
      })).filter(r => r.lideres.length);
    },
    // Cada Pokémon seu contra cada um do líder, com a conta de dano do jogo.
    async lutar(id, pokes) {
      const { times } = await carregar();
      const time = times[id];
      if (!time) throw new Error('líder sem time');
      const meus = pokes.map(p => ({ p, m: montar(p) })).filter(o => o.m);
      return time.party.map(e => {
        const iv = e.iv > 31 ? Math.round(e.iv * 31 / 255) : e.iv;
        const inimigo = montar({ dex: e.dex, lv: e.lv, ivs: [iv, iv, iv, iv, iv, iv], shiny: e.shiny });
        const contra = !inimigo ? [] : meus.map(({ p, m }) => {
          const meu = x().dano(m.lutador, inimigo.lutador, p.moves || [], { blows: true });
          const dele = x().dano(inimigo.lutador, m.lutador, e.moves || [], { blows: true });
          const paraVencer = meu > 0 ? inimigo.stats.hp / meu : Infinity;
          const paraCair = dele > 0 ? m.stats.hp / dele : Infinity;
          const nota = paraVencer === Infinity ? 0 : paraCair === Infinity ? 99 : paraCair / paraVencer;
          return { uid: p.uid, nota: Math.min(99, nota) };
        }).sort((a, b) => b.nota - a.nota);
        return { dex: e.dex, lv: e.lv, shiny: !!e.shiny, tipos: inimigo?.lutador.types || [], contra };
      });
    },
  };
  return true;
})()
`;
