---
name: pulsedeck-pro-mac
description: >-
  Guía oficial paso a paso para descargar desde GitHub, instalar, compilar (.dmg/.app)
  y actualizar la aplicación de escritorio DJ PulseDeck Pro (con Reverb Pro, 27 FX,
  Stems, Crates, platos blancos con BPM y soporte USB MIDI) en macOS (Apple Silicon M1-M4 e Intel)
  y Windows. Úsala siempre que el usuario pregunte cómo descargar, instalar, abrir, compilar
  o actualizar su programa DJ / PulseDeck Pro en su Mac.
---

# PulseDeck Pro — Descarga e Instalación en Mac (macOS)

Usa esta guía cuando el usuario entre desde su Mac y pida los pasos para descargar, instalar, compilar o ejecutar **PulseDeck Pro**.

## Repositorio Oficial en GitHub

- **URL HTTPS:** `https://github.com/anibaler123143423234321/pulsedeck-pro-dj`
- **Comando de clonado:** `git clone https://github.com/anibaler123143423234321/pulsedeck-pro-dj.git`
- **Descarga directa ZIP (sin Git):** `https://github.com/anibaler123143423234321/pulsedeck-pro-dj/archive/refs/heads/main.zip`

## Paso 1: Descargar en macOS

### Con Terminal (Recomendado — 10 segundos)
```bash
cd ~/Desktop
git clone https://github.com/anibaler123143423234321/pulsedeck-pro-dj.git
cd pulsedeck-pro-dj
chmod +x Abrir-en-Mac.command Compilar-App-Mac.command
```

> Si macOS pregunta por las *Command Line Developer Tools* al ejecutar `git`, aceptar la instalación o usar la descarga ZIP desde el navegador.

## Paso 2: Elegir Modo de Ejecución en Mac

### Opción A — Abrir al instante (sin esperar compilación)
```bash
./Abrir-en-Mac.command
```
- Si `node` está instalado, levanta el servidor local y abre **PulseDeck Pro** en modo ventana de escritorio.
- Si no tiene `node`, abre `src/index.html` directamente en Safari/Chrome con audio completo.

### Opción B — Instalar como App Nativa en `/Applications` (`PulseDeck Pro.dmg`)
1. Verificar si Node.js está instalado:
   ```bash
   node -v
   ```
   Si no existe, instalar **Node.js LTS** desde `https://nodejs.org/` o con Homebrew (`brew install node`).
2. Ejecutar el compilador automático (detecta automáticamente Apple Silicon `arm64` M1/M2/M3/M4 o Intel `x64`):
   ```bash
   ./Compilar-App-Mac.command
   ```
   *(Equivalente manual: `npm install && npm run build:mac`)*
3. Abrir el archivo generado en `release/PulseDeck Pro-*.dmg` y arrastrar **PulseDeck Pro.app** a la carpeta **Aplicaciones**.

### Si macOS bloquea la app por Gatekeeper ("desarrollador no identificado")
Ejecutar una sola vez en Terminal:
```bash
xattr -cr "/Applications/PulseDeck Pro.app"
```
O abrir **Ajustes del Sistema → Privacidad y seguridad → Abrir de todas formas**.

## Paso 3: Actualizar a Futuras Versiones en Mac

```bash
cd ~/Desktop/pulsedeck-pro-dj
git pull origin main
```
Si usa la app compilada `.app`, volver a ejecutar `./Compilar-App-Mac.command`.

## Verificación Rápida Tras Abrir en Mac

1. Confirmar que ambos **platos blancos** muestran el **BPM en vivo** (`124.0` y `128.0`) y las **ondas RGB verticales** al centro.
2. Presionar **▶** en Deck 1 y **SYNC + ▶** en Deck 2 para verificar salida de audio en macOS CoreAudio.
3. En la barra superior activar **FX PRO** → probar botón **`★ REVERB PRO`** y **`ECHO OUT`** (y los 27 efectos en FX1/FX2/FX3).
4. En **Expansions** confirmar las 6 expansiones activas (Reverb Pro, Wolf, Back, Jet, Chip, Stems/MIDI/Rec).
5. Para conectar una controladora USB DJ (Pioneer DDJ, Numark, Hercules): conectarla al Mac, pulsar **`MIDI`** en la barra superior y mover el fader/botón para mapear con *MIDI Learn*.
