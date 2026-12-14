// PulseDeck Pro — 26-Effect Pro DJ FX Suite & Reverb Pro Studio Engine
// 100% original real-time Web Audio DSP (macOS CoreAudio & Windows WASAPI compatible)

const FX_CATALOG = [
  // Core Pro + Reverb Pro Suite
  { id: 'off',          name: 'OFF',                  pack: 'Core Pro' },
  { id: 'reverb_pro',   name: '★ Reverb Pro (Hall)',  pack: 'Reverb Pro' },
  { id: 'epic_reverb',  name: '★ Epic Reverb (Arena)',pack: 'Reverb Pro' },
  { id: 'space_verb',   name: '★ Space Verb (Wash)',  pack: 'Reverb Pro' },
  { id: 'plate_reverb', name: '★ Plate Reverb (Voc)', pack: 'Reverb Pro' },
  { id: 'echo_out',     name: '★ Echo Out (Reverb)',  pack: 'Core Pro' },
  { id: 'echo',         name: 'Echo (BPM Sync)',      pack: 'Core Pro' },
  { id: 'hpf_echo',     name: 'HPF Dub Echo',         pack: 'Core Pro' },
  { id: 'lpf_echo',     name: 'LPF Warm Echo',        pack: 'Core Pro' },
  { id: 'flanger',      name: 'Flanger',              pack: 'Core Pro' },
  { id: 'phaser',       name: 'Phaser Swirl',         pack: 'Core Pro' },
  { id: 'hpf_fx',       name: 'HPF Filter Sweep',     pack: 'Core Pro' },
  { id: 'lpf_fx',       name: 'LPF Filter Sweep',     pack: 'Core Pro' },
  // Wolf Suite
  { id: 'tremolo',      name: 'Tremolo (BPM)',        pack: 'Wolf Suite' },
  { id: 'transform',    name: 'Transform (Gate)',     pack: 'Wolf Suite' },
  { id: 'bit_crush',    name: 'Bit Crush',            pack: 'Wolf Suite' },
  { id: 'distortion',   name: 'Club Overdrive',       pack: 'Wolf Suite' },
  { id: 'shredder',     name: 'Shredder Chop',        pack: 'Wolf Suite' },
  // Analog Back Suite
  { id: 'tape_echo',    name: 'Tape Echo (Analog)',   pack: 'Back Suite' },
  { id: 'auto_filter',  name: 'Auto Filter (LFO)',    pack: 'Back Suite' },
  { id: 'vinyl_echo',   name: 'Vinyl Dub Delay',      pack: 'Back Suite' },
  // Jet Rave Suite
  { id: 'jet_flanger',  name: 'Jet Flanger (Rave)',   pack: 'Jet Suite' },
  { id: 'shepard',      name: 'Shepard Riser',        pack: 'Jet Suite' },
  { id: 'noise_sweep',  name: 'Noise Sweep (Whoosh)', pack: 'Jet Suite' },
  { id: 'noise_pulse',  name: 'Noise Pulse (BPM)',    pack: 'Jet Suite' },
  // Chip 8-Bit Suite
  { id: 'crush_echo',   name: 'Crush Echo (8-Bit)',   pack: 'Chip Suite' },
  { id: 'side_delay',   name: 'Side Ping Delay',      pack: 'Chip Suite' },
  { id: 'lofi_radio',   name: 'Lo-Fi Radio Band',     pack: 'Chip Suite' }
];

// Shared cached stereo studio impulse responses (computed once per AudioContext)
const IMPULSE_CACHE = new WeakMap();

