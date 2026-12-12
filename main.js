const { app, BrowserWindow, powerSaveBlocker, ipcMain, safeStorage, session, webContents, systemPreferences, nativeTheme } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const isMac = process.platform === 'darwin';

// Pasta de dados fixa (mantém logins e configurações mesmo que o nome do app mude).
app.setPath('userData', path.join(app.getPath('appData'), 'PokeAFK Multi'));

// ---- Credenciais: senha criptografada pelas Chaves (Keychain) do macOS, só abre neste usuário do Mac ----
// Chave = "<idDoJogo>:<conta 0-3>"
const credFile = () => path.join(app.getPath('userData'), 'credenciais.json');
const writeCreds = (c) => fs.writeFileSync(credFile(), JSON.stringify(c, null, 2));
function readCreds() {
  let c = {};
  try { c = JSON.parse(fs.readFileSync(credFile(), 'utf8')); } catch {}
  // Migração: versão antiga guardava só "0".."3" (eram do PokeAFK)
  let mudou = false;
  for (const k of Object.keys(c)) {
    if (/^[0-3]$/.test(k)) { c['pokeafk:' + k] = c[k]; delete c[k]; mudou = true; }
  }
  if (mudou) writeCreds(c);
  return c;
}
const GAME_RE = /^[a-z0-9-]{1,40}$/;
const KEY_RE = /^[a-z0-9-]{1,40}:[0-3]$/;

ipcMain.handle('cred:emails', (_e, gameId) => {
  if (!GAME_RE.test(gameId)) return [null, null, null, null];
  const c = readCreds();
  return [0, 1, 2, 3].map(i => c[`${gameId}:${i}`]?.email || null);
});
ipcMain.handle('cred:get', (_e, key) => {
  if (!KEY_RE.test(key)) return null;
  const c = readCreds()[key];
  if (!c) return null;
  try { return { email: c.email, pass: safeStorage.decryptString(Buffer.from(c.pass, 'base64')) }; }
  catch { return null; }
});
ipcMain.handle('cred:set', (_e, key, email, pass) => {
  if (!KEY_RE.test(key) || typeof email !== 'string' || typeof pass !== 'string') return false;
  if (!safeStorage.isEncryptionAvailable()) return false;
  const c = readCreds();
  c[key] = { email, pass: safeStorage.encryptString(pass).toString('base64') };
  writeCreds(c);
  return true;
});
ipcMain.handle('cred:del', (_e, key) => {
  if (!KEY_RE.test(key)) return false;
  const c = readCreds(); delete c[key]; writeCreds(c);
  return true;
});

// ---- Registro: mudanças de estado das contas (queda, reconexão, recarga), para diagnóstico ----
const regFile = () => path.join(app.getPath('userData'), 'registro.txt');
function registrar(linha) {
  try {
    const f = regFile();
    // Passou de 1 MB: guarda só a metade mais recente.
    try {
      if (fs.statSync(f).size > 1024 * 1024) {
        const t = fs.readFileSync(f, 'utf8');
        fs.writeFileSync(f, t.slice(t.indexOf('\n', t.length / 2) + 1));
      }
    } catch {}
    const d = new Date(), z = n => String(n).padStart(2, '0');
    const quando = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
    fs.appendFileSync(f, `${quando}  ${String(linha).replace(/[\r\n]+/g, ' ').slice(0, 300)}\n`);
  } catch {}
}
ipcMain.on('registro:add', (_e, linha) => registrar(linha));

// Jogos idle precisam continuar rodando com a janela minimizada ou atrás de outras.
app.commandLine.appendSwitch('disable-background-timer-throttling');
app.commandLine.appendSwitch('disable-renderer-backgrounding');
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// User agent de Chrome normal (sem "Electron"), para logins como o do Google não recusarem.
app.userAgentFallback = app.userAgentFallback
  .replace(/\sElectron\/\S+/, '')
  .replace(/\s(pokeafk-multi|afk-multi|AFK Multi|PokeAFK Multi)\/\S+/, '');

function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 950,
    title: 'PokeAFK Multi',
    minWidth: 900,
    minHeight: 560,
    icon: path.join(__dirname, 'build', 'icon.png'),
    // Página transparente por cima do vidro nativo do sistema
    backgroundColor: '#00000000',
    titleBarStyle: 'hidden',
    ...(isMac ? {
      // macOS: vidro (vibrancy) e botões coloridos à esquerda
      vibrancy: 'under-window',
      visualEffectState: 'active',
      trafficLightPosition: { x: 18, y: 19 },
    } : {
      // Windows 11: vidro (acrílico) e botões da janela à direita, sobre a barra do app
      backgroundMaterial: 'acrylic',
      titleBarOverlay: overlayWindows(),
    }),
    webPreferences: {
      webviewTag: true,
      preload: path.join(__dirname, 'preload.js'),
      backgroundThrottling: false,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  // Tela cheia nativa (botão verde): os botões da janela somem e o recuo do cabeçalho sai.
  win.on('enter-full-screen', () => win.webContents.send('tela-cheia', true));
  win.on('leave-full-screen', () => win.webContents.send('tela-cheia', false));
  // Cor de destaque: reenvia quando o sistema muda (tema/cor) ou a janela volta ao foco.
  const enviarCor = () => { if (!win.isDestroyed()) win.webContents.send('cor', corDestaque()); };
  nativeTheme.on('updated', enviarCor);
  // Windows: cor dos botões da janela acompanha o tema claro/escuro
  if (!isMac) nativeTheme.on('updated', () => { try { win.setTitleBarOverlay(overlayWindows()); } catch {} });
  win.on('focus', enviarCor);
  win.loadFile(path.join(__dirname, 'index.html'));
}

