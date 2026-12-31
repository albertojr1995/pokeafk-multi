// Gravador de combate: só com POKEAFK_DIAGNOSTICO=1 (chamado por diagnostico.js). Guarda, em combate/ na pasta de dados,
// cada golpe, esquiva, cura e desmaio da caçada, para conferir a simulação das Hunts (scripts/ler-combate.js lê os arquivos).
// Só escuta. Nada sai do computador, e os outros jogadores viram "outro1", "outro2"...
const fs = require('fs');
const path = require('path');
const { novaConta, receber } = require('./calculos');

const MAX_MS = 15 * 60000;            // por caçada, a cada vez que ela começa
const MAX_BYTES = 200 * 1024 * 1024;  // da pasta inteira; cheia, para de gravar (não apaga nada)
// Só estes campos de cada bicho entram: nada de nome, roupa ou guilda.
const CAMPOS = ['k', 'dex', 'lv', 'l', 'hp', 'mhp', 'x', 'y', 's', 'f', 'form', 'tg', 'fallen', 'h', 'st'];

// O que muda a força do Pokémon ou o gasto da caçada.
function estadoDe(c) {
  const me = c.me, p = me.party[0], agora = Date.now();
  const { uid, dex, form, lv, ivs, nature, shiny, starSign, labLevel, moves, moveOrder, arceusSeed, xBuffs } = p;
  return { pokemon: { uid, dex, form, lv, ivs, nature, shiny, starSign, labLevel, moves, moveOrder, arceusSeed, xAtivos: Object.keys(xBuffs || {}).filter(k => xBuffs[k] > agora) },
    treinador: me.trainer?.lv, calmaria: me.blessUntil > agora, vip: me.vipUntil > agora, cura: { em: me.cfg?.potionAt, itens: me.cfg?.heals, reviver: me.cfg?.revive, manual: me.cfg?.manual } };
}
const totaisDe = (s) => ({ ms: s.ms, abates: s.kills, xp: s.monExp, usados: s.used, loot: s.loot });

