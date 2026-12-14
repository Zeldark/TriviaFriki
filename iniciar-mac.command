#!/bin/bash
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo " Falta Node.js. Descárgalo de https://nodejs.org (botón LTS), instálalo y vuelve a abrir este archivo."
  open "https://nodejs.org"
  read -n 1 -s -r -p " Pulsa una tecla para cerrar"
  exit 1
fi

if [ ! -d node_modules ]; then
  echo " Instalando lo necesario (solo la primera vez)..."
  npm install --no-audit --no-fund
fi

ABRIR=1 node server.js
