// Gera o dados-jogo.json que vai junto com o app:  npx electron scripts/dados-jogo.js
// (O app instalado atualiza a própria cópia sozinho quando o jogo muda.)
const { app } = require('electron');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { coletar } = require('../coletar-dados');

app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'pokeafk-dados-')));
app.on('window-all-closed', () => {});

app.whenReady().then(async () => {
  try {
    const dados = await coletar();
    fs.writeFileSync(path.join(__dirname, '..', 'dados-jogo.json'), JSON.stringify(dados));
    console.log(`ok: ${Object.keys(dados.especies).length} Pokémon, ${Object.keys(dados.precos).length} itens, ${Object.keys(dados.cacadas).length} caçadas`);
  } catch (e) {
    console.log('erro: ' + e.message);
    process.exitCode = 1;
  }
  app.quit();
});
