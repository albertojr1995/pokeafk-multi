// Janela "Ferramentas": Box das contas, comparador e ginásios. Só lê o que o Monitor escuta.
// Nada é enviado ao jogo nem a servidor nenhum: as contas saem do próprio código do jogo, numa janela sem login.
const { app, BrowserWindow, ipcMain, clipboard } = require('electron');
const path = require('path');
const calculo = require('./hunts-calculo');
const { usarDados } = require('./calculos');
const PAGINA = require('./ferramentas-pagina');

let monitor = null;
let janela = null;

const nomeDe = (p) => p.nick || usarDados().especies[p.dex]?.[0] || `#${p.dex}`;
const especie = (dex) => usarDados().especies[dex]?.[0] || `#${dex}`;

async function chamar(expressao) {
  await calculo.rodar(PAGINA);
  return calculo.rodar(expressao);
}

// Equipe e PC de uma conta, sem repetir.
function pokesDe(i) {
  const me = monitor.conta(i)?.me;
  if (!me) return null;
  const equipe = new Set((me.party || []).map(p => p.uid));
  const todos = new Map([...(me.party || []), ...(me.box || [])].map(p => [p.uid, p]));
  return { nome: me.name, lista: [...todos.values()], equipe };
}

async function box() {
  const contas = [];
  for (let i = 0; i < 4; i++) {
    const c = pokesDe(i);
    if (!c) continue;
    const origem = new Map(c.lista.map(p => [p.uid, p]));
    const pokes = await chamar(`window.__fer.box(${JSON.stringify(c.lista)})`);
    contas.push({ conta: i, nome: c.nome, pokes: pokes.map(p => ({ ...p, nome: nomeDe(origem.get(p.uid)), equipe: c.equipe.has(p.uid) })) });
  }
  return { contas, arte: calculo.arte() };
}

// Pokémon de uma conta ou das quatro. O uid ganha o número da conta para não haver dois iguais.
function reunir(conta) {
  const lista = [], contas = [];
  for (const i of conta === 'todas' ? [0, 1, 2, 3] : [Number(conta)]) {
    const c = pokesDe(i);
    if (!c) continue;
    contas.push(i);
    for (const p of c.lista) lista.push({ ...p, uid: `${i}:${p.uid}`, conta: i });
  }
  return { lista, contas };
}

// Luta corrida contra o time inteiro: a vida carrega de um inimigo para o outro e a cada um
// entra quem está vivo e aguenta melhor. nota = quanto do inimigo um Pokémon com vida cheia derruba.
function simular(time, inimigos) {
  const vida = new Map(time.map(uid => [uid, 1]));
  let derrubados = 0;
  for (const e of inimigos) {
    const nota = new Map(e.contra.map(o => [o.uid, o.nota]));
    let resta = 1;
    while (resta > 0) {
      const vivos = time.filter(uid => vida.get(uid) > 0 && nota.get(uid) > 0);
      if (!vivos.length) break;
      const uid = vivos.reduce((m, u) => (vida.get(u) * nota.get(u) > vida.get(m) * nota.get(m) ? u : m));
      const f = vida.get(uid), n = nota.get(uid);
      if (f * n >= resta) { vida.set(uid, f - resta / n); resta = 0; }
      else { resta -= f * n; vida.set(uid, 0); }
    }
    if (resta > 0) break;
    derrubados++;
  }
  const sobra = time.length ? [...vida.values()].reduce((a, b) => a + b, 0) / time.length : 0;
  const venceu = derrubados === inimigos.length;
  return { venceu, derrubados, total: inimigos.length, sobra: venceu ? sobra : 0 };
}

