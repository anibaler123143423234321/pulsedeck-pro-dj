# PulseDeck Pro — Cabina DJ Multiplataforma (macOS & Windows)

Aplicación de escritorio DJ inspirada en la interfaz clásica de cabinas profesionales con **formas de onda RGB verticales al centro**, **platos virtuales blancos**, **pads 4×2**, **auto-loops**, **Crates**, **Mixer EQ/Filter**, **FX**, **Sampler SP-6**, **Grabación WAV** y **soporte USB MIDI** (Pioneer DDJ, Numark, Hercules, Roland, etc.).

Funciona de forma **nativa en macOS (Intel y Apple Silicon M1/M2/M3/M4)** y en **Windows**.

---

## Cómo usarla en tu Mac

Copia la carpeta `PulseDeckStudio` a tu Mac (por USB, Google Drive, iCloud o AirDrop) y elige cualquiera de estas 2 formas:

### Opción A — Abrir al instante (sin compilar)
1. En tu Mac, abre la Terminal en la carpeta `PulseDeckStudio` y ejecuta una sola vez:
   ```bash
   chmod +x Abrir-en-Mac.command Compilar-App-Mac.command
   ```
2. Haz doble clic en **`Abrir-en-Mac.command`** (o abre `src/index.html` directamente en Chrome/Safari).

### Opción B — Crear tu App nativa `PulseDeck Pro.app` / `.dmg` en tu Mac
1. Instala **Node.js LTS** para macOS desde `https://nodejs.org/` (si aún no lo tienes).
2. Haz doble clic en **`Compilar-App-Mac.command`** (o ejecuta en Terminal):
   ```bash
   npm install
   npm run build:mac
   ```
3. Se generará `release/PulseDeck Pro.dmg`. Ábrelo y arrastra **PulseDeck Pro** a tu carpeta **Aplicaciones** — ¡listo para usar desde el Dock igual que cualquier app nativa de Mac!

---

## Cómo usarla en Windows

- **Instantáneo (sin instalar nada extra)**: doble clic en **`Abrir-en-Windows.bat`**.
- **Modo Electron nativo / compilar `.exe`**:
  ```powershell
  npm install
  npm start
  # Para generar instalador .exe:
  npm run build:win
  ```

---

## Controles y Atajos de Teclado
- **Deck 1**: `Q` Play/Pause • `W` Cue • `S` Sync • `1`–`4` Hot Cues
- **Deck 2**: `P` Play/Pause • `O` Cue • `L` Sync • `7`–`0` Hot Cues
- **Mixer**: `←` / `→` Crossfader • `Espacio` Auto-Mix (6 segundos)
- **Mouse**:
  - Arrastra los **platos blancos** o las **ondas verticales** para hacer *scratch* / mover la pista.
  - Arrastra archivos `.mp3`, `.wav`, `.aif`, `.m4a`, `.flac` directamente desde **Finder (Mac)** o **Explorador (Windows)** sobre Deck 1 o Deck 2.
  - Usa los botones superiores **MIXER**, **FX**, **SP-6**, **REC** y **MIDI** para desplegar los módulos avanzados.
