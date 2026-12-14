// PulseDeck Pro — 60 FPS Canvas Visual Renderers
// Clean dual RGB waveforms (zero redundancy), sleek needle-drop timeline rails,
// dark-obsidian motorized vinyl platters with OLED center HUD & precision LED meters.

function freqColorRgb(low, mid, high) {
  // Classic Pro DJ RGB spectral coloring:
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
  const w = canvas.clientWidth || parseFloat(getComputedStyle(canvas).width) || 10;
  const h = canvas.clientHeight || parseFloat(getComputedStyle(canvas).height) || 10;
  const targetW = Math.max(10, Math.round(w * dpr));
  const targetH = Math.max(10, Math.round(h * dpr));
  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

/**
 * Clean 2-lane Vertical Dual-Deck RGB scrolling waveforms (50% Deck 1 | 50% Deck 2).
 * Zero duplicate mini-wave strips — maximum clarity for visual beatmatching.
 */
function renderVerticalCenterWaveforms(canvas, deck1, deck2, windowSec) {
  const { ctx, w, h } = syncCanvasDpi(canvas);
  ctx.fillStyle = '#06070a';
  ctx.fillRect(0, 0, w, h);

  const halfW = Math.floor(w * 0.5);

  // Subtle vertical center divider between Deck 1 and Deck 2
  ctx.strokeStyle = '#252a36';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(halfW + 0.5, 0);
  ctx.lineTo(halfW + 0.5, h);
  ctx.stroke();

  drawVerticalDeckWave(ctx, deck1, 0, halfW, h, windowSec, '#1ea7fd');
  drawVerticalDeckWave(ctx, deck2, halfW + 1, w - halfW - 1, h, windowSec, '#f59e0b');

  // Crisp glowing horizontal white center playhead across both lanes
  const cy = Math.floor(h * 0.5) + 0.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.22)';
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
    ctx.font = '700 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(`DECK ${deck ? deck.id : ''}`, cx, h * 0.5 - 10);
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
      ctx.fillStyle = deck.rollActive ? 'rgba(244, 63, 94, 0.24)' : 'rgba(14, 165, 233, 0.22)';
      ctx.fillRect(x0 + 1, y0, laneW - 2, y1 - y0);
      ctx.strokeStyle = deck.rollActive ? 'rgba(251, 113, 133, 0.85)' : 'rgba(56, 189, 248, 0.75)';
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
      ctx.strokeStyle = isBar ? 'rgba(255,255,255,0.40)' : 'rgba(255,255,255,0.13)';
      ctx.lineWidth = isBar ? 1.2 : 0.8;
      ctx.beginPath();
      ctx.moveTo(x0 + 3, py);
      ctx.lineTo(x0 + laneW - 3, py);
      ctx.stroke();
    }
  }

  // Full-width RGB frequency waveform bars
  const maxHalfW = laneW * 0.43;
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

  // Temp Main Cue marker (amber/white 'C' flag)
  if (isFinite(deck.mainCueSec)) {
    const cyCue = (deck.mainCueSec - startSec) / secPerPx;
    if (cyCue >= 2 && cyCue <= h - 2) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(x0 + 1, cyCue);
      ctx.lineTo(x0 + laneW - 1, cyCue);
      ctx.stroke();

      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(x0 + laneW - 16, cyCue - 6, 13, 12);
      ctx.fillStyle = '#090b10';
      ctx.font = '800 8.5px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('C', x0 + laneW - 9.5, cyCue + 3);
    }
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
    ctx.fillRect(x0 + 3, py - 6, 13, 12);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 8.5px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), x0 + 9.5, py + 3);
  }

  // Subtle top deck accent corner badge
  ctx.fillStyle = accent;
  ctx.fillRect(x0 + 2, 2, 14, 2.5);
}

/**
 * Horizontal Mode Center Bridge: Twin vertical LED Channel VU Meters + Live BPM Delta
 * (Replaces the empty void between Deck 1 and Deck 2 when View Mode = Horizontal).
 */
