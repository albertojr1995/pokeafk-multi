// Motor do VALOR IDLE para o otimizador (processo principal).
// Não recria nenhuma regra do jogo: baixa os arquivos públicos atuais do jogo e roda as funções dele numa janela
// escondida, isolada por conta, sem login e sem rede. Nenhum endereço ou hash de arquivo fica fixo no código:
// a lista vem do manifesto da página inicial do jogo (ou, se faltar, dos arquivos que a página da conta baixou).
const { app, BrowserWindow, net, session } = require('electron');
const fs = require('fs');
const path = require('path');

const SITE = 'https://valoridle.com.br/';

// Arquivos lógicos, na ordem de carga, com a sonda que confirma cada um (uma declaração que tem de existir nele).
// `outros`: nomes alternativos já vistos; `opcional`: o motor funciona sem ele (efeitos visuais).
const ARQUIVOS = [
  { nome: '00_util', sonda: 'heroCalc' },
  { nome: '04e_enemyrt', sonda: 'BIOMES' },
  { nome: '04j_boostart', sonda: 'BOOST_ART' },
  { nome: '04l_abyart', sonda: 'ABY_ART' },
  { nome: '04q_pvfx', sonda: null, opcional: true },
  { nome: '04s_petart', sonda: 'PET_ART' },
  { nome: '05_bg', sonda: 'LANE_H', outros: ['04y_vsart'] },
  { nome: '05b_world', sonda: 'WKIT' },
  { nome: '06_engine', sonda: 'startBattle' },
  { nome: '06b_pvp', sonda: 'PVP' },
  { nome: '09e0_mkcore', sonda: 'BETA_AT' },
  { nome: '09e1_bpcore', sonda: 'BP_TRACKS' },
  { nome: '09n0_excore', sonda: 'xpFrontMul' },
  // Fora da lista do documento (aprovado pelo Alberto em 2026-12-20): a "foto" do time com que a campanha luta.
  { nome: '07o1_pfxmap', sonda: 'tpSnap' },
];

const MAX_RODADAS = 15;              // tentativas de completar os nomes que faltam ao motor
const DESCOBERTA_MS = 10 * 60000;    // a lista de arquivos vale por 10 min
const OCIOSO_MS = 5 * 60000;         // a janela do motor de uma conta fecha sozinha depois disso

const pasta = () => path.join(app.getPath('userData'), 'valor-otimizador', 'motor');
const escapar = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const temDeclaracao = (texto, simbolo) => new RegExp(`(?:const|let|var|function)\\s+${escapar(simbolo)}(?![\\w$])`).test(texto);

// Só endereços de arquivos do jogo: https://valoridle.com.br/a/<nome>.<hash>.js
function enderecoDoJogo(u) {
  try {
    const url = new URL(u, SITE);
    return url.origin === new URL(SITE).origin && /^\/a\/[\w.-]+\.[0-9a-f]+\.js$/.test(url.pathname) ? url.href : null;
  } catch { return null; }
}

async function texto(url) {
  const r = await net.fetch(url, { headers: { 'cache-control': 'no-cache' } });
  if (!r.ok) throw new Error(`${new URL(url).pathname} respondeu ${r.status}`);
  return r.text();
}

// Manifesto da página inicial: var M = [{u, n, s, l}, ...]
async function urlsDoManifesto() {
  const html = await texto(SITE);
  const m = /var\s+M\s*=\s*(\[[\s\S]*?\]);/.exec(html);
  if (!m) throw new Error('a página do jogo não trouxe a lista de arquivos (o carregador mudou)');
  const lista = JSON.parse(m[1]);
  const todos = lista.map(x => enderecoDoJogo(x.u)).filter(Boolean);
  // Os que não são "sob demanda" (música, cenários, skins): é neles que ficam as constantes do código.
  const nucleo = lista.filter(x => !x.l).map(x => enderecoDoJogo(x.u)).filter(Boolean);
  return { todos, nucleo };
}

function escolher(urls, arq) {
  for (const nome of [arq.nome, ...(arq.outros || [])]) {
    const re = new RegExp(`/a/(?:c\\d+_)?${escapar(nome)}\\.[0-9a-f]+\\.js$`);
    const u = urls.find(x => re.test(new URL(x).pathname));
    if (u) return { url: u, comoNome: nome };
  }
  return null;
}

