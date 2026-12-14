// Estimativa das caçadas usando a conta do próprio jogo (a mesma de Mecânicas > Caçadas).
// Roda o código do site numa janela escondida, sem login: nada é enviado ao jogo nem tocado nas contas.
const { BrowserWindow } = require('electron');

// Os nomes internos mudam a cada versão do jogo, então as funções são achadas pelo formato.
function exportarFuncoes(fonte) {
  const funcaoAntesDe = (trecho) => {
    const fim = fonte.indexOf(trecho);
    if (fim < 0) return null;
    return [...fonte.slice(Math.max(0, fim - 6000), fim).matchAll(/function ([\w$]+)\(/g)].pop()?.[1] || null;
  };
  const retorno = /return\{kind:([\w$]+)\[0\],kinds:\1,/.exec(fonte)?.[0];
  const sugerir = retorno && funcaoAntesDe(retorno);       // escolhe as caçadas indicadas
  const montar = funcaoAntesDe(',byId:new Map(');         // monta o mapa de caçadas e regiões
  if (!sugerir || !montar) return null;
  // Dentro dela estão os nomes das três contas que usamos: quem pode ir, o bônus da conta e a estimativa.
  const corpo = fonte.slice(fonte.lastIndexOf(`function ${sugerir}(`, fonte.indexOf(retorno)), fonte.indexOf(retorno));
  const acessivel = /\.hunts\.filter\(([\w$]+)=>([\w$]+)\(\1,/.exec(corpo)?.[2];
  const [, calcular, varBonus] = /\.\.\.([\w$]+)\([\w$]+,[\w$]+,[\w$]+\.trainer\.lv,([\w$]+)\)/.exec(corpo) || [];
  const escapar = (n) => n.replace(/\$/g, '\\$');
  const bonus = varBonus && new RegExp(`(?<![\\w$])${escapar(varBonus)}=([\\w$]+)\\(`).exec(corpo)?.[1];
  const carregar = new RegExp(`function ([\\w$]+)\\([\\w$]+\\)\\{return [^{}]{0,250}?(?<![\\w$])${escapar(montar)}\\(`).exec(fonte)?.[1];
  return acessivel && calcular && bonus && carregar
    ? `\n;globalThis.__pk={acessivel:${acessivel},bonus:${bonus},calcular:${calcular},mapa:${carregar}};` : null;
}

// Roda na página: calcula cada caçada liberada para o Pokémon, uma por vez.
const PAGINA = `
  window.__estimar = (me, uid, agora) => {
    const todos = [...(me.party || []), ...(me.box || [])];
    const poke = todos.find(p => p.uid === uid) || me.party?.[0];
    if (!poke) return [];
    const { acessivel, bonus, calcular } = window.__pk;
    const extra = bonus(poke, me, agora);
    const lista = [];
    for (const h of window.__mapa.hunts) {
      try {
        if (!acessivel(h, me, window.__mapa)) continue;
        const r = calcular(poke, h, me.trainer.lv, extra);
        lista.push({ id: h.id, nome: h.name, ttk: r.ttk, dano: r.hurt, abatesHora: r.killsHour, xpHora: r.xpHour, lootHora: r.lootHour });
      } catch (e) { window.__erro = String(e.stack || e); }
    }
    return lista;
  };
`;

let janela = null;
let pronta = null;

async function abrir() {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'calculo-de-cacadas' } });
  janela = win;
  win.webContents.setAudioMuted(true);
  win.on('closed', () => { if (janela === win) { janela = null; pronta = null; } });
  await win.loadURL('about:blank');
  const dbg = win.webContents.debugger;
  dbg.attach('1.3');
  let modulo = null;
  dbg.on('message', async (_e, metodo, p) => {
    if (metodo !== 'Fetch.requestPaused') return;
    try {
      const r = await dbg.sendCommand('Fetch.getResponseBody', { requestId: p.requestId });
      const fonte = Buffer.from(r.body, r.base64Encoded ? 'base64' : 'utf8').toString('utf8');
      const extra = exportarFuncoes(fonte);
      if (!extra) return await dbg.sendCommand('Fetch.continueRequest', { requestId: p.requestId });
      modulo = new URL(p.request.url).pathname;
      await dbg.sendCommand('Fetch.fulfillRequest', {
        requestId: p.requestId, responseCode: 200,
        responseHeaders: [{ name: 'content-type', value: 'application/javascript; charset=utf-8' }, { name: 'cache-control', value: 'no-store' }],
        body: Buffer.from(fonte + extra).toString('base64'),
      });
    } catch {
      dbg.sendCommand('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
    }
  });
  await dbg.sendCommand('Network.enable');
  await dbg.sendCommand('Network.setCacheDisabled', { cacheDisabled: true });
  await dbg.sendCommand('Fetch.enable', { patterns: [{ urlPattern: 'https://pokeafk.io/assets/*.js', requestStage: 'Response' }] });
  await win.loadURL('https://pokeafk.io/');

  // O arquivo do jogo só é baixado depois do login; aqui ele é importado direto, para ter as funções.
  const achou = await win.webContents.executeJavaScript(`(async () => {
    const texto = async u => (await fetch(u)).text();
    const vistos = new Set(), fila = [new URL(document.querySelector('script[type=module]').src).pathname];
    while (fila.length && vistos.size < 60 && !globalThis.__pk) {
      const a = fila.shift();
      if (vistos.has(a)) continue;
      vistos.add(a);
      const fonte = await texto(a);
      if (fonte.includes('return{ttk:')) { try { await import(a); } catch {} }
      for (const m of fonte.matchAll(/(?:from|import\\()"\\.\\/([^"]+\\.js)"/g)) fila.push('/assets/' + m[1]);
    }
    if (!globalThis.__pk) return false;
    window.__mapa = await globalThis.__pk.mapa({ maps: {} });
    return window.__mapa.hunts.length > 0;
  })()`);
  if (!achou) throw new Error(modulo ? 'o mapa de caçadas não carregou' : 'o cálculo do jogo mudou de formato');
  await win.webContents.executeJavaScript(PAGINA + '; true');
}

// Devolve a estimativa de cada caçada liberada para o Pokémon `uid` da conta `me`.
async function estimar(me, uid) {
  if (!pronta) pronta = abrir().catch((e) => { fechar(); throw e; });
  await pronta;
  return janela.webContents.executeJavaScript(`window.__estimar(${JSON.stringify(me)}, ${JSON.stringify(uid)}, ${Date.now()})`);
}

function fechar() {
  const win = janela;
  janela = null; pronta = null;
  if (win && !win.isDestroyed()) win.destroy();
}

// "Sem demorar muito para matar" e sem arriscar o Pokémon: os mesmos limites que o jogo usa para indicar.
const MAX_SEGUNDOS = 14;
const MAX_DANO = 0.25;   // parte da vida perdida por abate

function escolher(lista) {
  const boas = lista.filter(h => h.ttk <= MAX_SEGUNDOS && h.dano <= MAX_DANO);
  if (!boas.length) return null;
  const maior = (nota) => boas.reduce((a, b) => (nota(b) > nota(a) ? b : a));
  const xp = maior(h => h.xpHora), dinheiro = maior(h => h.lootHora);
  const parte = (v, max) => (max > 0 ? Math.max(0, v) / max : 0);
  return { xp, dinheiro, ambos: maior(h => parte(h.xpHora, xp.xpHora) + parte(h.lootHora, dinheiro.lootHora)) };
}

// Aproxima os números do ritmo real: compara a caçada atual, segundo o Analisador, com a estimativa dela.
// Vale igual para todas as caçadas da conta, então não muda qual é a melhor.
function ajuste(lista, sessao) {
  const nada = { abates: 1, xp: 1, medido: false };
  const h = sessao && lista.find(x => x.id === sessao.where);
  if (!h || !(sessao.ms >= 10 * 60000) || !(sessao.kills >= 50) || !(h.abatesHora > 0)) return nada;
  const limitar = (v, min, max) => Math.min(max, Math.max(min, v));
  const abates = limitar(sessao.kills / (sessao.ms / 3600000) / h.abatesHora, 0.6, 1.6);
  const porAbate = (sessao.monExp || 0) / sessao.kills;   // zero quando o Pokémon está no nível máximo
  const xp = porAbate > 0 && h.xpHora > 0 ? limitar(porAbate / (h.xpHora / h.abatesHora), 0.5, 2.5) : 1;
  return { abates, xp, medido: true };
}

const ajustar = (h, f) => h && { ...h, xpHora: h.xpHora * f.abates * f.xp, lootHora: h.lootHora * f.abates, abatesHora: h.abatesHora * f.abates };

module.exports = { estimar, ajuste, ajustar, escolher, fechar, exportarFuncoes };
