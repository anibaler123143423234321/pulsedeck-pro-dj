// PulseDeck Pro — Cross-Platform Real-Time Web Audio DSP Engine (macOS & Windows)

const CAMELOT_MAP = [
  // Major keys (C, C#, D, D#, E, F, F#, G, G#, A, A#, B)
  { major: '8B', minor: '5A', colMaj: '#38bdf8', colMin: '#f97316' },
  { major: '3B', minor: '12A', colMaj: '#fb7185', colMin: '#22d3ee' },
  { major: '10B', minor: '7A', colMaj: '#a78bfa', colMin: '#eab308' },
  { major: '5B', minor: '2A', colMaj: '#fb923c', colMin: '#34d399' },
  { major: '12B', minor: '9A', colMaj: '#22d3ee', colMin: '#c084fc' },
  { major: '7B', minor: '4A', colMaj: '#facc15', colMin: '#f59e0b' },
  { major: '2B', minor: '11A', colMaj: '#4ade80', colMin: '#60a5fa' },
  { major: '9B', minor: '6A', colMaj: '#c084fc', colMin: '#ef4444' },
  { major: '4B', minor: '1A', colMaj: '#f59e0b', colMin: '#10b981' },
  { major: '11B', minor: '8A', colMaj: '#60a5fa', colMin: '#38bdf8' },
  { major: '6B', minor: '3A', colMaj: '#ef4444', colMin: '#f472b6' },
  { major: '1B', minor: '10A', colMaj: '#10b981', colMin: '#a78bfa' }
];

const HOT_CUE_COLORS = [
  '#e11d48', '#f59e0b', '#10b981', '#0ea5e9',
  '#8b5cf6', '#ec4899', '#06b6d4', '#f97316'
];

class TrackAnalyzer {
  static analyzeAudioBuffer(buffer, forcedBpm = 0, forcedKey = null) {
    const sr = buffer.sampleRate;
    const len = buffer.length;
    const ch0 = buffer.getChannelData(0);
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;

    const bpmInfo = forcedBpm > 0
      ? { bpm: forcedBpm, firstBeatSec: 0 }
      : this.detectBpm(ch0, ch1, sr);

    const keyInfo = forcedKey
      ? { key: forcedKey.key, color: forcedKey.color }
      : this.estimateCamelotKey(ch0, sr);

    const overview = this.buildRgbSummary(ch0, ch1, 640);
    const detailedBuckets = Math.max(1800, Math.min(18000, Math.floor(len / 512)));
    const detailed = this.buildRgbSummary(ch0, ch1, detailedBuckets);

    return {
      bpm: Math.round(bpmInfo.bpm * 10) / 10,
      firstBeatSec: bpmInfo.firstBeatSec,
      key: keyInfo.key,
      keyColor: keyInfo.color,
      duration: buffer.duration,
      overview,
      detailed
    };
  }

  static buildRgbSummary(ch0, ch1, buckets) {
    const total = ch0.length;
    const peak = new Float32Array(buckets);
    const low = new Float32Array(buckets);
    const mid = new Float32Array(buckets);
    const high = new Float32Array(buckets);

    if (total === 0 || buckets <= 0) return { buckets, peak, low, mid, high };

    let lpLow = 0;
    let lpMid = 0;
    const aLow = 0.036;
    const aMid = 0.28;
    const framesPerBucket = total / buckets;
    const step = Math.max(1, Math.floor(total / (buckets * 56)));

    for (let b = 0; b < buckets; b++) {
      const start = Math.floor(b * framesPerBucket);
      const end = Math.min(total, Math.max(start + 1, Math.floor((b + 1) * framesPerBucket)));
      let pk = 0, eL = 0, eM = 0, eH = 0, n = 0;

      for (let i = start; i < end; i += step) {
        const m = 0.5 * (ch0[i] + ch1[i]);
        const am = Math.abs(m);
        if (am > pk) pk = am;
        lpLow += aLow * (m - lpLow);
        lpMid += aMid * (m - lpMid);
        const sL = lpLow;
        const sM = lpMid - lpLow;
        const sH = m - lpMid;
        eL += sL * sL;
        eM += sM * sM;
        eH += sH * sH;
        n++;
      }

      if (n > 0) {
        peak[b] = Math.min(1, pk);
        low[b] = Math.sqrt(eL / n);
        mid[b] = Math.sqrt(eM / n);
        high[b] = Math.sqrt(eH / n);
      }
    }

    return { buckets, peak, low, mid, high };
  }

