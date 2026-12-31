// Simulação de uma caçada, golpe a golpe (função pura, testável no Node; hunts-calculo.js a injeta na janela do jogo).
// A conta do site usa dano médio por segundo e trava o tempo por abate em 2,6 s nos bandos: quem mata com um golpe
// aparecia com metade do ritmo real, e quem precisa de dois ou três golpes parecia igual a ele.
// Regras do guia do jogo (Caça → Faixas das caças): quantos selvagens ficam de pé, como nascem e quanto se esquivam.
//
// c: { faixa, gcd, golpes: [{ cd, cast, area, esquiva }], selvagens: [{ w, um: [], area: [], bate }], cura, queda }
//   um / area: parte da vida do selvagem que cada golpe tira, sozinho ou pegando vários; bate: parte da minha vida por segundo;
// Três números acertados com 9 gravações de combate em 7 caçadas (2026-12-31, gravador-combate.js):
//   perto: quantos lutam de perto ao mesmo tempo. Com 8 vivos, só 2 ou 3 ficam a até 3 casas; os outros esperam;
//   chegada: segundos entre nascer e alcançar o Pokémon (nascem a 3 a 8 casas), variando metade para mais ou para menos;
//   cobre: quantos dos que estão perto um golpe em área pega.
//   esquiva: o golpe demora o bastante para o selvagem sair da área;
//   cura: parte da vida que cada poção devolve (uma a cada 7 s); queda: segundos parado quando desmaia; volta: vida ao voltar.
// Limite conhecido: superestima o dano recebido de quem morre rápido (Shelgon: 1,8x), porque ignora o tempo até o 1º golpe dele.
function simularCacada(c, { horas = 1, semente = 7, andar = 0.25, cobre = 0.9, perto: vagas = 2.5, chegada = 2 } = {}) {
  let s = semente;
  const sorte = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const bando = c.faixa >= 4, teto = c.faixa + 3, cada = bando ? 3 : 1.5, foge = { 4: 0.3, 5: 0.4, 6: 0.5 }[c.faixa] || 0;
  const pesos = c.selvagens.reduce((a, w) => a + w.w, 0);
  const novo = (t) => { let r = sorte() * pesos; const w = c.selvagens.find(x => (r -= x.w) < 0) || c.selvagens[0]; return { w, hp: 1, chega: t + chegada * (0.5 + sorte()), entrou: false }; };
  const fim = horas * 3600, pronto = c.golpes.map(() => 0);
  let t = 0, nasce = 0, vivos = [], hp = 1, curaEm = 0, abates = 0, perdida = 0, curas = 0, quedas = 0;
  // Quem já chegou ocupa as vagas de perto do Pokémon; a vaga quebrada (0,5) vale metade do tempo.
  const lutando = () => {
    const limite = Math.floor(vagas) + ((t % 2) / 2 < vagas % 1 ? 1 : 0);
    let n = vivos.filter(v => v.entrou).length;
    for (const v of vivos) { if (n >= limite) break; if (!v.entrou && v.chega <= t) { v.entrou = true; n++; } }
    return vivos.filter(v => v.entrou);
  };
  const passar = (dt) => {
    lutando();
    // Os selvagens que já chegaram batem durante este tempo.
    for (const v of vivos) { if (!v.entrou) continue; const d = v.w.bate * Math.max(0, Math.min(dt, t + dt - v.chega)); hp -= d; perdida += d; }
    t += dt;
    while (nasce <= t) {
      const vaga = teto - vivos.length;
      for (let i = Math.min(vaga, bando ? 2 + (sorte() < 0.5 ? 1 : 0) : 1); i > 0; i--) vivos.push(novo(nasce));
      nasce += cada;
    }
    if (hp <= 0) { quedas++; hp = c.volta || 1; vivos = []; t += c.queda; nasce = Math.max(nasce, t); return; }
    if (t >= curaEm && c.cura > 0 && (1 - hp >= c.cura || hp < 0.5)) { hp = Math.min(1, hp + c.cura); curas++; curaEm = t + 7; }
  };
  while (t < fim) {
    const perto = lutando();
    if (!perto.length) { passar(0.1); continue; }
    // Usa o golpe pronto que tira mais vida somando os alvos; o alvo é o mais ferido.
    perto.sort((a, b) => a.hp - b.hp);
    let melhor = -1, nota = 0;
    c.golpes.forEach((g, i) => {
      if (pronto[i] > t) return;
      const varios = g.area && perto.length > 1, alvo = perto[0];
      const v = varios ? perto.reduce((a, p, k) => a + Math.min(p.hp, p.w.area[i]) * (k ? cobre : 1), 0) : Math.min(alvo.hp, alvo.w.um[i]);
      if (v > nota) { nota = v; melhor = i; }
    });
    if (melhor < 0) { passar(0.1); continue; }
    const g = c.golpes[melhor], varios = g.area && perto.length > 1;
    pronto[melhor] = t + g.cd;
    perto.forEach((p, k) => {
      if (k && (!varios || sorte() >= cobre)) return;
      if (g.esquiva && sorte() < foge) return;
      p.hp -= varios ? p.w.area[melhor] : p.w.um[melhor];
    });
    const antes = vivos.length;
    vivos = vivos.filter(v => v.hp > 1e-9);
    abates += antes - vivos.length;
    passar(Math.max(c.gcd, g.cast) + (antes > vivos.length && !varios ? andar : 0));
  }
  const h = t / 3600;
  return { abatesHora: abates / h, ttk: abates ? t / abates : Infinity, dano: abates ? perdida / abates : 1, curasHora: curas / h, quedasHora: quedas / h, perdidaHora: perdida / h };
}
if (typeof module !== 'undefined') module.exports = { simularCacada };