module.exports = function gravador(pasta) {
  const contas = {};
  let bytes = 0;
  try { fs.mkdirSync(pasta, { recursive: true }); for (const f of fs.readdirSync(pasta)) bytes += fs.statSync(path.join(pasta, f)).size; } catch {}

  function linha(g, o) { g.fila.push(JSON.stringify({ em: Date.now() - g.inicio, ...o })); }

  function anotar(conta, m) {
    const g = (contas[conta] ||= { c: novaConta(), outros: new Map(), fila: [] });
    if (m.t === 'welcome') { g.eu = String(m.you || '').replace(/^p:/, ''); g.outros.clear(); g.arquivo = null; g.cacada = null; }
    if (['welcome', 'me', 'analyzer'].includes(m.t)) {
      receber(g.c, m);
      const s = g.c.sessao, p = g.c.me?.party?.[0];
      if (!s?.where || !p) return;
      const cacada = `${s.where}|${s.start}|${p.uid}`;
      if (cacada !== g.cacada) {   // caçada ou Pokémon novo: outro arquivo
        salvar();
        g.cacada = cacada; g.inicio = Date.now(); g.estado = '';
        const hora = new Date(g.inicio).toISOString().slice(0, 19).replace(/[:T]/g, '-');
        g.arquivo = path.join(pasta, `${hora}-${conta}-${String(s.where).replace(/[^\w-]/g, '_')}.jsonl`);
        linha(g, { t: 'inicio', cacada: s.where, ...totaisDe(s) });
      }
      if (!gravando(g)) return;
      const estado = JSON.stringify(estadoDe(g.c));
      if (estado !== g.estado) { g.estado = estado; linha(g, { t: 'estado', ...JSON.parse(estado) }); }
      if (m.t === 'analyzer') linha(g, { t: 'totais', ...totaisDe(s) });
      return;
    }
    if (!g.arquivo || !g.eu || !gravando(g)) return;
    const o = resumir(g, m);
    if (o) linha(g, o);
  }

  const gravando = (g) => g.arquivo && Date.now() - g.inicio < MAX_MS && bytes < MAX_BYTES;

  // "m:nome" e "w:nome:123" viram "eu", "s123" (selvagem meu), "outro1" e "outro1:123".
  function quem(g, id) {
    const [, tipo, resto] = /^(\w+):(.+)$/.exec(String(id ?? '')) || [];
    if (tipo !== 'm' && tipo !== 'w') return null;
    const corte = tipo === 'w' ? resto.lastIndexOf(':') : -1;
    const dono = corte < 0 ? resto : resto.slice(0, corte), n = corte < 0 ? '' : resto.slice(corte + 1);
    if (dono === g.eu) return tipo === 'm' ? 'eu' : 's' + n;
    if (!g.outros.has(dono)) g.outros.set(dono, 'outro' + (g.outros.size + 1));
    return g.outros.get(dono) + (tipo === 'w' ? ':' + n : '');
  }
  const meu = (q) => q === 'eu' || /^s\d/.test(q || '');
  const bicho = (g, e) => { const r = {}; for (const k of CAMPOS) if (e?.[k] !== undefined) r[k] = k === 'tg' ? quem(g, e[k]) : typeof e[k] === 'object' ? !!e[k] : e[k]; return r; };

  function resumir(g, m) {
    const a = quem(g, m.a), id = quem(g, m.id);
    switch (m.t) {
      // Golpe em um alvo e em vários ([alvo, dano, vantagem, crítico...]). Dano negativo ou "why": errou, desviou ou bloqueou.
      case 'hit': { const b = quem(g, m.b); return meu(a) || meu(b) ? { t: 'golpe', a, mv: m.mv, c: m.c, l: [[b, m.dmg, m.eff, m.crit ? 1 : 0, m.why]] } : null; }
      case 'hits': {
        const l = [];
        for (let i = 0; i + 3 < (m.l?.length || 0); i += 4) l.push([quem(g, m.l[i]), m.l[i + 1], m.l[i + 2], m.l[i + 3]]);
        return meu(a) || l.some(x => meu(x[0])) ? { t: 'golpe', a, mv: m.mv, c: m.c, l } : null;
      }
      case 'cast': return meu(a) ? { t: 'preparo', a, mv: m.mv, c: m.c, w: m.w, x: m.x, y: m.y, tx: m.tx, ty: m.ty } : null;
      case 'cancel': return meu(a) ? { t: 'cancelou', a, c: m.c } : null;
      case 'heal': return meu(id) ? { t: 'cura', id, n: m.amount } : null;
      case 'faint': return meu(id) ? { t: 'caiu', id } : null;
      case 'st': return meu(id) ? { t: 'efeito', id, s: m.s, ms: m.ms, stg: m.stg } : null;
      case 'add': { const e = quem(g, m.e?.id); return e ? { t: 'chegou', id: e, ...bicho(g, m.e) } : null; }
      case 'del': return meu(id) ? { t: 'saiu', id } : null;
      case 'upd': { if (!meu(id)) return null; const e = bicho(g, m.e); return Object.keys(e).length ? { t: 'mudou', id, ...e } : null; }
      case 'mv': return meu(id) ? { t: 'andou', id, x: m.x, y: m.y } : null;
      case 'pos': {
        const l = [];
        for (let i = 0; i + 3 < (m.l?.length || 0); i += 4) { const q = quem(g, m.l[i]); if (meu(q)) l.push([q, m.l[i + 1], m.l[i + 2]]); }
        return l.length ? { t: 'lugares', l } : null;
      }
    }
    return null;
  }

  function salvar() {
    for (const g of Object.values(contas)) {
      if (!g.fila.length || !g.arquivo) continue;
      const texto = g.fila.join('\n') + '\n';
      g.fila = [];
      try { fs.appendFileSync(g.arquivo, texto); bytes += Buffer.byteLength(texto); } catch {}
    }
  }
  return { anotar, salvar };
};