function renderCenterVuBridge(canvas, deck1, deck2) {
  const { ctx, w, h } = syncCanvasDpi(canvas);
  ctx.fillStyle = '#0c0e13';
  ctx.fillRect(0, 0, w, h);

  const p1 = deck1 ? deck1.readPeakLevel() : 0;
  const p2 = deck2 ? deck2.readPeakLevel() : 0;

  const segs = 18;
  const topPad = 24;
  const botPad = 14;
  const meterH = Math.max(40, h - topPad - botPad);
  const gap = 2.5;
  const segH = (meterH - (segs - 1) * gap) / segs;
  const barW = Math.min(18, Math.max(10, Math.floor((w - 28) * 0.5)));
  const x1 = Math.floor(w * 0.5 - barW - 4);
  const x2 = Math.floor(w * 0.5 + 4);

  // Column labels
  ctx.textAlign = 'center';
  ctx.font = '800 9px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillStyle = '#38bdf8';
  ctx.fillText('CH1', x1 + barW * 0.5, 15);
  ctx.fillStyle = '#f59e0b';
  ctx.fillText('CH2', x2 + barW * 0.5, 15);

  const drawMeter = (x, peak, activeTint) => {
    const lit = Math.round(peak * segs);
    for (let i = 0; i < segs; i++) {
      const frac = i / segs;
      const y = topPad + meterH - (i + 1) * segH - i * gap;
      const col = frac < 0.65 ? activeTint : (frac < 0.85 ? '#f59e0b' : '#ef4444');
      ctx.fillStyle = i < lit ? col : '#1c202a';
      ctx.fillRect(x, y, barW, segH);
    }
  };

  drawMeter(x1, p1, '#22c55e');
  drawMeter(x2, p2, '#22c55e');
}

/**
 * Horizontal stacked RGB parallel waveforms (when View Mode = Horizontal)
 * with beatgrid lines, loop brackets, and numbered hot cue markers.
 */
function renderHorizontalWaveforms(canvas, deck1, deck2, windowSec) {
  const { ctx, w, h } = syncCanvasDpi(canvas);
  ctx.fillStyle = '#06070a';
  ctx.fillRect(0, 0, w, h);

  const halfH = Math.floor(h * 0.5);
  ctx.strokeStyle = '#252a36';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(0, halfH + 0.5);
  ctx.lineTo(w, halfH + 0.5);
  ctx.stroke();

  drawHorizontalDeckLane(ctx, deck1, 0, halfH, w, windowSec, '#1ea7fd');
  drawHorizontalDeckLane(ctx, deck2, halfH + 1, h - halfH - 1, w, windowSec, '#f59e0b');

  const cx = Math.floor(w * 0.5) + 0.5;
  ctx.strokeStyle = 'rgba(255,255,255,0.25)';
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

function drawHorizontalDeckLane(ctx, deck, y0, laneH, w, windowSec, accent) {
  const midY = y0 + laneH * 0.5;

  // Small deck corner pill
  ctx.fillStyle = accent;
  ctx.fillRect(4, y0 + 4, 3, laneH - 8);

  if (!deck || !deck.hasTrack || !deck.analysis) {
    ctx.fillStyle = '#334155';
    ctx.font = '700 10px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`DECK ${deck ? deck.id : ''}`, 14, midY + 4);
    return;
  }

  const wf = deck.analysis.detailed;
  const dur = deck.duration;
  const cur = deck.currentTime;
  const startSec = cur - windowSec * 0.5;
  const secPerPx = windowSec / w;

  // Loop bracket
  if (deck.loopActive && deck.loopEndSec > deck.loopStartSec) {
    const x0 = Math.max(0, Math.min(w, (deck.loopStartSec - startSec) / secPerPx));
    const x1 = Math.max(0, Math.min(w, (deck.loopEndSec - startSec) / secPerPx));
    if (x1 > x0) {
      ctx.fillStyle = deck.rollActive ? 'rgba(244, 63, 94, 0.24)' : 'rgba(14, 165, 233, 0.22)';
      ctx.fillRect(x0, y0 + 1, x1 - x0, laneH - 2);
    }
  }

  // Beatgrid vertical ticks
  const bpm = deck.analysis.bpm;
  if (bpm > 0) {
    const spb = 60 / bpm;
    const firstIdx = Math.floor((startSec - deck.analysis.firstBeatSec) / spb);
    const lastIdx = Math.ceil((startSec + windowSec - deck.analysis.firstBeatSec) / spb);
    for (let b = firstIdx; b <= lastIdx; b++) {
      const bt = deck.analysis.firstBeatSec + b * spb;
      if (bt < 0 || bt > dur) continue;
      const px = (bt - startSec) / secPerPx;
      if (px < 0 || px > w) continue;
      const isBar = b % 4 === 0;
      ctx.strokeStyle = isBar ? 'rgba(255,255,255,0.34)' : 'rgba(255,255,255,0.11)';
      ctx.lineWidth = isBar ? 1.2 : 0.8;
      ctx.beginPath();
      ctx.moveTo(px, y0 + 2);
      ctx.lineTo(px, y0 + laneH - 2);
      ctx.stroke();
    }
  }

  // RGB Waveform
  const maxHalfH = laneH * 0.42;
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

  // Temp Main Cue marker ('C')
  if (isFinite(deck.mainCueSec)) {
    const pxCue = (deck.mainCueSec - startSec) / secPerPx;
    if (pxCue >= 2 && pxCue <= w - 2) {
      ctx.strokeStyle = '#f59e0b';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(pxCue, y0 + 1);
      ctx.lineTo(pxCue, y0 + laneH - 1);
      ctx.stroke();
      ctx.fillStyle = '#f59e0b';
      ctx.fillRect(pxCue - 6, y0 + laneH - 13, 12, 11);
      ctx.fillStyle = '#090b10';
      ctx.font = '800 8px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('C', pxCue, y0 + laneH - 5);
    }
  }

  // Hot cue markers
  for (let i = 0; i < 8; i++) {
    const cue = deck.hotCues[i];
    if (!cue.isSet) continue;
    const px = (cue.timeSec - startSec) / secPerPx;
    if (px < 2 || px > w - 2) continue;
    ctx.strokeStyle = cue.color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, y0 + 1);
    ctx.lineTo(px, y0 + laneH - 1);
    ctx.stroke();
    ctx.fillStyle = cue.color;
    ctx.fillRect(px - 6, y0 + 2, 12, 11);
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 8px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(i + 1), px, y0 + 10);
  }
}

