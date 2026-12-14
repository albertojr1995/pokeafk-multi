@echo off
REM Abre o app anotando os dados que o jogo recebe (para construir o Monitor). So escuta.
cd /d "%~dp0"
tasklist /FI "IMAGENAME eq PokeAFK Multi.exe" | find /I "PokeAFK" >nul && (echo Feche o PokeAFK Multi instalado antes de continuar. & pause & exit /b 1)
if not exist node_modules call npm install
set POKEAFK_DIAGNOSTICO=1
npx electron .
