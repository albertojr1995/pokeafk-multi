// Conforto: atalhos de teclado, segundo plano (bandeja) e a janela de lives. Nada disso mexe no jogo.
const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage } = require('electron');
const path = require('path');

let principal = null, bandeja = null, lives = null;
const icone = () => nativeImage.createFromPath(path.join(__dirname, 'build', 'icon.png')).resize({ width: 16, height: 16 });

function mostrar() {
  bandeja?.destroy(); bandeja = null;
  if (principal && !principal.isDestroyed()) { principal.show(); principal.focus(); }
}
// Some da barra de tarefas; as contas continuam abertas e conectadas.
function esconder() {
  if (!principal || principal.isDestroyed() || bandeja) return;
  bandeja = new Tray(icone());
  bandeja.setToolTip('IDLEhub (em segundo plano)');
  bandeja.setContextMenu(Menu.buildFromTemplate([
    { label: 'Abrir o IDLEhub', click: mostrar },
    { label: 'Sair', click: () => app.quit() },
  ]));
  bandeja.on('click', mostrar);
  principal.hide();
}

// Ctrl (Cmd no Mac) + tecla. Vale também com o foco dentro de uma conta.
function atalho(evento, entrada) {
  if (entrada.type !== 'keyDown' || !(process.platform === 'darwin' ? entrada.meta : entrada.control) || entrada.alt) return;
  const tecla = entrada.key.toLowerCase();
  if (entrada.shift && tecla !== 'h') return;
  if (!['1', '2', '3', '4', 'g', 'r', 'm'].includes(tecla) && !(entrada.shift && tecla === 'h')) return;
  evento.preventDefault();   // sem isto, Ctrl+R recarregaria o app inteiro
  if (entrada.isAutoRepeat) return;
  if (tecla === 'h') return esconder();
  principal?.webContents.send('atalho', tecla);
}

function abrirLives() {
  if (lives) { lives.show(); lives.focus(); return; }
  lives = new BrowserWindow({
    width: 1200, height: 760, minWidth: 600, minHeight: 400,
    title: 'Lives · IDLEhub',
    icon: path.join(__dirname, 'build', 'icon.png'),
    backgroundColor: '#14141b',
    autoHideMenuBar: true,
    webPreferences: { webviewTag: true, contextIsolation: true, nodeIntegration: false },
  });
  lives.setMenuBarVisibility(false);
  lives.loadFile(path.join(__dirname, 'lives.html'));
  lives.on('closed', () => { lives = null; });
}

module.exports = function conforto() {
  ipcMain.on('janela:esconder', esconder);
  ipcMain.on('lives:abrir', abrirLives);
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
      win.on('closed', () => { principal = null; lives?.close(); bandeja?.destroy(); });
    });
  });
};