  static detectBpm(ch0, ch1, sr) {
    const total = ch0.length;
    if (total < sr * 4) return { bpm: 120.0, firstBeatSec: 0 };

    const start = total > sr * 36 ? Math.floor(sr * 8) : 0;
    const analyzeLen = Math.min(total - start, sr * 65);
    const hop = 512;
    const envLen = Math.floor(analyzeLen / hop);
    if (envLen < 120) return { bpm: 120.0, firstBeatSec: 0 };

    const onset = new Float32Array(envLen);
    let lp = 0;
    let prev = 0;
    let maxVal = 0;

    for (let e = 0; e < envLen; e++) {
      const base = start + e * hop;
      let sumSq = 0;
      for (let i = 0; i < hop; i += 2) {
        const m = 0.5 * (ch0[base + i] + ch1[base + i]);
        lp += 0.055 * (m - lp);
        const w = lp * 0.8 + m * 0.2;
        sumSq += w * w;
      }
      const en = Math.sqrt(sumSq / (hop / 2));
      const flux = Math.max(0, en - prev);
      onset[e] = flux;
      if (flux > maxVal) maxVal = flux;
      prev = en;
    }

    if (maxVal < 1e-5) return { bpm: 120.0, firstBeatSec: 0 };
    for (let i = 0; i < envLen; i++) onset[i] /= maxVal;

    const envRate = sr / hop;
    const minLag = Math.max(10, Math.floor((envRate * 60) / 168));
    const maxLag = Math.min(Math.floor(envLen / 3), Math.ceil((envRate * 60) / 74));

    let bestScore = -1;
    let bestLag = Math.round((envRate * 60) / 120);

    for (let lag = minLag; lag <= maxLag; lag++) {
      let corr = 0;
      const lim = envLen - lag;
      for (let i = 0; i < lim; i++) corr += onset[i] * onset[i + lag];
      corr /= lim;

      if (lag * 2 < envLen * 0.55) {
        let corr2 = 0;
        const lim2 = envLen - lag * 2;
        for (let i = 0; i < lim2; i++) corr2 += onset[i] * onset[i + lag * 2];
        corr += 0.45 * (corr2 / lim2);
      }

      const candBpm = (60 * envRate) / lag;
      const prior = Math.exp(-0.5 * Math.pow((Math.log(candBpm / 120) / Math.LN2) / 0.48, 2));
      const score = corr * (0.76 + 0.24 * prior);
      if (score > bestScore) {
        bestScore = score;
        bestLag = lag;
      }
    }

    let bpm = (60 * envRate) / bestLag;
    while (bpm < 78) bpm *= 2;
    while (bpm > 165) bpm *= 0.5;
    bpm = Math.round(bpm * 10) / 10;

    // Beat phase offset
    const envPerBeat = (60 * envRate) / bpm;
    const bins = Math.max(8, Math.round(envPerBeat));
    let bestPhase = 0;
    let bestPhaseScore = -1;
    for (let p = 0; p < bins; p++) {
      let s = 0;
      for (let pos = p; pos < envLen; pos += envPerBeat) {
        const idx = Math.round(pos);
        if (idx < envLen) s += onset[idx];
      }
      if (s > bestPhaseScore) {
        bestPhaseScore = s;
        bestPhase = p;
      }
    }

    const secPerBeat = 60 / bpm;
    const firstBeatSec = ((start + bestPhase * hop) / sr) % secPerBeat;
    return { bpm, firstBeatSec };
  }

  static estimateCamelotKey(ch0, sr) {
    // Fast 12-pitch-class Goertzel chroma scan on a middle excerpt
    const chroma = new Float64Array(12);
    const start = Math.floor(ch0.length * 0.25);
    const win = Math.min(16384, ch0.length - start);
    if (win < 2048) return { key: '8A', color: '#38bdf8' };

    // Downsample by 4x for fast musical pitch range (65Hz - 1050Hz)
    const dsSr = sr / 4;
    const dsLen = Math.floor(win / 4);
    const sig = new Float32Array(dsLen);
    for (let i = 0; i < dsLen; i++) {
      const w = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (dsLen - 1));
      sig[i] = ch0[start + i * 4] * w;
    }

    for (let oct = 2; oct <= 5; oct++) {
      for (let pc = 0; pc < 12; pc++) {
        const midi = oct * 12 + pc + 12;
        const freq = 440 * Math.pow(2, (midi - 69) / 12);
        if (freq >= dsSr * 0.45) continue;
        const omega = (2 * Math.PI * freq) / dsSr;
        const coeff = 2 * Math.cos(omega);
        let q1 = 0, q2 = 0;
        for (let i = 0; i < dsLen; i++) {
          const q0 = coeff * q1 - q2 + sig[i];
          q2 = q1;
          q1 = q0;
        }
        const power = q1 * q1 + q2 * q2 - q1 * q2 * coeff;
        chroma[pc] += Math.max(0, power);
      }
    }

    const majProfile = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];
    const minProfile = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

    let bestScore = -Infinity;
    let bestKey = '9A';
    let bestColor = '#c084fc';

    for (let root = 0; root < 12; root++) {
      let sMaj = 0, sMin = 0;
      for (let i = 0; i < 12; i++) {
        const v = chroma[(root + i) % 12];
        sMaj += v * majProfile[i];
        sMin += v * minProfile[i];
      }
      if (sMaj > bestScore) {
        bestScore = sMaj;
        bestKey = CAMELOT_MAP[root].major;
        bestColor = CAMELOT_MAP[root].colMaj;
      }
      if (sMin > bestScore) {
        bestScore = sMin;
        bestKey = CAMELOT_MAP[root].minor;
        bestColor = CAMELOT_MAP[root].colMin;
      }
    }

    return { key: bestKey, color: bestColor };
  }
}

