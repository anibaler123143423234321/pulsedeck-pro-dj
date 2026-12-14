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
  static extractAlbumArt(arrayBuffer) {
    if (!arrayBuffer || arrayBuffer.byteLength < 32) return null;
    try {
      const bytes = new Uint8Array(arrayBuffer);
      const len = bytes.length;

      const findMagicImage = (start, end) => {
        const lim = Math.min(end, start + 300);
        for (let i = start; i < lim - 4; i++) {
          if (bytes[i] === 0xFF && bytes[i + 1] === 0xD8 && bytes[i + 2] === 0xFF) {
            return { mime: 'image/jpeg', bytes: bytes.slice(i, end) };
          }
          if (bytes[i] === 0x89 && bytes[i + 1] === 0x50 && bytes[i + 2] === 0x4E && bytes[i + 3] === 0x47) {
            return { mime: 'image/png', bytes: bytes.slice(i, end) };
          }
        }
        return null;
      };

      const readAscii = (off, n) => {
        let s = '';
        for (let i = 0; i < n && off + i < len; i++) s += String.fromCharCode(bytes[off + i]);
        return s;
      };

      // 1. ID3v2 (MP3 / MPEG / AIFF): search first 4KB for 'ID3'
      let id3Start = -1;
      const scanLim = Math.min(len - 10, 4096);
      for (let i = 0; i < scanLim; i++) {
        if (bytes[i] === 0x49 && bytes[i + 1] === 0x44 && bytes[i + 2] === 0x33 && bytes[i + 3] >= 2 && bytes[i + 3] <= 4) {
          id3Start = i;
          break;
        }
      }
      if (id3Start >= 0) {
        const ver = bytes[id3Start + 3];
        const flags = bytes[id3Start + 5];
        const tagSize = ((bytes[id3Start + 6] & 0x7F) << 21) |
                        ((bytes[id3Start + 7] & 0x7F) << 14) |
                        ((bytes[id3Start + 8] & 0x7F) << 7) |
                        (bytes[id3Start + 9] & 0x7F);
        let pos = id3Start + 10;
        const tagEnd = Math.min(len, pos + tagSize);

        // Skip ID3 extended header if present
        if (flags & 0x40 && pos + 4 < tagEnd) {
          const extSize = ver === 4
            ? ((bytes[pos] & 0x7F) << 21) | ((bytes[pos + 1] & 0x7F) << 14) | ((bytes[pos + 2] & 0x7F) << 7) | (bytes[pos + 3] & 0x7F)
            : ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;
          pos += ver === 4 ? extSize : (extSize + 4);
        }

        while (pos + (ver === 2 ? 6 : 10) < tagEnd) {
          if (bytes[pos] === 0) break;
          let frameId, frameSize, headerLen;
          if (ver === 2) {
            frameId = readAscii(pos, 3);
            frameSize = (bytes[pos + 3] << 16) | (bytes[pos + 4] << 8) | bytes[pos + 5];
            headerLen = 6;
          } else {
            frameId = readAscii(pos, 4);
            const rawSize = ((bytes[pos + 4] << 24) | (bytes[pos + 5] << 16) | (bytes[pos + 6] << 8) | bytes[pos + 7]) >>> 0;
            const syncSize = ((bytes[pos + 4] & 0x7F) << 21) | ((bytes[pos + 5] & 0x7F) << 14) | ((bytes[pos + 6] & 0x7F) << 7) | (bytes[pos + 7] & 0x7F);
            frameSize = (ver === 4 && (pos + 10 + syncSize <= tagEnd)) ? syncSize : rawSize;
            headerLen = 10;
          }
          if (frameSize <= 0 || pos + headerLen + frameSize > tagEnd) break;

          if (frameId === 'APIC' || frameId === 'PIC') {
            const pStart = pos + headerLen;
            const pEnd = pStart + frameSize;
            const found = findMagicImage(pStart, pEnd);
            if (found && found.bytes.length > 64) return found;
          }
          pos += headerLen + frameSize;
        }
      }

      // 2. MP4 / M4A / AAC ('ftyp' at byte 4)
      if (readAscii(4, 4) === 'ftyp') {
        const view = new DataView(arrayBuffer);
        const containers = new Set(['moov', 'udta', 'meta', 'ilst', 'covr']);
        const scanBoxes = (start, end) => {
          let p = start;
          while (p + 8 <= end) {
            let size = view.getUint32(p, false);
            const type = readAscii(p + 4, 4);
            if (size === 0) size = end - p;
            if (size < 8 || p + size > end) break;
            if (type === 'data') {
              const found = findMagicImage(p + 8, p + size);
              if (found && found.bytes.length > 64) return found;
            } else if (containers.has(type)) {
              const innerStart = type === 'meta' ? p + 12 : p + 8;
              const res = scanBoxes(innerStart, p + size);
              if (res) return res;
            }
            p += size;
          }
          return null;
        };
        const mp4Art = scanBoxes(0, len);
        if (mp4Art) return mp4Art;
      }

      // 3. FLAC ('fLaC' at byte 0)
      if (readAscii(0, 4) === 'fLaC') {
        const view = new DataView(arrayBuffer);
        let p = 4;
        while (p + 4 < len) {
          const hdr = bytes[p];
          const isLast = (hdr & 0x80) !== 0;
          const bType = hdr & 0x7F;
          const bLen = (bytes[p + 1] << 16) | (bytes[p + 2] << 8) | bytes[p + 3];
          p += 4;
          if (p + bLen > len) break;
          if (bType === 6 && bLen > 32) {
            const mimeLen = view.getUint32(p + 4, false);
            const mime = readAscii(p + 8, mimeLen) || 'image/jpeg';
            const descOff = p + 8 + mimeLen;
            const descLen = view.getUint32(descOff, false);
            const dataLenOff = descOff + 4 + descLen + 16;
            if (dataLenOff + 4 < p + bLen) {
              const dataLen = view.getUint32(dataLenOff, false);
              const imgStart = dataLenOff + 4;
              if (dataLen > 64 && imgStart + dataLen <= p + bLen) {
                return { mime, bytes: bytes.slice(imgStart, imgStart + dataLen) };
              }
            }
            const found = findMagicImage(p, p + bLen);
            if (found) return found;
          }
          p += bLen;
          if (isLast) break;
        }
      }
    } catch {}
    return null;
  }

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

    // 3-Slot Multi-FX Rack (FX1 -> FX2 -> FX3) powered by DjFxSlot (27 Pro FX + Reverb Pro!)
    this.fxSlots = [
      new window.DjFxSlot(ctx),
      new window.DjFxSlot(ctx),
      new window.DjFxSlot(ctx)
    ];

    // Live 3-Band Stems Isolator (Bass/Drums < 240Hz, Vocals 300Hz-3.2kHz, Highs/Inst > 3.2kHz)
    this.stemBassFilter = ctx.createBiquadFilter();
    this.stemBassFilter.type = 'lowshelf';
    this.stemBassFilter.frequency.value = 220;
    this.stemVocalFilter = ctx.createBiquadFilter();
    this.stemVocalFilter.type = 'peaking';
    this.stemVocalFilter.frequency.value = 1350;
    this.stemVocalFilter.Q.value = 0.65;
    this.stemInstFilter = ctx.createBiquadFilter();
    this.stemInstFilter.type = 'highshelf';
    this.stemInstFilter.frequency.value = 3400;

    this.stemState = { vocal: true, inst: true, bass: true };

    this.transGateNode = ctx.createGain();
    this.transGateNode.gain.value = 1.0;

    this.channelVolNode = ctx.createGain();
    this.channelVolNode.gain.value = 0.88;

    this.crossfadeNode = ctx.createGain();
    this.crossfadeNode.gain.value = 1.0;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.meterArray = new Float32Array(this.analyser.fftSize);

    // Connect main spine (PRO POST-FADER FX ROUTING):
    // Input -> Trim -> 3-Band EQ -> Stems Isolator -> Color Filter -> TransGate -> ChVol -> Crossfade -> FX1 -> FX2 -> FX3 -> Analyser -> Master
    // Placing FX POST-FADER lets Reverb Pro / Echo tails decay naturally when lowering Channel Volume or cutting Crossfader!
    this.inputNode.connect(this.trimNode);
    this.trimNode.connect(this.eqLow);
    this.eqLow.connect(this.eqMid);
    this.eqMid.connect(this.eqHigh);
    this.eqHigh.connect(this.stemBassFilter);
    this.stemBassFilter.connect(this.stemVocalFilter);
    this.stemVocalFilter.connect(this.stemInstFilter);
    this.stemInstFilter.connect(this.colorFilter);
    this.colorFilter.connect(this.transGateNode);
    this.transGateNode.connect(this.channelVolNode);
    this.channelVolNode.connect(this.crossfadeNode);

    // Pre-fader Headphone Cue tap (EQ + Filter included, independent of Channel Fader & Crossfader)
    this.cueTapNode = ctx.createGain();
    this.cueTapNode.gain.value = 1.0;
    this.colorFilter.connect(this.cueTapNode);

    this.crossfadeNode.connect(this.fxSlots[0].input);
    this.fxSlots[0].output.connect(this.fxSlots[1].input);
    this.fxSlots[1].output.connect(this.fxSlots[2].input);
    this.fxSlots[2].output.connect(this.analyser);
    this.analyser.connect(destinationNode);

    // State
    this.buffer = null;
    this.meta = null;
    this.analysis = null;
    this.source = null;
    this.coverUrl = null;
    this.coverImage = null;

    this.isPlaying = false;
    this.playStartCtxTime = 0;
    this.playStartOffset = 0;
    this.pausedOffset = 0;
    this.mainCueSec = 0;
    this.cuePreviewing = false;
    this.hotCuePreviewIdx = -1;

    this.pitchPercent = 0; // -50..+50
    this.pitchRange = 8;   // 8, 16, 50 (like Serato ±8 default!)
    this.nudgeOffset = 0;
    this.keyLock = true;   // Serato DJ Pro Master Tempo / Key Lock ON by default!
    this.repeatEnabled = false;
    this.syncLocked = false;

    // Native C++ WSOLA Key-Lock / Master Tempo Engine (HTMLAudioElement -> MediaElementAudioSourceNode -> inputNode)
    this.audioEl = typeof Audio !== 'undefined' ? new Audio() : null;
    this.mediaSource = null;
    this.mediaBlobUrl = null;
    this.activePlayBackend = 'none'; // 'none' | 'media' | 'buffer'
    this.mediaLoopTimer = null;
    if (this.audioEl && typeof ctx.createMediaElementSource === 'function') {
      this.audioEl.preload = 'auto';
      this.audioEl.crossOrigin = 'anonymous';
      this.mediaSource = ctx.createMediaElementSource(this.audioEl);
      this.mediaSource.connect(this.inputNode);
      this.audioEl.onended = () => {
        if (this.activePlayBackend !== 'media' || !this.isPlaying) return;
        if (this.repeatEnabled) {
          this.audioEl.currentTime = 0;
          this.audioEl.play().catch(() => {});
        } else {
          this.isPlaying = false;
          this.activePlayBackend = 'none';
          this.pausedOffset = this.duration;
        }
      };
    }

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

    // Real-time Rekordbox Vinyl Scratch & Automatic DJ Sonicko Platter Tricks DSP Engine
    this.scratchGain = ctx.createGain();
    this.scratchGain.gain.value = 0;
    this.scratchGain.connect(this.inputNode);
    this.scratchNode = null;
    this.scratchActive = false;
    this.scratchMode = 'none'; // 'none' | 'manual' | 'trick'
    this.scratchPos = 0;
    this.scratchVel = 0;
    this.scratchPendingSamples = 0;
    this.scratchGate = 1.0;
    this.scratchLpL = 0;
    this.scratchLpR = 0;
    this.transientScratchTimer = null;
    this.activePlatterTrick = null;

    // Slip Loop Roll, Trans Gate & Scratch Bank state
    this.rollActive = false;
    this.rollOriginTrackSec = 0;
    this.rollOriginCtxTime = 0;
    this.rollWasPlaying = false;
    this.transActive = false;
    this.transOsc = null;
    this.transGainMod = null;
    this.beatJumpSize = 4;
    this.savedBeforeScratchBank = null;
    this.isScratchBankLoaded = false;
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

    if (this.activePlayBackend === 'media' && this.audioEl) {
      let t = Number.isFinite(this.audioEl.currentTime) ? this.audioEl.currentTime : this.pausedOffset;
      if (this.loopActive && this.loopEndSec > this.loopStartSec + 0.05 && t >= this.loopEndSec) {
        this.audioEl.currentTime = this.loopStartSec;
        t = this.loopStartSec;
      }
      return Math.max(0, Math.min(this.duration, t));
    }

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

  applyPreservesPitch() {
    if (!this.audioEl) return;
    const on = !!this.keyLock;
    if ('preservesPitch' in this.audioEl) this.audioEl.preservesPitch = on;
    if ('webkitPreservesPitch' in this.audioEl) this.audioEl.webkitPreservesPitch = on;
    if ('mozPreservesPitch' in this.audioEl) this.audioEl.mozPreservesPitch = on;
  }

  setKeyLock(enabled) {
    this.keyLock = !!enabled;
    this.applyPreservesPitch();
    // If currently playing on buffer backend (and not in micro-loop/roll), upgrade seamlessly to Key-Locked media engine
    if (this.isPlaying && this.activePlayBackend === 'buffer' && this.mediaBlobUrl && !this.rollActive && (!this.loopActive || this.loopBeats >= 1)) {
      this.startFrom(this.currentTime);
    }
  }

  buildWavBlobUrl(audioBuffer) {
    if (typeof Blob === 'undefined' || typeof URL === 'undefined') return null;
    const numCh = Math.min(2, audioBuffer.numberOfChannels);
    const len = audioBuffer.length;
    const sr = audioBuffer.sampleRate;
    const blockAlign = numCh * 2;
    const dataSize = len * blockAlign;
    const ab = new ArrayBuffer(44 + dataSize);
    const view = new DataView(ab);
    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i)); };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + dataSize, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, numCh, true);
    view.setUint32(24, sr, true);
    view.setUint32(28, sr * blockAlign, true);
    view.setUint16(32, blockAlign, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, dataSize, true);

    const pcm = new Int16Array(ab, 44);
    const ch0 = audioBuffer.getChannelData(0);
    if (numCh === 1) {
      for (let i = 0; i < len; i++) {
        const s = ch0[i];
        pcm[i] = s <= -1 ? -32768 : (s >= 1 ? 32767 : (s * 32767) | 0);
      }
    } else {
      const ch1 = audioBuffer.getChannelData(1);
      for (let i = 0, j = 0; i < len; i++, j += 2) {
        const s0 = ch0[i];
        const s1 = ch1[i];
        pcm[j] = s0 <= -1 ? -32768 : (s0 >= 1 ? 32767 : (s0 * 32767) | 0);
        pcm[j + 1] = s1 <= -1 ? -32768 : (s1 >= 1 ? 32767 : (s1 * 32767) | 0);
      }
    }
    return URL.createObjectURL(new Blob([ab], { type: 'audio/wav' }));
  }

  startMediaLoopWatcher() {
    if (this.mediaLoopTimer) clearInterval(this.mediaLoopTimer);
    this.mediaLoopTimer = setInterval(() => {
      if (!this.isPlaying || this.activePlayBackend !== 'media' || !this.loopActive || !this.audioEl) {
        if (this.mediaLoopTimer) { clearInterval(this.mediaLoopTimer); this.mediaLoopTimer = null; }
        return;
      }
      if (this.loopEndSec > this.loopStartSec + 0.05 && this.audioEl.currentTime >= this.loopEndSec - 0.012) {
        this.audioEl.currentTime = this.loopStartSec;
      }
    }, 10);
  }

  setCoverArt(cover) {
    if (this.coverUrl) {
      try { URL.revokeObjectURL(this.coverUrl); } catch {}
      this.coverUrl = null;
    }
    this.coverImage = null;
    if (!cover || !cover.bytes || !cover.bytes.length || typeof Blob === 'undefined' || typeof Image === 'undefined') return;
    try {
      const url = URL.createObjectURL(new Blob([cover.bytes], { type: cover.mime || 'image/jpeg' }));
      this.coverUrl = url;
      const img = new Image();
      img.onload = () => {
        if (this.coverUrl === url) this.coverImage = img;
      };
      img.src = url;
    } catch {}
  }

  getBeatPhase() {
    if (!this.hasTrack || !this.analysis || !this.analysis.bpm) return null;
    const spb = 60 / this.analysis.bpm;
    const raw = (this.currentTime - (this.analysis.firstBeatSec || 0)) / spb;
    const phase = ((raw % 1) + 1) % 1;
    return { phase, spb, effBpm: this.effectiveBpm };
  }

  loadBuffer(buffer, meta, analysis, cover = null) {
    this.cancelScratchEngine();
    this.stopSourceOnly();
    this.buffer = buffer;
    this.meta = meta;
    this.analysis = analysis;
    this.setCoverArt(cover);
    this.isPlaying = false;
    this.pausedOffset = analysis.firstBeatSec || 0;
    this.mainCueSec = this.pausedOffset;
    this.cuePreviewing = false;
    this.hotCuePreviewIdx = -1;
    this.pitchPercent = 0;
    this.nudgeOffset = 0;
    this.loopActive = false;
    this.syncLocked = false;

    // Prepare sample-aligned in-memory WAV Blob URL for zero-drift Native C++ WSOLA Key Lock!
    if (this.mediaBlobUrl) {
      try { URL.revokeObjectURL(this.mediaBlobUrl); } catch {}
      this.mediaBlobUrl = null;
    }
    if (this.audioEl) {
      if (buffer.duration <= 900) {
        this.mediaBlobUrl = this.buildWavBlobUrl(buffer);
      } else if (meta && meta._fileObj && typeof URL !== 'undefined') {
        this.mediaBlobUrl = URL.createObjectURL(meta._fileObj);
      }
      if (this.mediaBlobUrl) {
        this.audioEl.src = this.mediaBlobUrl;
        this.applyPreservesPitch();
        this.audioEl.load();
      }
    }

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

    this.cancelScratchEngine();
    this.stopSourceOnly();
    const clamped = Math.max(0, Math.min(this.duration - 0.01, offsetSec));

    // Use native C++ WSOLA MediaElement backend for crystal-clear Key Lock (Master Tempo)
    // Fall back to sample-accurate AudioBufferSourceNode only for micro-loops (< 1 beat) or Loop Rolls!
    const needsMicroLoop = this.rollActive || (this.loopActive && this.loopBeats < 1);
    const useMedia = !!(this.audioEl && this.mediaBlobUrl && !needsMicroLoop);

    if (useMedia) {
      this.activePlayBackend = 'media';
      this.playStartCtxTime = this.ctx.currentTime;
      this.playStartOffset = clamped;
      this.pausedOffset = clamped;
      this.isPlaying = true;

      this._mediaPlayGen = (this._mediaPlayGen || 0) + 1;
      const myGen = this._mediaPlayGen;

      const kickPlay = () => {
        if (this._mediaPlayGen !== myGen || !this.isPlaying || this.activePlayBackend !== 'media') return;
        try {
          this.audioEl.currentTime = clamped;
        } catch {}
        this.audioEl.playbackRate = Math.max(0.5, Math.min(2.0, this.playbackRate));
        this.applyPreservesPitch();
        const pr = this.audioEl.play();
        if (pr && typeof pr.catch === 'function') pr.catch(() => {});
        if (this.loopActive) this.startMediaLoopWatcher();
      };

      if (this.audioEl.readyState >= 1) {
        kickPlay();
      } else {
        this.audioEl.addEventListener('loadedmetadata', kickPlay, { once: true });
      }
      this.updateEchoTime();
      return;
    }

    this.activePlayBackend = 'buffer';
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
        this.activePlayBackend = 'none';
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
    if (this.mediaLoopTimer) {
      clearInterval(this.mediaLoopTimer);
      this.mediaLoopTimer = null;
    }
    if (this.audioEl) {
      try {
        if (!this.audioEl.paused) this.audioEl.pause();
      } catch {}
    }
    if (this.source) {
      try {
        this.source.onended = null;
        this.source.stop();
        this.source.disconnect();
      } catch {}
      this.source = null;
    }
    this.activePlayBackend = 'none';
  }

  togglePlay() {
    if (!this.buffer) return;
    // Pioneer/Serato Cue-to-Play handoff: pressing PLAY while holding CUE or Hot Cue latches playback seamlessly!
    if (this.isPlaying && (this.cuePreviewing || this.hotCuePreviewIdx >= 0)) {
      this.cuePreviewing = false;
      this.hotCuePreviewIdx = -1;
      return;
    }
    if (this.isPlaying) {
      this.pausedOffset = this.currentTime;
      this.stopSourceOnly();
      this.isPlaying = false;
    } else {
      this.cuePreviewing = false;
      this.hotCuePreviewIdx = -1;
      const pos = this.pausedOffset >= this.duration - 0.05 ? 0 : this.pausedOffset;
      this.startFrom(pos);
    }
  }

  play() {
    if (!this.buffer) return;
    this.cuePreviewing = false;
    this.hotCuePreviewIdx = -1;
    if (this.isPlaying) return;
    this.startFrom(this.pausedOffset >= this.duration - 0.05 ? 0 : this.pausedOffset);
  }

  pause() {
    this.cuePreviewing = false;
    this.hotCuePreviewIdx = -1;
    this.cancelScratchEngine();
    if (!this.isPlaying) return;
    this.pausedOffset = this.currentTime;
    this.stopSourceOnly();
    this.isPlaying = false;
  }

  /**
   * Standard Pro DJ CUE button press (Pioneer CDJ / DDJ-REV1 / Serato):
   * - While playing: stops and returns to mainCueSec (does NOT start playing).
   * - While paused away from mainCueSec: sets mainCueSec right here and stays paused.
   * - While paused at mainCueSec: momentary cue preview ONLY while held (stops & snaps back on release).
   */
  pressMainCue() {
    if (!this.buffer) return;
    if (this.activePlatterTrick) {
      this.cancelScratchEngine();
      this.isPlaying = false;
      this.pausedOffset = this.mainCueSec;
      return;
    }
    if (this.isPlaying && !this.cuePreviewing && this.hotCuePreviewIdx < 0) {
      this.stopSourceOnly();
      this.isPlaying = false;
      this.pausedOffset = this.mainCueSec;
      return;
    }
    if (!this.isPlaying) {
      if (Math.abs(this.pausedOffset - this.mainCueSec) > 0.06) {
        this.mainCueSec = this.pausedOffset;
      } else {
        this.cuePreviewing = true;
        this.startFrom(this.mainCueSec);
      }
    }
  }

  releaseMainCue() {
    if (!this.cuePreviewing) return;
    this.cuePreviewing = false;
    this.stopSourceOnly();
    this.isPlaying = false;
    this.pausedOffset = this.mainCueSec;
  }

  triggerMainCue() {
    this.pressMainCue();
  }

  jumpToCueAndPlay() {
    if (!this.buffer) return;
    this.cuePreviewing = false;
    this.hotCuePreviewIdx = -1;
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
    if (this.isPlaying && this.activePlayBackend === 'media' && this.audioEl) {
      this.audioEl.playbackRate = Math.max(0.5, Math.min(2.0, this.playbackRate));
      this.applyPreservesPitch();
    } else if (this.isPlaying && this.source) {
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
    if (this.isPlaying && this.activePlayBackend === 'media' && this.audioEl) {
      this.audioEl.playbackRate = Math.max(0.5, Math.min(2.0, this.playbackRate));
      this.applyPreservesPitch();
    } else if (this.isPlaying && this.source) {
      this.playStartOffset = cur;
      this.playStartCtxTime = this.ctx.currentTime;
      this.source.playbackRate.setTargetAtTime(this.playbackRate, this.ctx.currentTime, 0.01);
    }
  }

  triggerBrakeStop() {
    if (!this.buffer) return;
    if (this.isPlaying || this.activePlatterTrick) {
      this.triggerPlatterTrick('brake');
    }
  }

  ensureScratchEngine() {
    if (this.scratchNode) return;
    const proc = this.ctx.createScriptProcessor(512, 0, 2);
    proc.onaudioprocess = (e) => {
      const outL = e.outputBuffer.getChannelData(0);
      const outR = e.outputBuffer.getChannelData(1);
      const n = outL.length;

      if (!this.scratchActive || !this.buffer) {
        outL.fill(0);
        outR.fill(0);
        return;
      }

      const buf = this.buffer;
      const ch0 = buf.getChannelData(0);
      const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch0;
      const len = ch0.length;
      const bufSr = buf.sampleRate;
      const ctxSr = this.ctx.sampleRate;
      const rateRatio = bufSr / ctxSr;
      const maxPos = len - 3;

      let trickFinished = false;
      let finishAction = null;

      for (let i = 0; i < n; i++) {
        let gateTarget = 1.0;

        if (this.scratchMode === 'manual') {
          // Overdamped vinyl platter follower: exact 1:1 displacement + silky Rekordbox inertia!
          const desiredVel = Math.max(-7.5, Math.min(7.5, this.scratchPendingSamples / 480));
          this.scratchVel += (desiredVel - this.scratchVel) * 0.048;
          this.scratchPendingSamples -= this.scratchVel;
          if (Math.abs(this.scratchPendingSamples) < 0.05 && Math.abs(this.scratchVel) < 0.004) {
            this.scratchPendingSamples = 0;
            this.scratchVel = 0;
          }
        } else if (this.scratchMode === 'trick' && this.activePlatterTrick) {
          const tr = this.activePlatterTrick;
          tr.elapsedSec += 1 / ctxSr;
          const p = Math.min(1, tr.elapsedSec / tr.durationSec);
          const beats = tr.elapsedSec / tr.spb;
          let targetVel = 0;

          if (tr.id === 'baby') {
            // Classic DJ Sonicko rhythmic Baby Scratch ("wikka-wikka" forward/back on beat)
            if (beats < 1.0) {
              targetVel = Math.sin(beats * Math.PI * 4) * 1.95 * tr.baseRate;
            } else {
              targetVel = Math.sin((beats - 1.0) * Math.PI * 8) * 2.35 * tr.baseRate;
            }
          } else if (tr.id === 'chirp') {
            // Battle DJ Chirp / 2-Click Flare: sharp fader cuts at platter turnarounds!
            const rawSin = Math.sin(beats * Math.PI * 6);
            targetVel = rawSin * 2.45 * tr.baseRate;
            gateTarget = Math.abs(rawSin) > 0.34 ? 1.0 : 0.0;
          } else if (tr.id === 'transform') {
            // DJ Sonicko Transformer Scratch ("t-t-t-t-taaa!"): pullback + rapid 1/16th fader chops
            const halfBeat = beats % 1.0;
            targetVel = (halfBeat < 0.5 ? -1.15 : 1.75) * tr.baseRate;
            const chop16 = Math.floor(beats * 8) % 2;
            gateTarget = chop16 === 0 ? 1.0 : 0.0;
          } else if (tr.id === 'backspin') {
            // Explosive Club Backspin with heavy Technics platter deceleration
            targetVel = -6.8 * Math.pow(1 - p, 2.15);
            if (p > 0.85) gateTarget = Math.max(0, (1 - p) / 0.15);
          } else if (tr.id === 'rewind') {
            // High-energy Rewind Pull-Up ("ZIIIP!") then slam back into beat
            if (p < 0.82) {
              const rp = p / 0.82;
              targetVel = -(3.2 + 3.4 * Math.sin(rp * Math.PI));
            } else {
              targetVel = tr.baseRate * 1.15;
            }
          } else if (tr.id === 'brake') {
            // Authentic Technics Power-Off Vinyl Brake deceleration
            targetVel = tr.baseRate * Math.pow(1 - p, 1.55);
            if (p > 0.92) gateTarget = Math.max(0, (1 - p) / 0.08);
          } else if (tr.id === 'spinup') {
            // Turntable Motor Spin-Up drop-in
            targetVel = tr.baseRate * (0.06 + 0.94 * Math.pow(p, 0.72));
          } else if (tr.id === 'sonicko') {
            // Signature 4-beat DJ Sonicko Battle Routine!
            if (beats < 1.0) {
              // Beat 1: Double Baby Scratch
              targetVel = Math.sin(beats * Math.PI * 4) * 2.15 * tr.baseRate;
            } else if (beats < 2.0) {
              // Beat 2: Fast Chirp Cuts
              const s = Math.sin((beats - 1.0) * Math.PI * 8);
              targetVel = s * 2.55 * tr.baseRate;
              gateTarget = Math.abs(s) > 0.36 ? 1.0 : 0.0;
            } else if (beats < 3.0) {
              // Beat 3: Stutter Transformer Pullback
              targetVel = -1.35 * tr.baseRate;
              gateTarget = (Math.floor((beats - 2.0) * 8) % 2 === 0) ? 1.0 : 0.0;
            } else {
              // Beat 4: Tear Forward Whip straight into the drop!
              const b4 = beats - 3.0;
              if (b4 < 0.45) {
                targetVel = 2.85 * tr.baseRate;
              } else if (b4 < 0.72) {
                targetVel = -1.8 * tr.baseRate;
                gateTarget = 0.0;
              } else {
                targetVel = tr.baseRate * 1.25;
              }
            }
          }

          // Smooth realistic vinyl inertia toward curve velocity
          this.scratchVel += (targetVel * rateRatio - this.scratchVel) * 0.085;

          if (p >= 1) {
            trickFinished = true;
            finishAction = tr;
            break;
          }
        }

        // Smooth click-free fader cut envelope (~1.2ms slew)
        this.scratchGate += (gateTarget - this.scratchGate) * 0.09;

        // Advance playhead (positive = forward, negative = reverse!)
        this.scratchPos += this.scratchVel;
        if (this.scratchPos < 1) {
          this.scratchPos = 1;
          if (this.scratchMode === 'manual') this.scratchPendingSamples = 0;
        } else if (this.scratchPos > maxPos) {
          this.scratchPos = maxPos;
          if (this.scratchMode === 'manual') this.scratchPendingSamples = 0;
        }

        // 4-point cubic Catmull-Rom interpolation for silky Rekordbox-quality vinyl pitch!
        const idx = Math.floor(this.scratchPos);
        const frac = this.scratchPos - idx;
        const i0 = Math.max(0, idx - 1);
        const i1 = idx;
        const i2 = Math.min(len - 1, idx + 1);
        const i3 = Math.min(len - 1, idx + 2);

        const cL = this.cubicInterp(ch0[i0], ch0[i1], ch0[i2], ch0[i3], frac);
        const cR = this.cubicInterp(ch1[i0], ch1[i1], ch1[i2], ch1[i3], frac);

        // Adaptive anti-aliasing vinyl warmth filter during fast scratches / backspins
        const spd = Math.abs(this.scratchVel);
        const lpAlpha = spd > 1.75 ? Math.max(0.24, 1.0 / (spd * 0.56)) : 0.92;
        this.scratchLpL += lpAlpha * (cL - this.scratchLpL);
        this.scratchLpR += lpAlpha * (cR - this.scratchLpR);

        // Speed-proportional gain ramp (silences cleanly at zero hand velocity -> zero DC pops!)
        const velEnv = spd < 0.012 ? 0 : Math.min(1.0, (spd - 0.012) / 0.11);
        const gain = velEnv * this.scratchGate;

        outL[i] = this.scratchLpL * gain;
        outR[i] = this.scratchLpR * gain;
      }

      // Sync live visual playhead & platter angle to exact scratch sample position!
      this.pausedOffset = Math.max(0, Math.min(this.duration - 0.02, this.scratchPos / bufSr));

      if (trickFinished && finishAction) {
        const resumePos = finishAction.returnToOrigin ? finishAction.originSec : this.pausedOffset;
        const shouldPlay = finishAction.resumePlay;
        this.activePlatterTrick = null;
        this.scratchActive = false;
        this.scratchMode = 'none';
        this.scratchGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.008);
        setTimeout(() => {
          if (shouldPlay) {
            this.startFrom(resumePos);
          } else {
            this.isPlaying = false;
            this.pausedOffset = resumePos;
          }
        }, 0);
      }
    };
    proc.connect(this.scratchGain);
    this.scratchNode = proc;
  }

  cubicInterp(y0, y1, y2, y3, t) {
    const a0 = -0.5 * y0 + 1.5 * y1 - 1.5 * y2 + 0.5 * y3;
    const a1 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
    const a2 = -0.5 * y0 + 0.5 * y2;
    const a3 = y1;
    return ((a0 * t + a1) * t + a2) * t + a3;
  }

  cancelScratchEngine() {
    if (this.transientScratchTimer) {
      clearTimeout(this.transientScratchTimer);
      this.transientScratchTimer = null;
    }
    this.activePlatterTrick = null;
    this.scratchActive = false;
    this.scratchMode = 'none';
    this.scratchVel = 0;
    this.scratchPendingSamples = 0;
    this.scratchGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.006);
  }

  beginScratch() {
    if (!this.buffer) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    this.ensureScratchEngine();
    if (this.transientScratchTimer) {
      clearTimeout(this.transientScratchTimer);
      this.transientScratchTimer = null;
    }
    const cur = this.currentTime;
    this.wasPlayingBeforeScratch = this.isPlaying || !!(this.activePlatterTrick && this.activePlatterTrick.resumePlay);
    this.activePlatterTrick = null;
    this.stopSourceOnly();
    this.isPlaying = false;
    this.pausedOffset = cur;

    this.scratching = true;
    this.scratchMode = 'manual';
    this.scratchPos = Math.max(1, Math.min(this.buffer.length - 3, cur * this.buffer.sampleRate));
    this.scratchVel = 0;
    this.scratchPendingSamples = 0;
    this.scratchGate = 1.0;
    this.scratchLpL = 0;
    this.scratchLpR = 0;
    this.scratchActive = true;
    this.scratchGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.006);
  }

  scrubBySeconds(deltaSec) {
    if (!this.buffer || !deltaSec) return;
    if (this.ctx.state === 'suspended') this.ctx.resume();

    // If user drags/spins jog while paused without touching capacitive top sensor, auto-enable Rekordbox vinyl sound!
    if (!this.scratchActive || this.scratchMode !== 'manual') {
      this.ensureScratchEngine();
      const cur = this.currentTime;
      this.scratchMode = 'manual';
      this.scratchPos = Math.max(1, Math.min(this.buffer.length - 3, cur * this.buffer.sampleRate));
      this.scratchVel = 0;
      this.scratchPendingSamples = 0;
      this.scratchGate = 1.0;
      this.scratchActive = true;
      this.scratchGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.006);
    }

    const deltaSamples = deltaSec * this.buffer.sampleRate;
    this.scratchPendingSamples = Math.max(-this.buffer.sampleRate * 1.2, Math.min(this.buffer.sampleRate * 1.2, this.scratchPendingSamples + deltaSamples));

    // If not formally holding platter (transient jog spin while paused), auto-settle cleanly after hand stops
    if (!this.scratching) {
      if (this.transientScratchTimer) clearTimeout(this.transientScratchTimer);
      this.transientScratchTimer = setTimeout(() => {
        this.transientScratchTimer = null;
        if (!this.scratching && this.scratchMode === 'manual') {
          this.scratchActive = false;
          this.scratchMode = 'none';
          this.scratchGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.012);
        }
      }, 220);
    }
  }

  endScratch() {
    if (!this.scratching) return;
    this.scratching = false;
    const resumeAt = this.pausedOffset;
    this.cancelScratchEngine();
    if (this.wasPlayingBeforeScratch) {
      this.startFrom(resumeAt);
    }
  }

  /**
   * Automatic Pro DJ Platter Tricks (DJ Sonicko hand moves & battle turntable routines):
   * 'baby' | 'chirp' | 'transform' | 'backspin' | 'rewind' | 'brake' | 'spinup' | 'sonicko'
   */
  triggerPlatterTrick(trickId) {
    if (!this.buffer) return false;
    if (this.ctx.state === 'suspended') this.ctx.resume();

    // Pressing the same active trick again cancels it cleanly back to play
    if (this.activePlatterTrick && this.activePlatterTrick.id === trickId) {
      const wasPlay = this.activePlatterTrick.resumePlay;
      const pos = this.pausedOffset;
      this.cancelScratchEngine();
      if (wasPlay) this.startFrom(pos);
      return false;
    }

    this.ensureScratchEngine();
    const cur = this.currentTime;
    const wasPlaying = this.isPlaying || !!(this.activePlatterTrick && this.activePlatterTrick.resumePlay);
    const bpm = this.effectiveBpm || 124;
    const spb = 60 / bpm;
    const baseRate = this.playbackRate;

    const specs = {
      baby:      { label: 'BABY',    dur: spb * 2.0, returnToOrigin: true,  resumePlay: true },
      chirp:     { label: 'CHIRP',   dur: spb * 2.0, returnToOrigin: true,  resumePlay: true },
      transform: { label: 'TRANSF',  dur: spb * 2.0, returnToOrigin: false, resumePlay: true },
      backspin:  { label: 'SPINBK',  dur: 1.15,      returnToOrigin: false, resumePlay: false },
      rewind:    { label: 'REWIND',  dur: Math.max(0.65, spb * 1.5), returnToOrigin: false, resumePlay: true },
      brake:     { label: 'BRAKE',   dur: 0.68,      returnToOrigin: false, resumePlay: false },
      spinup:    { label: 'SPIN-UP', dur: 0.55,      returnToOrigin: false, resumePlay: true },
      sonicko:   { label: 'SONICKO', dur: spb * 4.0, returnToOrigin: true,  resumePlay: true }
    };
    const spec = specs[trickId];
    if (!spec) return false;

    this.stopSourceOnly();
    this.isPlaying = false;
    this.cuePreviewing = false;
    this.hotCuePreviewIdx = -1;
    this.scratching = false;
    this.pausedOffset = cur;

    this.scratchPos = Math.max(1, Math.min(this.buffer.length - 3, cur * this.buffer.sampleRate));
    this.scratchVel = wasPlaying ? baseRate * (this.buffer.sampleRate / this.ctx.sampleRate) : 0;
    this.scratchPendingSamples = 0;
    this.scratchGate = 1.0;
    this.scratchLpL = 0;
    this.scratchLpR = 0;

    this.activePlatterTrick = {
      id: trickId,
      label: spec.label,
      durationSec: spec.dur,
      elapsedSec: 0,
      spb,
      baseRate,
      originSec: cur,
      returnToOrigin: spec.returnToOrigin,
      resumePlay: spec.resumePlay
    };
    this.scratchMode = 'trick';
    this.scratchActive = true;
    this.scratchGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.005);
    return true;
  }

  pressHotCue(index) {
    if (!this.buffer || index < 0 || index >= 8) return;
    const cue = this.hotCues[index];
    if (!cue.isSet) {
      cue.isSet = true;
      cue.timeSec = this.currentTime;
      return;
    }
    if (this.isPlaying && !this.cuePreviewing && this.hotCuePreviewIdx < 0) {
      // Deck already playing -> jump seamlessly and keep playing
      this.startFrom(cue.timeSec);
    } else {
      // Deck paused -> momentary Hot Cue gate preview ONLY while held (NOT a latched Start!)
      this.cuePreviewing = false;
      this.hotCuePreviewIdx = index;
      this.startFrom(cue.timeSec);
    }
  }

  releaseHotCue(index) {
    if (this.hotCuePreviewIdx !== index) return;
    this.hotCuePreviewIdx = -1;
    this.stopSourceOnly();
    this.isPlaying = false;
    const cue = this.hotCues[index];
    this.pausedOffset = cue && cue.isSet ? cue.timeSec : this.pausedOffset;
  }

  triggerHotCue(index) {
    this.pressHotCue(index);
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

    if (this.isPlaying) {
      if (this.activePlayBackend === 'media') {
        if (beats < 1) {
          this.startFrom(cur);
        } else {
          this.startMediaLoopWatcher();
        }
      } else if (this.source) {
        this.source.loop = true;
        this.source.loopStart = this.loopStartSec;
        this.source.loopEnd = this.loopEndSec;
      }
    }
  }

  exitLoop() {
    const cur = this.currentTime;
    this.loopActive = false;
    if (this.mediaLoopTimer) {
      clearInterval(this.mediaLoopTimer);
      this.mediaLoopTimer = null;
    }
    if (this.isPlaying && this.source) {
      if (this.mediaBlobUrl) {
        this.startFrom(cur);
      } else {
        this.source.loop = this.repeatEnabled;
        this.playStartOffset = cur;
        this.playStartCtxTime = this.ctx.currentTime;
      }
    }
  }

  halveLoop() {
    if (!this.loopActive) return;
    const nextB = Math.max(0.25, this.loopBeats / 2);
    const newLen = (this.loopEndSec - this.loopStartSec) / 2;
    if (newLen >= 0.06) {
      this.loopBeats = nextB;
      this.loopEndSec = this.loopStartSec + newLen;
      if (this.isPlaying && this.activePlayBackend === 'media' && nextB < 1) {
        this.startFrom(this.currentTime);
      } else if (this.isPlaying && this.source) {
        this.source.loopEnd = this.loopEndSec;
      }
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

  startLoopRoll(beats) {
    if (!this.buffer) return;
    const cur = this.currentTime;
    if (!this.rollActive) {
      this.rollOriginTrackSec = cur;
      this.rollOriginCtxTime = this.ctx.currentTime;
      this.rollWasPlaying = this.isPlaying;
    }
    const bpm = (this.analysis && this.analysis.bpm) || 124;
    const spb = 60 / bpm;
    const len = Math.max(0.035, spb * beats);
    this.loopBeats = beats;
    this.loopStartSec = cur;
    this.loopEndSec = Math.min(this.duration - 0.02, cur + len);
    this.loopActive = true;
    this.rollActive = true;
    this.startFrom(cur);
  }

  endLoopRoll() {
    if (!this.rollActive) return;
    this.rollActive = false;
    const elapsed = (this.ctx.currentTime - this.rollOriginCtxTime) * this.playbackRate;
    const slipPos = Math.max(0, Math.min(this.duration - 0.02, this.rollOriginTrackSec + (this.rollWasPlaying ? elapsed : 0)));
    this.loopActive = false;
    if (this.rollWasPlaying) {
      this.startFrom(slipPos);
    } else {
      this.pause();
      this.pausedOffset = slipPos;
    }
  }

  beatJump(beats) {
    if (!this.buffer) return;
    const bpm = (this.analysis && this.analysis.bpm) || 124;
    const spb = 60 / bpm;
    this.seekTo(this.currentTime + beats * spb);
  }

  startTransGate(beatDiv) {
    this.stopTransGate();
    const bpm = this.effectiveBpm || 124;
    const hz = Math.max(0.5, Math.min(32, (bpm / 60) / Math.max(0.0625, beatDiv)));
    const now = this.ctx.currentTime;

    const osc = this.ctx.createOscillator();
    osc.type = 'square';
    osc.frequency.setValueAtTime(hz, now);

    const mod = this.ctx.createGain();
    mod.gain.setValueAtTime(0.5, now);

    this.transGateNode.gain.cancelScheduledValues(now);
    this.transGateNode.gain.setValueAtTime(0.5, now);
    osc.connect(mod);
    mod.connect(this.transGateNode.gain);
    osc.start(now);

    this.transOsc = osc;
    this.transGainMod = mod;
    this.transActive = true;
  }

  stopTransGate() {
    if (this.transOsc) {
      try { this.transOsc.stop(); this.transOsc.disconnect(); } catch {}
      this.transOsc = null;
    }
    if (this.transGainMod) {
      try { this.transGainMod.disconnect(); } catch {}
      this.transGainMod = null;
    }
    const now = this.ctx.currentTime;
    this.transGateNode.gain.cancelScheduledValues(now);
    this.transGateNode.gain.setTargetAtTime(1.0, now, 0.006);
    this.transActive = false;
  }

  saveTrackSnapshot() {
    if (!this.buffer) return null;
    return {
      buffer: this.buffer,
      meta: this.meta,
      analysis: this.analysis,
      coverImage: this.coverImage,
      coverUrl: this.coverUrl,
      timeSec: this.currentTime,
      wasPlaying: this.isPlaying,
      pitchPercent: this.pitchPercent,
      hotCues: this.hotCues.map((c) => ({ ...c }))
    };
  }

  restoreTrackSnapshot(snap) {
    if (!snap || !snap.buffer) return false;
    // Preserve existing coverUrl without revoking it during restore
    const prevImg = snap.coverImage || null;
    const prevUrl = snap.coverUrl || null;
    this.coverUrl = null;
    this.loadBuffer(snap.buffer, snap.meta, snap.analysis, null);
    this.coverUrl = prevUrl;
    this.coverImage = prevImg;
    this.hotCues = snap.hotCues.map((c) => ({ ...c }));
    this.pitchPercent = snap.pitchPercent || 0;
    this.isScratchBankLoaded = false;
    if (snap.wasPlaying) {
      this.startFrom(snap.timeSec || 0);
    } else {
      this.pausedOffset = snap.timeSec || 0;
    }
    return true;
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

  setStem(stemName, active) {
    this.stemState[stemName] = !!active;
    const t = this.ctx.currentTime;
    this.stemBassFilter.gain.setTargetAtTime(this.stemState.bass ? 0 : -34, t, 0.02);
    this.stemVocalFilter.gain.setTargetAtTime(this.stemState.vocal ? 0 : -28, t, 0.02);
    this.stemInstFilter.gain.setTargetAtTime(this.stemState.inst ? 0 : -30, t, 0.02);
  }

  setFxSlot(slotIdx, opts) {
    if (slotIdx < 0 || slotIdx >= this.fxSlots.length) return;
    const bpm = this.effectiveBpm || 124;
    this.fxSlots[slotIdx].configure({ ...opts, bpm });
  }

  updateEchoTime() {
    const bpm = this.effectiveBpm || 124;
    for (const slot of this.fxSlots) {
      if (slot.enabled && slot.type !== 'off') {
        slot.updateLiveParameters(bpm);
      }
    }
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

    this.deck1 = new DjDeck(1, this.ctx, this.mixBus);
    this.deck2 = new DjDeck(2, this.ctx, this.mixBus);

    // Pre-Fader Headphone Cue Bus (Outputs 3-4 on 4-channel controllers like Pioneer DDJ-REV1)
    this.headphoneCue1 = false;
    this.headphoneCue2 = false;
    this.headphoneMasterCue = true;
    this.headphoneLevel = 0.85;
    this.is4ChannelAudio = false;

    this.cueGate1 = this.ctx.createGain();
    this.cueGate1.gain.value = 0;
    this.cueGate2 = this.ctx.createGain();
    this.cueGate2.gain.value = 0;
    this.masterCueGate = this.ctx.createGain();
    this.masterCueGate.gain.value = 1.0;

    this.headphoneGain = this.ctx.createGain();
    this.headphoneGain.gain.value = this.headphoneLevel;

    this.deck1.cueTapNode.connect(this.cueGate1);
    this.deck2.cueTapNode.connect(this.cueGate2);
    this.masterAnalyser.connect(this.masterCueGate);
    this.cueGate1.connect(this.headphoneGain);
    this.cueGate2.connect(this.headphoneGain);
    this.masterCueGate.connect(this.headphoneGain);

    this.outputMerger = null;
    this.revCtx = null;
    this.revTapNode = null;
    this.revTapSilent = null;
    this.revPlayNode = null;
    this.rev1DeviceLabel = null;
    this.rev1Connecting = false;
    this.configureOutputRouting();

    this.crossfader = 0; // -1..+1
    this.crossfaderCurve = 'smooth';
    this.applyCrossfader();

    // Sampler SP-6
    this.samplerGain = this.ctx.createGain();
    this.samplerGain.gain.value = 0.85;
    this.samplerGain.connect(this.mixBus);
    this.samplerPads = this.buildDefaultSamplerPads();
    this.activeSamplerSources = [];
    this.scratchBankCache = new Map();

    // Live WAV Recorder (ScriptProcessor PCM capture for reliable lossless WAV on Mac & Win)
    this.isRecording = false;
    this.recStartMs = 0;
    this.recChunksL = [];
    this.recChunksR = [];
    this.recNode = null;
  }

  async ensureResumed() {
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    if (this.revCtx && this.revCtx.state === 'suspended') {
      try { await this.revCtx.resume(); } catch {}
    }
    if (!this.is4ChannelAudio && !this.revCtx && (this.ctx.destination.maxChannelCount || 2) >= 4) {
      this.configureOutputRouting();
    }
  }

  /**
   * Automatically routes Master (Ch 1-2) + Pre-Fader Headphones CUE (Ch 3-4) to Pioneer DDJ-REV1!
   * Works EVEN WHEN macOS Default Output stays on MacBook Speakers ("Use Laptop Speakers" mode!).
   */
  async enableRev1Headphones(allowPermissionPrompt = false) {
    if (this.is4ChannelAudio) return { ok: true, mode: this.revCtx ? 'dual-sink' : 'direct-4ch', label: this.rev1DeviceLabel || 'DDJ-REV1 (4ch)' };
    if (this.rev1Connecting) return { ok: false, reason: 'busy' };

    // Case 1: macOS default output is already 4+ channels (e.g. DDJ-REV1 selected as System Output)
    if ((this.ctx.destination.maxChannelCount || 2) >= 4) {
      this.configureOutputRouting();
      if (this.is4ChannelAudio) {
        return { ok: true, mode: 'direct-4ch', label: 'Salida Directa 4ch' };
      }
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
      return { ok: false, reason: 'no-media-devices' };
    }

    this.rev1Connecting = true;
    try {
      let devs = await navigator.mediaDevices.enumerateDevices();
      let revOut = devs.find((d) => d.kind === 'audiooutput' && /DDJ|REV1|Pioneer|AlphaTheta/i.test(d.label || ''));

      // Chrome hides non-default audiooutput labels until getUserMedia({ audio: true }) has been granted once
      const labelsHidden = !devs.some((d) => d.kind === 'audiooutput' && d.label && d.label.length > 0);
      if (!revOut && labelsHidden && allowPermissionPrompt && navigator.mediaDevices.getUserMedia) {
        try {
          const tmpStream = await navigator.mediaDevices.getUserMedia({ audio: true });
          tmpStream.getTracks().forEach((tr) => tr.stop());
          devs = await navigator.mediaDevices.enumerateDevices();
          revOut = devs.find((d) => d.kind === 'audiooutput' && /DDJ|REV1|Pioneer|AlphaTheta/i.test(d.label || ''));
        } catch {
          return { ok: false, reason: 'permission-denied' };
        }
      }

      if (!revOut || !revOut.deviceId) {
        const foundLabels = devs.filter((d) => d.kind === 'audiooutput').map((d) => d.label || '(sin nombre)').join(', ');
        return { ok: false, reason: labelsHidden ? 'needs-permission' : `device-not-found (${foundLabels || 'ninguna salida'})` };
      }

      await this.setupRev1DualSink(revOut.deviceId, revOut.label || 'DDJ-REV1');
      return { ok: true, mode: 'dual-sink', label: this.rev1DeviceLabel };
    } catch (err) {
      return { ok: false, reason: err && err.message ? err.message : String(err) };
    } finally {
      this.rev1Connecting = false;
    }
  }

  async setupRev1DualSink(deviceId, label) {
    this.teardownRev1DualSink();

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    let revCtx;
    try {
      revCtx = new AudioCtx({ sinkId: deviceId });
    } catch {
      revCtx = new AudioCtx();
      if (typeof revCtx.setSinkId === 'function') {
        await revCtx.setSinkId(deviceId);
      } else {
        try { await revCtx.close(); } catch {}
        throw new Error('Tu navegador no soporta AudioContext.setSinkId');
      }
    }

    if (revCtx.state === 'suspended') {
      await revCtx.resume();
    }

    const revDest = revCtx.destination;
    const revMaxCh = revDest.maxChannelCount || 2;
    const outChCount = revMaxCh >= 4 ? 4 : 2;
    try {
      revDest.channelCount = outChCount;
      revDest.channelCountMode = 'explicit';
      revDest.channelInterpretation = 'discrete';
    } catch {}

    // Lock-free 4-channel PCM ring buffer (Master L/R + Headphone Cue L/R)
    const RING = 4096;
    const MASK = RING - 1;
    const ringML = new Float32Array(RING);
    const ringMR = new Float32Array(RING);
    const ringHL = new Float32Array(RING);
    const ringHR = new Float32Array(RING);
    let wPos = 0;
    let rPos = 0;

    // Producer in primary AudioContext (taps Master + Pre-Fader Headphone Cue without leaking into MacBook speakers!)
    const splitM = this.ctx.createChannelSplitter(2);
    const splitH = this.ctx.createChannelSplitter(2);
    const tapMerger = this.ctx.createChannelMerger(4);
    this.masterAnalyser.connect(splitM);
    this.headphoneGain.connect(splitH);
    splitM.connect(tapMerger, 0, 0);
    splitM.connect(tapMerger, 1, 1);
    splitH.connect(tapMerger, 0, 2);
    splitH.connect(tapMerger, 1, 3);

    // IMPORTANT: Do NOT set .channelCount/.channelCountMode on ScriptProcessorNode (throws NotSupportedError in Chrome!)
    const tapProc = this.ctx.createScriptProcessor(512, 4, 2);
    tapProc.onaudioprocess = (e) => {
      const iML = e.inputBuffer.getChannelData(0);
      const iMR = e.inputBuffer.getChannelData(1);
      const iHL = e.inputBuffer.getChannelData(2);
      const iHR = e.inputBuffer.getChannelData(3);
      const n = iML.length;
      for (let i = 0; i < n; i++) {
        const idx = wPos & MASK;
        ringML[idx] = iML[i];
        ringMR[idx] = iMR[i];
        ringHL[idx] = iHL[i];
        ringHR[idx] = iHR[i];
        wPos++;
      }
      if (wPos - rPos > 3072) rPos = wPos - 1024;
    };

    const silentKeepAlive = this.ctx.createGain();
    silentKeepAlive.gain.value = 0;
    tapMerger.connect(tapProc);
    tapProc.connect(silentKeepAlive);
    silentKeepAlive.connect(this.ctx.destination);

    // Consumer in DDJ-REV1 AudioContext (outputs Ch 1-2 Master RCA + Ch 3-4 3.5mm Headphones!)
    const playProc = revCtx.createScriptProcessor(512, 0, outChCount);
    playProc.onaudioprocess = (e) => {
      const n = e.outputBuffer.length;
      const avail = wPos - rPos;
      if (avail > 2560) rPos = wPos - 1024;
      if (wPos - rPos < n) {
        for (let c = 0; c < outChCount; c++) e.outputBuffer.getChannelData(c).fill(0);
        return;
      }
      if (outChCount >= 4) {
        const o0 = e.outputBuffer.getChannelData(0);
        const o1 = e.outputBuffer.getChannelData(1);
        const o2 = e.outputBuffer.getChannelData(2);
        const o3 = e.outputBuffer.getChannelData(3);
        for (let i = 0; i < n; i++) {
          const idx = rPos & MASK;
          o0[i] = ringML[idx];
          o1[i] = ringMR[idx];
          o2[i] = ringHL[idx];
          o3[i] = ringHR[idx];
          rPos++;
        }
      } else {
        const o0 = e.outputBuffer.getChannelData(0);
        const o1 = e.outputBuffer.getChannelData(1);
        for (let i = 0; i < n; i++) {
          const idx = rPos & MASK;
          o0[i] = ringHL[idx];
          o1[i] = ringHR[idx];
          rPos++;
        }
      }
    };
    playProc.connect(revDest);

    this.revCtx = revCtx;
    this.revTapNode = tapProc;
    this.revTapSilent = silentKeepAlive;
    this.revPlayNode = playProc;
    this.rev1DeviceLabel = `${label} (${outChCount}ch)`;
    this.is4ChannelAudio = true;
  }

  teardownRev1DualSink() {
    if (this.revTapNode) { try { this.revTapNode.disconnect(); } catch {} this.revTapNode = null; }
    if (this.revTapSilent) { try { this.revTapSilent.disconnect(); } catch {} this.revTapSilent = null; }
    if (this.revPlayNode) { try { this.revPlayNode.disconnect(); } catch {} this.revPlayNode = null; }
    if (this.revCtx) { try { this.revCtx.close(); } catch {} this.revCtx = null; }
  }

  async tryAutoSelect4ChDevice() {
    const res = await this.enableRev1Headphones(false);
    return !!res.ok;
  }

  setMasterVolume(v) {
    this.masterGain.gain.setTargetAtTime(Math.max(0, Math.min(1.6, v)), this.ctx.currentTime, 0.015);
  }

  configureOutputRouting() {
    const dest = this.ctx.destination;
    const maxCh = dest.maxChannelCount || 2;

    try { this.masterAnalyser.disconnect(dest); } catch {}
    if (this.outputMerger) {
      try { this.outputMerger.disconnect(); } catch {}
      this.outputMerger = null;
    }

    if (maxCh >= 4) {
      try {
        dest.channelCount = 4;
        dest.channelCountMode = 'explicit';
        dest.channelInterpretation = 'discrete';

        const splitM = this.ctx.createChannelSplitter(2);
        const splitH = this.ctx.createChannelSplitter(2);
        const merger = this.ctx.createChannelMerger(4);

        this.masterAnalyser.connect(splitM);
        this.headphoneGain.connect(splitH);

        // Ch 1-2 (0,1): Master RCA Out | Ch 3-4 (2,3): Headphone 3.5mm Out on DDJ-REV1
        splitM.connect(merger, 0, 0);
        splitM.connect(merger, 1, 1);
        splitH.connect(merger, 0, 2);
        splitH.connect(merger, 1, 3);
        merger.connect(dest);

        this.outputMerger = merger;
        this.is4ChannelAudio = true;
        return true;
      } catch {}
    }

    this.is4ChannelAudio = false;
    this.masterAnalyser.connect(dest);
    return false;
  }

  setHeadphoneCue(deckNum, enabled) {
    if (deckNum === 1) this.headphoneCue1 = !!enabled;
    else if (deckNum === 2) this.headphoneCue2 = !!enabled;
    this.updateHeadphoneMix();
  }

  toggleHeadphoneCue(deckNum) {
    if (!this.is4ChannelAudio && (this.ctx.destination.maxChannelCount || 2) >= 4) {
      this.configureOutputRouting();
    }
    if (deckNum === 1) this.headphoneCue1 = !this.headphoneCue1;
    else if (deckNum === 2) this.headphoneCue2 = !this.headphoneCue2;
    this.updateHeadphoneMix();
    return deckNum === 1 ? this.headphoneCue1 : this.headphoneCue2;
  }

  toggleMasterHeadphoneCue() {
    this.headphoneMasterCue = !this.headphoneMasterCue;
    this.updateHeadphoneMix();
    return this.headphoneMasterCue;
  }

  setHeadphoneLevel(v) {
    this.headphoneLevel = Math.max(0, Math.min(1.5, v));
    this.headphoneGain.gain.setTargetAtTime(this.headphoneLevel, this.ctx.currentTime, 0.015);
  }

  updateHeadphoneMix() {
    const t = this.ctx.currentTime;
    const anyDeckCue = this.headphoneCue1 || this.headphoneCue2;
    this.cueGate1.gain.setTargetAtTime(this.headphoneCue1 ? 1.0 : 0.0, t, 0.012);
    this.cueGate2.gain.setTargetAtTime(this.headphoneCue2 ? 1.0 : 0.0, t, 0.012);
    // Gently duck Master in headphones when a Deck CUE is active so the cued track cuts through clearly!
    const masterAmt = this.headphoneMasterCue ? (anyDeckCue ? 0.55 : 1.0) : 0.0;
    this.masterCueGate.gain.setTargetAtTime(masterAmt, t, 0.012);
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

  getBeatMatchInfo() {
    const d1 = this.deck1;
    const d2 = this.deck2;
    const bothLoaded = d1.hasTrack && d2.hasTrack;
    const bothPlaying = d1.isPlaying && d2.isPlaying;
    if (!bothLoaded) {
      return {
        bothLoaded: false,
        bothPlaying: false,
        status: 'idle',
        bpm1: d1.effectiveBpm || 0,
        bpm2: d2.effectiveBpm || 0,
        bpmDiff: 0,
        bpmMatched: false,
        phaseDiff: 0,
        phaseAbs: 0,
        guidance: 'Carga 2 pistas para monitor de mezcla'
      };
    }

    const bpm1 = d1.effectiveBpm || 0;
    const bpm2 = d2.effectiveBpm || 0;
    let effBpm2 = bpm2;
    if (bpm1 > 0 && bpm2 > 0) {
      if (Math.abs(bpm1 - bpm2 * 2) < Math.abs(bpm1 - bpm2)) effBpm2 = bpm2 * 2;
      else if (Math.abs(bpm1 - bpm2 * 0.5) < Math.abs(bpm1 - bpm2)) effBpm2 = bpm2 * 0.5;
    }
    const signedBpmDiff = effBpm2 - bpm1; // + means D2 faster than D1
    const bpmDiff = Math.abs(signedBpmDiff);
    const bpmMatched = bpmDiff <= 0.25;

    const p1 = d1.getBeatPhase();
    const p2 = d2.getBeatPhase();
    let phaseDiff = 0;
    if (p1 && p2) {
      phaseDiff = p2.phase - p1.phase;
      if (phaseDiff > 0.5) phaseDiff -= 1;
      if (phaseDiff < -0.5) phaseDiff += 1;
    }
    const phaseAbs = Math.abs(phaseDiff);

    if (!bothPlaying) {
      if (bpmMatched) {
        return {
          bothLoaded: true, bothPlaying: false, status: 'bpm_ok',
          bpm1, bpm2, bpmDiff, signedBpmDiff, bpmMatched: true, phaseDiff, phaseAbs,
          guidance: `✓ MISMO BPM (${bpm1.toFixed(1)})`
        };
      }
      const dir = signedBpmDiff > 0 ? `D2 +${bpmDiff.toFixed(1)}` : `D2 -${bpmDiff.toFixed(1)}`;
      return {
        bothLoaded: true, bothPlaying: false, status: 'bpm_mismatch',
        bpm1, bpm2, bpmDiff, signedBpmDiff, bpmMatched: false, phaseDiff, phaseAbs,
        guidance: `BPM ≠ (${dir})`
      };
    }

    // Both decks actively playing! Evaluate real-time BPM + Kick Phase alignment
    if (bpmMatched && phaseAbs <= 0.10) {
      return {
        bothLoaded: true, bothPlaying: true, status: 'locked',
        bpm1, bpm2, bpmDiff, signedBpmDiff, bpmMatched: true, phaseDiff, phaseAbs,
        guidance: `✓ BASES CUADRADAS (${bpm1.toFixed(1)} BPM)`
      };
    }
    if (bpmDiff > 0.55) {
      const tip = signedBpmDiff > 0 ? `BAJA BPM D2 (-${bpmDiff.toFixed(1)})` : `SUBE BPM D2 (+${bpmDiff.toFixed(1)})`;
      return {
        bothLoaded: true, bothPlaying: true, status: 'clash',
        bpm1, bpm2, bpmDiff, signedBpmDiff, bpmMatched: false, phaseDiff, phaseAbs,
        guidance: `⚠ DESCUADRADO • ${tip}`
      };
    }
    if (phaseAbs <= 0.20) {
      const nudgeTip = phaseDiff > 0 ? '◀ ATRASA D2' : 'ADELANTA D2 ▶';
      return {
        bothLoaded: true, bothPlaying: true, status: 'drift',
        bpm1, bpm2, bpmDiff, signedBpmDiff, bpmMatched, phaseDiff, phaseAbs,
        guidance: `DESFASE LEVE • ${nudgeTip}`
      };
    }
    const clashTip = phaseDiff > 0 ? '◀ ATRASA D2' : 'ADELANTA D2 ▶';
    return {
      bothLoaded: true, bothPlaying: true, status: 'clash',
      bpm1, bpm2, bpmDiff, signedBpmDiff, bpmMatched, phaseDiff, phaseAbs,
      guidance: `⚠ BASES NO CUADRAN • ${clashTip}`
    };
  }

  async decodeArrayBuffer(arrayBuffer, meta) {
    const cover = TrackAnalyzer.extractAlbumArt(arrayBuffer);
    const audioBuffer = await this.ctx.decodeAudioData(arrayBuffer.slice(0));
    const analysis = TrackAnalyzer.analyzeAudioBuffer(audioBuffer);
    return { audioBuffer, analysis, meta, cover };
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

  getScratchBankTrack(slotIdx) {
    const idx = Math.max(0, Math.min(7, slotIdx));
    if (this.scratchBankCache.has(idx)) return this.scratchBankCache.get(idx);

    const sr = this.ctx.sampleRate;
    const defs = [
      {
        name: 'SCRATCH "AAAHH"',
        bpm: 100,
        key: '8A',
        color: '#ef4444',
        sec: 3.6,
        fn: (L, R, len, s) => {
          // Classic formant-rich vocal "Aaaahhh" scratch tone
          for (let i = 0; i < len; i++) {
            const t = i / s;
            const env = Math.min(1, t / 0.02) * (t > 3.2 ? Math.max(0, (3.6 - t) / 0.4) : 1);
            const f0 = 165 * (1 + 0.008 * Math.sin(2 * Math.PI * 5.2 * t));
            const saw = 2 * ((t * f0) - Math.floor(0.5 + t * f0));
            const form1 = Math.sin(2 * Math.PI * 730 * t) * 0.45;
            const form2 = Math.sin(2 * Math.PI * 1090 * t) * 0.35;
            const form3 = Math.sin(2 * Math.PI * 2440 * t) * 0.18;
            const grit = (Math.random() * 2 - 1) * 0.07;
            const v = Math.tanh((saw * 0.45 + (form1 + form2 + form3) * (0.6 + 0.4 * saw) + grit) * 1.45) * env * 0.82;
            L[i] = R[i] = v;
          }
        }
      },
      {
        name: 'SCRATCH "FRESH"',
        bpm: 100,
        key: '5A',
        color: '#f59e0b',
        sec: 2.6,
        fn: (L, R, len, s) => {
          // Crisp "Fff-resh!" attack + harmonic scratch tail
          for (let i = 0; i < len; i++) {
            const t = i / s;
            const noise = Math.random() * 2 - 1;
            const attack = t < 0.14 ? noise * (1 - t / 0.14) * 0.85 : 0;
            const bodyEnv = t >= 0.08 ? Math.exp(-(t - 0.08) * 1.4) : 0;
            const f0 = 210 * Math.exp(-t * 0.25);
            const tone = Math.sin(2 * Math.PI * f0 * t) * 0.45 + Math.sin(2 * Math.PI * 660 * t) * 0.35 + Math.sin(2 * Math.PI * 1720 * t) * 0.22;
            const tail = t > 0.45 && t < 0.72 ? noise * 0.35 * Math.sin(((t - 0.45) / 0.27) * Math.PI) : 0;
            const v = Math.tanh((attack + tone * bodyEnv + tail) * 1.6) * 0.84;
            L[i] = R[i] = v;
          }
        }
      },
      {
        name: 'AIRHORN SCRATCH',
        bpm: 128,
        key: '9A',
        color: '#ec4899',
        sec: 2.0,
        fn: (L, R, len, s) => {
          const fs = [466.16, 587.33, 698.46, 932.33];
          for (let i = 0; i < len; i++) {
            const t = i / s;
            const pb = t < 0.05 ? 0.88 + 0.12 * (t / 0.05) : 1;
            const env = Math.min(1, t / 0.015) * (t > 1.5 ? Math.max(0, (2.0 - t) / 0.5) : 1);
            let v = 0;
            for (const f of fs) {
              const ff = f * pb;
              v += (2 * ((t * ff) - Math.floor(0.5 + t * ff))) * 0.24 + Math.sin(2 * Math.PI * ff * t) * 0.12;
            }
            L[i] = R[i] = Math.tanh(v * 1.8) * env * 0.76;
          }
        }
      },
      {
        name: '808 BASS SCRATCH',
        bpm: 100,
        key: '1A',
        color: '#10b981',
        sec: 2.2,
        fn: (L, R, len, s) => {
          let ph = 0;
          for (let i = 0; i < len; i++) {
            const t = i / s;
            ph += (2 * Math.PI * (48 + 160 * Math.exp(-t * 22))) / s;
            L[i] = R[i] = Math.tanh(Math.sin(ph) * 1.9) * Math.exp(-t * 1.5) * 0.9;
          }
        }
      },
      {
        name: 'DUB SIREN',
        bpm: 120,
        key: '4A',
        color: '#06b6d4',
        sec: 2.8,
        fn: (L, R, len, s) => {
          let ph = 0;
          for (let i = 0; i < len; i++) {
            const t = i / s;
            const f = 520 + 280 * Math.sin(2 * Math.PI * 3.8 * t);
            ph += (2 * Math.PI * f) / s;
            const env = Math.min(1, t / 0.02) * (t > 2.3 ? Math.max(0, (2.8 - t) / 0.5) : 1);
            L[i] = R[i] = Math.tanh(Math.sin(ph) * 1.5) * env * 0.7;
          }
        }
      },
      {
        name: 'HIP-HOP BRASS STAB',
        bpm: 96,
        key: '7A',
        color: '#8b5cf6',
        sec: 2.0,
        fn: (L, R, len, s) => {
          const fs = [146.83, 220.0, 261.63, 329.63, 440.0];
          for (let i = 0; i < len; i++) {
            const t = i / s;
            const env = Math.min(1, t / 0.012) * Math.exp(-t * 2.1);
            let v = 0;
            for (const f of fs) v += (2 * ((t * f) - Math.floor(0.5 + t * f))) * 0.22;
            L[i] = R[i] = Math.tanh(v * 1.5) * env * 0.8;
          }
        }
      },
      {
        name: 'VINYL RISER FX',
        bpm: 124,
        key: '10A',
        color: '#38bdf8',
        sec: 2.8,
        fn: (L, R, len, s) => {
          let ph = 0;
          for (let i = 0; i < len; i++) {
            const t = i / s;
            const p = t / 2.8;
            ph += (2 * Math.PI * 160 * Math.pow(14, p)) / s;
            L[i] = R[i] = (Math.sin(ph) * 0.55 + (Math.random() * 2 - 1) * 0.28) * Math.min(1, p * 1.3) * 0.72;
          }
        }
      },
      {
        name: 'SCRATCH BREAK 100',
        bpm: 100,
        key: '6A',
        color: '#f97316',
        sec: 4.8,
        fn: (L, R, len, s) => {
          const spb = 60 / 100;
          for (let i = 0; i < len; i++) {
            const t = i / s;
            const beat = t / spb;
            const bIdx = Math.floor(beat) % 4;
            const bf = beat - Math.floor(beat);
            let v = 0;
            if (bIdx === 0 || (bIdx === 2 && bf > 0.5) || bIdx === 2) {
              const kt = bf * spb;
              if (kt < 0.22) v += Math.sin(2 * Math.PI * (48 + 120 * Math.exp(-kt * 30)) * kt) * Math.exp(-kt * 14) * 0.85;
            }
            if (bIdx === 1 || bIdx === 3) {
              const st = bf * spb;
              if (st < 0.18) v += ((Math.random() * 2 - 1) * 0.65 + Math.sin(2 * Math.PI * 190 * st) * 0.35) * Math.exp(-st * 20) * 0.8;
            }
            const h = (beat * 2) % 1;
            v += (Math.random() * 2 - 1) * Math.exp(-h * 22) * 0.2;
            L[i] = R[i] = Math.tanh(v * 1.3) * 0.86;
          }
        }
      }
    ];

    const def = defs[idx];
    const len = Math.floor(sr * def.sec);
    const buf = this.ctx.createBuffer(2, len, sr);
    def.fn(buf.getChannelData(0), buf.getChannelData(1), len, sr);
    const analysis = TrackAnalyzer.analyzeAudioBuffer(buf, def.bpm, { key: def.key, color: def.color });
    const entry = {
      audioBuffer: buf,
      analysis,
      meta: {
        song: `[SCRATCH BANK ${idx + 1}] ${def.name}`,
        artist: 'Scratch Bank',
        filename: `scratch_bank_${idx + 1}.wav`,
        bpm: def.bpm,
        key: def.key,
        keyColor: def.color
      }
    };
    this.scratchBankCache.set(idx, entry);
    return entry;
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