async function lutar(id, conta) {
  const { lista, contas } = reunir(conta);
  if (!lista.length) throw new Error('essa conta ainda não chegou ao jogo');
  const porUid = new Map(lista.map(p => [p.uid, p]));
  const inimigos = await chamar(`window.__fer.lutar(${JSON.stringify(id)}, ${JSON.stringify(lista)})`);
  const meu = (o) => { const p = porUid.get(o.uid); return { uid: o.uid, conta: p.conta, dex: p.dex, nota: o.nota, nome: nomeDe(p), lv: p.lv, shiny: !!p.shiny }; };
  // Time sugerido: até 6, escolhendo quem mais acrescenta contra o time inteiro do líder;
  // as vagas que sobram vão para os mais fortes contra ele, que também aguentam a luta.
  const notas = new Map(lista.map(p => [p.uid, inimigos.map(e => Math.min(3, e.contra.find(o => o.uid === p.uid)?.nota || 0))]));
  const soma = (n) => n.reduce((a, b) => a + b, 0);
  const escolhidos = [], melhor = inimigos.map(() => 0);
  while (escolhidos.length < 6) {
    let vencedor = null, ganho = 0.05, desempate = 0;
    for (const [uid, n] of notas) {
      if (escolhidos.includes(uid)) continue;
      const g = n.reduce((t, v, k) => t + Math.max(0, v - melhor[k]), 0);
      if (g > ganho || (g === ganho && soma(n) > desempate)) { ganho = g; desempate = soma(n); vencedor = uid; }
    }
    if (!vencedor) break;
    escolhidos.push(vencedor);
    notas.get(vencedor).forEach((v, k) => { melhor[k] = Math.max(melhor[k], v); });
  }
  const reservas = [...notas].filter(([uid, n]) => !escolhidos.includes(uid) && soma(n) > 0).sort((x, y) => soma(y[1]) - soma(x[1]));
  escolhidos.push(...reservas.slice(0, 6 - escolhidos.length).map(([uid]) => uid));
  return {
    contas,
    luta: simular(escolhidos, inimigos),
    time: escolhidos.map(uid => meu({ uid })),
    inimigos: inimigos.map(e => ({ dex: e.dex, nome: especie(e.dex), lv: e.lv, shiny: e.shiny, tipos: e.tipos, contra: e.contra.slice(0, 3).map(meu) })),
  };
}

const resposta = (f) => async (_e, ...args) => {
  try { return { ok: true, dados: await f(...args) }; }
  catch (e) { return { ok: false, erro: e.message }; }
};

function abrir() {
  monitor.ligar();
  if (janela) { janela.show(); janela.focus(); return; }
  janela = new BrowserWindow({
    width: 1180, height: 860, minWidth: 700, minHeight: 500,
    title: 'Ferramentas PokeAFK · IDLEhub',
    icon: path.join(__dirname, 'build', 'icon.png'),
    backgroundColor: '#14141b',
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload-ferramentas.js'), contextIsolation: true, nodeIntegration: false },
  });
  janela.setMenuBarVisibility(false);
  janela.loadFile(path.join(__dirname, 'ferramentas.html'));
  janela.on('closed', () => { janela = null; });
}

module.exports = function ferramentas(m) {
  monitor = m;
  ipcMain.on('ferramentas:abrir', abrir);
  ipcMain.handle('fer:box', resposta(box));
  ipcMain.handle('fer:especies', resposta(() => Object.entries(usarDados().especies).map(([dex, v]) => [Number(dex), v[0]])));
  ipcMain.handle('fer:montar', resposta(async (p) => {
    const [r] = await chamar(`window.__fer.box(${JSON.stringify([p])})`);
    return r && { ...r, nome: especie(p.dex) };
  }));
  ipcMain.handle('fer:ginasios', resposta(() => chamar('window.__fer.ginasios()')));
  ipcMain.handle('fer:lutar', resposta(lutar));
  ipcMain.handle('fer:copiar', async (e, r) => {
    if (e.sender !== janela?.webContents || !r) return false;
    const area = { x: Math.round(r.x), y: Math.round(r.y), width: Math.round(r.width), height: Math.round(r.height) };
    clipboard.writeImage(await e.sender.capturePage(area));
    return true;
  });
  // Sem a janela principal o app fecha: esta não pode segurá-lo aberto.
  app.on('browser-window-created', (_e, win) => {
    win.webContents.once('did-finish-load', () => {
      if (win.webContents.getURL().endsWith('/index.html')) win.on('closed', () => { janela?.close(); calculo.fechar(); });
    });
  });
};
