// PulseDeck Pro — Cross-Platform Web MIDI API Manager (macOS CoreMIDI & Windows WinMM)
// Full native support for Pioneer DJ DDJ-REV1 (14-bit CC, Performance Pads, FX Paddles, LEDs) + Universal MIDI Learn

class WebMidiManager {
  constructor(onMappedAction, onStatusChange, onDevicesChange, onConnectedInit) {
    this.onMappedAction = onMappedAction;
    this.onStatusChange = onStatusChange;
    this.onDevicesChange = onDevicesChange || (() => {});
    this.onConnectedInit = onConnectedInit || (() => {});
    this.access = null;
    this.sysexEnabled = false;
    this.devices = [];
    this.outputs = [];
    this.pendingLearnAction = null;

    // 14-bit CC MSB state cache & LED dedupe cache
    this.msbValues = new Map();
    this.lastCCMsbTime = 0;
    this.lastCCMsbKey = null;
    this.ledCache = new Map();

    // Known 14-bit CC LSB -> MSB pairs (DDJ-REV1 / Pioneer DJ high-resolution faders & knobs)
    this.lsbToMsb = {
      // Deck 1 (Ch 1: B0)
      'B0:32': 'B0:0',   // Tempo LSB -> MSB
      'B0:36': 'B0:4',   // Trim LSB -> MSB
      'B0:37': 'B0:5',   // Tempo + SHIFT LSB -> MSB
      'B0:39': 'B0:7',   // EQ High LSB -> MSB
      'B0:43': 'B0:11',  // EQ Mid LSB -> MSB
      'B0:47': 'B0:15',  // EQ Low LSB -> MSB
      'B0:51': 'B0:19',  // Ch Fader LSB -> MSB
      // Deck 2 (Ch 2: B1)
      'B1:32': 'B1:0',
      'B1:36': 'B1:4',
      'B1:37': 'B1:5',
      'B1:39': 'B1:7',
      'B1:43': 'B1:11',
      'B1:47': 'B1:15',
      'B1:51': 'B1:19',
      // FX1 Level/Depth (Ch 5: B4)
      'B4:34': 'B4:2',
      'B4:36': 'B4:4',
      'B4:38': 'B4:6',
      // FX2 Level/Depth (Ch 6: B5)
      'B5:34': 'B5:2',
      'B5:36': 'B5:4',
      'B5:38': 'B5:6',
      // Mixer / Global (Ch 7: B6)
      'B6:40': 'B6:8',   // Master Level LSB -> MSB
      'B6:45': 'B6:13',  // Headphones Level LSB -> MSB
      'B6:55': 'B6:23',  // Filter Deck 1 LSB -> MSB
      'B6:56': 'B6:24',  // Filter Deck 2 LSB -> MSB
      'B6:63': 'B6:31'   // Crossfader LSB -> MSB
    };

    const defaultMappings = this.buildDefaultMappings();

    try {
      const saved = localStorage.getItem('pulsedeck_midi_mappings_v2');
      this.mappings = saved ? { ...defaultMappings, ...JSON.parse(saved) } : defaultMappings;
    } catch {
      this.mappings = defaultMappings;
    }
  }