class DjDeck {
  constructor(id, ctx, destinationNode) {
    this.id = id;
    this.ctx = ctx;

    // Audio chain: Source -> Trim -> Low -> Mid -> High -> Filter -> Dry/FX -> ChVol -> Crossfade -> Analyser -> Master
    this.inputNode = ctx.createGain();
    this.trimNode = ctx.createGain();
    this.trimNode.gain.value = 1.0;

    this.eqLow = ctx.createBiquadFilter();
    this.eqLow.type = 'lowshelf';
    this.eqLow.frequency.value = 250;

    this.eqMid = ctx.createBiquadFilter();
    this.eqMid.type = 'peaking';
    this.eqMid.frequency.value = 1000;
    this.eqMid.Q.value = 0.9;

    this.eqHigh = ctx.createBiquadFilter();
    this.eqHigh.type = 'highshelf';
    this.eqHigh.frequency.value = 3800;

    this.colorFilter = ctx.createBiquadFilter();
    this.colorFilter.type = 'allpass';
    this.colorFilter.frequency.value = 1000;
    this.colorFilter.Q.value = 1.6;

    // FX parallel send/return
    this.dryGain = ctx.createGain();
    this.dryGain.gain.value = 1.0;
    this.fxSend = ctx.createGain();
    this.fxSend.gain.value = 0.0;
    this.fxWetGain = ctx.createGain();
    this.fxWetGain.gain.value = 0.0;

    // Echo delay loop
    this.delayNode = ctx.createDelay(2.5);
    this.delayNode.delayTime.value = 0.25;
    this.delayFeedback = ctx.createGain();
    this.delayFeedback.gain.value = 0.45;
    this.delayDamp = ctx.createBiquadFilter();
    this.delayDamp.type = 'lowpass';
    this.delayDamp.frequency.value = 3400;

    // Flanger LFO delay
    this.flangerDelay = ctx.createDelay(0.05);
    this.flangerDelay.delayTime.value = 0.004;
    this.flangerLfo = ctx.createOscillator();
    this.flangerLfo.frequency.value = 0.35;
    this.flangerLfoDepth = ctx.createGain();
    this.flangerLfoDepth.gain.value = 0.0025;
    this.flangerLfo.connect(this.flangerLfoDepth);
    this.flangerLfoDepth.connect(this.flangerDelay.delayTime);
    this.flangerLfo.start();
    this.flangerFeedback = ctx.createGain();
    this.flangerFeedback.gain.value = 0.52;

    // Reverb convolver
    this.reverbNode = ctx.createConvolver();
    this.reverbNode.buffer = this.createHallImpulse(ctx);

    this.fxMerge = ctx.createGain();
    this.channelVolNode = ctx.createGain();
    this.channelVolNode.gain.value = 0.88;

    this.crossfadeNode = ctx.createGain();
    this.crossfadeNode.gain.value = 1.0;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.meterArray = new Float32Array(this.analyser.fftSize);

    // Connect main spine
    this.inputNode.connect(this.trimNode);
    this.trimNode.connect(this.eqLow);
    this.eqLow.connect(this.eqMid);
    this.eqMid.connect(this.eqHigh);
    this.eqHigh.connect(this.colorFilter);

    this.colorFilter.connect(this.dryGain);
    this.dryGain.connect(this.fxMerge);

    this.colorFilter.connect(this.fxSend);
    this.fxWetGain.connect(this.fxMerge);

    this.fxMerge.connect(this.channelVolNode);
    this.channelVolNode.connect(this.crossfadeNode);
    this.crossfadeNode.connect(this.analyser);
    this.analyser.connect(destinationNode);

    // State
    this.buffer = null;
    this.meta = null;
    this.analysis = null;
    this.source = null;

    this.isPlaying = false;
    this.playStartCtxTime = 0;
    this.playStartOffset = 0;
    this.pausedOffset = 0;
    this.mainCueSec = 0;

    this.pitchPercent = 0; // -50..+50
    this.pitchRange = 8;   // 8, 16, 50 (like Serato ±8 default!)
    this.nudgeOffset = 0;
    this.keyLock = false;
    this.repeatEnabled = false;
    this.syncLocked = false;

    this.loopActive = false;
    this.loopBeats = 4;
    this.loopStartSec = 0;
    this.loopEndSec = 0;

    this.eqLowVal = 1.0;
    this.eqMidVal = 1.0;
    this.eqHighVal = 1.0;
    this.killLow = false;
    this.killMid = false;
    this.killHigh = false;
    this.filterVal = 0.0;

    this.fxType = 'off';
    this.fxDepth = 0.0;
    this.fxBeatDiv = 0.5;

    this.hotCues = Array.from({ length: 8 }, (_, i) => ({
      isSet: false,
      timeSec: 0,
      color: HOT_CUE_COLORS[i],
      label: `CUE ${i + 1}`
    }));

    this.scratching = false;
    this.wasPlayingBeforeScratch = false;
    this.tapTimes = [];
  }