function getStudioImpulses(ctx) {
  if (IMPULSE_CACHE.has(ctx)) return IMPULSE_CACHE.get(ctx);

  const buildVerb = (durationSec, decayPow, preDelaySec, brightMod, shimmer) => {
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * durationSec);
    const preFrames = Math.floor(sr * preDelaySec);
    const buf = ctx.createBuffer(2, len, sr);
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);

    // Velvet-noise early reflections + lush stereo decorrelated tail
    let lpL = 0, lpR = 0;
    for (let i = preFrames; i < len; i++) {
      const p = (i - preFrames) / Math.max(1, len - preFrames);
      const env = Math.pow(1 - p, decayPow);
      const nL = (Math.random() * 2 - 1);
      const nR = (Math.random() * 2 - 1);

      // Progressive air absorption damping over time
      const damp = Math.max(0.08, brightMod * (1 - p * 0.72));
      lpL += damp * (nL - lpL);
      lpR += damp * (nR - lpR);

      let sL = lpL * env * 0.72;
      let sR = lpR * env * 0.72;

      if (shimmer > 0) {
        const t = i / sr;
        const mod = 1 + shimmer * Math.sin(2 * Math.PI * 3.2 * t);
        sL *= mod;
        sR *= (2 - mod);
      }

      // Early reflections boost in first 45ms for realistic club hall width
      if (i - preFrames < sr * 0.045 && (i % 193 === 0 || i % 317 === 0)) {
        sL += nL * 0.45 * env;
        sR += nR * 0.45 * env;
      }

      L[i] = sL;
      R[i] = sR;
    }
    return buf;
  };

  // Pre-build 2s stereo white noise loop buffer for Noise Sweep & Noise Pulse FX
  const noiseBuf = ctx.createBuffer(2, ctx.sampleRate * 2, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = noiseBuf.getChannelData(ch);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  const bundle = {
    reverb_pro: buildVerb(3.6, 2.5, 0.018, 0.52, 0.08),
    epic_reverb: buildVerb(5.4, 2.1, 0.028, 0.68, 0.16),
    space_verb: buildVerb(6.8, 1.75, 0.042, 0.44, 0.24),
    plate_reverb: buildVerb(2.1, 2.8, 0.006, 0.82, 0.04),
    noiseBuf
  };
  IMPULSE_CACHE.set(ctx, bundle);
  return bundle;
}

function makeBitCrushCurve(bits) {
  const n = 2048;
  const curve = new Float32Array(n);
  const steps = Math.pow(2, Math.max(2, bits));
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.round(x * steps) / steps;
  }
  return curve;
}

function makeDriveCurve(amount) {
  const n = 1024;
  const curve = new Float32Array(n);
  const k = 1 + amount * 28;
  for (let i = 0; i < n; i++) {
    const x = (i * 2) / n - 1;
    curve[i] = Math.tanh(x * k) / Math.tanh(k);
  }
  return curve;
}

/**
 * Single configurable real-time FX Slot supporting all 26 Pro DJ effects.
 * 3 slots are chained in series per Deck (just like a 3-slot DJ Multi-FX rack).
 */
class DjFxSlot {
  constructor(ctx) {
    this.ctx = ctx;
    this.input = ctx.createGain();
    this.output = ctx.createGain();

    this.dryGain = ctx.createGain();
    this.wetGain = ctx.createGain();
    this.sendGain = ctx.createGain();
    this.dryGain.gain.value = 1;
    this.wetGain.gain.value = 0;
    this.sendGain.gain.value = 1;

    this.input.connect(this.dryGain);
    this.input.connect(this.sendGain);
    this.dryGain.connect(this.output);
    this.wetGain.connect(this.output);

    this.type = 'off';
    this.enabled = false;
    this.depth = 0.45;
    this.beatDiv = 0.5;
    this.reverbDecayTone = 0.65; // Used by Reverb Pro studio tone control

    this.activeNodes = [];
    this.activeOscs = [];
    this.tailCleanupTimer = null;
    this.delayRef = null;
    this.lfoRef = null;
    this.filterRef = null;
    this.verbToneRef = null;
    this.feedbackRef = null;
  }

  hasNaturalTail(tp) {
    return (
      tp === 'reverb_pro' || tp === 'epic_reverb' || tp === 'space_verb' ||
      tp === 'plate_reverb' || tp === 'echo_out' || tp === 'echo' ||
      tp === 'hpf_echo' || tp === 'lpf_echo' || tp === 'tape_echo' ||
      tp === 'vinyl_echo' || tp === 'crush_echo' || tp === 'side_delay'
    );
  }

  getTailDecayMs(tp) {
    if (tp === 'space_verb') return 7200;
    if (tp === 'epic_reverb' || tp === 'echo_out') return 6000;
    if (tp === 'reverb_pro') return 4200;
    if (tp === 'plate_reverb') return 2600;
    return 3500;
  }