  buildDefaultMappings() {
    const m = {
      '90:84': 'cueHead1',       // Headphone CUE Deck 1 (M7-1: 0x54)
      '91:84': 'cueHead2',       // Headphone CUE Deck 2 (M7-2: 0x54)
      '96:99': 'cueHeadMaster',  // MASTER CUE (M8: 0x63)
      '96:98': 'cueHeadMaster',  // MASTER CUE + SHIFT (0x62)

      // ==================== MIXER & VOLUMES (DDJ-REV1 Official Spec) ====================
      'B6:8': 'masterVol',       // Master Level (M9)
      'B6:13': 'headphoneVol',   // Headphones / Sampler Level (M10)
      'B6:31': 'crossfader',     // Crossfader (M1)
      'B0:19': 'vol1',           // Channel 1 Fader (M2-1)
      'B1:19': 'vol2',           // Channel 2 Fader (M2-2)
      'B0:4': 'trim1',           // Trim / Gain Deck 1 (M3-1)
      'B1:4': 'trim2',           // Trim / Gain Deck 2 (M3-2)
      'B0:7': 'eqHigh1',         // EQ HI Deck 1 (M4-1)
      'B1:7': 'eqHigh2',         // EQ HI Deck 2 (M4-2)
      'B0:11': 'eqMid1',         // EQ MID Deck 1 (M5-1)
      'B1:11': 'eqMid2',         // EQ MID Deck 2 (M5-2)
      'B0:15': 'eqLow1',         // EQ LOW Deck 1 (M6-1)
      'B1:15': 'eqLow2',         // EQ LOW Deck 2 (M6-2)
      'B6:23': 'filter1',        // Filter Deck 1 (F1-1)
      'B6:24': 'filter2',        // Filter Deck 2 (F1-2)

      // ==================== BROWSER & LOADS (DDJ-REV1) ====================
      'B6:64': 'browseRotate',       // Rotary Selector (B1)
      'B6:100': 'browseShiftRotate', // Rotary Selector + SHIFT
      '96:65': 'browsePress',        // Rotary Selector Press
      '96:66': 'browseShiftPress',   // Rotary Selector Press + SHIFT
      '96:70': 'load1',              // LOAD Deck 1 (B2-L)
      '96:71': 'load2',              // LOAD Deck 2 (B2-R)

      // ==================== DECK 1 & 2 TRANSPORT, TEMPO (BPM), LOOPS, JOGS ====================
      '90:11': 'play1',          // Play/Pause Deck 1 (D1)
      '91:11': 'play2',          // Play/Pause Deck 2
      '90:71': 'brake1',         // SHIFT + Play -> Brake Stop Deck 1
      '91:71': 'brake2',         // SHIFT + Play -> Brake Stop Deck 2
      '90:12': 'cue1',           // Cue Deck 1 (D2)
      '91:12': 'cue2',           // Cue Deck 2
      '90:72': 'trackStart1',    // SHIFT + Cue -> Jump to Start Deck 1
      '91:72': 'trackStart2',    // SHIFT + Cue -> Jump to Start Deck 2
      '90:88': 'sync1',          // Beat Sync Deck 1 (D9)
      '91:88': 'sync2',          // Beat Sync Deck 2
      '90:92': 'syncOff1',       // SHIFT + Sync -> Sync Off Deck 1
      '91:92': 'syncOff2',       // SHIFT + Sync -> Sync Off Deck 2
      '90:104': 'tapBpm1',       // SHIFT + Channel Cue -> Tap BPM Deck 1
      '91:104': 'tapBpm2',       // SHIFT + Channel Cue -> Tap BPM Deck 2

      // Tempo / BPM Sliders (D4) & Range
      'B0:0': 'tempo1',          // Tempo Slider Deck 1
      'B1:0': 'tempo2',          // Tempo Slider Deck 2
      'B0:5': 'tempo1',          // Tempo Slider + SHIFT Deck 1
      'B1:5': 'tempo2',          // Tempo Slider + SHIFT Deck 2
      '90:96': 'tempoRange1',    // Deck Select Long Press -> Cycle Tempo Range Deck 1
      '91:96': 'tempoRange2',    // Deck Select Long Press -> Cycle Tempo Range Deck 2

      // Auto Loop & 1/2X / 2X buttons (D6, D7, D8)
      '90:20': 'autoLoop1',
      '91:20': 'autoLoop2',
      '90:80': 'exitLoop1',
      '91:80': 'exitLoop2',
      '90:18': 'loopHalf1',
      '91:18': 'loopHalf2',
      '90:19': 'loopDouble1',
      '91:19': 'loopDouble2',

      // Jog Wheels (D3)
      '90:54': 'jogTouch1',      // Platter Touch Deck 1
      '91:54': 'jogTouch2',      // Platter Touch Deck 2
      'B0:34': 'jogPlatter1',    // Platter Rotate (Vinyl On) Deck 1
      'B1:34': 'jogPlatter2',    // Platter Rotate (Vinyl On) Deck 2
      'B0:33': 'jogBend1',       // Wheel Side Rotate Deck 1
      'B1:33': 'jogBend2',       // Wheel Side Rotate Deck 2
      'B0:35': 'jogBend1',       // Platter Rotate (Vinyl Off) Deck 1
      'B1:35': 'jogBend2',       // Platter Rotate (Vinyl Off) Deck 2
      'B0:31': 'jogSearch1',     // SHIFT + Platter Fast Seek Deck 1
      'B1:31': 'jogSearch2',     // SHIFT + Platter Fast Seek Deck 2

      // ==================== FX UNITS 1 & 2 (PADDLES / LOCK ON / BEAT SELECT / DEPTH) ====================
      // FX 1 (Deck 1 - Ch 5: 94/B4)
      '94:112': 'fx1Slot1',      // FX1 Button 1 (F3-1)
      '94:113': 'fx1Slot2',      // FX1 Button 2 (F4-1)
      '94:114': 'fx1Slot3',      // FX1 Button 3 (F5-1)
      '94:80': 'fx1Lever',       // FX1 Paddle ON / LOCK ON / OFF (F2-1)
      '94:102': 'fx1Lever',      // FX1 Paddle + SHIFT (F2-1)
      '94:71': 'fx1LeverSlot1',  // FX1 Paddle with Slot 1 armed
      '94:72': 'fx1LeverSlot2',  // FX1 Paddle with Slot 2 armed
      '94:73': 'fx1LeverSlot3',  // FX1 Paddle with Slot 3 armed
      '94:99': 'fx1SelectNext',  // SHIFT + FX1 (SELECT)
      '94:6': 'fx1BeatDec',      // SHIFT + FX2 (◀ BEAT)
      '94:7': 'fx1BeatInc',      // SHIFT + FX3 (BEAT ▶)
      'B4:80': 'fx1BrowseSlot1', // Hold FX1 + Rotate Browse
      'B4:81': 'fx1BrowseSlot2', // Hold FX2 + Rotate Browse
      'B4:82': 'fx1BrowseSlot3', // Hold FX3 + Rotate Browse
      'B4:2': 'fx1Depth1',       // LEVEL/DEPTH (FX1 Slot 1)
      'B4:4': 'fx1Depth2',       // LEVEL/DEPTH (FX1 Slot 2)
      'B4:6': 'fx1Depth3',       // LEVEL/DEPTH (FX1 Slot 3)

      // FX 2 (Deck 2 - Ch 6: 95/B5)
      '95:112': 'fx2Slot1',      // FX2 Button 1 (F3-2)
      '95:113': 'fx2Slot2',      // FX2 Button 2 (F4-2)
      '95:114': 'fx2Slot3',      // FX2 Button 3 (F5-2)
      '95:80': 'fx2Lever',       // FX2 Paddle ON / LOCK ON / OFF (F2-2)
      '95:102': 'fx2Lever',      // FX2 Paddle + SHIFT (F2-2)
      '95:71': 'fx2LeverSlot1',  // FX2 Paddle with Slot 1 armed
      '95:72': 'fx2LeverSlot2',  // FX2 Paddle with Slot 2 armed
      '95:73': 'fx2LeverSlot3',  // FX2 Paddle with Slot 3 armed
      '95:99': 'fx2SelectNext',  // SHIFT + FX1 (SELECT)
      '95:6': 'fx2BeatDec',      // SHIFT + FX2 (◀ BEAT)
      '95:7': 'fx2BeatInc',      // SHIFT + FX3 (BEAT ▶)
      'B5:83': 'fx2BrowseSlot1', // Hold FX1 + Rotate Browse
      'B5:84': 'fx2BrowseSlot2', // Hold FX2 + Rotate Browse
      'B5:85': 'fx2BrowseSlot3', // Hold FX3 + Rotate Browse
      'B5:2': 'fx2Depth1',       // LEVEL/DEPTH (FX2 Slot 1)
      'B5:4': 'fx2Depth2',       // LEVEL/DEPTH (FX2 Slot 2)
      'B5:6': 'fx2Depth3',       // LEVEL/DEPTH (FX2 Slot 3)

      // ==================== PAD MODE SELECTOR BUTTONS (P9-P12) ====================
      '90:27': 'padModeCue1',
      '91:27': 'padModeCue2',
      '90:30': 'padModeLoop1',
      '91:30': 'padModeLoop2',
      '90:32': 'padModeTracking1',
      '91:32': 'padModeTracking2',
      '90:34': 'padModeSampler1',
      '91:34': 'padModeSampler2',
      '90:105': 'padModeBeatJump1',
      '91:105': 'padModeBeatJump2',
      '90:107': 'padModeRoll1',
      '91:107': 'padModeRoll2',
      '90:109': 'padModeTrans1',
      '91:109': 'padModeTrans2',
      '90:111': 'padModeScratchBank1',
      '91:111': 'padModeScratchBank2'
    };

    // ==================== ALL 8 PERFORMANCE PAD MODES x 8 PADS x 2 DECKS (+ SHIFT) ====================
    // Deck 1: Ch 8 (97), +SHIFT Ch 9 (98) | Deck 2: Ch 10 (99), +SHIFT Ch 11 (9A)
    for (let i = 0; i < 8; i++) {
      // HOT CUE (0x00..0x07 -> dec 0..7)
      m[`97:${i}`] = `hotcue1_${i}`;
      m[`98:${i}`] = `hotcueClear1_${i}`;
      m[`99:${i}`] = `hotcue2_${i}`;
      m[`9A:${i}`] = `hotcueClear2_${i}`;

      // AUTO LOOP (0x10..0x17 -> dec 16..23)
      m[`97:${16 + i}`] = `autoloopPad1_${i}`;
      m[`99:${16 + i}`] = `autoloopPad2_${i}`;

      // TRACKING SCRATCH (0x20..0x27 -> dec 32..39)
      m[`97:${32 + i}`] = `trackingPad1_${i}`;
      m[`99:${32 + i}`] = `trackingPad2_${i}`;

      // SAMPLER (0x30..0x37 -> dec 48..55)
      m[`97:${48 + i}`] = `samplerPad1_${i}`;
      m[`98:${48 + i}`] = `samplerStop1_${i}`;
      m[`99:${48 + i}`] = `samplerPad2_${i}`;
      m[`9A:${48 + i}`] = `samplerStop2_${i}`;

      // BEAT JUMP (0x40..0x47 -> dec 64..71)
      m[`97:${64 + i}`] = `beatjumpPad1_${i}`;
      m[`99:${64 + i}`] = `beatjumpPad2_${i}`;

      // ROLL (0x50..0x57 -> dec 80..87) — Hold = Slip Loop Roll, Release = Exit Roll
      m[`97:${80 + i}`] = `rollPad1_${i}`;
      m[`99:${80 + i}`] = `rollPad2_${i}`;

      // TRANS (0x60..0x67 -> dec 96..103) — Hold = Beat-Synced Gate, Release = Gate Off
      m[`97:${96 + i}`] = `transPad1_${i}`;
      m[`99:${96 + i}`] = `transPad2_${i}`;

      // SCRATCH BANK (0x70..0x77 -> dec 112..119) — Press = Load Scratch Bank, SHIFT+Press = Restore Previous Track
      m[`97:${112 + i}`] = `scratchBank1_${i}`;
      m[`98:${112 + i}`] = `scratchBankReturn1_${i}`;
      m[`99:${112 + i}`] = `scratchBank2_${i}`;
      m[`9A:${112 + i}`] = `scratchBankReturn2_${i}`;
    }

    return m;
  }

