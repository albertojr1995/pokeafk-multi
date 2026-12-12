#!/bin/zsh
# Abre o PokeAFK Multi sem instalar. Na primeira vez, instala as dependências (npm install).
cd "$(dirname "$0")"
# Node instalado em ~/.local/node (se existir)
[ -d "$HOME/.local/node/bin" ] && export PATH="$HOME/.local/node/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js não encontrado. Instale a versão LTS em https://nodejs.org e abra este arquivo de novo."
  read -k 1 "?Pressione qualquer tecla para fechar..."
  exit 1
fi
[ -d node_modules ] || npm install
exec npx electron .
