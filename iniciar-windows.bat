@echo off
chcp 65001 >nul
title TriviaFriki
cd /d "%~dp0"

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  Falta Node.js. Descargalo de https://nodejs.org ^(boton LTS^), instalalo y vuelve a abrir este archivo.
  echo.
  start "" "https://nodejs.org"
  pause
  exit /b 1
)

if not exist node_modules (
  echo  Instalando lo necesario ^(solo la primera vez^)...
  call npm install --no-audit --no-fund
)

set ABRIR=1
node server.js
pause