  async init() {
    if (!navigator.requestMIDIAccess) {
      this.onStatusChange('MIDI no disponible en este navegador (usa Google Chrome / Edge)');
      this.onDevicesChange([]);
      return [];
    }
    try {
      // Request SysEx first (needed for Pioneer DDJ-REV1 initial fader/knob position sync), fallback gracefully
      try {
        this.access = await navigator.requestMIDIAccess({ sysex: true });
        this.sysexEnabled = true;
      } catch {
        this.access = await navigator.requestMIDIAccess({ sysex: false });
        this.sysexEnabled = false;
      }
      this.access.onstatechange = () => this.bindInputs();
      return this.bindInputs();
    } catch (e) {
      this.onStatusChange('MIDI bloqueado o sin permisos en el navegador');
      this.onDevicesChange([]);
      return [];
    }
  }

  bindInputs() {
    const prevCount = this.devices.length;
    this.devices = [];
    this.outputs = [];
    if (!this.access) {
      this.onDevicesChange([]);
      return this.devices;
    }

    for (const input of this.access.inputs.values()) {
      if (input.state === 'disconnected') continue;
      this.devices.push(input.name || 'USB MIDI Controller');
      input.onmidimessage = (evt) => this.handleMessage(evt);
      if (typeof input.open === 'function' && input.connection !== 'open') {
        input.open().catch(() => {});
      }
    }

    for (const output of this.access.outputs.values()) {
      if (output.state === 'disconnected') continue;
      this.outputs.push(output);
      if (typeof output.open === 'function' && output.connection !== 'open') {
        output.open().catch(() => {});
      }
    }

    this.onDevicesChange(this.devices);

    if (this.devices.length > 0) {
      this.ledCache.clear();
      // Send Pioneer DDJ-REV1 init SysEx if supported (requests current knob/fader state dump)
      if (this.sysexEnabled && this.devices.some((n) => /DDJ|REV1|Pioneer/i.test(n))) {
        this.sendRaw([0xF0, 0x00, 0x40, 0x05, 0x00, 0x00, 0x02, 0x06, 0x00, 0x03, 0x01, 0xF7]);
      }
      if (prevCount === 0) {
        this.onStatusChange(`MIDI conectado: ${this.devices.join(', ')}`);
      }
      this.onConnectedInit(this.devices);
    }
    return this.devices;
  }

