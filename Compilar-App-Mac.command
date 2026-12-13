#!/bin/bash
# PulseDeck Pro — Compila una App nativa .dmg / .app directamente en tu Mac
set -e
cd "$(dirname "$0")"

if ! command -v npm >/dev/null 2>&1; then
  echo "============================================================"
  echo "Necesitas instalar Node.js en tu Mac primero (gratis):"
  echo "https://nodejs.org/  (descarga la version LTS para macOS)"
  echo "============================================================"
  open "https://nodejs.org/"
  read -p "Presiona ENTER para salir..."
  exit 1
fi

echo "1/2 Instalando dependencias de Electron para macOS..."
npm install

echo "2/2 Compilando PulseDeck Pro.dmg para tu Mac..."
ARCH=$(uname -m)
if [ "$ARCH" = "arm64" ]; then
  npm run build:mac-arm64
else
  npm run build:mac-x64
fi

echo ""
echo "LISTO! Tu instalador .dmg esta en la carpeta release/"
open "release"
read -p "Presiona ENTER para cerrar..."