/**
 * Clean Pro Needle-Drop Track Progress & Cue Rail inside each Deck.
 * Eliminates redundant duplicate waveforms while keeping 1-click full-track seeking,
 * active loop brackets, and Hot Cue markers crisp and readable.
 */
function renderOverviewStripe(canvas, deck, accentColor) {
  const { ctx, w, h } = syncCanvasDpi(canvas);
  ctx.clearRect(0, 0, w, h);

  // Sleek dark track rail background
  ctx.fillStyle = '#0b0d12';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#242936';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);

  // Subtle quarter-track reference ticks (25%, 50%, 75%)
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  ctx.lineWidth = 1;
  [0.25, 0.5, 0.75].forEach((f) => {
    const tx = Math.floor(f * w) + 0.5;
    ctx.beginPath();
    ctx.moveTo(tx, 2);
    ctx.lineTo(tx, h - 2);
    ctx.stroke();
  });

  if (!deck || !deck.hasTrack || !deck.duration) return;
  const dur = deck.duration;
  const ratio = Math.max(0, Math.min(1, deck.currentTime / dur));
  const playX = ratio * w;

  // Played progress bar gradient
  const grad = ctx.createLinearGradient(0, 0, Math.max(10, playX), 0);
  grad.addColorStop(0, accentColor + '30');
  grad.addColorStop(1, accentColor + 'aa');
  ctx.fillStyle = grad;
  ctx.fillRect(1, 2, Math.max(0, playX - 1), h - 4);

  // Thin glowing top edge along played progress
  ctx.fillStyle = accentColor;
  ctx.fillRect(1, 1, Math.max(0, playX - 1), 2);

  // Active loop region bracket
  if (deck.loopActive && dur > 0) {
    const lx0 = (deck.loopStartSec / dur) * w;
    const lx1 = (deck.loopEndSec / dur) * w;
    ctx.fillStyle = deck.rollActive ? 'rgba(244, 63, 94, 0.55)' : 'rgba(16, 185, 129, 0.45)';
    ctx.fillRect(lx0, 1, Math.max(3, lx1 - lx0), h - 2);
  }

  // Temp Main Cue marker
  if (isFinite(deck.mainCueSec) && dur > 0) {
    const cxCue = (deck.mainCueSec / dur) * w;
    ctx.fillStyle = '#f59e0b';
    ctx.fillRect(cxCue - 1.5, 1, 3, h - 2);
  }

  // Hot cue markers
  for (let i = 0; i < 8; i++) {
    const cue = deck.hotCues[i];
    if (!cue.isSet) continue;
    const cx = (cue.timeSec / dur) * w;
    ctx.fillStyle = cue.color;
    ctx.fillRect(cx - 1.5, 1, 3, h - 2);
  }

  // Crisp white needle-drop playhead marker
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(Math.max(1, Math.min(w - 3, playX - 1)), 0, 2.2, h);
}