  sendRaw(bytes) {
    for (const out of this.outputs) {
      try {
        out.send(bytes);
      } catch {}
    }
  }

  sendLed(status, note, on) {
    const val = on ? 0x7F : 0x00;
    const cacheKey = (status << 8) | note;
    if (this.ledCache.get(cacheKey) === val) return;
    this.ledCache.set(cacheKey, val);
    this.sendRaw([status, note, val]);
  }

  sendShort(status, d1, d2) {
    const cacheKey = (status << 8) | d1;
    if (this.ledCache.get(cacheKey) === d2) return;
    this.ledCache.set(cacheKey, d2);
    this.sendRaw([status, d1, d2]);
  }

  startLearn(actionName) {
    this.pendingLearnAction = actionName;
    this.onStatusChange(`MIDI LEARN [${actionName}]: mueve un fader/knob o pulsa un botón en tu controlador...`);
  }

  handleMessage(evt) {
    if (!evt.data || evt.data.length < 2) return;
    const [status, d1, d2 = 0] = evt.data;
    const type = status & 0xF0;
    const channel = status & 0x0F;

    // Handle CC (0xB0), Note On (0x90), and Note Off (0x80)
    const isCC = type === 0xB0;
    const isNoteOnMsg = type === 0x90;
    const isNoteOffMsg = type === 0x80;
    if (!isCC && !isNoteOnMsg && !isNoteOffMsg) return;

    // Normalize 0x8n Note Off into 0x9n key with velocity 0 so press/release share the same action key
    const normalizedStatus = isNoteOffMsg ? (0x90 | channel) : status;
    const statusHex = normalizedStatus.toString(16).toUpperCase();
    const key = `${statusHex}:${d1}`;
    const velocity = isNoteOffMsg ? 0 : d2;

    if (this.pendingLearnAction) {
      if (!isCC && velocity === 0) return; // Ignore Note Off during Learn
      const now = performance.now();
      // Ignore 14-bit LSB CC during Learn so we always bind the clean MSB CC
      if (isCC && this.lsbToMsb[key]) return;
      if (isCC && d1 >= 32 && d1 <= 63 && this.lastCCMsbKey === `${statusHex}:${d1 - 32}` && now - this.lastCCMsbTime < 80) {
        return;
      }
      if (isCC && d1 < 32) {
        this.lastCCMsbKey = key;
        this.lastCCMsbTime = now;
      }

      const act = this.pendingLearnAction;
      this.pendingLearnAction = null;
      this.mappings[key] = act;
      try {
        localStorage.setItem('pulsedeck_midi_mappings_v2', JSON.stringify(this.mappings));
      } catch {}
      this.onStatusChange(`MIDI asignado: ${act} ← ${key} (ch ${channel + 1})`);
      return;
    }

    // 14-bit CC pair resolution (MSB + LSB)
    if (isCC) {
      const msbKey = this.lsbToMsb[key];
      if (msbKey) {
        const action = this.mappings[msbKey];
        if (!action) return;
        const msb = this.msbValues.has(msbKey) ? this.msbValues.get(msbKey) : 0;
        const norm14 = ((msb << 7) | velocity) / 16383;
        this.onMappedAction(action, norm14, {
          isCC: true, isNote: false, isPressed: false, isRelease: false,
          raw: velocity, msb, lsb: velocity, status: normalizedStatus, d1, channel
        });
        return;
      }

      // Store MSB in case a paired LSB follows immediately
      if (d1 < 32) {
        this.msbValues.set(key, velocity);
      }
    }

    const action = this.mappings[key];
    if (!action) return;

    const isNote = isNoteOnMsg || isNoteOffMsg;
    const isPressed = isNote && velocity > 0;
    const isRelease = isNote && velocity === 0;

    this.onMappedAction(action, velocity / 127, {
      isCC,
      isNote,
      isPressed,
      isRelease,
      raw: velocity,
      status: normalizedStatus,
      d1,
      channel
    });
  }
}

window.WebMidiManager = WebMidiManager;
