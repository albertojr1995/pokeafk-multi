// Tira do jogo as tabelas do Monitor (preços, nomes, curva de XP, rotas e incubadoras), a partir da tela de
// login numa janela escondida, sem conta. Usado pelo app (quando o jogo muda) e por scripts/dados-jogo.js.
const { BrowserWindow, net } = require('electron');
const { interceptar, exportarSaldo } = require('./hunts-calculo');

// Roda dentro da página do jogo. Os nomes internos mudam a cada versão, então cada tabela é reconhecida pelo formato.
const COLETAR = `(async () => {
  const texto = async u => (await fetch(u)).text();
  const arquivos = new Set();
  const fila = [new URL(document.querySelector('script[type=module]').src).pathname];
  while (fila.length && arquivos.size < 60) {
    const a = fila.shift();
    if (arquivos.has(a)) continue;
    arquivos.add(a);
    for (const m of (await texto(a)).matchAll(/(?:from|import\\()"\\.\\/([^"]+\\.js)"/g)) if (!/^(de|en|es|fr|it|zh-CN)-/.test(m[1])) fila.push('/assets/' + m[1]);
  }
  const exportados = [];
  for (const a of arquivos) { try { exportados.push(...Object.values(await import(a))); } catch {} }
  const objetos = exportados.filter(v => v && typeof v === 'object');
  const funcoes = exportados.filter(v => typeof v === 'function');

  const especies = objetos.find(o => o['1']?.name === 'Bulbasaur');
  const itens = objetos.find(o => o['ultra-ball']?.sell !== undefined);
  const curvas = objetos.find(o => o.medium_fast !== undefined);
  // As caçadas podem vir soltas, dentro de um objeto ou indexadas pelo id.
  let caçadas;
  const vistos = new Set();
  const procurar = (o, n) => {
    if (caçadas || !o || typeof o !== 'object' || vistos.has(o) || n > 3) return;
    vistos.add(o);
    const lista = Array.isArray(o) ? o : Object.values(o);
    if (lista.some(h => h && h.id === 'kanto-bulbasaur' && h.name)) { caçadas = lista; return; }
    for (const v of lista) procurar(v, n + 1);
  };
  objetos.forEach(o => procurar(o, 0));
  const incubadoras = objetos.map(o => o.incubators).find(i => i?.['egg-incubator']?.ms);
  const calculo = globalThis.__saldo;   // posto por exportarSaldo: o jogo não exporta essa conta
  // Há a curva antiga e a que o jogo usa hoje (com os acréscimos acima do nível 100): vale a que mais pede.
  const xpDoNivel = funcoes.filter(f => f.length === 2).map(f => {
    try {
      const [a, b, c] = [f(curvas.medium_fast, 10), f(curvas.medium_fast, 100), f(curvas.medium_fast, 400)];
      return [a, b, c].every(Number.isFinite) && a >= 1000 && a < b && b < c ? { f, c } : null;
    } catch { return null; }
  }).filter(Boolean).sort((a, b) => b.c - a.c)[0]?.f;
  const falta = Object.entries({ especies, itens, curvas, caçadas, incubadoras, calculo, xpDoNivel }).filter(([, v]) => !v).map(([k]) => k);
  if (falta.length) throw new Error('não achei: ' + falta.join(', '));

  const precos = {};
  for (const k of Object.keys(itens)) {
    try {
      const r = calculo({ ms: 3600000, loot: { [k]: 1 }, offLoot: {}, used: { [k]: 1 }, caught: [], nCaught: 0, caughtBy: {} }, {}, 'npc');
      precos[k] = [r.loot[0]?.unit || 0, r.used[0]?.unit || 0];   // [valor no loot, custo de reposição]
    } catch {}
  }
  const xp = {};
  for (const c of Object.keys(curvas)) xp[c] = Array.from({ length: 1001 }, (_, n) => n < 1 ? 0 : Math.round(xpDoNivel(curvas[c], n)));
  return {
    geradoEm: new Date().toISOString().slice(0, 10),
    especies: Object.fromEntries(Object.entries(especies).map(([d, e]) => [d, [e.name, e.growthRate]])),
    precos, xp,
    cacadas: Object.fromEntries(caçadas.map(h => [h.id, h.name])),
    incubadorasMs: Object.fromEntries(Object.entries(incubadoras).map(([k, v]) => [k, v.ms])),
  };
})()`;

// Nome do arquivo principal do jogo: muda a cada versão publicada.
async function versaoDoJogo() {
  const html = await (await net.fetch('https://pokeafk.io/', { cache: 'no-store' })).text();
  return /assets\/(main-[\w-]+)\.js/.exec(html)?.[1] || null;
}

async function coletar() {
  const versao = await versaoDoJogo();
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'dados-do-jogo' } });
  try {
    await win.loadURL('about:blank');
    await interceptar(win, exportarSaldo);
    await win.loadURL('https://pokeafk.io/');
    return { versao, ...(await win.webContents.executeJavaScript(COLETAR)) };
  } finally {
    win.destroy();
  }
}

module.exports = { coletar, versaoDoJogo };
