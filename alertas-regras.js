// Regras das notificações e dos filtros do Mercado, sem Electron (dá para testar no Node).
const { especie, AVISO_CASA_MS } = require('./calculos');

const TIPOS = ['shiny', 'chave', 'afkball', 'queda', 'meta', 'ovo', 'casal', 'voto', 'casa'];
const TEMPOS = [1, 5, 10, 0];          // minutos na tela; 0 = até fechar
const CANTOS = ['ie', 'id', 'se', 'sd'];   // inferior/superior, esquerdo/direito
const MAX_FILTROS = 10, MAX_METAS = 50;
const NATUREZAS = 'Hardy Lonely Brave Adamant Naughty Bold Docile Relaxed Impish Lax Timid Hasty Serious Jolly Naive Modest Mild Quiet Bashful Rash Calm Gentle Sassy Careful Quirky'.split(' ');

// Avisos grandes: ficam na tela (e guardados) até o usuário fechar.
const FIXOS = ['shiny', 'chave'];
const PADRAO = () => ({
  canto: 'sd', limiteAfk: 10, metas: [], filtros: [],
  tipos: Object.fromEntries(TIPOS.map(t => [t, { on: true, min: FIXOS.includes(t) ? 0 : 5 }])),
});

const inteiro = (v, de, ate, padrao) => { const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(ate, Math.max(de, n)) : padrao; };

// Só entra o que tem formato válido: vem da tela ou do arquivo, que pode estar estragado.
function limparConfig(x = {}, antes = PADRAO()) {
  const c = PADRAO();
  c.canto = CANTOS.includes(x?.canto) ? x.canto : antes.canto;
  c.limiteAfk = inteiro(x?.limiteAfk, 1, 9999, antes.limiteAfk);
  for (const t of TIPOS) {
    const v = x?.tipos?.[t] || antes.tipos?.[t] || c.tipos[t];
    c.tipos[t] = { on: v.on !== false, min: FIXOS.includes(t) ? 0 : TEMPOS.includes(v.min) ? v.min : 5 };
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
    em: Number(a.at) || 0, expira: Number(a.expires) || 0, espera: Math.max(0, Number(soon[a.id]) || 0),
    dex: a.mon.dex, nome: especie(a.mon.dex), lv: a.mon.lv, shiny: !!a.mon.shiny, ivs: Array.isArray(a.mon.ivs) ? a.mon.ivs.slice(0, 6) : [],
    nature: a.mon.nature ?? 0, sexo: a.mon.gender || '', forma: a.mon.form ? String(a.mon.form) : '',
  }));
}

// ---- Quem saiu do Mercado ----
// O jogo devolve, junto da lista, a busca feita (mons.sig) e a página. Quem combina com a busca e não veio foi vendido
// ou retirado. Na dúvida (filtro que não sabemos conferir), o anúncio fica.
const semAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const CAMPOS_DA_BUSCA = new Set(['favsOnly', 'currency', 'rarity', 'tiers', 'sex', 'egg', 'lvMin', 'lvMax', 'ivMin', 'ivMax', 'priceMin', 'priceMax', 'region', 'types', 'q', 'grouped', 'sort', 'order', 'page', 'dex', 'oq', 'natures', 'at']);
function lerBusca(m) {
  const r = m.mons;
  if (!r || typeof r.sig !== 'string') return null;
  let q;
  try { q = JSON.parse(r.sig); } catch { return null; }
  if (!q || typeof q !== 'object' || Object.keys(q).some(k => !CAMPOS_DA_BUSCA.has(k))) return null;
  // Sem escolher o Pokémon e com "agrupar", a resposta é a lista de espécies; nos outros casos, a de anúncios.
  const porEspecie = !q.dex && !!q.grouped, itens = porEspecie ? r.species : r.ids;
  if (!Array.isArray(itens)) return null;
  const { page, at, ...resto } = q;
  return {
    q, porEspecie, ids: porEspecie ? [] : itens.map(String), chave: JSON.stringify(resto), pagina: Number(r.page) || 0, paginas: Math.max(1, Number(r.pages) || 1),
    vistos: porEspecie ? itens.map(e => String(e.dex)) : [...new Set([...itens.map(String), ...(m.list || []).map(a => String(a.id))])],
  };
}
const temLimite = (q) => !!(q.currency && q.currency !== 'all') || !!q.sex || !!q.natures?.length
  || ['lvMin', 'lvMax', 'ivMin', 'ivMax', 'priceMin', 'priceMax'].some(k => q[k]);
