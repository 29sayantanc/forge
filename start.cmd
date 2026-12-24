@echo off
title Forge
cd /d "%~dp0"
where node >nul 2>nul || (echo Forge needs Node.js 24 or newer. Get it from https://nodejs.org and run this again. & pause & exit /b 1)
node -e "process.exit(+process.versions.node.split('.')[0]>=24?0:1)" || (echo Forge needs Node.js 24 or newer. This computer has: & node -v & pause & exit /b 1)
if not exist node_modules (echo First start: installing what Forge needs. & call npm install --no-fund --no-audit || (pause & exit /b 1))
if not exist web\dist\index.html (echo Building the app. & call npm run build || (pause & exit /b 1))
node --disable-warning=ExperimentalWarning server\index.mjs --open
if errorlevel 1 pause
