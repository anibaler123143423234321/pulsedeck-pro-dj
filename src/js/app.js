// PulseDeck Pro — Main Controller (Cross-Platform macOS & Windows)

(function () {
  const nativeBridge = window.pulseDeckNative || null;
  const isMac = (nativeBridge && nativeBridge.platform === 'darwin') || /Mac/i.test(navigator.platform || '');
  if (nativeBridge && isMac) {
    document.body.classList.add('is-mac-electron');
  }

  const engine = new window.PulseDeckAudioEngine();
  const visuals = window.PulseDeckVisuals;

  // UI state
  let viewMode = 'vertical';
  let waveformWindowSec = 9.0;
  const padModes = { 1: 'cue', 2: 'cue' }; // 'cue' | 'loop' | 'sampler'
  let autoMixRaf = null;

  // Crates & Library state
  const DEFAULT_CRATES = [
    { id: 'all', name: 'All...', system: true, icon: '★' },
    { id: 'audio', name: 'All Audio...', system: true, icon: '♪' },
    { id: 'recorded', name: 'Recorded', system: true, icon: '●' },
    { id: 'set_dj', name: 'Set DJ', system: false },
    { id: 'exitos', name: 'Éxitos Club', system: false },
    { id: 'house', name: 'House & Tech', system: false },
    { id: 'warmup', name: 'Warm Up', system: false },
    { id: 'eventos', name: 'Eventos', system: false }
  ];

  let crates = loadSavedCrates();
  let activeCrateId = 'all';
  let activeLibTab = 'all'; // 'all' | 'prepare' | 'history'
  let selectedTrackId = null;
  let nextTrackSeq = 1;

  // In-memory track catalog (holds demo tracks, imported local files, and recorded sets)
  const tracks = [];
  const prepareIds = new Set();
  const historyIds = [];
  const fileObjectMap = new Map(); // trackId -> File (browser mode) or ArrayBuffer (recorded)

  // DOM helpers
  const $ = (id) => document.getElementById(id);
  const statusEl = $('statusMessage');
  const setStatus = (msg) => { if (statusEl) statusEl.textContent = msg; };

  function loadSavedCrates() {
    try {
      const raw = localStorage.getItem('pulsedeck_crates_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length >= 3) return parsed;
      }
    } catch {}
    return DEFAULT_CRATES.map((c) => ({ ...c }));
  }

  function saveCrates() {
    try {
      localStorage.setItem('pulsedeck_crates_v1', JSON.stringify(crates));
    } catch {}
  }

  // ==================== BUILD PADS & SAMPLER UI ====================
  function buildDeckPads(deckNum) {
    const grid = $(`d${deckNum}PadsGrid`);
    grid.innerHTML = '';
    const deck = deckNum === 1 ? engine.deck1 : engine.deck2;
    const mode = padModes[deckNum];

    const loopPresets = [0.25, 0.5, 1, 2, 4, 8, 16, 32];
    for (let i = 0; i < 8; i++) {
      const btn = document.createElement('button');
      btn.className = 'cue-pad';
      btn.dataset.index = String(i);

      if (mode === 'cue') {
        const cue = deck.hotCues[i];
        if (cue.isSet) {
          btn.classList.add('is-set');
          btn.style.background = cue.color;
          btn.style.borderColor = '#ffffff';
          btn.innerHTML = `<span>${i + 1}</span><span class="cue-pad-sub">${visuals.formatTenths(cue.timeSec)}</span>`;
        } else {
          btn.textContent = '+';
        }
        btn.title = 'Clic: fijar o disparar Hot Cue • Clic derecho: borrar';
        btn.onclick = () => {
          engine.ensureResumed();
          deck.triggerHotCue(i);
          buildDeckPads(deckNum);
        };
        btn.oncontextmenu = (e) => {
          e.preventDefault();
          deck.clearHotCue(i);
          buildDeckPads(deckNum);
        };
      } else if (mode === 'loop') {
        const b = loopPresets[i];
        const active = deck.loopActive && Math.abs(deck.loopBeats - b) < 0.01;
        btn.textContent = b < 1 ? (b === 0.25 ? '1/4' : '1/2') : `${b} B`;
        if (active) {
          btn.classList.add('is-set');
          btn.style.background = '#0b74ba';
          btn.style.borderColor = '#38bdf8';
        }
        btn.onclick = () => {
          engine.ensureResumed();
          deck.setAutoLoop(b);
          buildDeckPads(deckNum);
        };
      } else {
        const padIdx = i % engine.samplerPads.length;
        const sp = engine.samplerPads[padIdx];
        btn.textContent = sp.name;
        btn.classList.add('is-set');
        btn.style.background = sp.color + '44';
        btn.style.borderColor = sp.color;
        btn.onclick = () => engine.triggerSamplerPad(padIdx);
      }

      grid.appendChild(btn);
    }
  }

  function buildSamplerDrawerPads() {
    const row = $('samplerPadsRow');
    row.innerHTML = '';
    engine.samplerPads.forEach((p, idx) => {
      const b = document.createElement('button');
      b.className = 'sampler-pad-btn';
      b.textContent = p.name;
      b.style.background = p.color + '55';
      b.style.borderColor = p.color;
      b.onclick = () => engine.triggerSamplerPad(idx);
      row.appendChild(b);
    });
  }

  // ==================== CRATES & LIBRARY RENDERING ====================
  function renderCrates() {
    const sb = $('cratesSidebar');
    sb.innerHTML = '';
    crates.forEach((c) => {
      const div = document.createElement('div');
      div.className = 'crate-item' + (c.id === activeCrateId && activeLibTab === 'all' ? ' selected' : '');
      const count = getTracksForCrate(c.id).length;

      if (c.system) {
        div.innerHTML = `<span class="crate-icon-sys">${c.icon || '★'}</span><span>${c.name}</span><span class="crate-count">${count}</span>`;
      } else {
        div.innerHTML = `<span class="crate-icon-box"></span><span>${c.name}</span><span class="crate-count">${count}</span>`;
      }
      div.onclick = () => {
        activeCrateId = c.id;
        activeLibTab = 'all';
        updateLibTabs();
        renderCrates();
        renderLibraryTable();
      };
      sb.appendChild(div);
    });
  }

  function getTracksForCrate(crateId) {
    if (crateId === 'all' || crateId === 'audio') return tracks;
    if (crateId === 'recorded') return tracks.filter((t) => t.crates.includes('recorded'));
    return tracks.filter((t) => t.crates.includes(crateId));
  }

  function renderLibraryTable() {
    const tbody = $('libraryTableBody');
    const q = ($('librarySearch').value || '').trim().toLowerCase();

    let list;
    if (activeLibTab === 'prepare') {
      list = tracks.filter((t) => prepareIds.has(t.id));
    } else if (activeLibTab === 'history') {
      list = historyIds.map((id) => tracks.find((t) => t.id === id)).filter(Boolean);
    } else {
      list = getTracksForCrate(activeCrateId);
    }

    if (q) {
      list = list.filter((t) =>
        (t.song || '').toLowerCase().includes(q) ||
        (t.artist || '').toLowerCase().includes(q) ||
        String(t.bpm || '').includes(q) ||
        (t.key || '').toLowerCase().includes(q) ||
        (t.filename || '').toLowerCase().includes(q)
      );
    }

    tbody.innerHTML = '';
    list.forEach((t, idx) => {
      const tr = document.createElement('tr');
      tr.draggable = true;
      if (t.id === selectedTrackId) tr.classList.add('selected');

      const durStr = t.duration ? formatMinSec(t.duration) : '--:--';
      const bpmStr = t.bpm ? t.bpm.toFixed(1) : '--';

      tr.innerHTML = `
        <td class="col-num">${idx + 1}</td>
        <td class="col-song">${escapeHtml(t.song)}</td>
        <td class="col-artist">${escapeHtml(t.artist)}</td>
        <td class="col-bpm">${bpmStr}</td>
        <td class="col-key" style="color:${t.keyColor || '#c084fc'}">${escapeHtml(t.key || '--')}</td>
        <td class="col-plays">${t.plays || 0}</td>
        <td class="col-genre">${escapeHtml(t.genre || '')}</td>
        <td class="col-time">${durStr}</td>
        <td class="col-file">${escapeHtml(t.filename)}</td>
        <td class="col-actions">
          <button class="row-load-btn d1" title="Cargar en Deck 1">1</button>
          <button class="row-load-btn d2" title="Cargar en Deck 2">2</button>
        </td>
      `;

      tr.onclick = () => {
        selectedTrackId = t.id;
        renderLibraryTable();
      };
      tr.ondblclick = () => {
        const target = !engine.deck1.isPlaying || engine.deck2.isPlaying ? 1 : 2;
        loadTrackIntoDeck(t, target);
      };
      tr.ondragstart = (e) => {
        e.dataTransfer.setData('text/pulsedeck-track-id', String(t.id));
      };

      const btn1 = tr.querySelector('.row-load-btn.d1');
      const btn2 = tr.querySelector('.row-load-btn.d2');
      btn1.onclick = (e) => { e.stopPropagation(); loadTrackIntoDeck(t, 1); };
      btn2.onclick = (e) => { e.stopPropagation(); loadTrackIntoDeck(t, 2); };

      tbody.appendChild(tr);
    });
  }

  function updateLibTabs() {
    $('tabPrepare').classList.toggle('active', activeLibTab === 'prepare');
    $('tabHistory').classList.toggle('active', activeLibTab === 'history');
  }

  // ==================== TRACK IMPORT & DECK LOADING ====================
  function addTrackEntry({ song, artist, filename, filePath, bpm, key, keyColor, duration, genre, isDemo, demoPreset, crateIds, fileObj, arrayBuffer }) {
    const id = nextTrackSeq++;
    const entry = {
      id,
      song: song || filename,
      artist: artist || 'Desconocido',
      filename: filename || song,
      filePath: filePath || null,
      bpm: bpm || 0,
      key: key || '--',
      keyColor: keyColor || '#c084fc',
      duration: duration || 0,
      plays: 0,
      genre: genre || 'DJ Audio',
      isDemo: !!isDemo,
      demoPreset: demoPreset || null,
      crates: Array.isArray(crateIds) ? crateIds : ['all']
    };
    tracks.unshift(entry);
    if (fileObj) fileObjectMap.set(id, { type: 'file', data: fileObj });
    if (arrayBuffer) fileObjectMap.set(id, { type: 'buffer', data: arrayBuffer });
    return entry;
  }

  function parseFileNameMeta(fileName) {
    const base = fileName.replace(/\.[^.]+$/, '');
    const sep = base.indexOf(' - ');
    if (sep > 0) {
      return { artist: base.slice(0, sep).trim(), song: base.slice(sep + 3).trim() };
    }
    return { artist: 'Biblioteca Local', song: base };
  }

  async function loadTrackIntoDeck(trackEntry, deckNum) {
    if (!trackEntry) return;
    const deck = deckNum === 1 ? engine.deck1 : engine.deck2;
    setStatus(`Cargando "${trackEntry.song}" en Deck ${deckNum}...`);

    try {
      let decoded;
      if (trackEntry.isDemo) {
        decoded = engine.generateDemoTrack(trackEntry.demoPreset);
      } else {
        let ab = null;
        const stored = fileObjectMap.get(trackEntry.id);
        if (stored && stored.type === 'buffer') {
          ab = stored.data;
        } else if (stored && stored.type === 'file') {
          ab = await stored.data.arrayBuffer();
        } else if (nativeBridge && trackEntry.filePath) {
          ab = await nativeBridge.readAudioFile(trackEntry.filePath);
        }
        if (!ab) {
          throw new Error('No se pudo leer el archivo de audio.');
        }
        decoded = await engine.decodeArrayBuffer(ab, trackEntry);
      }

      deck.loadBuffer(decoded.audioBuffer, trackEntry, decoded.analysis);
      trackEntry.bpm = decoded.analysis.bpm;
      trackEntry.key = decoded.analysis.key;
      trackEntry.keyColor = decoded.analysis.keyColor;
      trackEntry.duration = decoded.analysis.duration;
      trackEntry.plays = (trackEntry.plays || 0) + 1;
      if (!historyIds.includes(trackEntry.id)) historyIds.unshift(trackEntry.id);

      updateDeckHeader(deckNum);
      syncPitchUiFromDeck(deckNum);
      buildDeckPads(deckNum);
      renderCrates();
      renderLibraryTable();
      setStatus(`Deck ${deckNum}: ${trackEntry.song} (${trackEntry.bpm.toFixed(1)} BPM • Key ${trackEntry.key})`);
    } catch (err) {
      setStatus(`Error cargando pista en Deck ${deckNum}: ${err.message}`);
    }
  }

  function updateDeckHeader(deckNum) {
    const deck = deckNum === 1 ? engine.deck1 : engine.deck2;
    const p = `d${deckNum}`;
    if (!deck.hasTrack) {
      $(`${p}Title`).textContent = 'Sin pista cargada';
      $(`${p}Bpm`).textContent = '---.-';
      $(`${p}Key`).textContent = '--';
      $(`${p}Duration`).textContent = '00:00.0';
      return;
    }
    $(`${p}Title`).textContent = deck.meta.song;
    $(`${p}Bpm`).textContent = deck.effectiveBpm.toFixed(1);
    const keyEl = $(`${p}Key`);
    keyEl.textContent = deck.analysis.key || '--';
    keyEl.style.color = deck.analysis.keyColor || '#c084fc';
    $(`${p}Duration`).textContent = visuals.formatTenths(deck.duration);
  }

  function syncPitchUiFromDeck(deckNum) {
    const deck = deckNum === 1 ? engine.deck1 : engine.deck2;
    if (Math.abs(deck.pitchPercent) > deck.pitchRange) {
      deck.pitchRange = Math.abs(deck.pitchPercent) > 16 ? 50 : 16;
    }
    const slider = $(`d${deckNum}PitchSlider`);
    const rangeBtn = $(`d${deckNum}PitchRange`);
    slider.min = -deck.pitchRange;
    slider.max = deck.pitchRange;
    slider.value = deck.pitchPercent;
    rangeBtn.textContent = `±${deck.pitchRange}`;
  }

  async function importFilesFlow(targetDeckNum = 0) {
    if (nativeBridge && nativeBridge.openAudioFiles) {
      const items = await nativeBridge.openAudioFiles();
      if (!items || !items.length) return;
      let first = null;
      const targetCrate = activeCrateId !== 'all' && activeCrateId !== 'audio' && activeCrateId !== 'recorded' ? [activeCrateId] : [];
      items.forEach((it) => {
        const meta = parseFileNameMeta(it.fileName);
        const entry = addTrackEntry({
          song: meta.song,
          artist: meta.artist,
          filename: it.fileName,
          filePath: it.filePath,
          genre: it.ext,
          crateIds: targetCrate
        });
        if (!first) first = entry;
      });
      renderCrates();
      renderLibraryTable();
      if (targetDeckNum > 0 && first) await loadTrackIntoDeck(first, targetDeckNum);
      setStatus(`Se importaron ${items.length} pista(s) a tu biblioteca.`);
      return;
    }

    const input = $('hiddenFileInput');
    input.value = '';
    input.onchange = async () => {
      const files = Array.from(input.files || []);
      if (!files.length) return;
      let first = null;
      const targetCrate = activeCrateId !== 'all' && activeCrateId !== 'audio' && activeCrateId !== 'recorded' ? [activeCrateId] : [];
      files.forEach((f) => {
        const meta = parseFileNameMeta(f.name);
        const entry = addTrackEntry({
          song: meta.song,
          artist: meta.artist,
          filename: f.name,
          genre: (f.name.split('.').pop() || 'AUDIO').toUpperCase(),
          crateIds: targetCrate,
          fileObj: f
        });
        if (!first) first = entry;
      });
      renderCrates();
      renderLibraryTable();
      if (targetDeckNum > 0 && first) await loadTrackIntoDeck(first, targetDeckNum);
      setStatus(`Se agregaron ${files.length} pista(s).`);
    };
    input.click();
  }

  async function importFolderAsCrate() {
    if (nativeBridge && nativeBridge.openMusicFolder) {
      const res = await nativeBridge.openMusicFolder();
      if (!res || !res.folder || !res.files.length) return;
      const crateId = 'crate_' + Date.now();
      crates.push({ id: crateId, name: res.folderName || 'Carpeta', system: false });
      saveCrates();
      res.files.forEach((it) => {
        const meta = parseFileNameMeta(it.fileName);
        addTrackEntry({
          song: meta.song,
          artist: meta.artist,
          filename: it.fileName,
          filePath: it.filePath,
          genre: it.ext,
          crateIds: [crateId]
        });
      });
      activeCrateId = crateId;
      renderCrates();
      renderLibraryTable();
      setStatus(`Crate "${res.folderName}" creado con ${res.files.length} pista(s).`);
      return;
    }

    const input = $('hiddenFolderInput');
    input.value = '';
    input.onchange = () => {
      const files = Array.from(input.files || []).filter((f) =>
        /\.(mp3|wav|aif|aiff|flac|m4a|ogg|aac|webm|mp4)$/i.test(f.name)
      );
      if (!files.length) return;
      const folderName = (files[0].webkitRelativePath || 'Música').split('/')[0] || 'Carpeta';
      const crateId = 'crate_' + Date.now();
      crates.push({ id: crateId, name: folderName, system: false });
      saveCrates();
      files.forEach((f) => {
        const meta = parseFileNameMeta(f.name);
        addTrackEntry({
          song: meta.song,
          artist: meta.artist,
          filename: f.name,
          genre: (f.name.split('.').pop() || 'AUDIO').toUpperCase(),
          crateIds: [crateId],
          fileObj: f
        });
      });
      activeCrateId = crateId;
      renderCrates();
      renderLibraryTable();
      setStatus(`Crate "${folderName}" importado con ${files.length} pista(s).`);
    };
    input.click();
  }

  // ==================== INTERACTIVE DECK & MIXER WIRING ====================
  function wireDeckControls(deckNum) {
    const deck = deckNum === 1 ? engine.deck1 : engine.deck2;
    const other = deckNum === 1 ? engine.deck2 : engine.deck1;
    const p = `d${deckNum}`;

    $(`${p}Play`).onclick = () => { engine.ensureResumed(); deck.togglePlay(); };
    $(`${p}Cue`).onclick = () => { engine.ensureResumed(); deck.triggerMainCue(); };
    $(`${p}Cue`).oncontextmenu = (e) => { e.preventDefault(); engine.ensureResumed(); deck.jumpToCueAndPlay(); };

    $(`${p}Sync`).onclick = () => {
      if (deck.syncToDeck(other)) {
        syncPitchUiFromDeck(deckNum);
        updateDeckHeader(deckNum);
        setStatus(`Deck ${deckNum} sincronizado a ${deck.effectiveBpm.toFixed(1)} BPM.`);
      } else {
        setStatus('Carga pistas en ambos decks para usar SYNC.');
      }
    };
    $(`${p}SyncOff`).onclick = () => {
      deck.syncLocked = false;
      deck.setPitchPercent(0);
      syncPitchUiFromDeck(deckNum);
      updateDeckHeader(deckNum);
    };

    $(`btnBrake${deckNum}`).onclick = () => deck.triggerBrakeStop();
    $(`${p}LoadBtn`).onclick = () => importFilesFlow(deckNum);

    $(`${p}Repeat`).onclick = (e) => {
      deck.repeatEnabled = !deck.repeatEnabled;
      e.target.classList.toggle('active', deck.repeatEnabled);
    };
    $(`${p}KeyLock`).onclick = (e) => {
      deck.keyLock = !deck.keyLock;
      e.target.classList.toggle('active', deck.keyLock);
    };
    $(`${p}Tap`).onclick = () => {
      const b = deck.tapBpm();
      if (b > 0) updateDeckHeader(deckNum);
    };

    // Beatgrid / phase nudge buttons
    const bindNudge = (el, delta) => {
      el.onmousedown = () => deck.setNudge(delta);
      el.onmouseup = () => deck.setNudge(0);
      el.onmouseleave = () => deck.setNudge(0);
    };
    bindNudge($(`${p}NudgeBack`), -0.06);
    bindNudge($(`${p}NudgeFwd`), 0.06);

    // Pitch slider & range
    const pitchSlider = $(`${p}PitchSlider`);
    pitchSlider.oninput = () => {
      deck.setPitchPercent(parseFloat(pitchSlider.value));
      updateDeckHeader(deckNum);
    };
    $(`${p}PitchReset`).onclick = () => {
      deck.setPitchPercent(0);
      syncPitchUiFromDeck(deckNum);
      updateDeckHeader(deckNum);
    };
    $(`${p}PitchRange`).onclick = () => {
      deck.pitchRange = deck.pitchRange === 8 ? 16 : (deck.pitchRange === 16 ? 50 : 8);
      syncPitchUiFromDeck(deckNum);
    };

    // Loop strip buttons
    document.querySelectorAll(`.loop-beat[data-deck="${deckNum}"]`).forEach((btn) => {
      btn.onclick = () => {
        engine.ensureResumed();
        deck.setAutoLoop(parseFloat(btn.dataset.beats));
        if (padModes[deckNum] === 'loop') buildDeckPads(deckNum);
      };
    });
    document.querySelectorAll(`.loop-nav[data-deck="${deckNum}"]`).forEach((btn) => {
      btn.onclick = () => {
        if (btn.dataset.loopact === 'half') deck.halveLoop();
        else deck.doubleLoop();
      };
    });
    $(`${p}LoopToggle`).onclick = () => {
      if (deck.loopActive) deck.exitLoop();
      else deck.setAutoLoop(deck.loopBeats || 4);
    };
    $(`${p}LoopExit`).onclick = () => deck.exitLoop();

    // Pad mode edge strip buttons
    document.querySelectorAll(`.edge-icon[data-deck="${deckNum}"][data-padmode]`).forEach((btn) => {
      btn.onclick = () => {
        padModes[deckNum] = btn.dataset.padmode;
        document.querySelectorAll(`.edge-icon[data-deck="${deckNum}"][data-padmode]`).forEach((b) =>
          b.classList.toggle('active', b === btn)
        );
        buildDeckPads(deckNum);
      };
    });

    // Overview click & drag seek
    const ovCanvas = $(`${p}OverviewCanvas`);
    let ovDragging = false;
    const seekFromOverview = (evt) => {
      const rect = ovCanvas.getBoundingClientRect();
      const ratio = Math.max(0, Math.min(1, (evt.clientX - rect.left) / rect.width));
      deck.seekRatio(ratio);
    };
    ovCanvas.onmousedown = (e) => { ovDragging = true; seekFromOverview(e); };
    window.addEventListener('mousemove', (e) => { if (ovDragging) seekFromOverview(e); });
    window.addEventListener('mouseup', () => { ovDragging = false; });

    // Interactive White Platter Scratch
    const platterCanvas = $(`${p}PlatterCanvas`);
    let scratching = false;
    let lastAngle = 0;
    const angleOf = (evt) => {
      const r = platterCanvas.getBoundingClientRect();
      return Math.atan2(evt.clientY - (r.top + r.height / 2), evt.clientX - (r.left + r.width / 2));
    };
    platterCanvas.onmousedown = (e) => {
      if (!deck.hasTrack) return;
      scratching = true;
      lastAngle = angleOf(e);
      deck.beginScratch();
    };
    window.addEventListener('mousemove', (e) => {
      if (!scratching) return;
      const ang = angleOf(e);
      let d = ang - lastAngle;
      if (d > Math.PI) d -= Math.PI * 2;
      if (d < -Math.PI) d += Math.PI * 2;
      lastAngle = ang;
      deck.scrubBySeconds((d / (Math.PI * 2)) * 1.8);
    });
    window.addEventListener('mouseup', () => {
      if (!scratching) return;
      scratching = false;
      deck.endScratch();
    });

    // Drag & Drop files OR library rows directly onto Deck
    const zone = $(`deck${deckNum}Zone`);
    zone.ondragover = (e) => { e.preventDefault(); zone.classList.add('drag-over'); };
    zone.ondragleave = () => zone.classList.remove('drag-over');
    zone.ondrop = async (e) => {
      e.preventDefault();
      zone.classList.remove('drag-over');
      const internalId = e.dataTransfer.getData('text/pulsedeck-track-id');
      if (internalId) {
        const found = tracks.find((t) => String(t.id) === internalId);
        if (found) await loadTrackIntoDeck(found, deckNum);
        return;
      }
      const files = Array.from(e.dataTransfer.files || []);
      if (files.length > 0) {
        const f = files[0];
        const meta = parseFileNameMeta(f.name);
        const entry = addTrackEntry({
          song: meta.song,
          artist: meta.artist,
          filename: f.name,
          filePath: f.path || null,
          genre: (f.name.split('.').pop() || 'AUDIO').toUpperCase(),
          fileObj: f
        });
        renderCrates();
        renderLibraryTable();
        await loadTrackIntoDeck(entry, deckNum);
      }
    };

    // Mixer Drawer channel controls
    $(`m${deckNum}Trim`).oninput = (e) => deck.setTrim(parseFloat(e.target.value));
    $(`m${deckNum}High`).oninput = (e) => deck.setEq('high', parseFloat(e.target.value));
    $(`m${deckNum}Mid`).oninput = (e) => deck.setEq('mid', parseFloat(e.target.value));
    $(`m${deckNum}Low`).oninput = (e) => deck.setEq('low', parseFloat(e.target.value));
    $(`m${deckNum}Filter`).oninput = (e) => deck.setFilter(parseFloat(e.target.value));
    $(`m${deckNum}Vol`).oninput = (e) => deck.setChannelVolume(parseFloat(e.target.value));

    // Double-click any mixer slider to reset to center
    [`m${deckNum}Trim`, `m${deckNum}High`, `m${deckNum}Mid`, `m${deckNum}Low`].forEach((id) => {
      $(id).ondblclick = (e) => { e.target.value = 1; e.target.dispatchEvent(new Event('input')); };
    });
    $(`m${deckNum}Filter`).ondblclick = (e) => { e.target.value = 0; e.target.dispatchEvent(new Event('input')); };

    // 3-Slot Multi-FX Rack per Deck (27 Pro FX + Reverb Pro pre-selected in Slot 1!)
    buildFxSlotsForDeck(deckNum);
  }

  function buildFxSlotsForDeck(deckNum) {
    const deck = deckNum === 1 ? engine.deck1 : engine.deck2;
    const container = $(`fx${deckNum}SlotsRow`);
    container.innerHTML = '';

    // Preload Slot 1 = Reverb Pro (Hall), Slot 2 = Echo (BPM Sync), Slot 3 = Jet Flanger
    const defaults = ['reverb_pro', 'echo', 'jet_flanger'];
    const slotUiRefs = [];

    for (let s = 0; s < 3; s++) {
      const slotIdx = s;
      const card = document.createElement('div');
      card.className = 'fx-slot-card';

      const top = document.createElement('div');
      top.className = 'fx-slot-top';

      const onBtn = document.createElement('button');
      onBtn.className = 'fx-on-btn';
      onBtn.textContent = `FX${s + 1}`;

      const sel = document.createElement('select');
      sel.className = 'fx-slot-select';
      (window.FX_CATALOG || []).forEach((fx) => {
        const opt = document.createElement('option');
        opt.value = fx.id;
        opt.textContent = fx.name;
        if (fx.id === defaults[s]) opt.selected = true;
        sel.appendChild(opt);
      });

      top.appendChild(onBtn);
      top.appendChild(sel);

      const depthWrap = document.createElement('div');
      depthWrap.className = 'fx-slot-depth';
      const depthSlider = document.createElement('input');
      depthSlider.type = 'range';
      depthSlider.min = '0';
      depthSlider.max = '1';
      depthSlider.step = '0.02';
      depthSlider.value = s === 0 ? '0.52' : '0.45';
      const depthPct = document.createElement('span');
      depthPct.textContent = `${Math.round(parseFloat(depthSlider.value) * 100)}%`;

      depthWrap.appendChild(depthSlider);
      depthWrap.appendChild(depthPct);

      card.appendChild(top);
      card.appendChild(depthWrap);
      container.appendChild(card);

      let isOn = false;
      const pushSlot = () => {
        const depth = parseFloat(depthSlider.value);
        depthPct.textContent = `${Math.round(depth * 100)}%`;
        card.classList.toggle('on', isOn && sel.value !== 'off');
        onBtn.classList.toggle('on', isOn && sel.value !== 'off');
        deck.setFxSlot(slotIdx, {
          type: sel.value,
          enabled: isOn,
          depth,
          beatDiv: parseFloat($(`fx${deckNum}Beat`).value),
          tone: parseFloat($(`fx${deckNum}Tone`).value)
        });
      };

      onBtn.onclick = () => {
        engine.ensureResumed();
        isOn = !isOn;
        pushSlot();
        if (isOn) setStatus(`Deck ${deckNum} FX${slotIdx + 1}: ${sel.options[sel.selectedIndex].text} ACTIVO`);
      };
      sel.onchange = () => {
        if (sel.value === 'off') isOn = false;
        pushSlot();
      };
      depthSlider.oninput = () => pushSlot();

      slotUiRefs.push({
        activateWith(fxId, depthVal) {
          sel.value = fxId;
          depthSlider.value = String(depthVal);
          isOn = !isOn || sel.value !== fxId ? true : false;
          pushSlot();
        },
        togglePreset(fxId, depthVal) {
          if (isOn && sel.value === fxId) {
            isOn = false;
          } else {
            sel.value = fxId;
            depthSlider.value = String(depthVal);
            isOn = true;
          }
          pushSlot();
          return isOn;
        },
        refreshShared() { pushSlot(); }
      });
    }

    $(`fx${deckNum}Beat`).onchange = () => slotUiRefs.forEach((r) => r.refreshShared());
    $(`fx${deckNum}Tone`).oninput = () => slotUiRefs.forEach((r) => r.refreshShared());

    // Quick 1-click ★ REVERB PRO and ECHO OUT buttons
    $(`btnQuickReverb${deckNum}`).onclick = (e) => {
      engine.ensureResumed();
      const active = slotUiRefs[0].togglePreset('reverb_pro', 0.58);
      e.target.classList.toggle('active', active);
      setStatus(`Deck ${deckNum}: ★ Reverb Pro (Hall Studio) ${active ? 'ACTIVADO' : 'desactivado'}.`);
    };
    $(`btnQuickEchoOut${deckNum}`).onclick = (e) => {
      engine.ensureResumed();
      const active = slotUiRefs[1].togglePreset('echo_out', 0.65);
      e.target.classList.toggle('active', active);
      setStatus(`Deck ${deckNum}: ★ Echo Out (Echo + Epic Reverb) ${active ? 'ACTIVADO' : 'desactivado'}.`);
    };
  }

  // ==================== GLOBAL & DRAWER CONTROLS ====================
  function syncCrossfaderUi(val) {
    $('microCrossfader').value = val;
    $('drawerCrossfader').value = val;
    engine.setCrossfader(val);
  }

  function triggerAutoMix(durationSec = 6) {
    engine.ensureResumed();
    if (autoMixRaf) cancelAnimationFrame(autoMixRaf);
    const startVal = engine.crossfader;
    const targetVal = startVal <= 0 ? 1 : -1;
    if (targetVal > 0 && engine.deck2.hasTrack && !engine.deck2.isPlaying) engine.deck2.play();
    if (targetVal < 0 && engine.deck1.hasTrack && !engine.deck1.isPlaying) engine.deck1.play();

    const startMs = performance.now();
    const totalMs = durationSec * 1000;
    const step = (now) => {
      const p = Math.min(1, (now - startMs) / totalMs);
      const eased = 0.5 - 0.5 * Math.cos(p * Math.PI);
      syncCrossfaderUi(startVal + (targetVal - startVal) * eased);
      if (p < 1) autoMixRaf = requestAnimationFrame(step);
      else autoMixRaf = null;
    };
    autoMixRaf = requestAnimationFrame(step);
    setStatus(`Auto-Mix hacia Deck ${targetVal > 0 ? 2 : 1} (${durationSec}s)...`);
  }

  function wireGlobalControls() {
    // View Mode: Vertical vs Horizontal
    $('viewModeSelect').onchange = (e) => {
      viewMode = e.target.value;
      document.body.classList.toggle('view-vertical', viewMode === 'vertical');
      document.body.classList.toggle('view-horizontal', viewMode === 'horizontal');
      $('horizontalWaveBar').classList.toggle('hidden', viewMode !== 'horizontal');
    };

    $('btnZoomOut').onclick = () => { waveformWindowSec = Math.min(20, waveformWindowSec + 2); };
    $('btnZoomIn').onclick = () => { waveformWindowSec = Math.max(4, waveformWindowSec - 2); };

    // Collapsible Drawers
    const bindDrawer = (btnId, drawerId) => {
      $(btnId).onclick = () => {
        const d = $(drawerId);
        const open = d.classList.contains('hidden');
        d.classList.toggle('hidden', !open);
        $(btnId).classList.toggle('active-blue', open);
      };
    };
    bindDrawer('btnToggleMixer', 'drawerMixer');
    bindDrawer('btnToggleFx', 'drawerFx');
    bindDrawer('btnToggleStems', 'drawerStems');
    bindDrawer('btnToggleSampler', 'drawerSampler');
    bindDrawer('btnToggleRec', 'drawerRec');

    // Expansions Modal
    $('btnExpansions').onclick = () => $('expansionsModal').classList.remove('hidden');
    $('btnCloseExpansions').onclick = () => $('expansionsModal').classList.add('hidden');
    $('expansionsModal').onclick = (e) => {
      if (e.target.id === 'expansionsModal') $('expansionsModal').classList.add('hidden');
    };

    // Live Stems Buttons
    document.querySelectorAll('.stem-btn').forEach((btn) => {
      btn.onclick = () => {
        const deck = btn.dataset.deck === '1' ? engine.deck1 : engine.deck2;
        const stem = btn.dataset.stem;
        const next = !deck.stemState[stem];
        deck.setStem(stem, next);
        btn.classList.toggle('active', next);
      };
    });
    document.querySelectorAll('.stem-preset-btn').forEach((btn) => {
      btn.onclick = () => {
        const dNum = btn.dataset.deck;
        const deck = dNum === '1' ? engine.deck1 : engine.deck2;
        const p = btn.dataset.preset;
        const cfg = p === 'acapella'
          ? { vocal: true, inst: false, bass: false }
          : p === 'inst'
            ? { vocal: false, inst: true, bass: true }
            : { vocal: true, inst: true, bass: true };
        Object.keys(cfg).forEach((s) => {
          deck.setStem(s, cfg[s]);
          const sb = document.querySelector(`.stem-btn[data-deck="${dNum}"][data-stem="${s}"]`);
          if (sb) sb.classList.toggle('active', cfg[s]);
        });
      };
    });

    // Master Volume
    $('masterVolSlider').oninput = (e) => engine.setMasterVolume(parseFloat(e.target.value));

    // Crossfaders
    $('microCrossfader').oninput = (e) => { if (autoMixRaf) cancelAnimationFrame(autoMixRaf); syncCrossfaderUi(parseFloat(e.target.value)); };
    $('drawerCrossfader').oninput = (e) => { if (autoMixRaf) cancelAnimationFrame(autoMixRaf); syncCrossfaderUi(parseFloat(e.target.value)); };
    $('microCrossfader').ondblclick = () => syncCrossfaderUi(0);
    $('drawerCrossfader').ondblclick = () => syncCrossfaderUi(0);
    $('cfCurveSelect').onchange = (e) => engine.setCrossfaderCurve(e.target.value);
    $('btnQuickAutoMix').onclick = () => triggerAutoMix(6);
    $('btnAutoMixDrawer').onclick = () => triggerAutoMix(6);

    // Kill EQ buttons
    document.querySelectorAll('.kill-chip').forEach((btn) => {
      let killed = false;
      btn.onclick = (e) => {
        e.preventDefault();
        killed = !killed;
        btn.classList.toggle('killed', killed);
        const deck = btn.dataset.deck === '1' ? engine.deck1 : engine.deck2;
        deck.setKill(btn.dataset.band, killed);
      };
    });

    // Sampler Drawer volume & stop
    $('samplerVol').oninput = (e) => { engine.samplerGain.gain.value = parseFloat(e.target.value); };
    $('btnSamplerStop').onclick = () => engine.stopAllSampler();

    // Vertical Waveform scrubbing
    const cw = $('centerWaveCanvas');
    let wfScrubDeck = null;
    let wfLastY = 0;
    cw.onmousedown = (e) => {
      const r = cw.getBoundingClientRect();
      wfScrubDeck = (e.clientX - r.left) < r.width * 0.5 ? engine.deck1 : engine.deck2;
      if (wfScrubDeck.hasTrack) {
        wfLastY = e.clientY;
        wfScrubDeck.beginScratch();
      }
    };
    window.addEventListener('mousemove', (e) => {
      if (!wfScrubDeck) return;
      const dy = e.clientY - wfLastY;
      wfLastY = e.clientY;
      const secPerPx = waveformWindowSec / Math.max(100, cw.getBoundingClientRect().height);
      wfScrubDeck.scrubBySeconds(-dy * secPerPx);
    });
    window.addEventListener('mouseup', () => {
      if (!wfScrubDeck) return;
      wfScrubDeck.endScratch();
      wfScrubDeck = null;
    });

    // Recording WAV
    $('btnRecordStartStop').onclick = async () => {
      if (!engine.isRecording) {
        engine.startRecording();
        $('btnRecordStartStop').textContent = '■ DETENER Y GUARDAR WAV';
        $('btnRecordStartStop').classList.add('active-red');
        $('btnToggleRec').classList.add('active-red');
        setStatus('Grabando tu sesión DJ en vivo (WAV estéreo)...');
      } else {
        const wavBuf = engine.stopRecordingAndBuildWav();
        $('btnRecordStartStop').textContent = '● INICIAR GRABACIÓN';
        $('btnRecordStartStop').classList.remove('active-red');
        $('btnToggleRec').classList.remove('active-red');
        $('recElapsed').textContent = '00:00';

        if (!wavBuf) return;
        const stamp = new Date().toISOString().replace(/[:.T]/g, '-').slice(0, 19);
        const fileName = `PulseDeck_Set_${stamp}.wav`;

        let savedPath = null;
        if (nativeBridge && nativeBridge.saveRecording) {
          const res = await nativeBridge.saveRecording(wavBuf, fileName);
          if (res && res.saved) savedPath = res.filePath;
        } else {
          const blob = new Blob([wavBuf], { type: 'audio/wav' });
          const url = URL.createObjectURL(blob);
          const a = document.createElement('a');
          a.href = url;
          a.download = fileName;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 5000);
        }

        // Add straight to "Recorded" Crate!
        addTrackEntry({
          song: fileName.replace('.wav', ''),
          artist: 'Live DJ Set',
          filename: fileName,
          filePath: savedPath,
          genre: 'Recorded WAV',
          crateIds: ['recorded'],
          arrayBuffer: wavBuf
        });
        renderCrates();
        renderLibraryTable();
        setStatus(`Sesión grabada guardada: ${savedPath || fileName} (disponible en Crate "Recorded").`);
      }
    };

    // Library Toolbar & Crates
    $('btnImportFiles').onclick = () => importFilesFlow(0);
    $('tabFiles').onclick = () => importFilesFlow(0);
    $('btnImportFolder').onclick = () => importFolderAsCrate();
    $('tabBrowse').onclick = () => importFolderAsCrate();

    $('btnNewCrate').onclick = () => {
      const name = prompt('Nombre del nuevo Crate:');
      if (!name || !name.trim()) return;
      const id = 'crate_' + Date.now();
      crates.push({ id, name: name.trim(), system: false });
      saveCrates();
      activeCrateId = id;
      renderCrates();
      renderLibraryTable();
    };

    $('tabPrepare').onclick = () => {
      activeLibTab = activeLibTab === 'prepare' ? 'all' : 'prepare';
      updateLibTabs();
      renderLibraryTable();
    };
    $('tabHistory').onclick = () => {
      activeLibTab = activeLibTab === 'history' ? 'all' : 'history';
      updateLibTabs();
      renderLibraryTable();
    };

    $('librarySearch').oninput = () => renderLibraryTable();

    $('btnLoadSelected1').onclick = () => {
      const t = tracks.find((x) => x.id === selectedTrackId);
      if (t) loadTrackIntoDeck(t, 1);
    };
    $('btnLoadSelected2').onclick = () => {
      const t = tracks.find((x) => x.id === selectedTrackId);
      if (t) loadTrackIntoDeck(t, 2);
    };

    // MIDI Controller integration
    const midiActions = ['crossfader', 'vol1', 'vol2', 'play1', 'play2', 'cue1', 'cue2', 'sync1', 'sync2', 'filter1', 'filter2'];
    let midiLearnIdx = 0;
    const midi = new window.WebMidiManager((action, norm) => {
      if (action === 'crossfader') syncCrossfaderUi(norm * 2 - 1);
      else if (action === 'vol1') { $('m1Vol').value = norm; engine.deck1.setChannelVolume(norm); }
      else if (action === 'vol2') { $('m2Vol').value = norm; engine.deck2.setChannelVolume(norm); }
      else if (action === 'play1') engine.deck1.togglePlay();
      else if (action === 'play2') engine.deck2.togglePlay();
      else if (action === 'cue1') engine.deck1.triggerMainCue();
      else if (action === 'cue2') engine.deck2.triggerMainCue();
      else if (action === 'sync1') { engine.deck1.syncToDeck(engine.deck2); syncPitchUiFromDeck(1); }
      else if (action === 'sync2') { engine.deck2.syncToDeck(engine.deck1); syncPitchUiFromDeck(2); }
      else if (action === 'filter1') { $('m1Filter').value = norm * 2 - 1; engine.deck1.setFilter(norm * 2 - 1); }
      else if (action === 'filter2') { $('m2Filter').value = norm * 2 - 1; engine.deck2.setFilter(norm * 2 - 1); }
    }, (msg) => setStatus(msg));

    $('btnMidi').onclick = async () => {
      if (!midi.access) {
        const devs = await midi.init();
        if (!devs.length) {
          setStatus('No se detectó controlador USB MIDI. Conecta tu Pioneer/Numark/Hercules y vuelve a pulsar MIDI.');
          return;
        }
        $('btnMidi').classList.add('active-blue');
      }
      midi.startLearn(midiActions[midiLearnIdx]);
      midiLearnIdx = (midiLearnIdx + 1) % midiActions.length;
    };

    // Keyboard Shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      const k = e.key.toLowerCase();
      if (k === 'q') { engine.ensureResumed(); engine.deck1.togglePlay(); }
      else if (k === 'w') { engine.ensureResumed(); engine.deck1.triggerMainCue(); }
      else if (k === 's') { engine.deck1.syncToDeck(engine.deck2); syncPitchUiFromDeck(1); updateDeckHeader(1); }
      else if (k === '1') { engine.deck1.triggerHotCue(0); buildDeckPads(1); }
      else if (k === '2') { engine.deck1.triggerHotCue(1); buildDeckPads(1); }
      else if (k === '3') { engine.deck1.triggerHotCue(2); buildDeckPads(1); }
      else if (k === '4') { engine.deck1.triggerHotCue(3); buildDeckPads(1); }
      else if (k === 'p') { engine.ensureResumed(); engine.deck2.togglePlay(); }
      else if (k === 'o') { engine.ensureResumed(); engine.deck2.triggerMainCue(); }
      else if (k === 'l') { engine.deck2.syncToDeck(engine.deck1); syncPitchUiFromDeck(2); updateDeckHeader(2); }
      else if (k === '7') { engine.deck2.triggerHotCue(0); buildDeckPads(2); }
      else if (k === '8') { engine.deck2.triggerHotCue(1); buildDeckPads(2); }
      else if (k === '9') { engine.deck2.triggerHotCue(2); buildDeckPads(2); }
      else if (k === '0') { engine.deck2.triggerHotCue(3); buildDeckPads(2); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); syncCrossfaderUi(Math.max(-1, engine.crossfader - 0.12)); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); syncCrossfaderUi(Math.min(1, engine.crossfader + 0.12)); }
      else if (e.key === ' ') { e.preventDefault(); triggerAutoMix(6); }
    });
  }

  // ==================== 60 FPS ANIMATION LOOP ====================
  function renderLoop() {
    if (viewMode === 'vertical') {
      visuals.renderVerticalCenterWaveforms($('centerWaveCanvas'), engine.deck1, engine.deck2, waveformWindowSec);
    } else {
      visuals.renderHorizontalWaveforms($('horizontalWaveCanvas'), engine.deck1, engine.deck2, waveformWindowSec);
    }

    visuals.renderWhitePlatter($('d1PlatterCanvas'), engine.deck1, '#1ea7fd');
    visuals.renderWhitePlatter($('d2PlatterCanvas'), engine.deck2, '#f59e0b');
    visuals.renderOverviewStripe($('d1OverviewCanvas'), engine.deck1, '#1ea7fd');
    visuals.renderOverviewStripe($('d2OverviewCanvas'), engine.deck2, '#f59e0b');
    visuals.renderMasterLedMeter($('masterLedCanvas'), engine.readMasterPeak());

    // Live transport button glow states
    $('d1Play').classList.toggle('playing', engine.deck1.isPlaying);
    $('d1Play').textContent = engine.deck1.isPlaying ? '❚❚' : '▶';
    $('d2Play').classList.toggle('playing', engine.deck2.isPlaying);
    $('d2Play').textContent = engine.deck2.isPlaying ? '❚❚' : '▶';
    $('d1Sync').classList.toggle('sync-active', engine.deck1.syncLocked);
    $('d2Sync').classList.toggle('sync-active', engine.deck2.syncLocked);
    $('d1LoopToggle').classList.toggle('active-loop', engine.deck1.loopActive);
    $('d2LoopToggle').classList.toggle('active-loop', engine.deck2.loopActive);

    // Highlight active loop beat boxes
    [1, 2].forEach((n) => {
      const dk = n === 1 ? engine.deck1 : engine.deck2;
      document.querySelectorAll(`.loop-beat[data-deck="${n}"]`).forEach((b) => {
        b.classList.toggle('active-loop', dk.loopActive && Math.abs(dk.loopBeats - parseFloat(b.dataset.beats)) < 0.01);
      });
    });

    // Recording clock
    if (engine.isRecording) {
      const s = Math.floor((Date.now() - engine.recStartMs) / 1000);
      $('recElapsed').textContent = formatMinSec(s);
    }

    requestAnimationFrame(renderLoop);
  }

  function updateClock() {
    const d = new Date();
    $('clockDisplay').textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  function formatMinSec(sec) {
    const s = Math.max(0, Math.floor(sec));
    return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
  }

  function escapeHtml(str) {
    return String(str || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  // ==================== BOOTSTRAP ====================
  async function bootstrap() {
    $('platformBadge').textContent = isMac ? 'macOS' : 'WIN / MAC';
    wireDeckControls(1);
    wireDeckControls(2);
    wireGlobalControls();
    buildSamplerDrawerPads();
    updateClock();
    setInterval(updateClock, 15000);

    // Seed built-in ready-to-mix club tracks so vertical waveforms & platters work immediately
    const demo2 = addTrackEntry({
      song: 'Solar Drive (Club Tech)',
      artist: 'PulseDeck Studio',
      filename: 'solar_drive_128.wav',
      bpm: 128.0,
      key: '4A',
      keyColor: '#f59e0b',
      duration: 60.0,
      genre: 'Tech House',
      isDemo: true,
      demoPreset: 'tech128',
      crateIds: ['set_dj', 'house']
    });
    const demo1 = addTrackEntry({
      song: 'Neon Pulse (Deep Club)',
      artist: 'PulseDeck Studio',
      filename: 'neon_pulse_124.wav',
      bpm: 124.0,
      key: '9A',
      keyColor: '#c084fc',
      duration: 61.9,
      genre: 'Club House',
      isDemo: true,
      demoPreset: 'house124',
      crateIds: ['set_dj', 'exitos', 'house']
    });

    selectedTrackId = demo1.id;
    renderCrates();
    renderLibraryTable();
    buildDeckPads(1);
    buildDeckPads(2);
    requestAnimationFrame(renderLoop);

    await loadTrackIntoDeck(demo1, 1);
    await loadTrackIntoDeck(demo2, 2);

    // Position demo playheads into the musical drop so vertical RGB waveforms look vibrant right away
    engine.deck1.seekTo(18.2);
    engine.deck2.seekTo(24.5);
    engine.deck1.setAutoLoop(4);
    engine.deck2.setAutoLoop(8);
    buildDeckPads(1);
    buildDeckPads(2);

    // Render one immediate frame so initial view is crisp on first paint
    visuals.renderVerticalCenterWaveforms($('centerWaveCanvas'), engine.deck1, engine.deck2, waveformWindowSec);
    visuals.renderWhitePlatter($('d1PlatterCanvas'), engine.deck1, '#1ea7fd');
    visuals.renderWhitePlatter($('d2PlatterCanvas'), engine.deck2, '#f59e0b');
    visuals.renderOverviewStripe($('d1OverviewCanvas'), engine.deck1, '#1ea7fd');
    visuals.renderOverviewStripe($('d2OverviewCanvas'), engine.deck2, '#f59e0b');

    setStatus('PulseDeck Pro listo — Presiona ▶ en Deck 1 y SYNC + ▶ en Deck 2, o arrastra tus MP3/WAV/AIF.');
  }

  bootstrap();
})();
