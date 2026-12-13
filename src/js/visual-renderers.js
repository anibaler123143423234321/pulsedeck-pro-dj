// PulseDeck Pro — 60 FPS Canvas Visual Renderers
// Iconic vertical dual RGB waveforms, horizontal overview stripes, crisp white spinning platters & LED meters.

function freqColorRgb(low, mid, high) {
  // Classic DJ RGB spectral coloring:
  // Heavy sub/bass -> crimson/coral-red, mids -> amber/emerald, highs -> electric cyan/blue/violet
  const sum = low * 1.15 + mid * 1.45 + high * 2.1 + 1e-5;
  const rN = (low * 1.35 + mid * 0.55) / sum;
  const gN = (mid * 1.35 + high * 0.45) / sum;
  const bN = (high * 1.95 + low * 0.35) / sum;

  const r = Math.max(40, Math.min(255, Math.round(rN * 320)));
  const g = Math.max(38, Math.min(245, Math.round(gN * 290)));
  const b = Math.max(55, Math.min(255, Math.round(bN * 330)));
  return `rgb(${r},${g},${b})`;
}

function formatTenths(sec) {
  if (!isFinite(sec) || sec < 0) sec = 0;
  const mins = Math.floor(sec / 60);
  const rem = sec - mins * 60;
  const wholeSec = Math.floor(rem);
  const tenths = Math.floor((rem - wholeSec) * 10);
  return `${String(mins).padStart(2, '0')}:${String(wholeSec).padStart(2, '0')}.${tenths}`;
}

function syncCanvasDpi(canvas) {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  const targetW = Math.max(10, Math.round(rect.width * dpr));
  const targetH = Math.max(10, Math.round(rect.height * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: rect.width, h: rect.height };
}

/**
 * Renders the iconic center vertical dual-deck RGB scrolling waveforms + twin beat/overview columns
 * matching classic vertical pro-DJ mode.
 */
function renderVerticalCenterWaveforms(canvas, deck1, deck2, windowSec) {
  const { ctx, w, h } = syncCanvasDpi(canvas);
  ctx.fillStyle = '#050608';
  ctx.fillRect(0, 0, w, h);

  // 4-lane layout: [Deck1 Wave 40%] [Deck1 Mini 10%] [Deck2 Mini 10%] [Deck2 Wave 40%]
  const miniW = Math.max(14, Math.floor(w * 0.105));
  const waveW = Math.floor((w - miniW * 2) * 0.5);

  const d1WaveX = 0;
  const d1MiniX = waveW;
  const d2MiniX = waveW + miniW;
  const d2WaveX = waveW + miniW * 2;

  // Subtle vertical lane dividers
  ctx.strokeStyle = '#22262f';
  ctx.lineWidth = 1;
  [d1MiniX, d2MiniX, d2WaveX].forEach((x) => {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 0);
    ctx.lineTo(x + 0.5, h);
    ctx.stroke();
  });

  drawVerticalDeckWave(ctx, deck1, d1WaveX, waveW, h, windowSec, '#38bdf8');
  drawVerticalMiniStrip(ctx, deck1, d1MiniX, miniW, h, windowSec * 2.2);
  drawVerticalMiniStrip(ctx, deck2, d2MiniX, miniW, h, windowSec * 2.2);
  drawVerticalDeckWave(ctx, deck2, d2WaveX, w - d2WaveX, h, windowSec, '#f59e0b');

  // Sharp glowing horizontal white center playhead across all 4 vertical lanes
  const cy = Math.floor(h * 0.5) + 0.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(w, cy);
  ctx.stroke();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(0, cy);
  ctx.lineTo(w, cy);
  ctx.stroke();
}