  createHallImpulse(ctx) {
    const rate = ctx.sampleRate;
    const len = Math.floor(rate * 1.9);
    const imp = ctx.createBuffer(2, len, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = imp.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const decay = Math.pow(1 - i / len, 2.8);
        data[i] = (Math.random() * 2 - 1) * decay * 0.55;
      }
    }
    return imp;
  }

  get hasTrack() {
    return this.buffer !== null;
  }

  get duration() {
    return this.buffer ? this.buffer.duration : 0;
  }

  get playbackRate() {
    return Math.max(0.25, Math.min(2.0, 1.0 + (this.pitchPercent / 100) + this.nudgeOffset));
  }

  get effectiveBpm() {
    if (!this.analysis || !this.analysis.bpm) return 0;
    return this.analysis.bpm * (1.0 + this.pitchPercent / 100);
  }

  get currentTime() {
    if (!this.buffer) return 0;
    if (!this.isPlaying) return Math.max(0, Math.min(this.duration, this.pausedOffset));

    const elapsed = (this.ctx.currentTime - this.playStartCtxTime) * this.playbackRate;
    let t = this.playStartOffset + elapsed;

    if (this.loopActive && this.loopEndSec > this.loopStartSec + 0.05) {
      if (t >= this.loopEndSec) {
        const loopLen = this.loopEndSec - this.loopStartSec;
        t = this.loopStartSec + ((t - this.loopStartSec) % loopLen);
      }
    }

    if (t >= this.duration) {
      if (this.repeatEnabled) {
        t = t % this.duration;
      } else {
        this.isPlaying = false;
        this.pausedOffset = this.duration;
        return this.duration;
      }
    }
    return Math.max(0, t);
  }

  get remainingTime() {
    return Math.max(0, this.duration - this.currentTime);
  }

  loadBuffer(buffer, meta, analysis) {
    this.stopSourceOnly();
    this.buffer = buffer;
    this.meta = meta;
    this.analysis = analysis;
    this.isPlaying = false;
    this.pausedOffset = analysis.firstBeatSec || 0;
    this.mainCueSec = this.pausedOffset;
    this.pitchPercent = 0;
    this.nudgeOffset = 0;
    this.loopActive = false;
    this.syncLocked = false;

    for (let i = 0; i < 8; i++) {
      this.hotCues[i].isSet = false;
      this.hotCues[i].timeSec = 0;
    }

    // Place clean musical intro/drop hot cues on built-in demo tracks
    if (meta && meta.isDemo && analysis.bpm > 0) {
      const spb = 60 / analysis.bpm;
      [0, 16, 48, 64].forEach((b, idx) => {
        const sec = b * spb;
        if (sec < buffer.duration) {
          this.hotCues[idx].isSet = true;
          this.hotCues[idx].timeSec = sec;
        }
      });
    }
  }

  startFrom(offsetSec) {
    if (!this.buffer) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();

    this.stopSourceOnly();
    const clamped = Math.max(0, Math.min(this.duration - 0.01, offsetSec));

    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.playbackRate.value = this.playbackRate;

    if (this.loopActive && this.loopEndSec > this.loopStartSec + 0.05) {
      src.loop = true;
      src.loopStart = this.loopStartSec;
      src.loopEnd = this.loopEndSec;
    } else if (this.repeatEnabled) {
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = this.duration;
    }

    src.connect(this.inputNode);
    src.onended = () => {
      if (this.source === src && this.isPlaying && !src.loop) {
        this.isPlaying = false;
        this.pausedOffset = this.duration;
      }
    };

    src.start(0, clamped);
    this.source = src;
    this.playStartCtxTime = this.ctx.currentTime;
    this.playStartOffset = clamped;
    this.pausedOffset = clamped;
    this.isPlaying = true;
    this.updateEchoTime();
  }

  stopSourceOnly() {
    if (this.source) {
      try {
        this.source.onended = null;
        this.source.stop();
        this.source.disconnect();
      } catch {}
      this.source = null;
    }
  }

  togglePlay() {
    if (!this.buffer) return;
    if (this.isPlaying) {
      this.pausedOffset = this.currentTime;
      this.stopSourceOnly();
      this.isPlaying = false;
    } else {
      const pos = this.pausedOffset >= this.duration - 0.05 ? 0 : this.pausedOffset;
      this.startFrom(pos);
    }
  }

  play() {
    if (!this.buffer || this.isPlaying) return;
    this.startFrom(this.pausedOffset >= this.duration - 0.05 ? 0 : this.pausedOffset);
  }

  pause() {
    if (!this.isPlaying) return;
    this.pausedOffset = this.currentTime;
    this.stopSourceOnly();
    this.isPlaying = false;
  }

  triggerMainCue() {
    if (!this.buffer) return;
    if (this.isPlaying) {
      this.stopSourceOnly();
      this.isPlaying = false;
      this.pausedOffset = this.mainCueSec;
    } else {
      this.mainCueSec = this.pausedOffset;
    }
  }

  jumpToCueAndPlay() {
    if (!this.buffer) return;
    this.startFrom(this.mainCueSec);
  }

  seekTo(sec) {
    if (!this.buffer) return;
    const clamped = Math.max(0, Math.min(this.duration - 0.02, sec));
    if (this.isPlaying) {
      this.startFrom(clamped);
    } else {
      this.pausedOffset = clamped;
    }
  }

  seekRatio(ratio) {
    if (!this.buffer) return;
    this.seekTo(ratio * this.duration);
  }

  setPitchPercent(pct) {
    const cur = this.currentTime;
    this.pitchPercent = Math.max(-50, Math.min(50, pct));
    if (this.isPlaying && this.source) {
      // Anchor clock at current position so pitch changes smoothly without position jumps!
      this.playStartOffset = cur;
      this.playStartCtxTime = this.ctx.currentTime;
      this.source.playbackRate.setTargetAtTime(this.playbackRate, this.ctx.currentTime, 0.01);
    }
    this.updateEchoTime();
  }

  setNudge(delta) {
    const cur = this.currentTime;
    this.nudgeOffset = Math.max(-0.14, Math.min(0.14, delta));
    if (this.isPlaying && this.source) {
      this.playStartOffset = cur;
      this.playStartCtxTime = this.ctx.currentTime;
      this.source.playbackRate.setTargetAtTime(this.playbackRate, this.ctx.currentTime, 0.01);
    }
  }

  triggerBrakeStop() {
    if (!this.isPlaying || !this.source) return;
    const now = this.ctx.currentTime;
    this.source.playbackRate.cancelScheduledValues(now);
    this.source.playbackRate.setValueAtTime(this.playbackRate, now);
    this.source.playbackRate.linearRampToValueAtTime(0.05, now + 0.55);
    setTimeout(() => {
      if (this.isPlaying) this.pause();
    }, 560);
  }

  beginScratch() {
    if (!this.buffer) return;
    this.scratching = true;
    this.wasPlayingBeforeScratch = this.isPlaying;
    if (this.isPlaying) {
      this.pausedOffset = this.currentTime;
      this.stopSourceOnly();
      this.isPlaying = false;
    }
  }

  scrubBySeconds(deltaSec) {
    if (!this.buffer) return;
    this.pausedOffset = Math.max(0, Math.min(this.duration - 0.02, this.pausedOffset + deltaSec));
  }

  endScratch() {
    if (!this.scratching) return;
    this.scratching = false;
    if (this.wasPlayingBeforeScratch) {
      this.startFrom(this.pausedOffset);
    }
  }

  triggerHotCue(index) {
    if (!this.buffer || index < 0 || index >= 8) return;
    const cue = this.hotCues[index];
    if (!cue.isSet) {
      cue.isSet = true;
      cue.timeSec = this.currentTime;
    } else {
      this.startFrom(cue.timeSec);
    }
  }

  clearHotCue(index) {
    if (index < 0 || index >= 8) return;
    this.hotCues[index].isSet = false;
    this.hotCues[index].timeSec = 0;
  }

  setAutoLoop(beats) {
    if (!this.buffer || !this.analysis || !this.analysis.bpm) return;
    if (this.loopActive && Math.abs(this.loopBeats - beats) < 0.01) {
      this.exitLoop();
      return;
    }
    const cur = this.currentTime;
    const spb = 60 / this.analysis.bpm;
    const len = Math.max(0.08, spb * beats);
    this.loopBeats = beats;
    this.loopStartSec = cur;
    this.loopEndSec = Math.min(this.duration - 0.02, cur + len);
    this.loopActive = true;

    if (this.isPlaying && this.source) {
      this.source.loop = true;
      this.source.loopStart = this.loopStartSec;
      this.source.loopEnd = this.loopEndSec;
    }
  }

  exitLoop() {
    const cur = this.currentTime;
    this.loopActive = false;
    if (this.isPlaying && this.source) {
      this.source.loop = this.repeatEnabled;
      this.playStartOffset = cur;
      this.playStartCtxTime = this.ctx.currentTime;
    }
  }

  halveLoop() {
    if (!this.loopActive) return;
    const nextB = Math.max(0.25, this.loopBeats / 2);
    const newLen = (this.loopEndSec - this.loopStartSec) / 2;
    if (newLen >= 0.06) {
      this.loopBeats = nextB;
      this.loopEndSec = this.loopStartSec + newLen;
      if (this.isPlaying && this.source) this.source.loopEnd = this.loopEndSec;
    }
  }

  doubleLoop() {
    if (!this.loopActive) return;
    const nextB = Math.min(32, this.loopBeats * 2);
    const newLen = (this.loopEndSec - this.loopStartSec) * 2;
    if (this.loopStartSec + newLen < this.duration) {
      this.loopBeats = nextB;
      this.loopEndSec = this.loopStartSec + newLen;
      if (this.isPlaying && this.source) this.source.loopEnd = this.loopEndSec;
    }
  }

  syncToDeck(other) {
    if (!this.hasTrack || !other || !other.hasTrack) return false;
    const myBpm = this.analysis.bpm;
    const targetBpm = other.effectiveBpm;
    if (!myBpm || !targetBpm) return false;

    let ratio = targetBpm / myBpm;
    if (ratio > 1.55) ratio *= 0.5;
    else if (ratio < 0.65) ratio *= 2.0;

    const neededPitch = (ratio - 1) * 100;
    this.setPitchPercent(neededPitch);
    this.syncLocked = true;

    // Align beat phase when target deck is running
    if (other.isPlaying) {
      const mSpb = 60 / other.analysis.bpm;
      const mPhase = ((other.currentTime - other.analysis.firstBeatSec) / mSpb) % 1;
      const mySpb = 60 / myBpm;
      const myCur = this.currentTime;
      const myPhase = ((myCur - this.analysis.firstBeatSec) / mySpb) % 1;
      let diff = mPhase - myPhase;
      if (diff > 0.5) diff -= 1;
      if (diff < -0.5) diff += 1;
      this.seekTo(myCur + diff * mySpb);
    }
    return true;
  }

  tapBpm() {
    if (!this.analysis) return 0;
    const now = performance.now();
    if (this.tapTimes.length > 0 && now - this.tapTimes[this.tapTimes.length - 1] > 2000) {
      this.tapTimes = [];
    }
    this.tapTimes.push(now);
    if (this.tapTimes.length > 6) this.tapTimes.shift();
    if (this.tapTimes.length >= 2) {
      let sum = 0;
      for (let i = 1; i < this.tapTimes.length; i++) sum += this.tapTimes[i] - this.tapTimes[i - 1];
      const avgMs = sum / (this.tapTimes.length - 1);
      const tapped = Math.max(60, Math.min(200, Math.round((60000 / avgMs) * 10) / 10));
      this.analysis.bpm = tapped;
      return tapped;
    }
    return this.analysis.bpm;
  }

  setTrim(val) {
    this.trimNode.gain.setTargetAtTime(Math.max(0, Math.min(2.2, val)), this.ctx.currentTime, 0.01);
  }

  setChannelVolume(val) {
    this.channelVolNode.gain.setTargetAtTime(Math.max(0, Math.min(1, val)), this.ctx.currentTime, 0.01);
  }

  setEq(band, val) {
    if (band === 'low') this.eqLowVal = val;
    if (band === 'mid') this.eqMidVal = val;
    if (band === 'high') this.eqHighVal = val;
    this.applyEq();
  }

  setKill(band, killed) {
    if (band === 'low') this.killLow = killed;
    if (band === 'mid') this.killMid = killed;
    if (band === 'high') this.killHigh = killed;
    this.applyEq();
  }

  applyEq() {
    const toDb = (v, k) => (k || v <= 0.02 ? -36 : (v <= 1 ? (v - 1) * 28 : (v - 1) * 12));
    const t = this.ctx.currentTime;
    this.eqLow.gain.setTargetAtTime(toDb(this.eqLowVal, this.killLow), t, 0.015);
    this.eqMid.gain.setTargetAtTime(toDb(this.eqMidVal, this.killMid), t, 0.015);
    this.eqHigh.gain.setTargetAtTime(toDb(this.eqHighVal, this.killHigh), t, 0.015);
  }

  setFilter(pos) {
    this.filterVal = Math.max(-1, Math.min(1, pos));
    const t = this.ctx.currentTime;
    if (Math.abs(this.filterVal) <= 0.03) {
      this.colorFilter.type = 'allpass';
      this.colorFilter.frequency.setTargetAtTime(1000, t, 0.02);
      return;
    }
    if (this.filterVal < 0) {
      this.colorFilter.type = 'lowpass';
      const norm = 1 + this.filterVal; // 1 center -> 0 left
      const freq = 130 * Math.pow(18000 / 130, norm);
      this.colorFilter.frequency.setTargetAtTime(freq, t, 0.02);
      this.colorFilter.Q.setTargetAtTime(1.8, t, 0.02);
    } else {
      this.colorFilter.type = 'highpass';
      const freq = 35 * Math.pow(7000 / 35, this.filterVal);
      this.colorFilter.frequency.setTargetAtTime(freq, t, 0.02);
      this.colorFilter.Q.setTargetAtTime(1.8, t, 0.02);
    }
  }

  setFx(type, depth, beatDiv) {
    this.fxType = type;
    this.fxDepth = Math.max(0, Math.min(1, depth));
    if (beatDiv) this.fxBeatDiv = beatDiv;

    try { this.fxSend.disconnect(); } catch {}
    try { this.delayNode.disconnect(); } catch {}
    try { this.delayDamp.disconnect(); } catch {}
    try { this.delayFeedback.disconnect(); } catch {}
    try { this.flangerDelay.disconnect(); } catch {}
    try { this.flangerFeedback.disconnect(); } catch {}
    try { this.reverbNode.disconnect(); } catch {}

    const t = this.ctx.currentTime;
    if (type === 'off' || this.fxDepth <= 0.01) {
      this.fxSend.gain.setTargetAtTime(0, t, 0.02);
      this.fxWetGain.gain.setTargetAtTime(0, t, 0.02);
      this.dryGain.gain.setTargetAtTime(1, t, 0.02);
      return;
    }

    this.fxSend.gain.setTargetAtTime(1.0, t, 0.02);
    this.fxWetGain.gain.setTargetAtTime(this.fxDepth * 0.9, t, 0.02);
    this.dryGain.gain.setTargetAtTime(type === 'reverb' ? 1 - this.fxDepth * 0.3 : 1.0, t, 0.02);

    if (type === 'echo') {
      this.updateEchoTime();
      this.delayFeedback.gain.setTargetAtTime(0.35 + this.fxDepth * 0.42, t, 0.02);
      this.fxSend.connect(this.delayNode);
      this.delayNode.connect(this.delayDamp);
      this.delayDamp.connect(this.fxWetGain);
      this.delayDamp.connect(this.delayFeedback);
      this.delayFeedback.connect(this.delayNode);
    } else if (type === 'flanger') {
      this.flangerFeedback.gain.setTargetAtTime(0.3 + this.fxDepth * 0.48, t, 0.02);
      this.fxSend.connect(this.flangerDelay);
      this.flangerDelay.connect(this.fxWetGain);
      this.flangerDelay.connect(this.flangerFeedback);
      this.flangerFeedback.connect(this.flangerDelay);
    } else if (type === 'reverb') {
      this.fxSend.connect(this.reverbNode);
      this.reverbNode.connect(this.fxWetGain);
    }
  }

  updateEchoTime() {
    const bpm = this.effectiveBpm || 124;
    const sec = Math.max(0.05, Math.min(2.2, (60 / bpm) * this.fxBeatDiv));
    this.delayNode.delayTime.setTargetAtTime(sec, this.ctx.currentTime, 0.02);
  }

  readPeakLevel() {
    this.analyser.getFloatTimeDomainData(this.meterArray);
    let max = 0;
    for (let i = 0; i < this.meterArray.length; i++) {
      const a = Math.abs(this.meterArray[i]);
      if (a > max) max = a;
    }
    return Math.min(1, max * 1.15);
  }
}