// Baixa (ou pega do cache, pelo nome com hash) e confere a sonda.
async function arquivo(url) {
  const nome = path.basename(new URL(url).pathname);
  const local = path.join(pasta(), nome);
  try { return { texto: fs.readFileSync(local, 'utf8'), doCache: true }; } catch {}
  const t = await texto(url);
  try { fs.mkdirSync(pasta(), { recursive: true }); fs.writeFileSync(local, t); } catch {}
  return { texto: t, doCache: false };
}

let descoberta = null;   // { em, chave, arquivos: [{nome, url, comoNome, origem, texto}], avisos }
async function descobrir(urlsDaConta = []) {
  if (descoberta && Date.now() - descoberta.em < DESCOBERTA_MS) return descoberta;
  const avisos = [];
  let manifesto = [], nucleo = [];
  try { ({ todos: manifesto, nucleo } = await urlsDoManifesto()); } catch (e) { avisos.push('manifesto: ' + e.message); }
  const daConta = urlsDaConta.map(enderecoDoJogo).filter(Boolean);
  const arquivos = [];
  const faltam = [];
  for (const arq of ARQUIVOS) {
    let achou = escolher(manifesto, arq), origem = 'manifesto';
    if (!achou) { achou = escolher(daConta, arq); origem = 'conta'; }
    if (!achou) { (arq.opcional ? avisos : faltam).push(`${arq.nome} não encontrado`); continue; }
    const { texto: t } = await arquivo(achou.url);
    if (arq.sonda && !temDeclaracao(t, arq.sonda)) { faltam.push(`${arq.nome}: ${arq.sonda} não está no arquivo`); continue; }
    if (achou.comoNome !== arq.nome) avisos.push(`${arq.nome} veio como ${achou.comoNome}`);
    if (origem === 'conta') avisos.push(`${arq.nome} veio dos arquivos da conta (manifesto sem ele)`);
    arquivos.push({ nome: arq.nome, url: achou.url, comoNome: achou.comoNome, origem, texto: t });
  }
  if (faltam.length) throw new Error('motor incompleto, não vou simular: ' + faltam.join('; '));
  const chave = arquivos.map(a => path.basename(new URL(a.url).pathname)).join('|');
  if (!nucleo.length) nucleo = daConta;
  descoberta = { em: Date.now(), chave, arquivos, avisos, nucleo, todos: manifesto.length ? manifesto : daConta };
  return descoberta;
}

// Roda antes dos arquivos do jogo: registra erros de carga e cria vazios os nomes que o motor espera do resto do jogo.
const PREPARO = `(() => {
  window.__erros = []; window.__faltando = new Set(); window.__atual = '';
  addEventListener('error', (e) => {
    const m = /ReferenceError: ([\\w$]+) is not defined/.exec(e.message || '');
    if (m) window.__faltando.add(m[1]);
    window.__erros.push({ arquivo: window.__atual, msg: String(e.message || e).slice(0, 300) });
  });
  window.__carregar = (nome, texto) => {
    window.__atual = nome;
    const s = document.createElement('script');
    s.textContent = texto + '\\n//# sourceURL=valoridle/' + nome + '.js';
    document.documentElement.appendChild(s);
    s.remove();
    return true;
  };
  window.__vazios = (nomes) => {
    for (const n of nomes) if (!(n in window)) window[n] = /^[A-Z][A-Z0-9_]*$/.test(n) ? {} : function () {};
  };
  return true;
})()`;

const PRONTO = `({
  missing: typeof startBattle !== 'function' || typeof heroCalc !== 'function' || typeof RATE === 'undefined',
  loadErr: window.__erros,
  faltando: [...window.__faltando],
})`;

const paginaPropria = () => fs.readFileSync(path.join(__dirname, 'valor-motor-pagina.js'), 'utf8');

const vaziosAprendidos = new Map();   // chave dos arquivos → nomes que precisam existir vazios

function janelaNova(conta) {
  const particao = `valor-motor-${conta + 1}`;   // só na memória, separada por conta
  const ses = session.fromPartition(particao);
  // Sem rede: o motor não fala com o jogo nem com mais ninguém.
  ses.webRequest.onBeforeRequest((d, cb) => cb({ cancel: !/^(about|data|blob|devtools):/i.test(d.url) }));
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: particao, backgroundThrottling: false },
  });
  win.webContents.setAudioMuted(true);
  return win;
}