function drawVerticalDeckWave(ctx, deck, x0, laneW, h, windowSec, accent) {
  const cx = x0 + laneW * 0.5;
  if (!deck || !deck.hasTrack || !deck.analysis) {
    ctx.fillStyle = '#334155';
    ctx.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`DECK ${deck ? deck.id : ''}`, cx, h * 0.5 - 8);
    return;
  }

  const wf = deck.analysis.detailed;
  const dur = deck.duration;
  const cur = deck.currentTime;
  const halfWin = windowSec * 0.5;
  const startSec = cur - halfWin;
  const secPerPx = windowSec / h;

  // Loop highlight region
  if (deck.loopActive && deck.loopEndSec > deck.loopStartSec) {
    const y0 = Math.max(0, Math.min(h, (deck.loopStartSec - startSec) / secPerPx));
    const y1 = Math.max(0, Math.min(h, (deck.loopEndSec - startSec) / secPerPx));
    if (y1 > y0) {
      ctx.fillStyle = 'rgba(14, 165, 233, 0.22)';
      ctx.fillRect(x0 + 1, y0, laneW - 2, y1 - y0);
      ctx.strokeStyle = 'rgba(56, 189, 248, 0.75)';
      ctx.lineWidth = 1;
      ctx.strokeRect(x0 + 1, y0, laneW - 2, y1 - y0);
    }
  }

  // Beatgrid horizontal ticks
  const bpm = deck.analysis.bpm;
  if (bpm > 0) {
    const spb = 60 / bpm;
    const firstIdx = Math.floor((startSec - deck.analysis.firstBeatSec) / spb);
    const lastIdx = Math.ceil((startSec + windowSec - deck.analysis.firstBeatSec) / spb);
    for (let b = firstIdx; b <= lastIdx; b++) {
      const bt = deck.analysis.firstBeatSec + b * spb;
      if (bt < 0 || bt > dur) continue;
      const py = (bt - startSec) / secPerPx;
      if (py < 0 || py > h) continue;
      const isBar = b % 4 === 0;
      ctx.strokeStyle = isBar ? 'rgba(255,255,255,0.42)' : 'rgba(255,255,255,0.14)';
      ctx.lineWidth = isBar ? 1.2 : 0.8;
      ctx.beginPath();
      ctx.moveTo(x0 + 2, py);
      ctx.lineTo(x0 + laneW - 2, py);
      ctx.stroke();
    }
  }

  // RGB frequency waveform horizontal bars stacked vertically
  const maxHalfW = laneW * 0.44;
  for (let py = 0; py < h; py += 2) {
    const t = startSec + py * secPerPx;
    if (t < 0 || t >= dur) continue;
    const b = Math.floor((t / dur) * wf.buckets);
    if (b < 0 || b >= wf.buckets) continue;
    const pk = wf.peak[b];
    if (pk < 0.008) continue;

    const halfBar = Math.max(1.5, pk * maxHalfW);
    ctx.fillStyle = freqColorRgb(wf.low[b], wf.mid[b], wf.high[b]);
    ctx.fillRect(cx - halfBar, py, halfBar * 2, 1.8);
  }

  // Hot cue markers
  for (let i = 0; i < 8; i++) {
    const cue = deck.hotCues[i];
    if (!cue.isSet) continue;
    const py = (cue.timeSec - startSec) / secPerPx;
    if (py < 2 || py > h - 2) continue;
    ctx.strokeStyle = cue.color;
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x0 + 1, py);
    ctx.lineTo(x0 + laneW - 1, py);
    ctx.stroke();

    ctx.fillStyle = cue.color;
    ctx.fillRect(x0 + 2, py - 6, 12, 12);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 8.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), x0 + 8, py + 3);
  }
}

function drawVerticalMiniStrip(ctx, deck, x0, laneW, h, windowSec) {
  if (!deck || !deck.hasTrack || !deck.analysis) return;
  const wf = deck.analysis.detailed;
  const dur = deck.duration;
  const cur = deck.currentTime;
  const startSec = cur - windowSec * 0.5;
  const secPerPx = windowSec / h;

  for (let py = 0; py < h; py += 3) {
    const t = startSec + py * secPerPx;
    if (t < 0 || t >= dur) continue;
    const b = Math.floor((t / dur) * wf.buckets);
    if (b < 0 || b >= wf.buckets) continue;
    const pk = wf.peak[b];
    if (pk < 0.05) continue;
    const barW = Math.max(2, pk * (laneW - 4));
    ctx.fillStyle = freqColorRgb(wf.low[b], wf.mid[b], wf.high[b]);
    ctx.fillRect(x0 + 2, py, barW, 2);
  }
}

/**
 * Horizontal stacked RGB parallel waveforms (when View Mode = Horizontal)
 */
function renderHorizontalWaveforms(canvas, deck1, deck2, windowSec) {
  const { ctx, w, h } = syncCanvasDpi(canvas);
  ctx.fillStyle = '#050608';
  ctx.fillRect(0, 0, w, h);

  const halfH = Math.floor(h * 0.5);
  ctx.strokeStyle = '#22262f';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, halfH + 0.5);
  ctx.lineTo(w, halfH + 0.5);
  ctx.stroke();

  drawHorizontalDeckLane(ctx, deck1, 0, halfH, w, windowSec);
  drawHorizontalDeckLane(ctx, deck2, halfH, h - halfH, w, windowSec);

  const cx = Math.floor(w * 0.5) + 0.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.28)';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, h);
  ctx.stroke();

  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(cx, 0);
  ctx.lineTo(cx, h);
  ctx.stroke();
}

