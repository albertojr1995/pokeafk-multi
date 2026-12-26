// Controle pelo celular: o app serve uma página (celular.html) na rede de casa ou na rede privada (Tailscale).
// Mostra o que o Monitor já escuta e aceita só dois comandos: fechar a página de uma conta e abri-la de novo.
// Nada daqui mexe dentro do jogo. Vem desligado; cada aparelho entra com um código gerado no PC.
const { app, ipcMain } = require('electron');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');

const PORTA = Number(process.env.POKEAFK_CELULAR_PORTA) || 4780;
const ESCUTA = process.env.POKEAFK_CELULAR_IP || '0.0.0.0';   // testes: 127.0.0.1
const CODIGO_MS = 5 * 60 * 1000, TENTATIVAS = 5, MAX_APARELHOS = 10;

let monitor = null, principal = null, servidor = null, erro = '';
let codigo = null;                               // { valor, ate, erros }
const situacoes = [null, null, null, null];      // o que a página do app diz de cada conta

// ---- Configuração (celular.json): dos aparelhos fica só o resumo (hash) da chave ----
let cfg = null;
const arquivo = () => path.join(app.getPath('userData'), 'celular.json');
function ler() {
  if (cfg) return cfg;
  cfg = { ligado: false, aparelhos: [] };
  try { Object.assign(cfg, JSON.parse(fs.readFileSync(arquivo(), 'utf8'))); } catch {}
  if (!Array.isArray(cfg.aparelhos)) cfg.aparelhos = [];
  return cfg;
}
function gravar(mudanca) {
  Object.assign(ler(), mudanca);
  try { fs.writeFileSync(arquivo(), JSON.stringify(cfg)); } catch {}
}
const resumo = (t) => crypto.createHash('sha256').update(t).digest('hex');

// ---- Endereços ----
const TAILSCALE = /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./;
const PRIVADO = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const daRede = (ip) => { const v4 = String(ip || '').replace(/^::ffff:/, ''); return PRIVADO.test(v4) || TAILSCALE.test(v4); };
function enderecos() {
  const lista = [];
  for (const [nome, ips] of Object.entries(os.networkInterfaces())) {
    if (/vEthernet|VirtualBox|VMware|WSL/i.test(nome)) continue;
    for (const x of ips) {
      if (x.family !== 'IPv4' || x.internal || !daRede(x.address)) continue;
      lista.push({ url: `http://${x.address}:${PORTA}`, rua: TAILSCALE.test(x.address) });
    }
  }
  return lista.sort((a, b) => a.rua - b.rua);
}
// O endereço pedido tem que ser um IP (ou nome do Tailscale): impede um site de fora de se passar pelo PC.
function hostValido(host) {
  const nome = String(host || '').replace(/:\d+$/, '').toLowerCase();
  return net.isIPv4(nome) || nome === 'localhost' || nome.endsWith('.ts.net');
}

// ---- Servidor ----
const CABECALHOS = {
  'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'none'; connect-src 'self'; img-src 'self' https://pokeafk.io; style-src 'unsafe-inline'; script-src 'unsafe-inline'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
};
function responder(res, status, corpo, tipo = 'application/json; charset=utf-8', extra = {}) {
  res.writeHead(status, { ...CABECALHOS, 'Content-Type': tipo, ...extra });
  res.end(tipo.startsWith('application/json') ? JSON.stringify(corpo) : corpo);
}
function aparelhoDe(req) {
  const chave = /(?:^|;\s*)idlehub=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  if (!chave) return null;
  const h = resumo(chave);
  return ler().aparelhos.find(a => a.h === h) || null;
}
function corpoJson(req) {
  return new Promise((ok, falha) => {
    let t = '';
    req.setEncoding('utf8');
    req.on('data', (d) => { t += d; if (t.length > 2000) { falha(new Error('grande')); req.destroy(); } });
    req.on('end', () => { try { ok(JSON.parse(t) || {}); } catch (e) { falha(e); } });
    req.on('error', falha);
  });
}

function estado() {
  const m = monitor.estado();
  return {
    arte: m.arte, monitorLigado: m.ligado,
    contas: m.contas.map((c, i) => ({ ...c, situacao: situacoes[i] })),
  };
}

function parear(dados, req, res) {
  if (!codigo || Date.now() > codigo.ate) { codigo = null; return responder(res, 403, { erro: 'Gere um código novo no PC.' }); }
  if (String(dados.codigo || '').replace(/\D/g, '') !== codigo.valor) {
    if (++codigo.erros >= TENTATIVAS) codigo = null;
    avisarPc();
    return responder(res, 403, { erro: codigo ? 'Código errado.' : 'Muitas tentativas. Gere um código novo no PC.' });
  }
  codigo = null;
  const chave = crypto.randomBytes(32).toString('hex');
  const ua = req.headers['user-agent'] || '';
  const nome = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : 'Navegador';
  gravar({ aparelhos: [...ler().aparelhos, { id: crypto.randomBytes(6).toString('hex'), h: resumo(chave), nome, em: Date.now() }].slice(-MAX_APARELHOS) });
  avisarPc();
  responder(res, 200, { ok: true }, undefined, { 'Set-Cookie': `idlehub=${chave}; Path=/; Max-Age=31536000; HttpOnly; SameSite=Strict` });
}