  teardownGraph() {
    if (this.tailCleanupTimer) {
      clearTimeout(this.tailCleanupTimer);
      this.tailCleanupTimer = null;
    }
    for (const o of this.activeOscs) {
      try { o.stop(); o.disconnect(); } catch {}
    }
    this.activeOscs = [];

    for (const n of this.activeNodes) {
      try { n.disconnect(); } catch {}
    }
    this.activeNodes = [];

    try { this.sendGain.disconnect(); } catch {}

    this.delayRef = null;
    this.lfoRef = null;
    this.filterRef = null;
    this.verbToneRef = null;
    this.feedbackRef = null;
  }

  configure({ type, enabled, depth, beatDiv, bpm, tone }) {
    const prevType = this.type;
    const typeChanged = type !== undefined && type !== this.type;
    const enableChanged = enabled !== undefined && enabled !== this.enabled;

    if (type !== undefined) this.type = type;
    if (enabled !== undefined) this.enabled = enabled;
    if (depth !== undefined) this.depth = Math.max(0, Math.min(1, depth));
    if (beatDiv !== undefined) this.beatDiv = beatDiv;
    if (tone !== undefined) this.reverbDecayTone = Math.max(0.1, Math.min(1, tone));

    const safeBpm = Math.max(60, Math.min(200, bpm || 124));
    const t = this.ctx.currentTime;

    if (!this.enabled || this.type === 'off' || this.depth <= 0.005) {
      // For Reverb Pro / Echo tails: close sendGain cleanly and let existing tail ring out naturally!
      if (!typeChanged && this.activeNodes.length > 0 && this.hasNaturalTail(prevType)) {
        this.sendGain.gain.setTargetAtTime(0, t, 0.015);
        this.dryGain.gain.setTargetAtTime(1, t, 0.025);
        if (this.tailCleanupTimer) clearTimeout(this.tailCleanupTimer);
        this.tailCleanupTimer = setTimeout(() => {
          this.tailCleanupTimer = null;
          if (!this.enabled || this.type === 'off' || this.depth <= 0.005) {
            this.wetGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
            this.teardownGraph();
          }
        }, this.getTailDecayMs(prevType));
        return;
      }

      if (typeChanged || enableChanged) this.teardownGraph();
      this.sendGain.gain.setTargetAtTime(0, t, 0.015);
      this.dryGain.gain.setTargetAtTime(1, t, 0.02);
      this.wetGain.gain.setTargetAtTime(0, t, 0.02);
      return;
    }

    if (this.tailCleanupTimer) {
      clearTimeout(this.tailCleanupTimer);
      this.tailCleanupTimer = null;
    }

    this.sendGain.gain.setTargetAtTime(1, t, 0.015);

    if (typeChanged || this.activeNodes.length === 0) {
      this.buildGraph(safeBpm);
    }
    this.updateLiveParameters(safeBpm);
  }

