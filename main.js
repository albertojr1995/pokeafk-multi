const { app, BrowserWindow, powerSaveBlocker, ipcMain, safeStorage, session, webContents, systemPreferences, nativeTheme, shell } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const isMac = process.platform === 'darwin';

// Pasta de dados fixa (mantém logins e configurações mesmo que o nome do app mude).
// Testes: POKEAFK_DADOS aponta para uma pasta temporária (nunca mexe nos logins reais).
app.setPath('userData', process.env.POKEAFK_DADOS || path.join(app.getPath('appData'), 'PokeAFK Multi'));

// Mac: a chave das senhas salvas (Chaves do macOS) leva o nome do app; mantém o antigo para não perder os logins.
if (isMac) app.setName('PokeAFK Multi');

// Windows: a identificação do app na barra de tarefas é o appId do package.json, a mesma do atalho fixado.
// Sem isso, quando o instalador reabre o app depois de uma atualização (sem passar por atalho), a janela
// aparece num ícone separado em vez de no ícone fixado.
if (process.platform === 'win32') app.setAppUserModelId(app.isPackaged ? 'local.pokeafk.multi' : 'local.pokeafk.multi.dev');   // em desenvolvimento usa outra: o atalho "Electron" que o Windows cria tomava o nome e o ícone do app instalado

// Diagnóstico do Monitor (só escuta o que o jogo recebe): "Diagnostico do monitor.bat".
if (process.env.POKEAFK_DIAGNOSTICO) require('./diagnostico')({ app, session });

// Janela Monitor (só escuta o que o jogo recebe).
const monitor = require('./monitor')();
// Painel "Melhores hunts": usa o que o Monitor escuta.
require('./hunts')(monitor);
// Box, comparador e ginásios, numa janela própria.
const { montar, pesosDeIv } = require('./ferramentas')(monitor);
// Notificações e filtros do Mercado: usam o que o Monitor escuta.
require('./alertas')(monitor, montar, pesosDeIv);
// Painel "Captura": bolas, sorte e chance de cada shiny.
require('./captura')(monitor);
// Controle pelo celular (rede de casa ou privada; vem desligado).
require('./celular')(monitor);
// Atalhos de teclado.
require('./conforto')();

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
  .replace(/\s(pokeafk-multi|afk-multi|AFK Multi|PokeAFK Multi|IDLEhub)\/\S+/, '');

