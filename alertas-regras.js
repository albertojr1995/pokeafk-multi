// Regras das notificações e dos filtros do Mercado, sem Electron (dá para testar no Node).
const { especie, AVISO_CASA_MS } = require('./calculos');

const TIPOS = ['shiny', 'afkball', 'queda', 'meta', 'ovo', 'casal', 'voto', 'casa'];
const TEMPOS = [1, 5, 10, 0];          // minutos na tela; 0 = até fechar
const CANTOS = ['ie', 'id', 'se', 'sd'];   // inferior/superior, esquerdo/direito
const MAX_FILTROS = 10, MAX_METAS = 50;
const NATUREZAS = 'Hardy Lonely Brave Adamant Naughty Bold Docile Relaxed Impish Lax Timid Hasty Serious Jolly Naive Modest Mild Quiet Bashful Rash Calm Gentle Sassy Careful Quirky'.split(' ');

const PADRAO = () => ({
  canto: 'sd', limiteAfk: 10, metas: [], filtros: [],
  tipos: Object.fromEntries(TIPOS.map(t => [t, { on: true, min: t === 'shiny' ? 0 : 5 }])),
});

const inteiro = (v, de, ate, padrao) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(ate, Math.max(de, n)) : padrao; };

// Só entra o que tem formato válido: vem da tela ou do arquivo, que pode estar estragado.
function limparConfig(x = {}, antes = PADRAO()) {
  const c = PADRAO();
  c.canto = CANTOS.includes(x?.canto) ? x.canto : antes.canto;
  c.limiteAfk = inteiro(x?.limiteAfk, 1, 9999, antes.limiteAfk);
  for (const t of TIPOS) {
    const v = x?.tipos?.[t] || antes.tipos?.[t] || c.tipos[t];
    c.tipos[t] = { on: v.on !== false, min: t === 'shiny' ? 0 : TEMPOS.includes(v.min) ? v.min : 5 };
  }
  const feitas = new Set(antes.metas.filter(m => m.feita).map(m => m.uid + ':' + m.nivel));
  const vistas = new Set();
  c.metas = (Array.isArray(x?.metas) ? x.metas : antes.metas).filter(m => m && typeof m.uid === 'string' && !vistas.has(m.uid) && vistas.add(m.uid)).slice(0, MAX_METAS)
    .map(m => { const nivel = inteiro(m.nivel, 2, 1000, 100); return { uid: m.uid.slice(0, 80), conta: inteiro(m.conta, 0, 3, 0), dex: inteiro(m.dex, 1, 99999, 1), nome: String(m.nome || '').slice(0, 40), shiny: !!m.shiny, nivel, feita: feitas.has(m.uid + ':' + nivel) }; });
  c.filtros = antes.filtros;
  return c;
}

const teto = (l) => ({ on: !!l?.on && Number(l.max) > 0, max: inteiro(l?.max, 0, 1e15, 0) });
function limparFiltro(f) {
  const dex = Math.round(Number(f?.dex));
  if (!(dex > 0) || especie(dex).startsWith('#')) return null;
  const lvMin = inteiro(f.lvMin, 1, 1000, 1);
  return {
    id: String(f.id || '').slice(0, 40), dex, gemas: teto(f.gemas), ouro: teto(f.ouro),
    ivs: Array.from({ length: 6 }, (_, i) => inteiro(f.ivs?.[i], 0, 31, 0)),
    nature: Number.isInteger(f.nature) && f.nature >= 0 && f.nature < 25 ? f.nature : null,
    lvMin, lvMax: Math.max(lvMin, inteiro(f.lvMax, 1, 1000, 1000)),
  };
}

// O anúncio aceita dinheiro, gemas ou qualquer uma das duas: o comprador paga numa moeda só (guia do jogo).
// Serve se couber no limite de uma das moedas ligadas.
function precoServe(f, a) {
  if (!f.gemas.on && !f.ouro.on) return true;
  return (f.gemas.on && a.gemas > 0 && a.gemas <= f.gemas.max) || (f.ouro.on && a.ouro > 0 && a.ouro <= f.ouro.max);
}
const serve = (f, a) => a.shiny && a.dex === f.dex && a.lv >= f.lvMin && a.lv <= f.lvMax
  && (f.nature === null || a.nature === f.nature) && f.ivs.every((v, i) => (a.ivs[i] ?? -1) >= v) && precoServe(f, a);