// Espera a janela fechar de verdade antes de abrir a próxima (senão a nova pode herdar o processo que está morrendo).
const destruir = (win) => new Promise(res => {
  if (win.isDestroyed()) return res();
  win.once('closed', res);
  win.destroy();
});
async function abrirVazia(win) {
  for (let i = 1; ; i++) {
    try { return await win.loadURL('data:text/html;charset=utf-8,<!doctype html><title>motor</title>'); }
    catch (e) { if (i >= 3) throw e; await new Promise(r => setTimeout(r, 300)); }
  }
}

async function montar(conta, desc) {
  const vazios = new Set(vaziosAprendidos.get(desc.chave) || []);
  let ultimo = null;
  for (let rodada = 1; rodada <= MAX_RODADAS; rodada++) {
    const win = janelaNova(conta);
    try {
      await abrirVazia(win);
      const js = (c) => win.webContents.executeJavaScript(c);
      await js(PREPARO);
      await js(`window.__vazios(${JSON.stringify([...vazios])}); true`);
      for (const a of desc.arquivos) await js(`window.__carregar(${JSON.stringify(a.nome)}, ${JSON.stringify(a.texto)})`);
      const r = await js(PRONTO);
      const novos = r.faltando.filter(n => !vazios.has(n));
      ultimo = { ...r, rodadas: rodada, vazios: [...vazios] };
      if (!novos.length) {
        vaziosAprendidos.set(desc.chave, [...vazios]);
        // Constantes de tabela que a campanha usa e que moram em arquivos que o motor não carrega: o valor vem do
        // arquivo atual do jogo (nada fixo aqui). Sem achar, o motor segue sem ela, como antes.
        for (const nome of CONSTANTES) {
          const v = await objetoNoJogo(nome, desc);
          if (v) await js(`if (typeof ${nome} === 'undefined') window[${JSON.stringify(nome)}] = ${JSON.stringify(v.valor)}; true`);
          ultimo.constantes = Object.assign(ultimo.constantes || {}, { [nome]: v ? v.arquivo : null });
        }
        await js(`window.__atual = 'otimizador'; true`);
        await win.webContents.executeJavaScript(paginaPropria() + '\n;true');
        return { win, ...ultimo };
      }
      novos.forEach(n => vazios.add(n));
    } catch (e) {
      await destruir(win);
      throw e;
    }
    await destruir(win);   // nova janela: um arquivo que parou no meio não pode ser rodado de novo na mesma
  }
  throw new Error(`o motor não completou em ${MAX_RODADAS} rodadas; faltando: ${ultimo?.faltando?.join(', ')}`);
}

const motores = [null, null, null, null];   // { chave, win, info, ocioso }

function fechar(conta) {
  const m = motores[conta];
  motores[conta] = null;
  if (m) { clearTimeout(m.ocioso); if (!m.win.isDestroyed()) m.win.destroy(); }
}

// Carrega (ou reaproveita) o motor da conta. Se os arquivos do jogo mudaram, monta de novo.
async function carregar(conta, urlsDaConta) {
  const desc = await descobrir(urlsDaConta);
  let m = motores[conta];
  if (m && (m.chave !== desc.chave || m.win.isDestroyed())) { fechar(conta); m = null; }
  if (!m) {
    const r = await montar(conta, desc);
    m = motores[conta] = {
      chave: desc.chave, win: r.win,
      info: {
        missing: r.missing, loadErr: r.loadErr, rodadas: r.rodadas, vazios: r.vazios, avisos: desc.avisos, constantes: r.constantes || {},
        arquivos: desc.arquivos.map(a => ({ nome: a.nome, arquivo: path.basename(new URL(a.url).pathname), origem: a.origem })),
      },
    };
    r.win.on('closed', () => { if (motores[conta] === m) motores[conta] = null; });
  }
  clearTimeout(m.ocioso);
  m.ocioso = setTimeout(() => fechar(conta), OCIOSO_MS);
  if (m.info.missing) throw new Error('motor incompleto (startBattle, heroCalc ou RATE não carregaram), não vou simular');
  return m;
}