const rarosConhecidos = (q) => !q.rarity?.length || (q.rarity.length === 1 && q.rarity[0] === 'shiny');
// Tipo e região escolhem espécies e continuam valendo, sem aparecer, na página do Pokémon. O app não tem essa tabela:
// a prova é o próprio jogo já ter mostrado a espécie com o mesmo tipo e região (`passou`). Mega e outras formas podem
// ter outro tipo, então não servem de prova.
const filtroDeEspecie = (q) => (q.region || q.types?.length ? JSON.stringify([q.region || '', [...(q.types || [])].sort()]) : '');
function anotarEspecies(passou, b, m) {
  const filtro = filtroDeEspecie(b.q);
  if (!filtro) return;
  const ids = new Set(b.ids);
  const dexes = b.porEspecie ? b.vistos : lerMercado(m).filter(a => ids.has(a.id) && !a.forma).map(a => a.dex);
  for (const dex of dexes) passou.add(filtro + dex);
}
// A busca alcança esta espécie, sem filtro que não sabemos conferir?
function alcanca(q, dex, passou) {
  if (q.favsOnly || q.egg || q.oq || q.tiers?.length || !rarosConhecidos(q)) return false;
  const filtro = filtroDeEspecie(q);
  if (filtro && !passou.has(filtro + dex)) return false;
  return q.dex ? q.dex === dex : semAcento(especie(dex)).includes(semAcento(semAcento(q.q).replace(/\bshiny\b/g, '')));
}
// O anúncio (shiny) teria de aparecer nesta busca?
function deveriaVir(q, a, passou) {
  if (!alcanca(q, a.dex, passou) || (a.forma && q.types?.length)) return false;
  const entre = (v, min, max) => (!min || v >= min) && (!max || v <= max);
  if (q.sex && q.sex !== a.sexo) return false;
  if (q.natures?.length && !q.natures.includes(a.nature)) return false;
  if (!entre(a.lv, q.lvMin, q.lvMax) || !entre(a.ivs.reduce((s, v) => s + v, 0), q.ivMin, q.ivMax)) return false;
  if ((q.currency === 'gems' && !a.gemas) || (q.currency === 'money' && !a.ouro)) return false;
  const precos = q.currency === 'gems' ? [a.gemas] : q.currency === 'money' ? [a.ouro] : [a.ouro, a.gemas].filter(Boolean);
  return precos.every(v => entre(v, q.priceMin, q.priceMax));
}
// Lugar do anúncio em cada ordem do jogo, do primeiro para o último; sem aquela moeda, vai para o fim.
const LUGAR = {
  gems: (a) => a.gemas || Infinity, price: (a) => a.ouro || Infinity, pricehi: (a) => (a.ouro ? -a.ouro : Infinity),
  lv: (a) => -a.lv, iv: (a) => -a.ivs.reduce((s, v) => s + v, 0), new: (a) => (a.em ? -a.em : Infinity),
};
// Na primeira página, quem viria antes do último anúncio dela teria de estar ali: não depende das outras páginas nem do
// que foi visto antes. Só vale se a página estiver mesmo naquela ordem (o jogo pode dar destaque a alguns anúncios).
function deviaEstarNaPrimeira(b, m) {
  const lugar = LUGAR[b.q.sort];
  if (!lugar || b.porEspecie || b.pagina !== 0 || !b.ids.length) return () => false;
  const porId = new Map(lerMercado(m).map(a => [a.id, a])), anuncios = b.ids.map(id => porId.get(id));
  if (anuncios.some(a => !a)) return () => false;
  const lugares = anuncios.map(lugar);
  if (lugares.some((v, i) => i && v < lugares[i - 1])) return () => false;
  return (a) => lugar(a) < lugares[lugares.length - 1];
}
// `varredura`: o que já foi visto desta mesma busca, página por página (uma por conta; muda aqui).
// Devolve { sumiu(anúncio), completa(dex) }: completa = todas as páginas vistas e nenhum filtro além de Shiny.
const VARREDURA_MS = 2 * 60000;
function conferirBusca(varredura, m, agora) {
  const b = lerBusca(m);
  if (!b) return null;
  if (varredura.chave !== b.chave) Object.assign(varredura, { chave: b.chave, paginas: new Map() });
  const antes = varredura.paginas.get(b.pagina)?.vistos || [];
  varredura.paginas.set(b.pagina, { vistos: b.vistos, em: agora });
  const presentes = new Set();
  let todas = true;
  for (let i = 0; i < b.paginas; i++) {
    const p = varredura.paginas.get(i);
    if (!p || agora - p.em > VARREDURA_MS) { todas = false; continue; }
    for (const id of p.vistos) presentes.add(id);
  }
  // Com várias páginas, basta reler a mesma: se quem vinha depois dele continua ali, ele não foi empurrado para a outra.
  const pulou = new Set();
  if (!b.porEspecie) {
    const ultimo = antes.reduce((u, id, i) => (b.vistos.includes(id) ? i : u), -1);
    antes.slice(0, Math.max(0, ultimo)).forEach(id => { if (!presentes.has(id)) pulou.add(id); });
  }
  const passou = (varredura.passou ||= new Set());
  anotarEspecies(passou, b, m);
  const naPrimeira = deviaEstarNaPrimeira(b, m);
  return {
    sumiu: (a) => deveriaVir(b.q, a, passou) && (todas ? !presentes.has(b.porEspecie ? String(a.dex) : a.id)
      : pulou.has(a.id) || (!b.vistos.includes(a.id) && naPrimeira(a))),
    completa: (dex) => todas && !temLimite(b.q) && alcanca(b.q, dex, passou) && (!b.porEspecie || !presentes.has(String(dex))),
  };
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

// Fragmentos de Chave da Outland que caíram no loot desde a última olhada. A sessão do Analisador traz o total dela
// (o ganho offline incluído). `visto.chaves`: { início da sessão: quantos já avisados }. Muda `visto`.
const FRAGMENTO = 'outland-key-fragment';
function fragmentosNovos(visto, s) {
  if (!s?.start) return 0;
  const tem = Math.max(0, Math.floor(s.loot?.[FRAGMENTO] || 0)), antes = visto.chaves;
  const ja = antes ? antes[s.start] || 0 : tem;   // na primeira vez só anota: o que já estava lá não é novidade
  visto.chaves = Object.fromEntries(Object.entries({ ...antes, [s.start]: Math.max(ja, tem) }).slice(-20));
  return Math.max(0, tem - ja);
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

module.exports = { FIXOS, fragmentosNovos, ivsMinimos, umEmCada, TIPOS, PADRAO, NATUREZAS, MAX_FILTROS, limparConfig, limparFiltro, serve, lerMercado, conferirBusca, shiniesNovos, foto, mudancas, metasFeitas };
