@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js 18+ is required. Install LTS from https://nodejs.org
  exit /b 1
)
node -e "if(Number(process.versions.node.split('.')[0]) < 18){console.error('Node.js 18+ required');process.exit(1)}"
if errorlevel 1 exit /b 1
node scripts\check-package.mjs
if errorlevel 1 exit /b 1
node scripts\validate-config.mjs --example
if errorlevel 1 exit /b 1
if exist config\account.json (
  node scripts\validate-config.mjs
  if errorlevel 1 exit /b 1
)
echo Package files and configuration structure passed. Live dashboard registration is NOT tested here.
exit /b 0
