@echo off
REM Abre o PokeAFK Multi sem instalar. Na primeira vez, instala as dependencias.
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js nao encontrado. Instale a versao LTS em https://nodejs.org & pause & exit /b 1)
if not exist node_modules call npm install
npx electron .
