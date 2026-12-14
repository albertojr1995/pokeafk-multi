// Escuta o que cada conta RECEBE do jogo (webContents.debugger). Não envia nada ao jogo, não toca na página
// e não lê o que é enviado (o login vai nas mensagens enviadas). Usada pelo Monitor e pelo diagnóstico.
// Não usar Runtime.enable: o anti-bot do jogo detecta depurador de console.
const HOST_DO_JOGO = process.env.POKEAFK_DIAG_HOST || 'pokeafk.io';   // POKEAFK_DIAG_HOST: só para testes
const escutas = new WeakMap();   // contents -> Set de ouvintes

const doJogo = (host) => host === HOST_DO_JOGO || host.endsWith('.' + HOST_DO_JOGO);

// ouvinte: { mensagem(objeto), fechou() }
module.exports = function escutar(contents, ouvinte) {
  if (escutas.has(contents)) { escutas.get(contents).add(ouvinte); return true; }
  const ouvintes = new Set([ouvinte]);
  const enderecos = new Map();   // sessão + requestId -> host da conexão
  const workers = new Map();     // sessão -> host do worker (o jogo abre a conexão dentro de um worker)
  const dbg = contents.debugger;
  try { dbg.attach('1.3'); } catch { return false; }
  escutas.set(contents, ouvintes);
  dbg.on('detach', () => escutas.delete(contents));

  dbg.on('message', (_e, metodo, p, sessao = '') => {
    if (metodo === 'Target.attachedToTarget') {
      let host = '';
      try { host = new URL(p.targetInfo.url).host; } catch {}
      workers.set(p.sessionId, host);
      dbg.sendCommand('Network.enable', {}, p.sessionId).catch(() => {});
      return;
    }
    if (metodo === 'Network.webSocketCreated') {
      try { enderecos.set(sessao + p.requestId, new URL(p.url).host); } catch {}
      return;
    }
    const fechou = metodo === 'Network.webSocketClosed';
    if (!fechou && metodo !== 'Network.webSocketFrameReceived') return;
    // Conexão aberta antes de a escuta chegar ao worker: vale o endereço do próprio worker.
    const host = enderecos.get(sessao + p.requestId) || workers.get(sessao) || '';
    if (!doJogo(host)) return;
    if (fechou) { for (const o of ouvintes) o.fechou?.(); return; }
    if (p.response.opcode !== 1) return;
    let lote;
    try { lote = JSON.parse(p.response.payloadData); } catch { return; }
    for (const m of Array.isArray(lote) ? lote : [lote]) {
      if (m && typeof m.t === 'string') for (const o of ouvintes) o.mensagem(m);
    }
  });

  dbg.sendCommand('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: false, flatten: true }).catch(() => {});
  dbg.sendCommand('Network.enable').catch(() => {});
  return true;
};