function comando(dados, res) {
  const { acao, conta } = dados;
  if (!['desligar', 'religar'].includes(acao) || !(conta === 'todas' || [0, 1, 2, 3].includes(conta))) return responder(res, 400, { erro: 'Comando desconhecido.' });
  if (!principal || principal.isDestroyed()) return responder(res, 503, { erro: 'A janela do IDLEhub não está aberta.' });
  principal.webContents.send('celular:comando', acao, conta === 'todas' ? [0, 1, 2, 3] : [conta]);
  responder(res, 200, { ok: true });
}

async function atender(req, res) {
  if (!daRede(req.socket.remoteAddress) || !hostValido(req.headers.host)) return responder(res, 403, { erro: 'Fora da rede.' });
  const rota = req.url.split('?')[0];
  if (req.method === 'GET') {
    if (rota === '/') return responder(res, 200, fs.readFileSync(path.join(__dirname, 'celular.html')), 'text/html; charset=utf-8');
    if (rota === '/icone.png') return responder(res, 200, fs.readFileSync(path.join(__dirname, 'build', 'icon.png')), 'image/png');
    if (rota === '/manifest.json') return responder(res, 200, {
      name: 'IDLEhub', short_name: 'IDLEhub', start_url: '/', display: 'standalone', background_color: '#14141b', theme_color: '#14141b',
      icons: [{ src: '/icone.png', sizes: '256x256', type: 'image/png' }],
    });
    if (rota === '/api/estado') return aparelhoDe(req) ? responder(res, 200, estado()) : responder(res, 401, { erro: 'Aparelho não pareado.' });
  }
  if (req.method === 'POST' && (rota === '/api/parear' || rota === '/api/comando')) {
    // Só a própria página manda este cabeçalho; outro site não consegue.
    if (req.headers['x-idlehub'] !== '1') return responder(res, 403, { erro: 'Pedido recusado.' });
    if (rota === '/api/comando' && !aparelhoDe(req)) return responder(res, 401, { erro: 'Aparelho não pareado.' });
    let dados;
    try { dados = await corpoJson(req); } catch { return res.destroyed ? undefined : responder(res, 400, { erro: 'Pedido inválido.' }); }
    return rota === '/api/parear' ? parear(dados, req, res) : comando(dados, res);
  }
  responder(res, 404, { erro: 'Não existe.' });
}

function iniciar() {
  if (servidor) return;
  erro = '';
  monitor.ligar();          // os números vêm da escuta do Monitor
  const s = http.createServer((req, res) => atender(req, res).catch(() => { if (!res.headersSent) responder(res, 500, { erro: 'Erro no PC.' }); else res.end(); }));
  servidor = s;
  s.on('error', (e) => {
    erro = e.code === 'EADDRINUSE' ? `A porta ${PORTA} já está em uso (o IDLEhub está aberto duas vezes?).` : 'Não foi possível ligar: ' + e.message;
    if (servidor === s) servidor = null;
    avisarPc();
  });
  s.listen(PORTA, ESCUTA, avisarPc);
}
function parar() {
  codigo = null; erro = '';
  servidor?.close(); servidor?.closeAllConnections(); servidor = null;
}

// ---- Tela do PC (Configurações) ----
function paraPc() {
  if (codigo && Date.now() > codigo.ate) codigo = null;
  return {
    ligado: ler().ligado, no_ar: !!servidor?.listening, erro, enderecos: enderecos(),
    codigo: codigo && { valor: codigo.valor, ate: codigo.ate },
    aparelhos: cfg.aparelhos.map(({ id, nome, em }) => ({ id, nome, em })),
  };
}
function avisarPc() {
  if (principal && !principal.isDestroyed()) principal.webContents.send('celular:pc', paraPc());
}

module.exports = function celular(api) {
  monitor = api;
  ipcMain.on('celular:situacao', (_e, i, s) => { if ([0, 1, 2, 3].includes(i)) situacoes[i] = s; });
  ipcMain.handle('celular:ver', paraPc);
  ipcMain.handle('celular:ligar', (_e, ligado) => { gravar({ ligado: !!ligado }); if (ligado) iniciar(); else parar(); return paraPc(); });
  ipcMain.handle('celular:codigo', () => {
    if (servidor?.listening) codigo = { valor: String(crypto.randomInt(1e6)).padStart(6, '0'), ate: Date.now() + CODIGO_MS, erros: 0 };
    return paraPc();
  });
  ipcMain.handle('celular:remover', (_e, id) => { gravar({ aparelhos: ler().aparelhos.filter(a => a.id !== id) }); return paraPc(); });
  app.on('browser-window-created', (_e, win) => {
    win.webContents.once('did-finish-load', () => {
      if (!win.webContents.getURL().endsWith('/index.html')) return;
      principal = win;
      win.on('closed', () => { principal = null; });
      if (ler().ligado) iniciar();
    });
  });
  app.on('will-quit', parar);
};