class PulseDeckAudioEngine {
  constructor() {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx();

    // Master chain: MixBus -> MasterGain -> Limiter -> MasterAnalyser -> Speakers (+ Recorder tap)
    this.mixBus = this.ctx.createGain();
    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.92;

    this.limiter = this.ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5;
    this.limiter.knee.value = 3;
    this.limiter.ratio.value = 18;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.12;

    this.masterAnalyser = this.ctx.createAnalyser();
    this.masterAnalyser.fftSize = 256;
    this.masterMeterBuf = new Float32Array(this.masterAnalyser.fftSize);

    this.mixBus.connect(this.masterGain);
    this.masterGain.connect(this.limiter);
    this.limiter.connect(this.masterAnalyser);
    this.masterAnalyser.connect(this.ctx.destination);

    this.deck1 = new DjDeck(1, this.ctx, this.mixBus);
    this.deck2 = new DjDeck(2, this.ctx, this.mixBus);

    this.crossfader = 0; // -1..+1
    this.crossfaderCurve = 'smooth';
    this.applyCrossfader();

    // Sampler SP-6
    this.samplerGain = this.ctx.createGain();
    this.samplerGain.gain.value = 0.85;
    this.samplerGain.connect(this.mixBus);
    this.samplerPads = this.buildDefaultSamplerPads();
    this.activeSamplerSources = [];

    // Live WAV Recorder (ScriptProcessor PCM capture for reliable lossless WAV on Mac & Win)
    this.isRecording = false;
    this.recStartMs = 0;
    this.recChunksL = [];
    this.recChunksR = [];
    this.recNode = null;
  }

