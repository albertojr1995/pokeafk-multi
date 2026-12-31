// Resumo das gravações de combate (gravador-combate.js): node scripts/ler-combate.js [pasta ou arquivo]
const fs = require('fs'), path = require('path');
const alvo = process.argv[2] || path.join(process.env.APPDATA || '', 'PokeAFK Multi', 'combate');
const arquivos = fs.statSync(alvo).isDirectory() ? fs.readdirSync(alvo).filter(f => f.endsWith('.jsonl') && !f.startsWith('luta-')).sort().map(f => path.join(alvo, f)) : [alvo];

function resumir(arquivo) {
  const linhas = fs.readFileSync(arquivo, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l));
  const r = { arquivo: path.basename(arquivo), minutos: linhas.at(-1).em / 60000, estados: linhas.filter(l => l.t === 'estado'), eu: {}, selvagens: {}, quedas: 0, caidos: 0, curas: 0, curado: 0, ajuda: 0 };
  const vivos = new Set(); let antes = 0, soma = 0;
  for (const l of linhas) {
    soma += vivos.size * (l.em - antes); antes = l.em;
    if (l.t === 'chegou' && /^s\d/.test(l.id) && !l.fallen) vivos.add(l.id);
    if (l.t === 'caiu') { if (l.id === 'eu') r.quedas++; else if (vivos.delete(l.id)) r.caidos++; }
    if (l.t === 'saiu') vivos.delete(l.id);
    if (l.t === 'cura' && l.id === 'eu') { r.curas++; r.curado += l.n || 0; }
    if (l.t !== 'golpe') continue;
    if (/^outro/.test(l.a || '')) { r.ajuda++; continue; }
    const lado = l.a === 'eu' ? r.eu : r.selvagens, g = (lado[l.mv] ||= { usos: 0, alvos: 0, acertos: 0, dano: 0, criticos: 0, falhas: {} });
    g.usos++;
    for (const [, dano, , critico, why] of l.l) {
      g.alvos++;
      if (dano > 0) { g.acertos++; g.dano += dano; g.criticos += critico ? 1 : 0; } else { const k = why || String(dano); g.falhas[k] = (g.falhas[k] || 0) + 1; }
    }
  }
  r.vivosMedia = antes ? soma / antes : 0;
  const t = linhas.filter(l => l.t === 'totais' || l.t === 'inicio'), a = t[0], b = t.at(-1);
  if (b && b.ms > a.ms) {
    const h = (b.ms - a.ms) / 3600000;
    r.porHora = { abates: Math.round((b.abates - a.abates) / h), xp: Math.round((b.xp - a.xp) / h), usados: Object.fromEntries(Object.keys(b.usados || {}).map(k => [k, Math.round((b.usados[k] - (a.usados?.[k] || 0)) / h)]).filter(x => x[1])) };
  }
  return r;
}
module.exports = { resumir };
if (require.main === module) for (const f of arquivos) {
  const r = resumir(f), n = (v, c = 1) => v.toFixed(c), p = r.estados.at(-1)?.pokemon;
  console.log(`\n== ${r.arquivo} · ${n(r.minutos)} min · Pokémon #${p?.dex} Nv. ${p?.lv} · estados: ${r.estados.length}`);
  console.log(`   vivos em média ${n(r.vivosMedia)} · caídos ${r.caidos} · meus desmaios ${r.quedas} · curas ${r.curas} (${r.curado} HP) · golpes de outros jogadores ${r.ajuda}`);
  if (r.porHora) console.log('   por hora:', JSON.stringify(r.porHora));
  for (const [nome, lado] of [['meus golpes', r.eu], ['golpes dos selvagens', r.selvagens]]) for (const [mv, g] of Object.entries(lado))
    console.log(`   ${nome} ${mv}: ${g.usos} usos, ${n(g.alvos / g.usos)} alvos, ${n(100 * g.acertos / g.alvos, 0)}% acerta, dano médio ${n(g.dano / (g.acertos || 1))}, ${g.criticos} críticos, falhas ${JSON.stringify(g.falhas)}`);
}
