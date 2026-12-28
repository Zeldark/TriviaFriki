#!/bin/bash
# TriviaFriki: arranque en Mac. La primera vez prepara lo que falte y luego hace un mini check.
cd "$(dirname "$0")"
DIR="$(pwd)"
PORT=3000
OK="✅"; MAL="❌"; AVISO="⚠️ "

echo ""
echo "  🎮  TriviaFriki"
echo "  ─────────────────────────────────────"

# ── 1. Node.js ──────────────────────────────────────────────
# Si el Mac ya tiene Node lo usamos. Si no, lo descargamos DENTRO de esta carpeta
# (no instala nada en el sistema ni pide contraseña).
export PATH="$DIR/.node/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  echo ""
  echo "  Primera vez: descargando Node.js (unos 50 MB, 1 o 2 minutos)..."
  case "$(uname -m)" in arm64) ARQ=arm64 ;; *) ARQ=x64 ;; esac
  VER=$(curl -fsSL --max-time 30 https://nodejs.org/dist/index.json 2>/dev/null | grep '"lts":"' | head -1 | sed -E 's/.*"version":"(v[^"]+)".*/\1/')
  [ -z "$VER" ] && VER="v26.15.1"
  TMP="$DIR/.node-descarga.tar.gz"
  if curl -fL --progress-bar --max-time 600 -o "$TMP" "https://nodejs.org/dist/$VER/node-$VER-darwin-$ARQ.tar.gz"; then
    rm -rf "$DIR/.node" && mkdir -p "$DIR/.node"
    tar -xzf "$TMP" -C "$DIR/.node" --strip-components 1 && rm -f "$TMP"
  fi
  if ! command -v node >/dev/null 2>&1; then
    echo ""
    echo "  $MAL No se ha podido descargar Node.js. ¿Hay internet?"
    echo "     Alternativa: instálalo a mano desde https://nodejs.org (botón LTS) y vuelve a abrir este archivo."
    open "https://nodejs.org"
    read -n 1 -s -r -p "  Pulsa una tecla para cerrar"
    exit 1
  fi
fi

# ── 2. Google Chrome ────────────────────────────────────────
# Spotify en Safari falla a menudo, así que el juego se abre en Chrome.
hay_chrome() { [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; }
if ! hay_chrome; then
  echo ""
  echo "  Este Mac no tiene Google Chrome, y la música (Spotify) funciona mucho mejor en Chrome."
  read -r -p "  ¿Lo instalo ahora? (s/n) " RESP
  if [ "$RESP" = "s" ] || [ "$RESP" = "S" ]; then
    echo "  Descargando Chrome (unos 200 MB)..."
    DMG="$DIR/.chrome.dmg"
    if curl -fL --progress-bar --max-time 900 -o "$DMG" "https://dl.google.com/chrome/mac/universal/stable/GGRO/googlechrome.dmg"; then
      VOL=$(hdiutil attach -nobrowse -noverify "$DMG" | grep -o '/Volumes/.*' | head -1)
      DEST="/Applications"; [ -w "$DEST" ] || { DEST="$HOME/Applications"; mkdir -p "$DEST"; }
      [ -n "$VOL" ] && cp -R "$VOL/Google Chrome.app" "$DEST/" && hdiutil detach -quiet "$VOL"
      rm -f "$DMG"
    fi
    hay_chrome && echo "  $OK Chrome instalado" || echo "  $MAL No se pudo instalar Chrome. Se usará el navegador por defecto."
  fi
fi

# ── 3. Mini check ───────────────────────────────────────────
echo ""
echo "  Comprobando que todo está listo:"
FALLO=0
echo "  $OK Node.js $(node -v)"
if hay_chrome; then echo "  $OK Google Chrome"; else echo "  $AVISO Sin Chrome: se abrirá el navegador por defecto (Spotify puede fallar en Safari)"; fi
if [ -d node_modules ] && [ -f data/banco.dat ]; then echo "  $OK Archivos del juego completos"; else echo "  $MAL Faltan archivos del juego: vuelve a descargar el ZIP"; FALLO=1; fi
IP=$(ipconfig getifaddr en0 2>/dev/null); [ -z "$IP" ] && IP=$(ipconfig getifaddr en1 2>/dev/null)
if [ -n "$IP" ]; then echo "  $OK Conectado a la wifi ($IP)"; else echo "  $AVISO No veo la wifi: conecta el Mac a la misma wifi que los móviles"; fi
if curl -fsS --max-time 8 -o /dev/null https://accounts.spotify.com 2>/dev/null; then echo "  $OK Internet (para Spotify)"; else echo "  $AVISO Sin internet: se puede jugar, pero sin preguntas de música"; fi
if lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "  $MAL El juego ya está abierto en otra ventana (puerto $PORT ocupado). Ciérrala y vuelve a abrir este archivo."
  FALLO=1
else
  echo "  $OK Puerto $PORT libre"
fi
echo ""

if [ "$FALLO" = 1 ]; then
  read -n 1 -s -r -p "  Pulsa una tecla para cerrar"
  exit 1
fi

echo "  Si macOS pregunta si 'node' puede aceptar conexiones entrantes, pulsa PERMITIR (así entran los móviles)."
echo "  No cierres esta ventana mientras jugáis."
echo ""
ABRIR=1 node server.js
