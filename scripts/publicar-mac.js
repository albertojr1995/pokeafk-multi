// Gera o app do Mac e anexa à versão já publicada no GitHub, para o botão "Atualizar" do Mac aparecer.
// Uso (no Mac, depois que o GitHub publicou o Windows): npm run publicar-mac
// Com "-- --sem-enviar" só gera, sem mandar nada.
const { spawnSync } = require('child_process');
const path = require('path');
const os = require('os');

const raiz = path.join(__dirname, '..');
const pkg = require('../package.json');
const tag = 'v' + pkg.version;
const env = { ...process.env, PATH: [path.join(os.homedir(), '.local/node/bin'), path.join(os.homedir(), '.local/bin'), process.env.PATH].join(':') };
const rodar = (cmd, args, erro) => {
  if (spawnSync(cmd, args, { cwd: raiz, stdio: 'inherit', env }).status !== 0) { console.error(erro); process.exit(1); }
};

if (process.platform !== 'darwin') { console.error('Só roda no Mac.'); process.exit(1); }
// O pacote do Mac tem que ter o mesmo código da versão publicada.
rodar('git', ['diff', '--exit-code', '--stat', tag, '--', ...pkg.build.files.filter(f => f !== 'package.json'), 'build'],
  `O código daqui não é o da ${tag}. Faça "git pull" ou lance uma versão nova antes.`);
rodar('node', ['scripts/build.js'], 'Falha ao gerar o app do Mac.');

if (!process.argv.includes('--sem-enviar')) {
  const base = `instalador/PokeAFK-Multi-${pkg.version}-arm64`;
  rodar('gh', ['release', 'upload', tag, `${base}-mac.zip`, `${base}.dmg`, '--clobber'], `Falha ao enviar para a ${tag}. Ela já foi publicada?`);
  console.log(`Pronto: o app do Mac já vê a ${pkg.version}.`);
}