app.on('web-contents-created', (_e, contents) => {
  if (contents.getType() !== 'webview') return;
  contents.setBackgroundThrottling(false);

  // Popups (ex.: login) abrem numa janela que usa a MESMA sessão da conta.
  contents.setWindowOpenHandler(({ url }) => {
    if (!/^https?:/i.test(url)) return { action: 'deny' };
    return {
      action: 'allow',
      overrideBrowserWindowOptions: {
        width: 520,
        height: 720,
        autoHideMenuBar: true,
        webPreferences: { session: contents.session },
      },
    };
  });
});

// Cache de arquivos do jogo (não mexe em login nem em dados salvos).
// Arquivos baixados antes de o site liberar acesso para quadros isolados ficavam guardados
// sem essa permissão, e o minigame (Sobrevivência) não conseguia carregá-los.
const CACHE_VERSAO = '2';
async function limparCacheAntigo() {
  const marca = path.join(app.getPath('userData'), 'cache-versao.txt');
  let atual = '';
  try { atual = fs.readFileSync(marca, 'utf8').trim(); } catch {}
  if (atual === CACHE_VERSAO) return;
  for (let i = 1; i <= 4; i++) {
    try { await session.fromPartition(`persist:conta${i}`).clearCache(); } catch {}
  }
  try { fs.writeFileSync(marca, CACHE_VERSAO); } catch {}
}

// Garantia extra: arquivos do pokeafk.io sempre liberados para o quadro do minigame.
function liberarArquivosDoJogo(ses) {
  ses.webRequest.onHeadersReceived({ urls: ['https://pokeafk.io/*'] }, (d, cb) => {
    const h = d.responseHeaders || {};
    const tem = Object.keys(h).some(k => k.toLowerCase() === 'access-control-allow-origin');
    if (!tem && d.resourceType !== 'mainFrame' && d.resourceType !== 'subFrame') {
      h['Access-Control-Allow-Origin'] = ['*'];
    }
    cb({ responseHeaders: h });
  });
}

app.whenReady().then(async () => {
  if (process.platform === 'darwin' && app.dock) {
    try { app.dock.setIcon(path.join(__dirname, 'build', 'icon-1024.png')); } catch {}
  }
  powerSaveBlocker.start('prevent-app-suspension');
  registrar(`app aberto (versão ${app.getVersion()})`);
  await limparCacheAntigo();
  for (let i = 1; i <= 4; i++) liberarArquivosDoJogo(session.fromPartition(`persist:conta${i}`));
  createWindow();
});

app.on('window-all-closed', () => app.quit());

// ---- Monitor de memória ----
// Devolve quanto cada conta usa (processo da página do jogo), o total do app
// e a situação do Mac (memória livre segundo o macOS e uso de swap).
const { execFile } = require('child_process');
function sysctl(nome) {
  return new Promise(res => execFile('/usr/sbin/sysctl', ['-n', nome], { timeout: 2000 }, (err, out) => res(err ? '' : String(out).trim())));
}
ipcMain.handle('mem:info', async (_e, ids) => {
  const metrics = app.getAppMetrics();
  const porPid = new Map(metrics.map(m => [m.pid, (m.memory?.workingSetSize || 0) * 1024]));
  const contas = (Array.isArray(ids) ? ids : []).map(id => {
    if (!Number.isInteger(id)) return null;
    try {
      const wc = webContents.fromId(id);
      if (!wc || wc.isDestroyed()) return null;
      return porPid.get(wc.getOSProcessId()) ?? null;
    } catch { return null; }
  });
  const app_total = [...porPid.values()].reduce((a, b) => a + b, 0);
  // Memória livre e swap: no Mac pelo próprio macOS; no Windows pelo sistema (sem swap).
  const livrePct = isMac
    ? (Number(await sysctl('kern.memorystatus_level')) || null)
    : Math.round(os.freemem() / os.totalmem() * 100);
  const usado = isMac ? /used\s*=\s*([\d.]+)M/.exec(await sysctl('vm.swapusage')) : null;
  return {
    contas,                                                 // bytes por conta (ou null)
    app: app_total,                                         // bytes do app inteiro
    total: os.totalmem(),
    livrePct,                                               // % de memória livre no Mac
    swap: usado ? Number(usado[1]) * 1024 * 1024 : null,    // bytes de swap em uso
  };
});

// "Manter a tela ligada" (Configurações): impede o Mac de apagar a tela. Desligado por padrão.
let bloqueioTela = null;
ipcMain.on('energia:tela', (_e, ligado) => {
  if (ligado && bloqueioTela === null) bloqueioTela = powerSaveBlocker.start('prevent-display-sleep');
  if (!ligado && bloqueioTela !== null) { powerSaveBlocker.stop(bloqueioTela); bloqueioTela = null; }
});

// Cor de destaque: citrus fixo (cor do MacBook), igual no Mac e no Windows.
function corDestaque() { return '#B5D65A'; }

// Windows: botões da janela (minimizar/maximizar/fechar) transparentes sobre a barra do app.
function overlayWindows() {
  const escuro = nativeTheme.shouldUseDarkColors;
  return { color: '#00000000', symbolColor: escuro ? '#eceef3' : '#1d1d1f', height: 52 };
}
ipcMain.handle('cor:atual', () => corDestaque());