// Nome que o motor só pede durante a luta (está num arquivo de interface que não dá para carregar inteiro):
// procura nos arquivos atuais do jogo uma declaração com valor simples (número, texto, verdadeiro/falso) e usa ela.
// Sem valor simples, fica vazio, como os outros nomes de tela. Nenhum valor fica fixo no código do app.
const LITERAL = (nome) => new RegExp(`(?:const|let|var)\\s+${escapar(nome)}\\s*=\\s*(-?(?:\\d+\\.?\\d*|\\.\\d+)(?:e-?\\d+)?|"[^"\\\\]*"|true|false)(?=\\s*[;,])`);
async function valorNoJogo(nome, desc) {
  const re = LITERAL(nome);
  for (const url of desc.nucleo) {
    let t;
    try { ({ texto: t } = await arquivo(url)); } catch { continue; }
    const m = re.exec(t);
    if (!m) continue;
    const v = m[1];
    const valor = v.startsWith('"') ? JSON.parse(v) : v === 'true' ? true : v === 'false' ? false : Number(v);
    return { valor, arquivo: path.basename(new URL(url).pathname) };
  }
  return null;
}
// Objeto de tabela simples ({chave: número, ...}) declarado num arquivo do jogo.
// CAMP_MD_KEEP: modificadores que a foto do time da campanha guarda (EXP, ouro e os de pet), do 09m0_stcore.
const CONSTANTES = ['CAMP_MD_KEEP'];
async function objetoNoJogo(nome, desc) {
  const re = new RegExp(`(?:const|let|var)\\s+${escapar(nome)}\\s*=\\s*(\\{[\\w$\\s:.,-]*\\})`);
  for (const url of [...new Set([...(desc.nucleo || []), ...(desc.todos || [])])]) {
    if (!/\/a\/[^/]*core\.[0-9a-f]+\.js$/.test(new URL(url).pathname) && !(desc.nucleo || []).includes(url)) continue;
    let t;
    try { ({ texto: t } = await arquivo(url)); } catch { continue; }
    const m = re.exec(t);
    if (!m) continue;
    try {
      const valor = JSON.parse(m[1].replace(/([{,]\s*)([\w$]+)\s*:/g, '$1"$2":'));
      if (valor && typeof valor === 'object' && Object.values(valor).every(v => typeof v === 'number')) return { valor, arquivo: path.basename(new URL(url).pathname) };
    } catch {}
  }
  return null;
}
const definir = (win, nome, js) => win.webContents.executeJavaScript(`window[${JSON.stringify(nome)}] = ${js}; true`);
const vazioDe = (nome) => (/^[A-Z][A-Z0-9_]*$/.test(nome) ? '{}' : 'function () {}');
const daLuta = new Map();   // chave dos arquivos → { nome: {valor?, arquivo?} } aprendidos durante a luta

async function aplicarDaLuta(m) {
  for (const [nome, d] of Object.entries(daLuta.get(m.chave) || {})) await definir(m.win, nome, 'valor' in d ? JSON.stringify(d.valor) : vazioDe(nome));
}

// Chama uma função do otimizador dentro do motor da conta.
async function chamar(conta, fn, args, urlsDaConta) {
  const m = await carregar(conta, urlsDaConta);
  if (!m.daLutaOk) { await aplicarDaLuta(m); m.daLutaOk = true; }
  for (let i = 0; i < MAX_RODADAS; i++) {
    const r = await m.win.webContents.executeJavaScript(`window.__otimizador.chamar(${JSON.stringify(fn)}, ${JSON.stringify(args || [])})`);
    if (r.ok) {
      m.info.daLuta = daLuta.get(m.chave) || {};
      return { res: r.res, info: m.info };
    }
    if (!r.falta) throw new Error(r.err);
    const achado = await valorNoJogo(r.falta, descoberta);
    const lista = daLuta.get(m.chave) || {};
    lista[r.falta] = achado || {};
    daLuta.set(m.chave, lista);
    await definir(m.win, r.falta, achado ? JSON.stringify(achado.valor) : vazioDe(r.falta));
  }
  throw new Error('o motor pediu nomes demais durante a luta; não vou confiar nesta simulação');
}

const fecharTodos = () => [0, 1, 2, 3].forEach(fechar);

module.exports = { descobrir, carregar, chamar, fechar, fecharTodos, ARQUIVOS, enderecoDoJogo };