  buildGraph(bpm) {
    this.teardownGraph();
    const ctx = this.ctx;
    const imp = getStudioImpulses(ctx);
    const add = (n) => { this.activeNodes.push(n); return n; };
    const addOsc = (o) => { this.activeOscs.push(o); return o; };

    const tp = this.type;

    // 1. REVERB PRO / EPIC / SPACE / PLATE
    if (tp === 'reverb_pro' || tp === 'epic_reverb' || tp === 'space_verb' || tp === 'plate_reverb') {
      // Studio trick: 190Hz HPF before reverb prevents muddy kick-drum rumble in club PA!
      const preHpf = add(ctx.createBiquadFilter());
      preHpf.type = 'highpass';
      preHpf.frequency.value = tp === 'plate_reverb' ? 280 : 185;

      const conv = add(ctx.createConvolver());
      conv.buffer = imp[tp];

      const postTone = add(ctx.createBiquadFilter());
      postTone.type = 'lowpass';
      postTone.frequency.value = 1800 + this.reverbDecayTone * 11000;
      this.verbToneRef = postTone;

      const wetBoost = add(ctx.createGain());
      wetBoost.gain.value = tp === 'space_verb' ? 1.45 : (tp === 'epic_reverb' ? 1.35 : 1.25);

      this.sendGain.connect(preHpf);
      preHpf.connect(conv);
      conv.connect(postTone);
      postTone.connect(wetBoost);
      wetBoost.connect(this.wetGain);
      return;
    }

    // 2. ECHO OUT (Echo + Reverb Pro lush washout!)
    if (tp === 'echo_out') {
      const hpf = add(ctx.createBiquadFilter());
      hpf.type = 'highpass';
      hpf.frequency.value = 240;

      const delay = add(ctx.createDelay(2.5));
      this.delayRef = delay;
      const fb = add(ctx.createGain());
      this.feedbackRef = fb;

      const conv = add(ctx.createConvolver());
      conv.buffer = imp.epic_reverb;

      const verbMix = add(ctx.createGain());
      verbMix.gain.value = 0.65;

      this.sendGain.connect(hpf);
      hpf.connect(delay);
      delay.connect(this.wetGain);
      delay.connect(conv);
      conv.connect(verbMix);
      verbMix.connect(this.wetGain);
      delay.connect(fb);
      fb.connect(delay);
      return;
    }

    // 3. ECHO / HPF ECHO / LPF ECHO / TAPE ECHO / VINYL ECHO / CRUSH ECHO / SIDE DELAY
    if (tp === 'echo' || tp === 'hpf_echo' || tp === 'lpf_echo' || tp === 'tape_echo' ||
        tp === 'vinyl_echo' || tp === 'crush_echo' || tp === 'side_delay') {
      const delay = add(ctx.createDelay(2.5));
      this.delayRef = delay;
      const fb = add(ctx.createGain());
      this.feedbackRef = fb;

      const filter = add(ctx.createBiquadFilter());
      if (tp === 'hpf_echo') { filter.type = 'highpass'; filter.frequency.value = 650; }
      else if (tp === 'lpf_echo') { filter.type = 'lowpass'; filter.frequency.value = 1400; }
      else if (tp === 'vinyl_echo') { filter.type = 'bandpass'; filter.frequency.value = 1350; filter.Q.value = 0.85; }
      else { filter.type = 'lowpass'; filter.frequency.value = tp === 'tape_echo' ? 2400 : 4800; }

      this.sendGain.connect(delay);
      let node = delay;

      if (tp === 'tape_echo') {
        // Subtle analog wow/flutter LFO on delay time
        const lfo = addOsc(ctx.createOscillator());
        lfo.frequency.value = 1.6;
        const lfoGain = add(ctx.createGain());
        lfoGain.gain.value = 0.0025;
        lfo.connect(lfoGain);
        lfoGain.connect(delay.delayTime);
        lfo.start();
        const sat = add(ctx.createWaveShaper());
        sat.curve = makeDriveCurve(0.28);
        node.connect(sat);
        node = sat;
      } else if (tp === 'crush_echo') {
        const crush = add(ctx.createWaveShaper());
        crush.curve = makeBitCrushCurve(4.5);
        node.connect(crush);
        node = crush;
      } else if (tp === 'side_delay') {
        const pan = add(ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain());
        if (pan.pan) {
          const lfo = addOsc(ctx.createOscillator());
          lfo.frequency.value = (bpm / 60) * 0.5;
          lfo.connect(pan.pan);
          lfo.start();
        }
        node.connect(pan);
        node = pan;
      }

      node.connect(filter);
      filter.connect(this.wetGain);
      filter.connect(fb);
      fb.connect(delay);
      return;
    }

    // 4. FLANGER / JET FLANGER
    if (tp === 'flanger' || tp === 'jet_flanger') {
      const delay = add(ctx.createDelay(0.05));
      delay.delayTime.value = tp === 'jet_flanger' ? 0.003 : 0.005;

      const lfo = addOsc(ctx.createOscillator());
      lfo.type = 'sine';
      this.lfoRef = lfo;
      const lfoDepth = add(ctx.createGain());
      lfoDepth.gain.value = tp === 'jet_flanger' ? 0.0028 : 0.0035;
      lfo.connect(lfoDepth);
      lfoDepth.connect(delay.delayTime);
      lfo.start();

      const fb = add(ctx.createGain());
      this.feedbackRef = fb;
      fb.gain.value = tp === 'jet_flanger' ? 0.78 : 0.54;

      this.sendGain.connect(delay);
      delay.connect(this.wetGain);
      delay.connect(fb);
      fb.connect(delay);
      return;
    }

    // 5. PHASER
    if (tp === 'phaser') {
      const stages = [];
      let prev = this.sendGain;
      for (let i = 0; i < 4; i++) {
        const ap = add(ctx.createBiquadFilter());
        ap.type = 'allpass';
        ap.frequency.value = 600 + i * 500;
        prev.connect(ap);
        prev = ap;
        stages.push(ap);
      }
      const lfo = addOsc(ctx.createOscillator());
      this.lfoRef = lfo;
      const lfoGain = add(ctx.createGain());
      lfoGain.gain.value = 950;
      lfo.connect(lfoGain);
      stages.forEach((st) => lfoGain.connect(st.frequency));
      lfo.start();

      prev.connect(this.wetGain);
      return;
    }

    // 6. HPF / LPF / AUTO FILTER / SHEPARD RISER / LO-FI RADIO
    if (tp === 'hpf_fx' || tp === 'lpf_fx' || tp === 'auto_filter' || tp === 'shepard' || tp === 'lofi_radio') {
      const flt = add(ctx.createBiquadFilter());
      this.filterRef = flt;
      if (tp === 'hpf_fx') { flt.type = 'highpass'; flt.Q.value = 2.6; }
      else if (tp === 'lpf_fx') { flt.type = 'lowpass'; flt.Q.value = 2.6; }
      else if (tp === 'lofi_radio') { flt.type = 'bandpass'; flt.frequency.value = 1450; flt.Q.value = 2.4; }
      else {
        flt.type = tp === 'shepard' ? 'bandpass' : 'lowpass';
        flt.frequency.value = tp === 'shepard' ? 1400 : 1200;
        flt.Q.value = tp === 'shepard' ? 4.5 : 3.2;

        const lfo = addOsc(ctx.createOscillator());
        lfo.type = tp === 'shepard' ? 'sawtooth' : 'sine';
        this.lfoRef = lfo;
        const lg = add(ctx.createGain());
        lg.gain.value = tp === 'shepard' ? 1200 : 950;
        lfo.connect(lg);
        lg.connect(flt.frequency);
        lfo.start();
      }
      this.sendGain.connect(flt);
      if (tp === 'lofi_radio') {
        const sat = add(ctx.createWaveShaper());
        sat.curve = makeDriveCurve(0.45);
        flt.connect(sat);
        sat.connect(this.wetGain);
      } else {
        flt.connect(this.wetGain);
      }
      return;
    }

    // 7. TREMOLO / TRANSFORM GATE / SHREDDER
    if (tp === 'tremolo' || tp === 'transform' || tp === 'shredder') {
      const gateGain = add(ctx.createGain());
      gateGain.gain.value = 0.5;

      const lfo = addOsc(ctx.createOscillator());
      lfo.type = tp === 'tremolo' ? 'sine' : 'square';
      this.lfoRef = lfo;

      const lfoAmt = add(ctx.createGain());
      lfoAmt.gain.value = 0.5;
      lfo.connect(lfoAmt);
      lfoAmt.connect(gateGain.gain);
      lfo.start();

      let src = this.sendGain;
      if (tp === 'shredder') {
        const drv = add(ctx.createWaveShaper());
        drv.curve = makeDriveCurve(0.55);
        src.connect(drv);
        src = drv;
      }
      src.connect(gateGain);
      gateGain.connect(this.wetGain);
      return;
    }

    // 8. BIT CRUSH / DISTORTION
    if (tp === 'bit_crush' || tp === 'distortion') {
      const shaper = add(ctx.createWaveShaper());
      shaper.curve = tp === 'bit_crush' ? makeBitCrushCurve(4) : makeDriveCurve(0.65);
      shaper.oversample = '2x';
      const trim = add(ctx.createGain());
      trim.gain.value = 0.78;
      this.sendGain.connect(shaper);
      shaper.connect(trim);
      trim.connect(this.wetGain);
      return;
    }

    // 9. NOISE SWEEP / NOISE PULSE
    if (tp === 'noise_sweep' || tp === 'noise_pulse') {
      const nSrc = addOsc(ctx.createBufferSource());
      nSrc.buffer = imp.noiseBuf;
      nSrc.loop = true;

      const flt = add(ctx.createBiquadFilter());
      flt.type = 'bandpass';
      flt.frequency.value = 1200;
      flt.Q.value = tp === 'noise_sweep' ? 3.2 : 1.5;
      this.filterRef = flt;

      const gate = add(ctx.createGain());
      gate.gain.value = 0.28;

      if (tp === 'noise_pulse') {
        const lfo = addOsc(ctx.createOscillator());
        lfo.type = 'square';
        this.lfoRef = lfo;
        const lg = add(ctx.createGain());
        lg.gain.value = 0.25;
        lfo.connect(lg);
        lg.connect(gate.gain);
        lfo.start();
      }

      nSrc.connect(flt);
      flt.connect(gate);
      gate.connect(this.wetGain);
      nSrc.start();
    }
  }