function drawHorizontalDeckLane(ctx, deck, y0, laneH, w, windowSec) {
  const midY = y0 + laneH * 0.5;
  if (!deck || !deck.hasTrack || !deck.analysis) return;

  const wf = deck.analysis.detailed;
  const dur = deck.duration;
  const cur = deck.currentTime;
  const startSec = cur - windowSec * 0.5;
  const secPerPx = windowSec / w;

  if (deck.loopActive && deck.loopEndSec > deck.loopStartSec) {
    const x0 = Math.max(0, Math.min(w, (deck.loopStartSec - startSec) / secPerPx));
    const x1 = Math.max(0, Math.min(w, (deck.loopEndSec - startSec) / secPerPx));
    if (x1 > x0) {
      ctx.fillStyle = 'rgba(14, 165, 233, 0.22)';
      ctx.fillRect(x0, y0 + 1, x1 - x0, laneH - 2);
    }
  }

  const maxHalfH = laneH * 0.43;
  for (let px = 0; px < w; px += 2) {
    const t = startSec + px * secPerPx;
    if (t < 0 || t >= dur) continue;
    const b = Math.floor((t / dur) * wf.buckets);
    if (b < 0 || b >= wf.buckets) continue;
    const pk = wf.peak[b];
    if (pk < 0.008) continue;
    const bh = Math.max(1.5, pk * maxHalfH);
    ctx.fillStyle = freqColorRgb(wf.low[b], wf.mid[b], wf.high[b]);
    ctx.fillRect(px, midY - bh, 1.8, bh * 2);
  }
}

/**
 * Full-track horizontal overview waveform stripe under each deck's 4x2 pad grid.
 */
function renderOverviewStripe(canvas, deck, accentColor) {
  const { ctx, w, h } = syncCanvasDpi(canvas);
  ctx.fillStyle = '#08090c';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#252933';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);

  if (!deck || !deck.hasTrack || !deck.analysis) return;
  const ov = deck.analysis.overview;
  const dur = deck.duration;
  const ratio = dur > 0 ? deck.currentTime / dur : 0;
  const playX = ratio * w;

  // Subtle played progress tint
  ctx.fillStyle = 'rgba(56, 189, 248, 0.10)';
  ctx.fillRect(1, 1, playX, h - 2);

  const midY = h * 0.5;
  const maxBar = h * 0.41;
  for (let px = 2; px < w - 2; px += 2) {
    const b = Math.floor((px / w) * ov.buckets);
    if (b < 0 || b >= ov.buckets) continue;
    const pk = ov.peak[b];
    if (pk < 0.01) continue;
    const bh = Math.max(1.2, pk * maxBar);
    ctx.fillStyle = freqColorRgb(ov.low[b], ov.mid[b], ov.high[b]);
    ctx.fillRect(px, midY - bh, 1.5, bh * 2);
  }

  // Loop bracket
  if (deck.loopActive && dur > 0) {
    const lx0 = (deck.loopStartSec / dur) * w;
    const lx1 = (deck.loopEndSec / dur) * w;
    ctx.fillStyle = 'rgba(14, 165, 233, 0.35)';
    ctx.fillRect(lx0, 1, Math.max(2, lx1 - lx0), h - 2);
  }

  // Hot cues
  if (dur > 0) {
    for (let i = 0; i < 8; i++) {
      const cue = deck.hotCues[i];
      if (!cue.isSet) continue;
      const cx = (cue.timeSec / dur) * w;
      ctx.strokeStyle = cue.color;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(cx, 1);
      ctx.lineTo(cx, h - 1);
      ctx.stroke();
    }
  }

  // White playhead needle
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(playX, 1);
  ctx.lineTo(playX, h - 1);
  ctx.stroke();
}

/**
 * Iconic bright WHITE Virtual Vinyl Platter with bold BLACK rotating needle,
 * pitch % readout, range (±8/±16/±50), elapsed & remaining time stacked cleanly inside!
 */