/**
 * Pro Motorized Dark-Obsidian DJ Vinyl / CDJ Platter with subtle concentric vinyl grooves,
 * spinning perimeter strobe dots, glowing outer track progress ring, high-contrast cue marker,
 * and dark-glass center OLED display (BPM, Pitch, Range, Elapsed/Remain, Live Status Pill).
 */
function renderWhitePlatter(canvas, deck, accentColor) {
  const { ctx, w, h } = syncCanvasDpi(canvas);
  ctx.clearRect(0, 0, w, h);

  const size = Math.min(w, h);
  const cx = w * 0.5;
  const cy = h * 0.5;
  const outerR = size * 0.48;
  const vinylR = size * 0.42;
  const oledR = size * 0.295;

  const isPlaying = !!(deck && deck.isPlaying);
  const hasTrack = !!(deck && deck.hasTrack);
  const isTrick = !!(deck && deck.activePlatterTrick);
  const isManualScratch = !!(deck && deck.scratchActive && deck.scratchMode === 'manual' && Math.abs(deck.scratchVel) > 0.04);
  const isActiveSpin = isPlaying || isTrick || isManualScratch;
  const ringColor = isTrick
    ? '#ec4899'
    : (isManualScratch
      ? '#22d3ee'
      : (deck && deck.rollActive
        ? '#f43f5e'
        : (deck && deck.transActive
          ? '#c084fc'
          : (deck && deck.loopActive ? '#10b981' : accentColor))));

  // Outer machined chassis bezel
  ctx.beginPath();
  ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
  ctx.fillStyle = '#090b10';
  ctx.fill();
  ctx.lineWidth = 1.6;
  ctx.strokeStyle = isActiveSpin ? ringColor : '#282e3b';
  ctx.stroke();

  // Subtle ambient outer glow when deck is playing or performing platter trick
  if (isActiveSpin) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerR - 1, 0, Math.PI * 2);
    ctx.strokeStyle = ringColor + (isTrick ? '77' : '44');
    ctx.lineWidth = isTrick ? 5 : 4;
    ctx.stroke();
    ctx.restore();
  }

  // Track progress arc along outer bezel
  ctx.beginPath();
  ctx.arc(cx, cy, outerR - 3.5, 0, Math.PI * 2);
  ctx.strokeStyle = '#1b202b';
  ctx.lineWidth = 2.8;
  ctx.stroke();

  if (hasTrack && deck.duration > 0) {
    const progress = Math.max(0, Math.min(1, deck.currentTime / deck.duration));
    ctx.beginPath();
    ctx.arc(cx, cy, outerR - 3.5, -Math.PI * 0.5, -Math.PI * 0.5 + progress * Math.PI * 2);
    ctx.strokeStyle = ringColor;
    ctx.lineWidth = 2.8;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.lineCap = 'butt';
  }

  // Dark brushed-obsidian vinyl platter surface
  const vinylGrad = ctx.createRadialGradient(cx - 10, cy - 12, 4, cx, cy, vinylR);
  vinylGrad.addColorStop(0, '#1c212c');
  vinylGrad.addColorStop(0.65, '#11141b');
  vinylGrad.addColorStop(1, '#090b0f');
  ctx.beginPath();
  ctx.arc(cx, cy, vinylR, 0, Math.PI * 2);
  ctx.fillStyle = vinylGrad;
  ctx.fill();

  // Subtle concentric vinyl micro-grooves
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.045)';
  ctx.lineWidth = 0.8;
  for (let r = oledR + 4; r < vinylR - 3; r += 3.5) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Rotation angle (33.3 RPM = 1.8s per revolution)
  const angleRad = hasTrack
    ? ((deck.currentTime / 1.8) * Math.PI * 2) - Math.PI * 0.5
    : -Math.PI * 0.5;

  // Rotating strobe dots + crisp cue marker line on the vinyl platter
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(angleRad);

  // 24 subtle silver perimeter strobe dots
  const dotR = vinylR - 2.6;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    ctx.fillStyle = i % 6 === 0 ? 'rgba(226, 232, 240, 0.55)' : 'rgba(148, 163, 184, 0.22)';
    ctx.beginPath();
    ctx.arc(Math.cos(a) * dotR, Math.sin(a) * dotR, i % 6 === 0 ? 1.3 : 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  // High-contrast illuminated rotating vinyl cue marker stripe (from OLED rim to vinyl edge)
  ctx.fillStyle = hasTrack ? '#ffffff' : '#475569';
  ctx.fillRect(oledR + 1, -2.2, vinylR - oledR - 2, 4.4);
  if (hasTrack) {
    ctx.fillStyle = ringColor;
    ctx.fillRect(vinylR - 7, -2.2, 6, 4.4);
  }
  ctx.restore();

  // Dark-glass Center OLED Jog Display (with Spinning Embedded Album Cover Art when available!)
  const oledGrad = ctx.createRadialGradient(cx, cy - 10, 2, cx, cy, oledR);
  oledGrad.addColorStop(0, '#161b25');
  oledGrad.addColorStop(1, '#080a0f');
  ctx.beginPath();
  ctx.arc(cx, cy, oledR, 0, Math.PI * 2);
  ctx.fillStyle = oledGrad;
  ctx.fill();

  const hasCover = !!(deck && deck.coverImage && deck.coverImage.complete && deck.coverImage.naturalWidth > 0);
  if (hasCover) {
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, oledR - 0.8, 0, Math.PI * 2);
    ctx.clip();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad + Math.PI * 0.5);
    const iw = deck.coverImage.naturalWidth;
    const ih = deck.coverImage.naturalHeight;
    const diam = oledR * 2;
    const scale = Math.max(diam / iw, diam / ih);
    const dw = iw * scale;
    const dh = ih * scale;
    ctx.drawImage(deck.coverImage, -dw * 0.5, -dh * 0.5, dw, dh);
    ctx.restore();

    // Sleek dark radial scrim over album art so BPM/time text stays razor-sharp
    const scrim = ctx.createRadialGradient(cx, cy, 2, cx, cy, oledR);
    scrim.addColorStop(0, 'rgba(6, 9, 15, 0.68)');
    scrim.addColorStop(0.7, 'rgba(6, 9, 15, 0.48)');
    scrim.addColorStop(1, 'rgba(6, 9, 15, 0.28)');
    ctx.beginPath();
    ctx.arc(cx, cy, oledR - 0.5, 0, Math.PI * 2);
    ctx.fillStyle = scrim;
    ctx.fill();
  }

  ctx.beginPath();
  ctx.arc(cx, cy, oledR, 0, Math.PI * 2);
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = isPlaying ? ringColor + 'cc' : '#2d3544';
  ctx.stroke();

  if (hasCover) {
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.92)';
    ctx.shadowBlur = 4;
  }

  // Status Pill inside top of OLED
  let badgeText = hasTrack ? (isPlaying ? 'PLAY' : 'READY') : 'EMPTY';
  let badgeCol = hasTrack ? (isPlaying ? '#4ade80' : '#94a3b8') : '#475569';
  if (isTrick) { badgeText = deck.activePlatterTrick.label; badgeCol = '#f472b6'; }
  else if (isManualScratch) { badgeText = 'VINYL SCRATCH'; badgeCol = '#22d3ee'; }
  else if (deck && deck.rollActive) { badgeText = 'ROLL'; badgeCol = '#fb7185'; }
  else if (deck && deck.transActive) { badgeText = 'TRANS'; badgeCol = '#d8b4fe'; }
  else if (deck && (deck.cuePreviewing || deck.hotCuePreviewIdx >= 0)) { badgeText = 'CUE'; badgeCol = '#fbbf24'; }
  else if (deck && deck.isScratchBankLoaded) { badgeText = 'SCRATCH'; badgeCol = '#fbbf24'; }
  else if (deck && deck.loopActive) { badgeText = `LOOP ${deck.loopBeats}B`; badgeCol = '#34d399'; }
  else if (deck && deck.syncLocked) { badgeText = 'SYNC'; badgeCol = '#38bdf8'; }

  ctx.textAlign = 'center';
  ctx.fillStyle = badgeCol;
  ctx.font = '800 7.5px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(badgeText, cx, cy - 22);

  // Prominent Crisp White BPM readout
  const bpmStr = hasTrack && deck.effectiveBpm > 0
    ? deck.effectiveBpm.toFixed(1)
    : '---.-';
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 16.5px "SF Mono", Consolas, -apple-system, sans-serif';
  ctx.fillText(bpmStr, cx, cy - 4);

  // Pitch % (left) & Range ±8 (right)
  const pitchStr = deck
    ? `${deck.pitchPercent >= 0 ? '+' : ''}${deck.pitchPercent.toFixed(1)}%`
    : '+0.0%';
  const rangeStr = deck ? `±${deck.pitchRange}` : '±8';

  ctx.fillStyle = Math.abs(deck ? deck.pitchPercent : 0) > 0.05 ? accentColor : '#94a3b8';
  ctx.font = '700 8.8px "SF Mono", Consolas, sans-serif';
  ctx.fillText(pitchStr, cx - oledR * 0.36, cy + 9);
  ctx.fillStyle = '#64748b';
  ctx.fillText(rangeStr, cx + oledR * 0.40, cy + 9);

  // Elapsed & Remaining Time stacked cleanly in lower half of OLED
  const elapsedStr = hasTrack ? formatTenths(deck.currentTime) : '00:00.0';
  const remainStr = hasTrack ? `-${formatTenths(deck.remainingTime)}` : '-00:00.0';

  ctx.fillStyle = '#e2e8f0';
  ctx.font = '700 10.5px "SF Mono", Consolas, monospace';
  ctx.fillText(elapsedStr, cx, cy + 23);
  ctx.fillStyle = hasCover ? '#cbd5e1' : '#64748b';
  ctx.font = '600 9.5px "SF Mono", Consolas, monospace';
  ctx.fillText(remainStr, cx, cy + 34);

  if (hasCover) {
    ctx.restore();
  }
}

