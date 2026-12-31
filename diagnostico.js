// Diagnóstico do Monitor: anota quais dados o jogo RECEBE do servidor, para construir a janela Monitor.
// Só escuta (webContents.debugger). Não envia nada ao jogo, não toca na página e não lê o que é enviado
// (o login vai nas mensagens enviadas). Liga só com POKEAFK_DIAGNOSTICO=1.
const fs = require('fs');
const path = require('path');
const escutar = require('./escuta');
const gravador = require('./gravador-combate');

// Tipos de mensagem cujos campos são anotados. Dos outros fica só o nome e a contagem.
const DETALHAR = new Set(['welcome', 'me', 'analyzer', 'kill', 'shiny', 'faint', 'loot', 'away', 'voteChecked',
  'log', 'upd', 'st', 'ball', 'ctl', 'catchOffers']);
// Campos que nunca vão para o arquivo (dados pessoais, login, conversas e outros jogadores).
const OMITIR = /mail|token|pass|secret|oauth|^cap$|wallet|address|pix|^ip$|chat|msg|message|friend|guild|clan|referr|^ref|link|url|history|online|players/i;

function limpar(v, maximo = 32, nivel = 0) {
  if (typeof v === 'string') return v.length > maximo || v.includes('@') ? '(texto omitido)' : v;
  if (v === null || typeof v !== 'object') return v;
  if (nivel >= 6) return '(…)';
  if (Array.isArray(v)) return v.slice(0, 3).map(x => limpar(x, maximo, nivel + 1));
  const o = {};
  for (const k of Object.keys(v).slice(0, 80)) {
    if (k.includes('@')) continue;
    o[k] = OMITIR.test(k) ? '(omitido)' : limpar(v[k], maximo, nivel + 1);
  }
  return o;
}

// Junta amostras: cada "me" traz só o que mudou, então o acumulado mostra todos os campos vistos.
function juntar(a, b) {
  const objeto = x => x !== null && typeof x === 'object' && !Array.isArray(x);
  if (!objeto(a) || !objeto(b)) return b;
  const o = { ...a };
  for (const k of Object.keys(b)) o[k] = k in o ? juntar(o[k], b[k]) : b[k];
  return o;
}

module.exports = function diagnostico({ app, session }) {
  const arquivo = path.join(app.getPath('userData'), 'diagnostico-monitor.json');
  const dados = { iniciado: new Date().toISOString(), contas: {} };
  let mudou = true;
  const combate = gravador(path.join(app.getPath('userData'), 'combate'));

  const contaDe = (contents) => {
    for (let i = 1; i <= 4; i++) if (contents.session === session.fromPartition(`persist:conta${i}`)) return `conta${i}`;
    return 'outra';
  };

  function anotar(conta, m) {
      const c = (dados.contas[conta] ||= { tipos: {} });
      const r = (c.tipos[m.t.slice(0, 40)] ||= { vezes: 0 });
      r.vezes++;
      r.ultima = new Date().toISOString();
      if (DETALHAR.has(m.t)) {
        const amostra = limpar(m, m.t === 'log' ? 120 : 32);   // 'log': linhas de drops e capturas
        r.primeira ||= amostra;
        r.acumulado = juntar(r.acumulado || {}, amostra);
      }
      mudou = true;
  }

  function salvar() {
    if (!mudou) return;
    try { fs.writeFileSync(arquivo, JSON.stringify(dados, null, 1)); mudou = false; } catch {}
  }

  app.on('web-contents-created', (_e, contents) => {
    if (contents.getType() !== 'webview') return;
    escutar(contents, { mensagem: (m) => { const conta = contaDe(contents); anotar(conta, m); try { combate.anotar(conta, m); } catch {} } });
  });

  setInterval(() => { salvar(); combate.salvar(); }, 5000);
  app.on('before-quit', () => { salvar(); combate.salvar(); });
};
