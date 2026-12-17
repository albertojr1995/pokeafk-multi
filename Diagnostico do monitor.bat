@echo off
REM Abre o app anotando os dados que o jogo recebe (para construir o Monitor). So escuta.
cd /d "%~dp0"
tasklist /FI "IMAGENAME eq IDLEhub.exe" | find /I "IDLEhub" >nul && (echo Feche o IDLEhub instalado antes de continuar. & pause & exit /b 1)
if not exist node_modules call npm install
set POKEAFK_DIAGNOSTICO=1
npx electron .