// Filtro recomendado: transforma o peso de cada IV (de ferramentas-pagina.js) no mínimo para valer a compra.
// Todo shiny novo já tem pelo menos 133 de IV total (média 22), então o mínimo precisa ficar acima disso no que importa.
// A natureza fica de fora: troca-se com menta (decisão do usuário); o IV não muda.
// O piso é só do total: um IV sozinho pode vir 0 (o usuário tem um Charizard com 0 de HP).
const PISO_SHINY = 133, DEGRAUS = [[1, 28], [0.7, 25], [0.4, 20]], RARO_DEMAIS = 15;
function ivsMinimos(pesos, ataque) {
  const maior = Math.max(...pesos), forte = { physical: 1, special: 3 }[ataque];
  const ivs = pesos.map(p => (maior > 0 ? DEGRAUS.find(([parte]) => p >= maior * parte)?.[1] || 0 : 0));
  if (ivs[forte]) ivs[forte] = Math.max(25, ivs[forte]);   // o ataque dele decide a velocidade da caçada
  // Exigir muito deixaria o filtro vazio: afrouxa do menos importante para o mais importante.
  const ordem = [0, 1, 2, 3, 4, 5].filter(i => ivs[i] && i !== forte).sort((a, b) => pesos[a] - pesos[b]);
  for (const i of ordem) {
    if ((umEmCada(ivs) ?? Infinity) <= RARO_DEMAIS || ivs.filter(Boolean).length < 2) break;
    ivs[i] = ivs[i] > 20 ? 20 : 0;
  }
  return ivs;
}
// De cada quantos shinies novos um passa nestes mínimos: sorteio com semente fixa, para o número não mudar à toa.
let amostra = null;
function umEmCada(ivs) {
  if (!amostra) {
    amostra = [];
    let s = 7;
    const sorte = () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return Math.floor(s / 4294967296 * 32); };
    while (amostra.length < 6000) { const v = [sorte(), sorte(), sorte(), sorte(), sorte(), sorte()]; if (v.reduce((a, b) => a + b) >= PISO_SHINY) amostra.push(v); }
  }
  const passa = amostra.filter(v => v.every((x, i) => x >= ivs[i])).length;
  return passa ? Math.max(1, Math.round(amostra.length / passa)) : null;
}

// Anúncios de Pokémon numa mensagem do jogo; null se ela não é do Mercado.
// `espera`: o jogo segura alguns anúncios novos por um instante antes de mostrar, e aqui também esperam.
function lerMercado(m) {
  if ((m.t !== 'market' && m.t !== 'marketMons') || !Array.isArray(m.list)) return null;
  const soon = m.mons?.soon || {};
  return m.list.filter(a => a?.mon && a.id !== undefined && a.seller).map(a => ({
    id: String(a.id), vendedor: String(a.seller), ouro: Number(a.price) || 0, gemas: Number(a.gems) || 0,
    expira: Number(a.expires) || 0, espera: Math.max(0, Number(soon[a.id]) || 0),
    dex: a.mon.dex, nome: especie(a.mon.dex), lv: a.mon.lv, shiny: !!a.mon.shiny, ivs: Array.isArray(a.mon.ivs) ? a.mon.ivs.slice(0, 6) : [],
    nature: a.mon.nature ?? 0, sexo: a.mon.gender || '', forma: a.mon.form ? String(a.mon.form) : '',
  }));
}

// Shinies que chegaram à conta e foram capturados agora (ou com o app fechado, desde a última vez que ele a viu).
// `visto`: { uids, em } da conta. Comprado ou trocado tem captura antiga e fica de fora. Muda `visto`.
const FOLGA_MS = 10 * 60000;   // diferença entre o relógio do jogo e o do computador
function shiniesNovos(visto, me, agora) {
  const primeira = !visto.em, conhecidos = new Set(visto.uids), novos = [];
  const meus = [...(me.party || []), ...(me.box || [])].filter(p => p.shiny);
  for (const p of meus) {
    if (conhecidos.has(p.uid)) continue;
    conhecidos.add(p.uid);
    if (!primeira && (!p.caught || p.caught >= visto.em - FOLGA_MS)) novos.push(p);
  }
  visto.uids = [...conhecidos].slice(-3000);
  visto.em = agora;
  return novos;
}

