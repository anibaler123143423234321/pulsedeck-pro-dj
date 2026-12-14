#!/bin/bash
# PulseDeck Pro — Lanzador automático para macOS (Intel y Apple Silicon M1/M2/M3/M4)
cd "$(dirname "$0")"

if [ -d "node_modules/electron" ]; then
  echo "Abriendo PulseDeck Pro (App nativa Electron para macOS)..."
  npm start
  exit 0
fi

if command -v node >/dev/null 2>&1; then
  echo "Iniciando servidor local PulseDeck Pro en http://127.0.0.1:48720 ..."
  node server.js &
  SERVER_PID=$!
  sleep 1

  if [ -d "/Applications/Google Chrome.app" ]; then
    open -a "Google Chrome" --args --app="http://127.0.0.1:48720" --window-size=1440,860
  elif [ -d "/Applications/Brave Browser.app" ]; then
    open -a "Brave Browser" --args --app="http://127.0.0.1:48720" --window-size=1440,860
  elif [ -d "/Applications/Microsoft Edge.app" ]; then
    open -a "Microsoft Edge" --args --app="http://127.0.0.1:48720" --window-size=1440,860
  else
    open "http://127.0.0.1:48720"
  fi

  echo "PulseDeck Pro abierto. Cierra esta ventana cuando termines tu sesión."
  wait $SERVER_PID
else
  echo "Node.js no detectado. Abriendo directamente en tu navegador..."
  open "src/index.html"
fi