function renderWhitePlatter(canvas, deck, accentColor) {
  const { ctx, w, h } = syncCanvasDpi(canvas);
  ctx.clearRect(0, 0, w, h);

  const size = Math.min(w, h);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const outerR = size * 0.48;
  const whiteR = size * 0.39;

  // Outer dark matte ring housing
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.fillStyle = '#07080a';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = deck && deck.isPlaying ? accentColor : '#2c303a';
  ctx.stroke();

  // Track progress arc along the outer dark ring
  if (deck && deck.hasTrack && deck.duration > 0) {
    const progress = Math.min(1, deck.currentTime / deck.duration);
    ctx.beginPath();
    ctx.arc(cx, cy, outerR - 4.5, -Math.PI * 0.5, -Math.PI * 0.5 + progress * Math.PI * 2);
    ctx.strokeStyle = deck.loopActive ? '#10b981' : accentColor;
    ctx.lineWidth = 3.2;
    ctx.stroke();
  }

  // Crisp bright WHITE circular platter disc (signature look!)
  const discGrad = ctx.createRadialGradient(cx, cy - 8, 4, cx, cy, whiteR);
  discGrad.addColorStop(0, '#ffffff');
  discGrad.addColorStop(0.85, '#eef0f3');
  discGrad.addColorStop(1, '#d4d8df');
  ctx.beginPath();
  ctx.arc(cx, cy, whiteR, 0, Math.PI * 2);
  ctx.fillStyle = discGrad;
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = '#111318';
  ctx.stroke();

  // Rotating thick BLACK vinyl cue needle stripe (33.3 RPM = 1.8s per revolution)
  const angleRad = deck && deck.hasTrack
    ? ((deck.currentTime / 1.8) * Math.PI * 2) - Math.PI * 0.5
    : -Math.PI * 0.65;

  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);
  ctx.fillStyle = '#0b0c0f';
  ctx.fillRect(0, -3.2, whiteR - 1, 6.4);
  ctx.restore();

  // Inner frosted white hub mask so BPM, pitch & times stay crystal-clear as the needle spins
  ctx.beginPath();
  ctx.arc(cx, cy, whiteR * 0.72, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(250, 251, 253, 0.94)';
  ctx.fill();

  // Prominent BPM readout in upper-center of platter
  const bpmStr = deck && deck.hasTrack && deck.effectiveBpm > 0
    ? deck.effectiveBpm.toFixed(1)
    : '---.-';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#090d16';
  ctx.font = '800 17px "SF Mono", Consolas, -apple-system, sans-serif';
  ctx.fillText(bpmStr, cx, cy - 13);

  ctx.fillStyle = '#64748b';
  ctx.font = '800 8px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText('BPM', cx, cy - 3);

  // Pitch % (left) & Range ±8 (right)
  const pitchStr = deck
    ? `${deck.pitchPercent >= 0 ? '+' : ''}${deck.pitchPercent.toFixed(1)}%`
    : '+0.0%';
  const rangeStr = deck ? `±${deck.pitchRange}` : '±8';

  ctx.fillStyle = '#334155';
  ctx.font = '700 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(pitchStr, cx - whiteR * 0.38, cy + 9);
  ctx.fillText(rangeStr, cx + whiteR * 0.38, cy + 9);

  // Elapsed & Remaining Time stacked cleanly in lower half of white disc
  const elapsedStr = deck && deck.hasTrack ? formatTenths(deck.currentTime) : '00:00.0';
  const remainStr = deck && deck.hasTrack ? formatTenths(deck.remainingTime) : '00:00.0';

  ctx.fillStyle = '#0f172a';
  ctx.font = '800 12px "SF Mono", Consolas, monospace';
  ctx.fillText(elapsedStr, cx, cy + 25);
  ctx.fillStyle = '#475569';
  ctx.font = '700 11px "SF Mono", Consolas, monospace';
  ctx.fillText(remainStr, cx, cy + 38);
}

/**
 * Horizontal segmented Master LED Meter in the top header bar.
 */
function renderMasterLedMeter(canvas, peak) {
  const { ctx, w, h } = syncCanvasDpi(canvas);
  ctx.clearRect(0, 0, w, h);
  const segs = 20;
  const gap = 2;
  const segW = Math.max(2, (w - (segs - 1) * gap) / segs);
  const lit = Math.round(peak * segs);

  for (let i = 0; i < segs; i++) {
    const x = i * (segW + gap);
    const frac = i / segs;
    const onCol = frac < 0.65 ? '#22c55e' : (frac < 0.85 ? '#f59e0b' : '#ef4444');
    ctx.fillStyle = i < lit ? onCol : '#232730';
    ctx.fillRect(x, 2, segW, h - 4);
  }
}

window.PulseDeckVisuals = {
  renderVerticalCenterWaveforms,
  renderHorizontalWaveforms,
  renderOverviewStripe,
  renderWhitePlatter,
  renderMasterLedMeter,
  formatTenths
};