// O que interessa de uma conta agora, para comparar com o segundo anterior.
function foto(me, r, agora) {
  return {
    em: agora, estado: r.estado, afk: me.bag?.['afk-ball'] || 0, votoEm: r.voto ? r.voto.em : null,
    ovos: r.ovos, casais: r.casais, casa: r.casa,
    niveis: new Map([me.party?.[0], ...(me.expShare || []).map(uid => [...(me.party || []), ...(me.box || [])].find(p => p.uid === uid))].filter(Boolean).map(p => [p.uid, p])),
  };
}

// Avisos pequenos: o que passou a valer entre uma foto e outra. Nada é avisado na primeira foto (ao abrir o app).
function mudancas(a, d, cfg, metaGeral) {
  if (!a) return [];
  const lista = [], venceu = (em) => em > a.em && em <= d.em;
  if (a.afk > cfg.limiteAfk && d.afk <= cfg.limiteAfk || a.afk > 0 && d.afk === 0) {
    lista.push({ tipo: 'afkball', titulo: d.afk ? 'AFK Ball acabando' : 'AFK Ball acabou', texto: d.afk ? (d.afk === 1 ? 'Resta 1' : `Restam ${d.afk}`) : 'Hora de comprar mais' });
  }
  if (a.estado !== 'caiu' && d.estado === 'caiu') lista.push({ tipo: 'queda', titulo: 'A conta caiu', texto: 'Perdeu a conexão com o jogo' });
  for (const o of d.ovos) if (venceu(o.prontoEm)) lista.push({ tipo: 'ovo', titulo: 'Ovo pronto', texto: o.nome, dex: o.dex });
  for (const em of d.casais) if (venceu(em)) lista.push({ tipo: 'casal', titulo: 'Casal disponível', texto: 'O Criador terminou: já dá para cruzar de novo' });
  if (a.votoEm !== null && d.votoEm !== null && a.votoEm > a.em && d.votoEm <= d.em) lista.push({ tipo: 'voto', titulo: 'Voto liberado', texto: 'Já dá para votar no TopIdle' });
  if (d.casa) {
    const taxa = d.casa.taxa ? `A próxima custa ₽${d.casa.taxa / 1e6} mi` : 'Pague na janela CASA';
    if (venceu(d.casa.em - AVISO_CASA_MS)) lista.push({ tipo: 'casa', titulo: 'Semana da casa vence em 1 dia', texto: taxa });
    if (venceu(d.casa.em)) lista.push({ tipo: 'casa', titulo: 'A semana da casa venceu', texto: `Os recursos da casa pararam. ${taxa}` });
  }
  if (metaGeral) for (const [uid, p] of d.niveis) {
    const antes = a.niveis.get(uid);
    if (antes && antes.lv < metaGeral && p.lv >= metaGeral && !cfg.metas.some(m => m.uid === uid && m.nivel === metaGeral)) lista.push(avisoMeta(p, metaGeral));
  }
  return lista;
}
const avisoMeta = (p, nivel) => ({ tipo: 'meta', titulo: 'Meta de nível', texto: `${p.nick || especie(p.dex)} chegou ao nível ${nivel}`, dex: p.dex, shiny: !!p.shiny });

// Metas por Pokémon desta conta que foram alcançadas; marca `feita` para avisar uma vez só.
function metasFeitas(me, i, metas) {
  const abertas = metas.filter(m => m.conta === i && !m.feita);
  if (!abertas.length) return [];
  const todos = new Map([...(me.party || []), ...(me.box || [])].map(p => [p.uid, p]));
  return abertas.filter(m => todos.get(m.uid)?.lv >= m.nivel).map(m => { m.feita = true; return avisoMeta(todos.get(m.uid), m.nivel); });
}

module.exports = { ivsMinimos, umEmCada, TIPOS, PADRAO, NATUREZAS, MAX_FILTROS, limparConfig, limparFiltro, serve, lerMercado, shiniesNovos, foto, mudancas, metasFeitas };