/**
 * Live Beat-Phase & BPM Alignment Meter (Pioneer CDJ-3000 / Rekordbox style).
 * Shows real-time kick alignment between Deck 1 (center cyan lock) and Deck 2 (moving marker).
 */
function renderPhaseMeterCanvas(canvas, info) {
  const { ctx, w, h } = syncCanvasDpi(canvas);
  ctx.clearRect(0, 0, w, h);

  ctx.fillStyle = '#090b10';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#252b38';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, w - 1, h - 1);

  const cx = w * 0.5;

  // Quarter-beat scale ticks
  ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  [0.2, 0.35, 0.65, 0.8].forEach((f) => {
    const tx = Math.floor(f * w) + 0.5;
    ctx.beginPath();
    ctx.moveTo(tx, 3);
    ctx.lineTo(tx, h - 3);
    ctx.stroke();
  });

  // Center perfect-alignment lock zone
  ctx.fillStyle = info && info.status === 'locked'
    ? 'rgba(34, 197, 94, 0.25)'
    : 'rgba(56, 189, 248, 0.10)';
  ctx.fillRect(cx - 8, 1, 16, h - 2);

  ctx.strokeStyle = info && info.status === 'locked' ? '#4ade80' : '#38bdf8';
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(Math.floor(cx) + 0.5, 1);
  ctx.lineTo(Math.floor(cx) + 0.5, h - 1);
  ctx.stroke();

  if (!info || !info.bothLoaded) return;

  if (!info.bothPlaying) {
    // Show BPM lock pill when loaded but not both playing
    ctx.fillStyle = info.bpmMatched ? '#22c55e' : '#f59e0b';
    ctx.fillRect(cx - 5, 4, 10, h - 8);
    return;
  }

  // Live phase displacement bar from center (-0.5..+0.5 beats -> left..right)
  const clamped = Math.max(-0.5, Math.min(0.5, info.phaseDiff || 0));
  const offsetPx = clamped * (w - 14);
  const markerX = cx + offsetPx;

  let col = '#22c55e';
  if (info.status === 'drift') col = '#f59e0b';
  else if (info.status === 'clash') col = '#ef4444';

  // Error bar from center to marker
  if (Math.abs(offsetPx) > 2) {
    ctx.fillStyle = col + '66';
    const x0 = Math.min(cx, markerX);
    ctx.fillRect(x0, 4, Math.abs(offsetPx), h - 8);
  }

  // Crisp moving Deck 2 beat phase marker
  ctx.fillStyle = col;
  ctx.fillRect(markerX - 3, 2, 6, h - 4);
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
  renderCenterVuBridge,
  renderHorizontalWaveforms,
  renderOverviewStripe,
  renderWhitePlatter,
  renderMasterLedMeter,
  renderPhaseMeterCanvas,
  formatTenths
};
