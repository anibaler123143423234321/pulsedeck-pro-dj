// PulseDeck Pro — Cross-Platform Web MIDI API Manager (macOS CoreMIDI & Windows WinMM)

class WebMidiManager {
  constructor(onMappedAction, onStatusChange) {
    this.onMappedAction = onMappedAction;
    this.onStatusChange = onStatusChange;
    this.access = null;
    this.devices = [];
    this.pendingLearnAction = null;
    this.mappings = {
      'B0:8': 'crossfader',
      'B0:7': 'vol1',
      'B1:7': 'vol2',
      '90:11': 'play1',
      '91:11': 'play2'
    };
  }

  async init() {
    if (!navigator.requestMIDIAccess) {
      this.onStatusChange('MIDI no disponible en este entorno');
      return [];
    }
    try {
      this.access = await navigator.requestMIDIAccess({ sysex: false });
      this.access.onstatechange = () => this.bindInputs();
      return this.bindInputs();
    } catch (e) {
      this.onStatusChange('MIDI bloqueado o sin permisos');
      return [];
    }
  }

  bindInputs() {
    this.devices = [];
    if (!this.access) return this.devices;
    for (const input of this.access.inputs.values()) {
      this.devices.push(input.name || 'USB MIDI Controller');
      input.onmidimessage = (evt) => this.handleMessage(evt);
    }
    if (this.devices.length > 0) {
      this.onStatusChange(`MIDI conectado: ${this.devices[0]}`);
    }
    return this.devices;
  }

  startLearn(actionName) {
    this.pendingLearnAction = actionName;
    this.onStatusChange(`MIDI LEARN [${actionName}]: mueve un fader/knob o pulsa un botón en tu controlador...`);
  }

  handleMessage(evt) {
    const [status, d1, d2 = 0] = evt.data;
    const type = status & 0xF0;
    const isCC = type === 0xB0;
    const isNoteOn = type === 0x90 && d2 > 0;
    if (!isCC && !isNoteOn) return;

    const key = `${type.toString(16).toUpperCase()}:${d1}`;
    if (this.pendingLearnAction) {
      const act = this.pendingLearnAction;
      this.pendingLearnAction = null;
      this.mappings[key] = act;
      this.onStatusChange(`MIDI asignado: ${act} ← ${key}`);
      return;
    }

    const action = this.mappings[key];
    if (action) {
      this.onMappedAction(action, d2 / 127);
    }
  }
}

window.WebMidiManager = WebMidiManager;
