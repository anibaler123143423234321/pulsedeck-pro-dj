# PulseDeck Pro — Cabina DJ Multiplataforma (macOS & Windows)

Cabina DJ profesional de escritorio (100% propia, gratuita y sin licencias) construida con **Electron + Web Audio API + Web MIDI API + Canvas 60 FPS**. Funciona nativamente en **macOS (Apple Silicon M1/M2/M3/M4 e Intel)** y en **Windows**.

## Características y Expansiones Incluidas (Todas Activas)

- **Interfaz Clásica Vertical / Horizontal**:
  - **Formas de onda RGB verticales al centro** (4 carriles con grilla de beats, loops y hot cues) + cambio instantáneo a modo **Horizontal**.
  - **Platos virtuales blancos con aguja negra giratoria**, **BPM en vivo**, pitch (`±8`/`±16`/`±50`), tiempos transcurrido/restante y *scratch* interactivo con mouse/trackpad.
  - **8 Pads `4×2` por deck** (Hot Cues, Auto-Loops, Sampler), tira overview RGB, barra de loops (`1/2`–`16`), `SYNC`, `TAP BPM`, freno de vinilo (`⏹`) y detección automática de **BPM y tonalidad Camelot** (`9A`, `4A`, etc.).
  - **Biblioteca con Crates naranja**: importa archivos `.mp3`, `.wav`, `.aif`, `.aiff`, `.m4a`, `.flac`, `.ogg` o carpetas completas como Crates, búsqueda rápida, `Prepare` y `History`.
- **★ Reverb Pro & 27 Efectos DJ en 3 Slots Encadenados por Deck (`FX PRO`)**:
  - **Reverb Pro Suite**: `★ Reverb Pro (Hall Studio con HPF 185Hz y control TONE)`, `★ Epic Reverb (Arena 5.4s)`, `★ Space Verb (6.8s)`, `★ Plate Reverb (Vocal)`, `★ Echo Out (Echo + Epic Reverb)`.
  - **Core Pro**: `Echo (BPM Sync)`, `HPF Dub Echo`, `LPF Warm Echo`, `Flanger`, `Phaser Swirl`, `HPF/LPF Sweep`.
  - **Wolf Suite**: `Tremolo (BPM)`, `Transform (Gate)`, `Bit Crush`, `Club Overdrive`, `Shredder Chop`.
  - **Back Suite (Analógico)**: `Tape Echo (wow/flutter)`, `Auto Filter (LFO)`, `Vinyl Dub Delay`.
  - **Jet Suite (Rave)**: `Jet Flanger`, `Shepard Riser`, `Noise Sweep`, `Noise Pulse`.
  - **Chip Suite (8-Bit)**: `Crush Echo`, `Side Ping Delay`, `Lo-Fi Radio Band`.
- **Live STEMS**: aislamiento en vivo de `VOCALS`, `MELODY / HI` y `BASS / DRUMS` + presets `Solo Vocal` e `Instrumental`.
- **MIXER PRO**: EQ 3 bandas con Kill (`K`), filtro resonante bipolar (`LPF/HPF`), Crossfader con 3 curvas (*Mezcla Suave*, *Lineal*, *Scratch Cut*) y **Auto-Mix 6s**.
- **Sampler SP-6**: 6 pads integrados (*Airhorn*, *Kick 808*, *Clap Club*, *Riser Up*, *Laser Zap*, *Sub Drop*).
- **Grabación WAV 44.1 kHz (`REC`)**: guarda tus sets y los agrega automáticamente al Crate `Recorded`.
- **Controladores USB MIDI (`MIDI`)**: compatible con Pioneer DDJ, Numark, Hercules, Roland vía CoreMIDI (Mac) y WinMM (Windows) con *MIDI Learn*.

---

## Instalación y Descarga en Mac (Apple Silicon M1–M4 e Intel)

Abre **Terminal** en tu Mac y ejecuta:

```bash
git clone https://github.com/anibaler123143423234321/pulsedeck-pro-dj.git
cd pulsedeck-pro-dj
chmod +x Abrir-en-Mac.command Compilar-App-Mac.command
```

### Opción 1: Abrir al instante (sin compilar)
```bash
./Abrir-en-Mac.command
```
*(O haz doble clic en `Abrir-en-Mac.command` desde Finder).*

### Opción 2: Crear la App nativa `PulseDeck Pro.dmg` para tu Dock
1. Instala **Node.js LTS** para macOS desde `https://nodejs.org/` (o `brew install node`).
2. Ejecuta:
   ```bash
   ./Compilar-App-Mac.command
   ```
3. Se creará `release/PulseDeck Pro.dmg`. Ábrelo y arrastra **PulseDeck Pro** a **Aplicaciones**.

---

## Uso en Windows
- Doble clic en `Abrir-en-Windows.bat` (sin instalar nada), o con Electron:
  ```powershell
  npm install
  npm start
  ```

## Atajos de Teclado
- **Deck 1**: `Q` Play/Pause • `W` Cue • `S` Sync • `1`–`4` Hot Cues
- **Deck 2**: `P` Play/Pause • `O` Cue • `L` Sync • `7`–`0` Hot Cues
- **Mixer**: `←` / `→` Crossfader • `Espacio` Auto-Mix 6s
