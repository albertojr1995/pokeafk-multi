// Gera o dados-jogo.json que vai junto com o app:  npx electron scripts/dados-jogo.js
// (O app instalado atualiza a própria cópia sozinho quando o jogo muda.)
const { app } = require('electron');
const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { coletar } = require('../coletar-dados');

const temporaria = fs.mkdtempSync(path.join(os.tmpdir(), 'pokeafk-dados-'));
app.setPath('userData', temporaria);
// O Windows não deixa apagar a pasta com o Electron aberto: um processo à parte espera este sair e apaga.
process.on('exit', () => {
  const apagar = `const t=setInterval(()=>{try{process.kill(${process.pid},0)}catch{clearInterval(t);require('fs').rmSync(${JSON.stringify(temporaria)},{recursive:true,force:true,maxRetries:20,retryDelay:500})}},300)`;
  spawn(process.execPath, ['-e', apagar], { detached: true, stdio: 'ignore', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } }).unref();
});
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