  updateLiveParameters(bpm) {
    const t = this.ctx.currentTime;
    const d = this.depth;
    const tp = this.type;

    // Dry/Wet crossfade tailored by FX family
    const fullReplace = (tp === 'hpf_fx' || tp === 'lpf_fx' || tp === 'auto_filter' ||
      tp === 'transform' || tp === 'tremolo' || tp === 'shredder' || tp === 'lofi_radio');
    const additive = (tp === 'reverb_pro' || tp === 'epic_reverb' || tp === 'space_verb' ||
      tp === 'plate_reverb' || tp === 'echo' || tp === 'echo_out' || tp === 'hpf_echo' ||
      tp === 'lpf_echo' || tp === 'tape_echo' || tp === 'vinyl_echo' || tp === 'crush_echo' ||
      tp === 'side_delay' || tp === 'noise_sweep' || tp === 'noise_pulse');

    if (fullReplace) {
      this.dryGain.gain.setTargetAtTime(1 - d, t, 0.02);
      this.wetGain.gain.setTargetAtTime(d, t, 0.02);
    } else if (additive) {
      // Gentle dry ducking at extreme depth (>70%) for dramatic club Reverb Pro & Echo Out washouts!
      const dryAmt = d > 0.7 ? Math.max(0.25, 1 - (d - 0.7) * 2.2) : 1.0;
      this.dryGain.gain.setTargetAtTime(dryAmt, t, 0.02);
      this.wetGain.gain.setTargetAtTime(d * 1.15, t, 0.02);
    } else {
      this.dryGain.gain.setTargetAtTime(1 - d * 0.45, t, 0.02);
      this.wetGain.gain.setTargetAtTime(d * 0.9, t, 0.02);
    }

    if (this.delayRef) {
      const sec = Math.max(0.04, Math.min(2.3, (60 / bpm) * this.beatDiv));
      this.delayRef.delayTime.setTargetAtTime(sec, t, 0.02);
    }
    if (this.feedbackRef) {
      const maxFb = tp === 'jet_flanger' ? 0.84 : (tp === 'echo_out' ? 0.82 : 0.74);
      this.feedbackRef.gain.setTargetAtTime(Math.min(maxFb, 0.32 + d * 0.48), t, 0.02);
    }
    if (this.verbToneRef) {
      this.verbToneRef.frequency.setTargetAtTime(1200 + this.reverbDecayTone * 12500, t, 0.03);
    }
    if (this.lfoRef) {
      const beatsPerSec = bpm / 60;
      let hz = beatsPerSec / Math.max(0.125, this.beatDiv);
      if (tp === 'flanger' || tp === 'jet_flanger' || tp === 'phaser' || tp === 'shepard') {
        hz = Math.max(0.08, beatsPerSec * 0.125 / Math.max(0.25, this.beatDiv));
      }
      this.lfoRef.frequency.setTargetAtTime(hz, t, 0.02);
    }
    if (this.filterRef) {
      if (tp === 'hpf_fx') {
        const freq = 40 * Math.pow(7500 / 40, d);
        this.filterRef.frequency.setTargetAtTime(freq, t, 0.02);
      } else if (tp === 'lpf_fx') {
        const freq = 18000 * Math.pow(130 / 18000, d);
        this.filterRef.frequency.setTargetAtTime(freq, t, 0.02);
      } else if (tp === 'noise_sweep') {
        const freq = 220 * Math.pow(9000 / 220, d);
        this.filterRef.frequency.setTargetAtTime(freq, t, 0.02);
      }
    }
  }
}

window.FX_CATALOG = FX_CATALOG;
window.DjFxSlot = DjFxSlot;