  ensureResumed() {
    if (this.ctx.state === 'suspended') {
      return this.ctx.resume();
    }
    return Promise.resolve();
  }

  setMasterVolume(v) {
    this.masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1.6, v)), this.ctx.currentTime, 0.015);
  }

  setCrossfader(val) {
    this.crossfader = Math.max(-1, Math.min(1, val));
    this.applyCrossfader();
  }

  setCrossfaderCurve(curve) {
    this.crossfaderCurve = curve;
    this.applyCrossfader();
  }

  applyCrossfader() {
    const x = (this.crossfader + 1) * 0.5;
    let g1, g2;
    if (this.crossfaderCurve === 'linear') {
      g1 = 1 - x;
      g2 = x;
    } else if (this.crossfaderCurve === 'scratch') {
      g1 = x > 0.88 ? (1 - x) / 0.12 : 1;
      g2 = x < 0.12 ? x / 0.12 : 1;
    } else {
      g1 = Math.cos(x * Math.PI * 0.5);
      g2 = Math.sin(x * Math.PI * 0.5);
    }
    const t = this.ctx.currentTime;
    this.deck1.crossfadeNode.gain.setTargetAtTime(g1, t, 0.01);
    this.deck2.crossfadeNode.gain.setTargetAtTime(g2, t, 0.01);
  }

  readMasterPeak() {
    this.masterAnalyser.getFloatTimeDomainData(this.masterMeterBuf);
    let max = 0;
    for (let i = 0; i < this.masterMeterBuf.length; i++) {
      const a = Math.abs(this.masterMeterBuf[i]);
      if (a > max) max = a;
    }
    return Math.min(1, max * 1.15);
  }

  async decodeArrayBuffer(arrayBuffer, meta) {
    const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
    const analysis = TrackAnalyzer.analyzeAudioBuffer(audioBuffer);
    return { audioBuffer, analysis, meta };
  }

  generateDemoTrack(preset) {
    const isTech = preset === 'tech128';
    const bpm = isTech ? 128 : 124;
    const sr = this.ctx.sampleRate;
    const secPerBeat = 60 / bpm;
    const totalBeats = 128;
    const totalFrames = Math.floor(totalBeats * secPerBeat * sr);

    const buf = this.ctx.createBuffer(2, totalFrames, sr);
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);

    const bassNotes = isTech
      ? [55.0, 55.0, 65.41, 73.42, 55.0, 55.0, 82.41, 73.42]
      : [49.0, 49.0, 58.27, 65.41, 49.0, 49.0, 73.42, 65.41];
    const chords = isTech
      ? [[220, 261.63, 329.63, 392], [196, 246.94, 293.66, 392], [174.61, 220, 261.63, 329.63], [164.81, 196, 246.94, 329.63]]
      : [[196, 233.08, 293.66, 349.23], [174.61, 220, 261.63, 349.23], [155.56, 196, 233.08, 293.66], [146.83, 174.61, 220, 293.66]];

    let rng = isTech ? 0x13579BDF : 0x2468ACE1;
    for (let f = 0; f < totalFrames; f++) {
      const t = f / sr;
      const beatPos = t / secPerBeat;
      const beatIdx = Math.floor(beatPos);
      const beatFrac = beatPos - beatIdx;
      const bar = Math.floor(beatIdx / 4);
      const isBreak = bar >= 14 && bar < 18;

      let mL = 0, mR = 0;

      // Kick
      if (!isBreak) {
        const kt = beatFrac * secPerBeat;
        if (kt < 0.24) {
          const pEnv = 46 + 115 * Math.exp(-kt * 32);
          const k = Math.sin(2 * Math.PI * pEnv * kt) * Math.exp(-kt * 14) * 0.72;
          mL += k; mR += k;
        }
      }

      // Offbeat bass
      if (!isBreak || bar === 17) {
        const sub = Math.floor(beatPos * 2);
        const sf = beatPos * 2 - sub;
        if (isTech ? (sub % 2 === 1 || sub % 4 === 2) : sub % 2 === 1) {
          const bf = bassNotes[(bar % 4) * 2 + (sub % 2)];
          const saw = (2 * ((t * bf) - Math.floor(0.5 + t * bf))) * 0.35 + Math.sin(2 * Math.PI * bf * t) * 0.65;
          const b = saw * Math.exp(-sf * 3.8) * 0.42;
          mL += b; mR += b;
        }
      }

      rng = (Math.imul(rng, 1664525) + 1013904223) >>> 0;
      const white = (rng / 2147483648) - 1;

      // Clap
      if (!isBreak && beatIdx % 2 === 1) {
        const ct = beatFrac * secPerBeat;
        if (ct < 0.16) {
          const c = white * Math.exp(-ct * 26) * 0.28;
          mL += c * 1.05; mR += c * 0.95;
        }
      }

      // Hi-hats
      const hStep = beatPos * 4;
      const hFrac = hStep - Math.floor(hStep);
      const hIdx = Math.floor(hStep) % 4;
      const hAmp = hIdx === 2 ? 0.22 : (hIdx === 0 ? 0.05 : 0.10);
      const hat = white * Math.exp(-hFrac * 18) * hAmp;
      mL += hat * (hIdx === 2 ? 1.15 : 0.85);
      mR += hat * (hIdx === 2 ? 0.85 : 1.15);

      // Chord stabs
      if (bar >= 4) {
        const ch = chords[bar % 4];
        const gate = isBreak ? 0.85 : (beatFrac < 0.38 && (beatIdx % 2 === 0 || (beatIdx % 4 === 3 && beatFrac > 0.5)) ? 0.72 : 0.18);
        const env = isBreak ? (0.4 + 0.6 * Math.sin(beatFrac * Math.PI)) : Math.exp(-beatFrac * 5.2) * gate;
        let cL = 0, cR = 0;
        for (let n = 0; n < ch.length; n++) {
          const ph = 2 * Math.PI * ch[n] * t;
          const v = (Math.sin(ph) * 0.65 + Math.sin(ph * 2) * 0.22) * 0.12;
          if (n % 2 === 0) { cL += v * 1.25; cR += v * 0.75; }
          else { cL += v * 0.75; cR += v * 1.25; }
        }
        mL += cL * env; mR += cR * env;
      }

      if (bar === 17) {
        const rp = (beatPos - 68) / 4;
        const riser = Math.sin(2 * Math.PI * (260 + rp * 1400) * t) * 0.18 * rp + white * 0.14 * rp;
        mL += riser; mR += riser;
      }

      L[f] = Math.tanh(mL * 1.12) * 0.88;
      R[f] = Math.tanh(mR * 1.12) * 0.88;
    }

    const forcedKey = isTech ? { key: '4A', color: '#f59e0b' } : { key: '9A', color: '#c084fc' };
    const analysis = TrackAnalyzer.analyzeAudioBuffer(buf, bpm, forcedKey);
    return { audioBuffer: buf, analysis };
  }

  buildDefaultSamplerPads() {
    const sr = this.ctx.sampleRate;
    const make = (name, color, sec, fn) => {
      const len = Math.floor(sr * sec);
      const buf = this.ctx.createBuffer(2, len, sr);
      const L = buf.getChannelData(0);
      const R = buf.getChannelData(1);
      fn(L, R, len, sr);
      return { name, color, buffer: buf };
    };

    return [
      make('AIRHORN', '#ef4444', 1.0, (L, R, len, s) => {
        const fs = [466.16, 587.33, 698.46, 932.33];
        for (let i = 0; i < len; i++) {
          const t = i / s;
          const pb = t < 0.06 ? 0.88 + 0.12 * (t / 0.06) : 1;
          const vib = 1 + 0.006 * Math.sin(2 * Math.PI * 18 * t);
          const env = Math.min(1, t / 0.015) * (t > 0.75 ? Math.max(0, (1 - t) / 0.25) : 1);
          let v = 0;
          for (const f of fs) {
            const ff = f * pb * vib;
            v += (2 * ((t * ff) - Math.floor(0.5 + t * ff))) * 0.24 + Math.sin(2 * Math.PI * ff * t) * 0.12;
          }
          const o = Math.tanh(v * 1.8) * env * 0.72;
          L[i] = R[i] = o;
        }
      }),
      make('KICK 808', '#f59e0b', 0.52, (L, R, len, s) => {
        let ph = 0;
        for (let i = 0; i < len; i++) {
          const t = i / s;
          ph += (2 * Math.PI * (44 + 135 * Math.exp(-t * 28))) / s;
          L[i] = R[i] = Math.tanh(Math.sin(ph) * 1.6) * Math.exp(-t * 6.5) * 0.9;
        }
      }),
      make('CLAP CLUB', '#10b981', 0.26, (L, R, len, s) => {
        for (let i = 0; i < len; i++) {
          const t = i / s;
          const burst = (t < 0.012 || (t > 0.016 && t < 0.028) || t > 0.032) ? 1 : 0.25;
          const env = Math.exp(-t * 17) * burst;
          L[i] = (Math.random() * 2 - 1) * env * 0.76;
          R[i] = (Math.random() * 2 - 1) * env * 0.76;
        }
      }),
      make('RISER UP', '#06b6d4', 1.6, (L, R, len, s) => {
        let ph = 0;
        for (let i = 0; i < len; i++) {
          const t = i / s;
          const p = t / 1.6;
          ph += (2 * Math.PI * 180 * Math.pow(12, p)) / s;
          const env = p * (p > 0.94 ? (1 - p) / 0.06 : 1);
          L[i] = R[i] = (Math.sin(ph) * 0.55 + (Math.random() * 2 - 1) * 0.32) * env * 0.68;
        }
      }),
      make('LASER ZAP', '#8b5cf6', 0.4, (L, R, len, s) => {
        let ph = 0;
        for (let i = 0; i < len; i++) {
          const t = i / s;
          ph += (2 * Math.PI * (2200 * Math.exp(-t * 9.5) + 120)) / s;
          L[i] = R[i] = Math.tanh(Math.sin(ph) * 2) * Math.exp(-t * 5.2) * 0.65;
        }
      }),
      make('SUB DROP', '#ec4899', 1.4, (L, R, len, s) => {
        let ph = 0;
        for (let i = 0; i < len; i++) {
          const t = i / s;
          ph += (2 * Math.PI * (92 * Math.exp(-t * 1.35) + 28)) / s;
          L[i] = R[i] = Math.tanh(Math.sin(ph) * 1.4) * Math.min(1, t / 0.01) * Math.exp(-t * 2) * 0.88;
        }
      })
    ];
  }

  triggerSamplerPad(idx) {
    this.ensureResumed();
    const pad = this.samplerPads[idx];
    if (!pad || !pad.buffer) return;
    const src = this.ctx.createBufferSource();
    src.buffer = pad.buffer;
    src.connect(this.samplerGain);
    src.start();
    this.activeSamplerSources.push(src);
    src.onended = () => {
      const i = this.activeSamplerSources.indexOf(src);
      if (i >= 0) this.activeSamplerSources.splice(i, 1);
    };
  }

  stopAllSampler() {
    for (const s of this.activeSamplerSources) {
      try { s.stop(); } catch {}
    }
    this.activeSamplerSources = [];
  }

  startRecording() {
    if (this.isRecording) return;
    this.ensureResumed();
    this.recChunksL = [];
    this.recChunksR = [];
    this.recStartMs = Date.now();
    this.isRecording = true;

    const proc = this.ctx.createScriptProcessor(4096, 2, 2);
    proc.onaudioprocess = (e) => {
      if (!this.isRecording) return;
      this.recChunksL.push(new Float32Array(e.inputBuffer.getChannelData(0)));
      this.recChunksR.push(new Float32Array(e.inputBuffer.getChannelData(1)));
    };
    this.limiter.connect(proc);
    proc.connect(this.ctx.destination); // Keep node active in Chromium/WebKit graph
    this.recNode = proc;
  }

  stopRecordingAndBuildWav() {
    if (!this.isRecording) return null;
    this.isRecording = false;
    if (this.recNode) {
      try {
        this.limiter.disconnect(this.recNode);
        this.recNode.disconnect();
      } catch {}
      this.recNode = null;
    }

    let totalLen = 0;
    for (const c of this.recChunksL) totalLen += c.length;
    if (totalLen === 0) return null;

    const wavBuffer = new ArrayBuffer(44 + totalLen * 4);
    const view = new DataView(wavBuffer);
    const writeStr = (off, str) => { for (let i = 0; i < str.length; i++) view.setUint8(off + i, str.charCodeAt(i)); };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + totalLen * 4, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 2, true); // Stereo
    view.setUint32(24, this.ctx.sampleRate, true);
    view.setUint32(28, this.ctx.sampleRate * 4, true);
    view.setUint16(32, 4, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, totalLen * 4, true);

    let offset = 44;
    for (let c = 0; c < this.recChunksL.length; c++) {
      const chL = this.recChunksL[c];
      const chR = this.recChunksR[c];
      for (let i = 0; i < chL.length; i++) {
        const sL = Math.max(-1, Math.min(1, chL[i]));
        const sR = Math.max(-1, Math.min(1, chR[i]));
        view.setInt16(offset, sL < 0 ? sL * 0x8000 : sL * 0x7FFF, true);
        view.setInt16(offset + 2, sR < 0 ? sR * 0x8000 : sR * 0x7FFF, true);
        offset += 4;
      }
    }

    this.recChunksL = [];
    this.recChunksR = [];
    return wavBuffer;
  }
}

window.PulseDeckAudioEngine = PulseDeckAudioEngine;
window.TrackAnalyzer = TrackAnalyzer;
window.HOT_CUE_COLORS = HOT_CUE_COLORS;
