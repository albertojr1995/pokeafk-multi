// Gera o instalador do sistema atual: .dmg e .zip no Mac, .exe (NSIS) no Windows.
// Sempre apaga o instalador anterior antes (pasta "instalador").
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const raiz = path.join(__dirname, '..');
fs.rmSync(path.join(raiz, 'instalador'), { recursive: true, force: true });

const alvo = process.platform === 'darwin' ? ['--mac', 'dmg', 'zip', '--arm64']
  : process.platform === 'win32' ? ['--win', 'nsis', '--x64']
  : null;
if (!alvo) { console.error('Sistema não suportado: ' + process.platform); process.exit(1); }

const r = spawnSync('npx', ['electron-builder', ...alvo], {
  cwd: raiz, stdio: 'inherit', shell: process.platform === 'win32',
  env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' },   // sem certificado (app não assinado)
});
process.exit(r.status ?? 1);
