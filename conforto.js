// Conforto: atalhos de teclado. Não mexem no jogo.
const { app } = require('electron');

let principal = null;
// Ctrl (Cmd no Mac) + tecla. Vale também com o foco dentro de uma conta.
function atalho(evento, entrada) {
  if (entrada.type !== 'keyDown' || !(process.platform === 'darwin' ? entrada.meta : entrada.control) || entrada.alt) return;
  const tecla = entrada.key.toLowerCase();
  if (entrada.shift) return;
  if (!['1', '2', '3', '4', 'g', 'r', 'm'].includes(tecla)) return;
  evento.preventDefault();   // sem isto, Ctrl+R recarregaria o app inteiro
  if (entrada.isAutoRepeat) return;
  principal?.webContents.send('atalho', tecla);
}

module.exports = function conforto() {
  app.on('web-contents-created', (_e, contents) => {
    if (contents.getType() === 'webview') contents.on('before-input-event', (ev, entrada) => {
      if (contents.hostWebContents === principal?.webContents) atalho(ev, entrada);
    });
  });
  app.on('browser-window-created', (_e, win) => {
    win.webContents.once('did-finish-load', () => {
      if (!win.webContents.getURL().endsWith('/index.html')) return;
      principal = win;
      win.webContents.on('before-input-event', atalho);
      win.on('closed', () => { principal = null; });
    });
  });
};