function createWindow() {
  const win = new BrowserWindow({
    width: 1600,
    height: 950,
    title: 'IDLEhub',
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
      trafficLightPosition: { x: 18, y: 14 },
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

  // Canais de live (Twitch/Kick) abrem no navegador padrão do computador. O vínculo da conta usa
  // id.twitch.tv / id.kick.com, que continuam dentro do app.
  // Popups (ex.: login) abrem numa janela que usa a MESMA sessão da conta.
  contents.setWindowOpenHandler(({ url }) => {
    if (!/^https?:/i.test(url)) return { action: 'deny' };
    if (/^https:\/\/(www\.)?(twitch\.tv|kick\.com)\//i.test(url)) {
      shell.openExternal(url);
      return { action: 'deny' };
    }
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
  registrar(`app aberto (versão ${VERSAO})`);
  await limparCacheAntigo();
  for (let i = 1; i <= 4; i++) liberarArquivosDoJogo(session.fromPartition(`persist:conta${i}`));
  createWindow();
});

app.on('window-all-closed', () => app.quit());

// ---- Modo simples ----
// Com as contas escondidas, o jogo se vê como uma aba em segundo plano e para de desenhar. Os relógios e a
// conexão continuam (os switches acima impedem o Chromium de atrasá-los). Nada é injetado na página.
ipcMain.on('simples:conta', (_e, id, ligado) => {
  const wc = Number.isInteger(id) ? webContents.fromId(id) : null;
  if (wc && !wc.isDestroyed() && wc.getType() === 'webview') wc.setBackgroundThrottling(!!ligado);
});

// ---- Monitor de memória ----
// Devolve quanto cada conta usa (processo da página do jogo), o total do app
// e a situação do Mac (memória livre segundo o macOS e uso de swap).
const { execFile } = require('child_process');
function sysctl(nome) {
  return new Promise(res => execFile('/usr/sbin/sysctl', ['-n', nome], { timeout: 2000 }, (err, out) => res(err ? '' : String(out).trim())));
}
const memoriaPrivada = require('./memoria-win')();   // só no Windows; no resto é null
ipcMain.handle('mem:info', async (_e, ids) => {
  const metrics = app.getAppMetrics();
  // Bytes de cada processo. No Windows, a memória privada (igual ao Gerenciador de Tarefas).
  const porPid = new Map(metrics.map(m => [m.pid, memoriaPrivada?.(m.pid) ?? (m.memory?.workingSetSize || 0) * 1024]));
  const contas = (Array.isArray(ids) ? ids : []).map(id => {
    if (!Number.isInteger(id)) return null;
    try {
      const wc = webContents.fromId(id);
      if (!wc || wc.isDestroyed()) return null;
      return porPid.get(wc.getOSProcessId()) ?? null;
    } catch { return null; }
  });
  // Processador usado pelo app desde a última medição (% do computador inteiro).
  const cpu = metrics.reduce((t, m) => t + (m.cpu?.percentCPUUsage || 0), 0);
  const app_total = [...porPid.values()].reduce((a, b) => a + b, 0);
  // Memória livre e swap: no Mac pelo próprio macOS; no Windows pelo sistema (sem swap).
  const livrePct = isMac
    ? (Number(await sysctl('kern.memorystatus_level')) || null)
    : Math.round(os.freemem() / os.totalmem() * 100);
  const usado = isMac ? /used\s*=\s*([\d.]+)M/.exec(await sysctl('vm.swapusage')) : null;
  return {
    contas,                                                 // bytes por conta (ou null)
    cpu: Math.round(cpu),
    app: app_total,                                         // bytes do app inteiro
    total: os.totalmem(),
    livrePct,                                               // % de memória livre no Mac
    swap: usado ? Number(usado[1]) * 1024 * 1024 : null,    // bytes de swap em uso
  };
});

// "Liberar RAM": pede ao navegador que jogue fora o que cada conta já não usa. Não recarrega, não desconecta
// e não toca no jogo. Aproveita o depurador da escuta, se ligado; senão, conecta só durante a limpeza.
async function limparMemoria(id) {
  const wc = Number.isInteger(id) ? webContents.fromId(id) : null;
  if (!wc || wc.isDestroyed() || wc.getType() !== 'webview') return false;
  const dbg = wc.debugger, meu = !dbg.isAttached();
  let relogio;
  try {
    if (meu) dbg.attach('1.3');
    const limpeza = (async () => {
      await dbg.sendCommand('Memory.simulatePressureNotification', { level: 'critical' });
      await dbg.sendCommand('HeapProfiler.collectGarbage');
      return true;
    })();
    limpeza.catch(() => {});
    return await Promise.race([limpeza, new Promise(res => { relogio = setTimeout(res, 8000, false); })]);
  } catch { return false; }
  finally { clearTimeout(relogio); if (meu) { try { dbg.detach(); } catch {} } }
}
ipcMain.handle('mem:limpar', async (_e, ids) => {
  const feitas = [];
  for (const id of (Array.isArray(ids) ? ids : []).slice(0, 12)) feitas.push(await limparMemoria(id));   // uma por vez, sem travar o computador
  return feitas;
});

// "Manter a tela ligada" (Configurações): impede o Mac de apagar a tela. Desligado por padrão.
let bloqueioTela = null;
ipcMain.on('energia:tela', (_e, ligado) => {
  if (ligado && bloqueioTela === null) bloqueioTela = powerSaveBlocker.start('prevent-display-sleep');
  if (!ligado && bloqueioTela !== null) { powerSaveBlocker.stop(bloqueioTela); bloqueioTela = null; }
});

// Cor de destaque: roxo neon fixo, igual no Mac e no Windows.
function corDestaque() { return '#a03cff'; }

// Windows: botões da janela (minimizar/maximizar/fechar) transparentes sobre a barra do app.
function overlayWindows() {
  const escuro = nativeTheme.shouldUseDarkColors;
  return { color: '#00000000', symbolColor: escuro ? '#f0ecf8' : '#1d1627', height: 42 };
}
ipcMain.handle('cor:atual', () => corDestaque());

// ======================================================================
// Atualização automática (Mac e Windows) pelas versões publicadas no GitHub.
// O GitHub Actions gera os dois instaladores a cada versão nova (tag vX.Y.Z).
// Mac: baixa o .zip, troca o app na pasta Aplicativos e reabre (o app não é assinado,
//      então o atualizador padrão do Electron não funciona no Mac).
// Windows: baixa o instalador .exe e roda em modo silencioso; ele reabre o app.
// ======================================================================
const REPO = 'albertojr1995/pokeafk-multi';
const VERSAO = require('./package.json').version;
const { net } = require('electron');
const { spawn } = require('child_process');

const numVersao = (v) => String(v).replace(/^v/, '').split('.').map(n => parseInt(n, 10) || 0);
function maisNova(a, b) {           // a > b ?
  const x = numVersao(a), y = numVersao(b);
  for (let i = 0; i < 3; i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
  return false;
}
function arquivoDaVersao(assets) {
  return (assets || []).find(a => isMac ? /-mac\.zip$/i.test(a.name) : /\.exe$/i.test(a.name)) || null;
}

let atualizacao = null;              // { versao, url, nome, tamanho }
let instalando = false;
const avisarJanela = (canal, dados) => BrowserWindow.getAllWindows().forEach(w => { if (!w.isDestroyed()) w.webContents.send(canal, dados); });

// A versão mais nova pela página pública, que não entra no limite de 60 consultas por hora da API. Esse limite é por
// endereço de internet, que a operadora do usuário divide com outros clientes. Só lê: nada de login.
// O número vem do redirecionamento (net.request): no net.fetch do Electron, o `url` da resposta chega vazio.
function destinoDe(url) {
  return new Promise((res, rej) => {
    const req = net.request({ url, method: 'HEAD', redirect: 'manual', cache: 'no-store' });
    const limite = setTimeout(() => { req.abort(); rej(new Error('demorou demais')); }, 20000);
    const fim = (f, v) => { clearTimeout(limite); f(v); };
    req.setHeader('User-Agent', 'IDLEhub');
    req.on('redirect', (_status, _metodo, destino) => { fim(res, destino); req.abort(); });
    req.on('response', (r) => { r.on('error', () => {}); r.resume?.(); fim(rej, new Error(`sem redirecionamento (${r.statusCode})`)); });
    req.on('error', (e) => fim(rej, e));
    req.end();
  });
}
async function versaoPelaPagina() {
  const semCache = { cache: 'no-store', headers: { 'User-Agent': 'IDLEhub' }, signal: AbortSignal.timeout(20000) };
  const tag = /\/releases\/tag\/(v\d+\.\d+\.\d+)$/.exec(await destinoDe(`https://github.com/${REPO}/releases/latest`))?.[1];
  if (!tag) throw new Error('página de versões mudou');
  if (!maisNova(tag, VERSAO)) return { tag_name: tag, assets: [] };
  const v = tag.slice(1), nome = isMac ? `IDLEhub-${v}-arm64-mac.zip` : `IDLEhub-Setup-${v}.exe`;   // os nomes do package.json
  const url = `https://github.com/${REPO}/releases/download/${tag}/${nome}`;
  const a = await net.fetch(url, { method: 'HEAD', ...semCache }), size = Number(a.headers.get('content-length'));
  if (!a.ok || !size) throw new Error('arquivo da versão não encontrado');
  return { tag_name: tag, assets: [{ name: nome, browser_download_url: url, size }] };
}

async function verificarAtualizacao() {
  try {
    let rel = await versaoPelaPagina().catch((e) => { registrar(`atualização: página de versões falhou (${e.message}); tentando a API`); return null; });
    if (!rel) {   // reserva: a API, com o limite dela
      const r = await net.fetch(`https://api.github.com/repos/${REPO}/releases/latest`, {
        headers: { 'User-Agent': 'IDLEhub', Accept: 'application/vnd.github+json' },
      });
      if (r.status === 403 || r.status === 429) return { atual: VERSAO, erro: 'o GitHub está ocupado. Tente de novo em alguns minutos' };
      if (!r.ok) return { atual: VERSAO, erro: r.status === 404 ? null : `GitHub respondeu ${r.status}` };
      rel = await r.json();
    }
    const arq = arquivoDaVersao(rel.assets);
    if (maisNova(rel.tag_name, VERSAO) && arq) {
      atualizacao = { versao: String(rel.tag_name).replace(/^v/, ''), url: arq.browser_download_url, nome: arq.name, tamanho: arq.size };
      avisarJanela('upd:disponivel', { versao: atualizacao.versao });
    } else {
      atualizacao = null;
    }
    return { atual: VERSAO, nova: atualizacao?.versao || null };
  } catch (e) {
    return { atual: VERSAO, erro: 'sem conexão com o GitHub' };
  }
}
ipcMain.handle('upd:verificar', () => verificarAtualizacao());
ipcMain.handle('upd:versao', () => VERSAO);

async function baixar(url, destino, tamanho) {
  const r = await net.fetch(url, { headers: { 'User-Agent': 'IDLEhub' } });
  if (!r.ok || !r.body) throw new Error(`download falhou (${r.status})`);
  const total = Number(r.headers.get('content-length')) || tamanho || 0;
  const arq = fs.createWriteStream(destino);
  const leitor = r.body.getReader();
  let recebido = 0, ultimo = -1;
  for (;;) {
    const { done, value } = await leitor.read();
    if (done) break;
    recebido += value.length;
    if (!arq.write(Buffer.from(value))) await new Promise(res => arq.once('drain', res));
    const pct = total ? Math.floor(recebido / total * 100) : 0;
    if (pct !== ultimo) { ultimo = pct; avisarJanela('upd:progresso', { pct }); }
  }
  await new Promise((res, rej) => arq.end(err => err ? rej(err) : res()));
  if (tamanho && fs.statSync(destino).size !== tamanho) throw new Error('arquivo baixado incompleto');
}

ipcMain.handle('upd:instalar', async () => {
  if (instalando) return { ok: false, erro: 'já está atualizando' };
  if (!atualizacao) await verificarAtualizacao();
  if (!atualizacao) return { ok: false, erro: 'nenhuma atualização encontrada' };
  if (!app.isPackaged) return { ok: false, erro: 'só funciona no app instalado' };

  // Mac: o app precisa estar numa pasta onde dá para trocá-lo (ex.: Aplicativos).
  const appMac = isMac ? path.resolve(process.execPath, '..', '..', '..') : null;
  if (isMac) {
    if (!appMac.endsWith('.app') || appMac.includes('AppTranslocation') || appMac.startsWith('/Volumes/')) {
      return { ok: false, erro: 'mova o app para a pasta Aplicativos e abra de lá' };
    }
    try { fs.accessSync(path.dirname(appMac), fs.constants.W_OK); }
    catch { return { ok: false, erro: 'sem permissão para trocar o app nesta pasta' }; }
  }

  instalando = true;
  try {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'pokeafk-atualizacao-'));
    const arquivo = path.join(pasta, atualizacao.nome);
    registrar(`atualização: baixando versão ${atualizacao.versao}`);
    await baixar(atualizacao.url, arquivo, atualizacao.tamanho);
    avisarJanela('upd:progresso', { pct: 100, instalando: true });
    registrar(`atualização: instalando versão ${atualizacao.versao}`);

    if (isMac) {
      const extraido = path.join(pasta, 'novo');
      fs.mkdirSync(extraido);
      await new Promise((res, rej) => {
        const p = spawn('/usr/bin/ditto', ['-x', '-k', arquivo, extraido]);
        p.on('exit', c => c === 0 ? res() : rej(new Error('não consegui abrir o arquivo baixado')));
      });
      const novoApp = fs.readdirSync(extraido).find(n => n.endsWith('.app'));
      if (!novoApp) throw new Error('arquivo baixado sem o app');
      // Script que espera este app fechar, troca pelo novo e abre de novo.
      const script = path.join(pasta, 'trocar.sh');
      fs.writeFileSync(script, [
        '#!/bin/bash',
        `while kill -0 ${process.pid} 2>/dev/null; do sleep 0.5; done`,
        `APP=${JSON.stringify(appMac)}`,
        `NOVO=${JSON.stringify(path.join(extraido, novoApp))}`,
        'rm -rf "$APP.antigo"',
        'mv "$APP" "$APP.antigo" && /usr/bin/ditto "$NOVO" "$APP" && rm -rf "$APP.antigo" || { rm -rf "$APP"; mv "$APP.antigo" "$APP"; }',
        '/usr/bin/xattr -cr "$APP" 2>/dev/null',
        process.env.POKEAFK_DADOS ? `open --env POKEAFK_DADOS=${JSON.stringify(process.env.POKEAFK_DADOS)} "$APP"` : 'open "$APP"',
        `rm -rf ${JSON.stringify(pasta)}`,
      ].join('\n'), { mode: 0o755 });
      spawn('/bin/bash', [script], { detached: true, stdio: 'ignore' }).unref();
    } else {
      // Instalador do Windows em modo silencioso; --force-run reabre o app no fim.
      spawn(arquivo, ['/S', '--updated', '--force-run'], { detached: true, stdio: 'ignore' }).unref();
    }
    setTimeout(() => app.quit(), 800);
    return { ok: true };
  } catch (e) {
    instalando = false;
    registrar(`atualização falhou: ${e.message}`);
    return { ok: false, erro: e.message };
  }
});

// Apaga o que sobrou de atualizações anteriores no Temp (no Windows o instalador fica lá).
// Só as pastas com mais de 1 hora: a de uma atualização em andamento (inclusive a que acabou de reabrir o app) é recente.
async function limparSobras() {
  if (instalando) return;
  const temp = os.tmpdir();
  for (const nome of await fs.promises.readdir(temp).catch(() => [])) {
    if (!nome.startsWith('pokeafk-atualizacao-')) continue;
    const pasta = path.join(temp, nome);
    try {
      if (Date.now() - (await fs.promises.stat(pasta)).mtimeMs < 60 * 60 * 1000) continue;
      await fs.promises.rm(pasta, { recursive: true, force: true });
    } catch {}   // arquivo em uso: fica para a próxima
  }
}

// Confere a versão 30 s depois de abrir e depois a cada 1 hora; as sobras, ao abrir e a cada 1 hora.
app.whenReady().then(() => {
  limparSobras();
  setTimeout(verificarAtualizacao, 30 * 1000);
  setInterval(() => { limparSobras(); verificarAtualizacao(); }, 60 * 60 * 1000);
});
