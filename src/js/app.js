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
  const padModes = { 1: 'cue', 2: 'cue' }; // 'cue' | 'loop' | 'sampler' | 'tricks'
  let autoMixRaf = null;
  const fxControllers = { 1: null, 2: null };
  let midiInstance = null;
  let syncHardwareLeds = () => {};

  // Smart Beatmatch Assistant state (STRICTLY OFF by default — only acts when user activates it!)
  let beatAssistEnabled = false;
  let lastMasterDeckNum = 1;
  let assistNudgedDeck = 0;

  const PLATTER_TRICKS = [
    { id: 'baby',      name: 'BABY SCRATCH', sub: '2B Wikka',    color: '#0ea5e9' },
    { id: 'chirp',     name: 'CHIRP CUT',    sub: 'Flare Cut',   color: '#8b5cf6' },
    { id: 'transform', name: 'TRANSFORM',    sub: '1/16 Chop',   color: '#f59e0b' },
    { id: 'backspin',  name: 'BACKSPIN',     sub: 'Spinback',    color: '#ef4444' },
    { id: 'rewind',    name: 'REWIND DROP',  sub: 'Pull-Up',     color: '#06b6d4' },
    { id: 'brake',     name: 'VINYL BRAKE',  sub: 'Power Off',   color: '#64748b' },
    { id: 'spinup',    name: 'SPIN-UP',      sub: 'Motor Drop',  color: '#10b981' },
    { id: 'sonicko',   name: 'SONICKO MIX',  sub: '4B Rutina',   color: '#ec4899' }
  ];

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
        btn.title = 'Clic/Mantener: fijar o preescuchar Hot Cue • Clic derecho: borrar';
        btn.onmousedown = (e) => {
          if (e.button !== 0) return;
          engine.ensureResumed();
          const wasSet = deck.hotCues[i].isSet;
          deck.pressHotCue(i);
          if (!wasSet) {
            buildDeckPads(deckNum);
          } else {
            window.addEventListener('mouseup', () => deck.releaseHotCue(i), { once: true });
          }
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
      } else if (mode === 'tricks') {
        const tr = PLATTER_TRICKS[i];
        const isActive = deck.activePlatterTrick && deck.activePlatterTrick.id === tr.id;
        btn.classList.add('is-set');
        btn.dataset.trick = tr.id;
        btn.style.background = isActive ? tr.color : (tr.color + '33');
        btn.style.borderColor = tr.color;
        btn.innerHTML = `<span>${tr.name}</span><span class="cue-pad-sub">${tr.sub}</span>`;
        btn.title = `Jugada automática de plato: ${tr.name} (${tr.sub})`;
        btn.onclick = () => {
          engine.ensureResumed();
          const started = deck.triggerPlatterTrick(tr.id);
          if (started) setStatus(`Deck ${deckNum}: Jugada de plato → ${tr.name} (${tr.sub})`);
          else if (!deck.hasTrack) setStatus(`Carga una pista en Deck ${deckNum} para usar ${tr.name}.`);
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

  function getVisibleTracks() {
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
    return list;
  }

  function renderLibraryTable() {
    const tbody = $('libraryTableBody');
    const list = getVisibleTracks();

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
      _fileObj: fileObj || null,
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

      deck.loadBuffer(decoded.audioBuffer, trackEntry, decoded.analysis, decoded.cover || null);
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

  function toggleDeckPlaySmart(deckNum) {
    const deck = deckNum === 1 ? engine.deck1 : engine.deck2;
    const other = deckNum === 1 ? engine.deck2 : engine.deck1;
    engine.ensureResumed();

    // When starting a deck while the other is paused, mark it as the current Master reference deck
    if (!deck.isPlaying && !other.isPlaying) {
      lastMasterDeckNum = deckNum;
    }

    // Opt-in Smart Beatmatch Assistant: ONLY when user explicitly activated ⚡ ASISTENTE!
    if (beatAssistEnabled && !deck.isPlaying && deck.hasTrack && other.isPlaying && other.hasTrack) {
      deck.syncToDeck(other);
      syncPitchUiFromDeck(deckNum);
      updateDeckHeader(deckNum);
      deck.play();
      setStatus(`⚡ Asistente: Deck ${deckNum} lanzado y cuadrado con Deck ${other.id} (${deck.effectiveBpm.toFixed(1)} BPM).`);
      return;
    }

    deck.togglePlay();
  }

  function alignSecondaryDeckNow() {
    const masterNum = engine.deck1.isPlaying && !engine.deck2.isPlaying
      ? 1
      : (engine.deck2.isPlaying && !engine.deck1.isPlaying ? 2 : lastMasterDeckNum);
    const slaveNum = masterNum === 1 ? 2 : 1;
    const master = masterNum === 1 ? engine.deck1 : engine.deck2;
    const slave = slaveNum === 1 ? engine.deck1 : engine.deck2;
    if (!master.hasTrack || !slave.hasTrack) {
      setStatus('Carga canciones en Deck 1 y Deck 2 para cuadrarlas.');
      return;
    }
    if (slave.syncToDeck(master)) {
      syncPitchUiFromDeck(slaveNum);
      updateDeckHeader(slaveNum);
      setStatus(`⚡ Bases cuadradas: Deck ${slaveNum} alineado al BPM y golpe de Deck ${masterNum} (${master.effectiveBpm.toFixed(1)} BPM).`);
    }
  }

  // ==================== INTERACTIVE DECK & MIXER WIRING ====================
  function wireDeckControls(deckNum) {
    const deck = deckNum === 1 ? engine.deck1 : engine.deck2;
    const other = deckNum === 1 ? engine.deck2 : engine.deck1;
    const p = `d${deckNum}`;

    $(`${p}Play`).onclick = () => toggleDeckPlaySmart(deckNum);
    $(`${p}Cue`).onmousedown = (e) => {
      if (e.button !== 0) return;
      engine.ensureResumed();
      deck.pressMainCue();
      window.addEventListener('mouseup', () => deck.releaseMainCue(), { once: true });
    };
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
    const keyLockBtn = $(`${p}KeyLock`);
    keyLockBtn.classList.toggle('active', deck.keyLock);
    keyLockBtn.onclick = () => {
      deck.setKeyLock(!deck.keyLock);
      keyLockBtn.classList.toggle('active', deck.keyLock);
      setStatus(`Deck ${deckNum}: Key Lock (Master Tempo) ${deck.keyLock ? 'ACTIVADO — tono de voz bloqueado al cambiar BPM' : 'desactivado (modo vinilo clásico)'}.`);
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

    // Quick Platter Tricks bar directly under each Platter (DJ Sonicko hand moves!)
    document.querySelectorAll(`.trick-chip[data-deck="${deckNum}"]`).forEach((btn) => {
      btn.onclick = () => {
        const trId = btn.dataset.trick;
        const info = PLATTER_TRICKS.find((t) => t.id === trId);
        engine.ensureResumed();
        const started = deck.triggerPlatterTrick(trId);
        if (started && info) {
          setStatus(`Deck ${deckNum}: Jugada de plato → ${info.name} (${info.sub})`);
        } else if (!deck.hasTrack) {
          setStatus(`Carga una pista en Deck ${deckNum} para usar jugadas de plato.`);
        }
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
        setArmedUi(isArmed) {
          card.classList.toggle('armed', !!isArmed);
        },
        setEnabled(val) {
          isOn = !!val && sel.value !== 'off';
          pushSlot();
        },
        getEnabled() {
          return isOn;
        },
        setDepth(val01) {
          const clamped = Math.max(0, Math.min(1, val01));
          depthSlider.value = clamped.toFixed(2);
          pushSlot();
        },
        cycleEffect(delta) {
          const len = sel.options.length;
          if (len <= 1) return '';
          let idx = sel.selectedIndex + (delta >= 0 ? 1 : -1);
          if (idx < 1) idx = len - 1;
          if (idx >= len) idx = 1;
          sel.selectedIndex = idx;
          pushSlot();
          return sel.options[idx].text;
        },
        getEffectName() {
          return sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : 'OFF';
        },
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

    const beatSel = $(`fx${deckNum}Beat`);
    beatSel.onchange = () => slotUiRefs.forEach((r) => r.refreshShared());
    $(`fx${deckNum}Tone`).oninput = () => slotUiRefs.forEach((r) => r.refreshShared());

    // Controller state for hardware FX paddles (DDJ-REV1 FX1/FX2/FX3 + LOCK ON + BEAT + LEVEL/DEPTH)
    const armed = [true, false, false];
    let leverActive = false;
    let selectedSlot = 0;
    const syncArmedUi = () => slotUiRefs.forEach((r, i) => r.setArmedUi(armed[i]));
    syncArmedUi();

    fxControllers[deckNum] = {
      getArmedState: () => armed.slice(),
      isLeverActive: () => leverActive,
      toggleArmSlot(slotIdx) {
        if (slotIdx < 0 || slotIdx > 2) return;
        armed[slotIdx] = !armed[slotIdx];
        selectedSlot = slotIdx;
        syncArmedUi();
        if (leverActive) {
          engine.ensureResumed();
          slotUiRefs[slotIdx].setEnabled(armed[slotIdx]);
        }
        const name = slotUiRefs[slotIdx].getEffectName();
        setStatus(`Deck ${deckNum} FX${slotIdx + 1} (${name}) ${armed[slotIdx] ? 'ARMADO' : 'desarmado'}${leverActive ? ' [LOCK ON]' : ' — usa palanca ON / LOCK ON'}`);
      },
      setLever(isOn) {
        leverActive = !!isOn;
        if (leverActive) {
          engine.ensureResumed();
          if (armed.every((a) => !a)) { armed[selectedSlot] = true; syncArmedUi(); }
          for (let i = 0; i < 3; i++) {
            slotUiRefs[i].setEnabled(armed[i]);
          }
          const activeNames = [0, 1, 2].filter((i) => armed[i]).map((i) => slotUiRefs[i].getEffectName()).join(' + ');
          setStatus(`Deck ${deckNum} FX ACTIVADO (ON / LOCK ON): ${activeNames}`);
        } else {
          for (let i = 0; i < 3; i++) {
            slotUiRefs[i].setEnabled(false);
          }
          setStatus(`Deck ${deckNum} FX desactivado.`);
        }
      },
      setLeverSlot(slotIdx, isOn) {
        if (slotIdx < 0 || slotIdx > 2) return;
        if (isOn) {
          engine.ensureResumed();
          leverActive = true;
          armed[slotIdx] = true;
          syncArmedUi();
          slotUiRefs[slotIdx].setEnabled(true);
        } else {
          slotUiRefs[slotIdx].setEnabled(false);
          if (slotUiRefs.every((r) => !r.getEnabled())) leverActive = false;
        }
      },
      setSlotDepth(slotIdx, depth01) {
        if (slotIdx >= 0 && slotIdx <= 2) {
          slotUiRefs[slotIdx].setDepth(depth01);
        }
        // Also update any other armed slots so the single REV1 LEVEL/DEPTH knob controls active multi-FX cleanly
        for (let i = 0; i < 3; i++) {
          if (armed[i] && i !== slotIdx) slotUiRefs[i].setDepth(depth01);
        }
      },
      cycleSlotEffect(slotIdx, delta = 1) {
        const idx = (slotIdx === null || slotIdx === undefined) ? selectedSlot : slotIdx;
        selectedSlot = idx;
        armed[idx] = true;
        syncArmedUi();
        if (leverActive) slotUiRefs[idx].setEnabled(true);
        const name = slotUiRefs[idx].cycleEffect(delta);
        setStatus(`Deck ${deckNum} FX${idx + 1} seleccionado: ${name}`);
      },
      stepBeat(delta) {
        const nextIdx = Math.max(0, Math.min(beatSel.options.length - 1, beatSel.selectedIndex + delta));
        beatSel.selectedIndex = nextIdx;
        slotUiRefs.forEach((r) => r.refreshShared());
        setStatus(`Deck ${deckNum} FX Beat: ${beatSel.options[nextIdx].text}`);
      }
    };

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

    const updateWaveformZoomUi = () => {
      const factor = 9.0 / waveformWindowSec;
      const label = `${factor >= 10 ? factor.toFixed(0) : factor.toFixed(1)}x`;
      document.querySelectorAll('.wz-val').forEach((el) => { el.textContent = label; });
    };
    const setWaveformWindow = (sec) => {
      waveformWindowSec = Math.max(1.5, Math.min(36, sec));
      updateWaveformZoomUi();
    };
    const zoomWaveIn = () => setWaveformWindow(waveformWindowSec * 0.78);
    const zoomWaveOut = () => setWaveformWindow(waveformWindowSec / 0.78);

    $('btnZoomOut').onclick = zoomWaveOut;
    $('btnZoomIn').onclick = zoomWaveIn;

    document.querySelectorAll('[data-wzoom]').forEach((btn) => {
      btn.onclick = (e) => {
        e.stopPropagation();
        const act = btn.dataset.wzoom;
        if (act === 'in') zoomWaveIn();
        else if (act === 'out') zoomWaveOut();
        else setWaveformWindow(9.0);
      };
    });

    // Mouse wheel / MacBook trackpad zoom directly over Horizontal & Vertical waveforms
    const bindWaveWheelZoom = (el) => {
      if (!el) return;
      el.addEventListener('wheel', (e) => {
        if (el.id === 'centerWaveCanvas' && viewMode !== 'vertical') return;
        e.preventDefault();
        const dy = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
        if (dy < 0) setWaveformWindow(waveformWindowSec * 0.90);
        else if (dy > 0) setWaveformWindow(waveformWindowSec / 0.90);
      }, { passive: false });
    };
    bindWaveWheelZoom($('horizontalWaveCanvas'));
    bindWaveWheelZoom($('centerWaveCanvas'));
    updateWaveformZoomUi();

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

    // Opt-in Smart Beatmatch Assistant toggle & 1-click Align
    const btnAssist = $('btnBeatAssist');
    const btnAlign = $('btnBeatAlignNow');
    if (btnAssist) {
      btnAssist.onclick = () => {
        beatAssistEnabled = !beatAssistEnabled;
        btnAssist.classList.toggle('active', beatAssistEnabled);
        btnAssist.textContent = beatAssistEnabled ? '⚡ ASISTENTE: ON' : '⚡ ASISTENTE: OFF';
        if (btnAlign) btnAlign.classList.toggle('hidden', !beatAssistEnabled);
        if (!beatAssistEnabled && assistNudgedDeck) {
          (assistNudgedDeck === 1 ? engine.deck1 : engine.deck2).setNudge(0);
          assistNudgedDeck = 0;
        }
        setStatus(
          beatAssistEnabled
            ? '⚡ Asistente Inteligente ACTIVADO: te ayudará a cuadrar BPM y fase automáticamente al mezclar.'
            : 'Asistente Inteligente desactivado — control 100% manual.'
        );
      };
    }
    if (btnAlign) {
      btnAlign.onclick = () => alignSecondaryDeckNow();
    }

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

    // Vertical & Horizontal Waveform scrubbing
    const cw = $('centerWaveCanvas');
    const hw = $('horizontalWaveCanvas');
    let wfScrubDeck = null;
    let wfScrubAxis = 'y';
    let wfLastPos = 0;
    cw.onmousedown = (e) => {
      if (viewMode !== 'vertical') return;
      const r = cw.getBoundingClientRect();
      wfScrubDeck = (e.clientX - r.left) < r.width * 0.5 ? engine.deck1 : engine.deck2;
      if (wfScrubDeck.hasTrack) {
        wfScrubAxis = 'y';
        wfLastPos = e.clientY;
        wfScrubDeck.beginScratch();
      } else {
        wfScrubDeck = null;
      }
    };
    hw.onmousedown = (e) => {
      const r = hw.getBoundingClientRect();
      wfScrubDeck = (e.clientY - r.top) < r.height * 0.5 ? engine.deck1 : engine.deck2;
      if (wfScrubDeck.hasTrack) {
        wfScrubAxis = 'x';
        wfLastPos = e.clientX;
        wfScrubDeck.beginScratch();
      } else {
        wfScrubDeck = null;
      }
    };
    window.addEventListener('mousemove', (e) => {
      if (!wfScrubDeck) return;
      if (wfScrubAxis === 'y') {
        const dy = e.clientY - wfLastPos;
        wfLastPos = e.clientY;
        const secPerPx = waveformWindowSec / Math.max(100, cw.getBoundingClientRect().height);
        wfScrubDeck.scrubBySeconds(-dy * secPerPx);
      } else {
        const dx = e.clientX - wfLastPos;
        wfLastPos = e.clientX;
        const secPerPx = waveformWindowSec / Math.max(200, hw.getBoundingClientRect().width);
        wfScrubDeck.scrubBySeconds(-dx * secPerPx);
      }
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

    const updateHeadphonesBtnUi = () => {
      const btn = $('btnHeadphonesOut');
      if (!btn) return;
      if (engine.is4ChannelAudio) {
        btn.classList.add('active-blue');
        btn.textContent = '🎧 REV1 4CH';
        btn.title = `Audífonos DDJ-REV1 activos: ${engine.rev1DeviceLabel || '4 canales (Master Ch 1-2 / Audífonos Ch 3-4)'}`;
      } else {
        btn.classList.remove('active-blue');
        btn.textContent = '🎧 REV1';
        btn.title = 'Haz clic una vez para activar los Audífonos (Ch 3-4) del DDJ-REV1';
      }
    };

    const activateRev1HeadphonesFlow = async (allowPrompt) => {
      await engine.ensureResumed();
      const res = await engine.enableRev1Headphones(allowPrompt);
      updateHeadphonesBtnUi();
      if (res.ok) {
        setStatus(`🎧 Audífonos DDJ-REV1 conectados (${res.label}) — Master en Ch 1-2 y Preescucha CUE 1/2 en Audífonos Ch 3-4.`);
      } else if (res.reason === 'needs-permission') {
        setStatus('🎧 Haz clic en "🎧 REV1" arriba y acepta el permiso de audio (una sola vez) para activar los audífonos del DDJ-REV1.');
      } else if (res.reason === 'permission-denied') {
        setStatus('🎧 Permiso de audio denegado por Chrome. Habilítalo en el ícono de ajustes de la barra o elige DDJ-REV1 en Sonido de macOS.');
      } else if (res.reason && res.reason !== 'busy') {
        setStatus(`🎧 Error activando DDJ-REV1: ${res.reason}`);
      }
      return res;
    };

    if ($('btnHeadphonesOut')) {
      $('btnHeadphonesOut').onclick = () => activateRev1HeadphonesFlow(true);
    }

    window._autoInitRev1Headphones = () => activateRev1HeadphonesFlow(false);

    // ==================== MIDI CONTROLLER INTEGRATION (Full Pioneer DDJ-REV1 + Universal MIDI Learn) ====================
    const midiActions = [
      'crossfader', 'masterVol', 'vol1', 'vol2', 'tempo1', 'tempo2',
      'play1', 'play2', 'cue1', 'cue2', 'sync1', 'sync2',
      'filter1', 'filter2', 'eqHigh1', 'eqMid1', 'eqLow1', 'eqHigh2', 'eqMid2', 'eqLow2',
      'load1', 'load2', 'fx1Lever', 'fx2Lever'
    ];
    let midiLearnIdx = 0;

    const ROLL_BEATS = [0.125, 0.25, 0.5, 1, 2, 4, 8, 16];
    const LOOP_PAD_BEATS = [0.25, 0.5, 1, 2, 4, 8, 16, 32];
    const TRANS_DIVS = [0.25, 0.5, 1, 2, 0.125, 1 / 3, 2 / 3, 0.0625];
    const activeRollPad = { 1: -1, 2: -1 };
    const activeTransPad = { 1: -1, 2: -1 };
    const activeScratchBankPad = { 1: -1, 2: -1 };
    const activeTrackingPattern = { 1: 0, 2: 0 };
    const jogBendTimers = { 1: null, 2: null };
    const trackingScratchTimers = { 1: null, 2: null };
    let browseFocus = 'tracks'; // 'tracks' | 'crates'

    const setDeckPadModeUi = (deckNum, mode, label) => {
      if (mode === 'cue' || mode === 'loop' || mode === 'sampler' || mode === 'tricks') {
        padModes[deckNum] = mode;
        document.querySelectorAll(`.edge-icon[data-deck="${deckNum}"][data-padmode]`).forEach((b) =>
          b.classList.toggle('active', b.dataset.padmode === mode)
        );
        buildDeckPads(deckNum);
      }
      if (label) setStatus(`Deck ${deckNum}: Modo Pads → ${label}`);
    };

    const loadSelectedIntoDeck = (deckNum) => {
      const visible = getVisibleTracks();
      let t = tracks.find((x) => x.id === selectedTrackId);
      if (!t && visible.length > 0) {
        t = visible[0];
        selectedTrackId = t.id;
        renderLibraryTable();
      }
      if (!t) {
        setStatus('Biblioteca vacía: agrega pistas con "+ Pistas", "📂 Carpeta" o arrastra archivos MP3/WAV para usar LOAD.');
        return;
      }
      engine.ensureResumed();
      activeScratchBankPad[deckNum] = -1;
      const deck = deckNum === 1 ? engine.deck1 : engine.deck2;
      deck.isScratchBankLoaded = false;
      deck.savedBeforeScratchBank = null;
      loadTrackIntoDeck(t, deckNum);
    };

    const stepLibrarySelection = (delta) => {
      const visible = getVisibleTracks();
      if (!visible.length) return;
      let idx = visible.findIndex((t) => t.id === selectedTrackId);
      if (idx < 0) idx = delta > 0 ? 0 : visible.length - 1;
      else idx = Math.max(0, Math.min(visible.length - 1, idx + delta));
      selectedTrackId = visible[idx].id;
      renderLibraryTable();
      const selRow = document.querySelector('#libraryTableBody tr.selected');
      if (selRow) selRow.scrollIntoView({ block: 'nearest' });
      setStatus(`Seleccionada: ${visible[idx].song} — Pulsa LOAD 1 o LOAD 2 para cargar.`);
    };

    const stepCrateSelection = (delta) => {
      if (!crates.length) return;
      let idx = crates.findIndex((c) => c.id === activeCrateId);
      if (idx < 0) idx = 0;
      idx = Math.max(0, Math.min(crates.length - 1, idx + delta));
      activeCrateId = crates[idx].id;
      activeLibTab = 'all';
      updateLibTabs();
      renderCrates();
      renderLibraryTable();
      setStatus(`Crate: ${crates[idx].name}`);
    };

    const applyJogBend = (deckNum, delta) => {
      const deck = deckNum === 1 ? engine.deck1 : engine.deck2;
      if (!deck.hasTrack) return;
      if (!deck.isPlaying) {
        deck.scrubBySeconds(delta * 0.015);
        return;
      }
      deck.setNudge(Math.max(-0.12, Math.min(0.12, delta * 0.018)));
      if (jogBendTimers[deckNum]) clearTimeout(jogBendTimers[deckNum]);
      jogBendTimers[deckNum] = setTimeout(() => {
        deck.setNudge(0);
        jogBendTimers[deckNum] = null;
      }, 90);
    };

    const midi = new window.WebMidiManager(async (action, norm, meta = {}) => {
      const pressed = meta.isNote ? !!meta.isPressed : true;
      const released = meta.isNote ? !!meta.isRelease : false;
      const raw = meta.raw !== undefined ? meta.raw : Math.round(norm * 127);

      // ---- VOLUMES, MIXER, EQ, FILTER, CROSSFADER ----
      if (action === 'masterVol') {
        const v = norm * 1.5;
        $('masterVolSlider').value = v.toFixed(2);
        engine.setMasterVolume(v);
        return;
      }
      if (action === 'headphoneVol') {
        const v = norm * 1.5;
        engine.setHeadphoneLevel(v);
        setStatus(`Audífonos (Headphones Level): ${Math.round(norm * 100)}%`);
        return;
      }
      if (action === 'cueHead1' || action === 'cueHead2') {
        if (!pressed) return;
        const d = action === 'cueHead1' ? 1 : 2;
        await engine.ensureResumed();
        const on = engine.toggleHeadphoneCue(d);
        syncHardwareLeds();
        if (!engine.is4ChannelAudio) {
          const res = await activateRev1HeadphonesFlow(true);
          if (res.ok) {
            setStatus(`🎧 Cue Audífonos Deck ${d}: ${on ? 'ACTIVADO' : 'desactivado'} (${res.label})`);
          }
        } else {
          setStatus(`🎧 Cue Audífonos Deck ${d}: ${on ? 'ACTIVADO' : 'desactivado'}`);
        }
        return;
      }
      if (action === 'cueHeadMaster') {
        if (!pressed) return;
        await engine.ensureResumed();
        const on = engine.toggleMasterHeadphoneCue();
        syncHardwareLeds();
        if (!engine.is4ChannelAudio) {
          await activateRev1HeadphonesFlow(true);
        }
        setStatus(`🎧 Master Cue en Audífonos: ${on ? 'ACTIVADO' : 'desactivado'}`);
        return;
      }
      if (action === 'crossfader') {
        if (autoMixRaf) { cancelAnimationFrame(autoMixRaf); autoMixRaf = null; }
        syncCrossfaderUi(norm * 2 - 1);
        return;
      }
      if (action === 'vol1' || action === 'vol2') {
        const d = action === 'vol1' ? 1 : 2;
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        $(`m${d}Vol`).value = norm.toFixed(3);
        dk.setChannelVolume(norm);
        return;
      }
      if (action === 'trim1' || action === 'trim2') {
        const d = action === 'trim1' ? 1 : 2;
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        const v = Math.abs(norm - 0.5) < 0.012 ? 1.0 : norm * 2;
        $(`m${d}Trim`).value = v.toFixed(2);
        dk.setTrim(v);
        return;
      }
      if (action.startsWith('eqHigh') || action.startsWith('eqMid') || action.startsWith('eqLow')) {
        const d = action.endsWith('1') ? 1 : 2;
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        const band = action.startsWith('eqHigh') ? 'high' : (action.startsWith('eqMid') ? 'mid' : 'low');
        const cap = band === 'high' ? 'High' : (band === 'mid' ? 'Mid' : 'Low');
        const v = Math.abs(norm - 0.5) < 0.012 ? 1.0 : norm * 2;
        $(`m${d}${cap}`).value = v.toFixed(2);
        dk.setEq(band, v);
        return;
      }
      if (action === 'filter1' || action === 'filter2') {
        const d = action === 'filter1' ? 1 : 2;
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        const f = Math.abs(norm - 0.5) < 0.015 ? 0 : (norm * 2 - 1);
        $(`m${d}Filter`).value = f.toFixed(2);
        dk.setFilter(f);
        return;
      }

      // ---- TEMPO / BPM SLIDERS & RANGE ----
      if (action === 'tempo1' || action === 'tempo2') {
        const d = action === 'tempo1' ? 1 : 2;
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        const centered = Math.abs(norm - 0.5) < 0.005 ? 0 : (norm * 2 - 1);
        const pct = centered * dk.pitchRange;
        dk.setPitchPercent(pct);
        syncPitchUiFromDeck(d);
        updateDeckHeader(d);
        return;
      }
      if (action === 'tempoRange1' || action === 'tempoRange2') {
        if (!pressed) return;
        const d = action === 'tempoRange1' ? 1 : 2;
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        dk.pitchRange = dk.pitchRange === 8 ? 16 : (dk.pitchRange === 16 ? 50 : 8);
        syncPitchUiFromDeck(d);
        setStatus(`Deck ${d}: Rango BPM cambiado a ±${dk.pitchRange}%`);
        return;
      }

      // ---- BROWSER ROTARY & LOADS ----
      if (action === 'browseRotate') {
        const delta = raw <= 64 ? raw : (raw - 128);
        if (delta === 0) return;
        const step = delta > 0 ? 1 : -1;
        if (browseFocus === 'crates') stepCrateSelection(step);
        else stepLibrarySelection(step);
        return;
      }
      if (action === 'browseShiftRotate') {
        const delta = raw <= 64 ? raw : (raw - 128);
        if (delta !== 0) stepCrateSelection(delta > 0 ? 1 : -1);
        return;
      }
      if (action === 'browsePress' || action === 'browseShiftPress') {
        if (!pressed) return;
        browseFocus = browseFocus === 'tracks' ? 'crates' : 'tracks';
        setStatus(`Browse: navegando ${browseFocus === 'crates' ? 'CRATES (carpetas)' : 'LISTA DE CANCIONES'}`);
        return;
      }
      if (action === 'load1' || action === 'load2') {
        if (!pressed) return;
        loadSelectedIntoDeck(action === 'load1' ? 1 : 2);
        return;
      }

      // ---- DECK TRANSPORT & LOOP BUTTONS ----
      if (action === 'play1' || action === 'play2') {
        if (!pressed) return;
        const d = action === 'play1' ? 1 : 2;
        toggleDeckPlaySmart(d);
        return;
      }
      if (action === 'brake1' || action === 'brake2') {
        if (!pressed) return;
        (action === 'brake1' ? engine.deck1 : engine.deck2).triggerBrakeStop();
        return;
      }
      if (action === 'cue1' || action === 'cue2') {
        const dk = action === 'cue1' ? engine.deck1 : engine.deck2;
        if (pressed) {
          engine.ensureResumed();
          dk.pressMainCue();
        } else if (released) {
          dk.releaseMainCue();
        }
        return;
      }
      if (action === 'trackStart1' || action === 'trackStart2') {
        if (!pressed) return;
        (action === 'trackStart1' ? engine.deck1 : engine.deck2).seekTo(0);
        return;
      }
      if (action === 'sync1' || action === 'sync2') {
        if (!pressed) return;
        const d = action === 'sync1' ? 1 : 2;
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        const other = d === 1 ? engine.deck2 : engine.deck1;
        engine.ensureResumed();
        if (dk.syncToDeck(other)) {
          syncPitchUiFromDeck(d);
          updateDeckHeader(d);
          setStatus(`Deck ${d} sincronizado a ${dk.effectiveBpm.toFixed(1)} BPM.`);
        }
        return;
      }
      if (action === 'syncOff1' || action === 'syncOff2') {
        if (!pressed) return;
        const d = action === 'syncOff1' ? 1 : 2;
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        dk.syncLocked = false;
        dk.setPitchPercent(0);
        syncPitchUiFromDeck(d);
        updateDeckHeader(d);
        return;
      }
      if (action === 'tapBpm1' || action === 'tapBpm2') {
        if (!pressed) return;
        const d = action === 'tapBpm1' ? 1 : 2;
        const b = (d === 1 ? engine.deck1 : engine.deck2).tapBpm();
        if (b > 0) updateDeckHeader(d);
        return;
      }
      if (action === 'autoLoop1' || action === 'autoLoop2') {
        if (!pressed) return;
        const d = action === 'autoLoop1' ? 1 : 2;
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        engine.ensureResumed();
        if (dk.loopActive) dk.exitLoop();
        else dk.setAutoLoop(dk.loopBeats || 4);
        if (padModes[d] === 'loop') buildDeckPads(d);
        return;
      }
      if (action === 'exitLoop1' || action === 'exitLoop2') {
        if (!pressed) return;
        const d = action === 'exitLoop1' ? 1 : 2;
        (d === 1 ? engine.deck1 : engine.deck2).exitLoop();
        if (padModes[d] === 'loop') buildDeckPads(d);
        return;
      }
      if (action === 'loopHalf1' || action === 'loopHalf2') {
        if (!pressed) return;
        (action === 'loopHalf1' ? engine.deck1 : engine.deck2).halveLoop();
        return;
      }
      if (action === 'loopDouble1' || action === 'loopDouble2') {
        if (!pressed) return;
        (action === 'loopDouble1' ? engine.deck1 : engine.deck2).doubleLoop();
        return;
      }

      // ---- JOG WHEELS (SCRATCH / BEND / SEARCH / TRACKING SCRATCH) ----
      if (action === 'jogTouch1' || action === 'jogTouch2') {
        const d = action === 'jogTouch1' ? 1 : 2;
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        if (pressed) {
          engine.ensureResumed();
          dk.beginScratch();
        } else if (released) {
          dk.endScratch();
          if (activeTrackingPattern[d] > 0 && dk.transActive) dk.stopTransGate();
        }
        return;
      }
      if (action === 'jogPlatter1' || action === 'jogPlatter2') {
        const d = action === 'jogPlatter1' ? 1 : 2;
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        const delta = raw - 64;
        if (delta === 0) return;
        if (dk.scratching || !dk.isPlaying) {
          dk.scrubBySeconds(delta * 0.012);
          if (activeTrackingPattern[d] > 0) {
            const divs = [0.25, 0.125, 0.5, 0.166, 0.0625, 0.333, 0.25, 0.083];
            if (!dk.transActive) dk.startTransGate(divs[(activeTrackingPattern[d] - 1) % divs.length]);
            if (trackingScratchTimers[d]) clearTimeout(trackingScratchTimers[d]);
            trackingScratchTimers[d] = setTimeout(() => { dk.stopTransGate(); }, 180);
          }
        } else {
          applyJogBend(d, delta);
        }
        return;
      }
      if (action === 'jogBend1' || action === 'jogBend2') {
        const d = action === 'jogBend1' ? 1 : 2;
        const delta = raw - 64;
        if (delta !== 0) applyJogBend(d, delta);
        return;
      }
      if (action === 'jogSearch1' || action === 'jogSearch2') {
        const d = action === 'jogSearch1' ? 1 : 2;
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        const delta = raw - 64;
        if (delta !== 0) dk.seekTo(dk.currentTime + delta * 0.32);
        return;
      }

      // ---- FX UNIT 1 & 2 (SLOTS, LOCK ON PADDLES, BEAT SELECT, SELECT, LEVEL/DEPTH) ----
      const fxSlotMatch = action.match(/^fx([12])Slot([123])$/);
      if (fxSlotMatch) {
        if (!pressed) return;
        const d = Number(fxSlotMatch[1]);
        const s = Number(fxSlotMatch[2]) - 1;
        if (fxControllers[d]) fxControllers[d].toggleArmSlot(s);
        syncHardwareLeds();
        return;
      }
      if (action === 'fx1Lever' || action === 'fx2Lever') {
        const d = action === 'fx1Lever' ? 1 : 2;
        if (fxControllers[d]) fxControllers[d].setLever(pressed);
        syncHardwareLeds();
        return;
      }
      const fxLeverSlotMatch = action.match(/^fx([12])LeverSlot([123])$/);
      if (fxLeverSlotMatch) {
        const d = Number(fxLeverSlotMatch[1]);
        const s = Number(fxLeverSlotMatch[2]) - 1;
        if (fxControllers[d]) fxControllers[d].setLeverSlot(s, pressed);
        syncHardwareLeds();
        return;
      }
      if (action === 'fx1SelectNext' || action === 'fx2SelectNext') {
        if (!pressed) return;
        const d = action === 'fx1SelectNext' ? 1 : 2;
        if (fxControllers[d]) fxControllers[d].cycleSlotEffect(null, 1);
        return;
      }
      if (action === 'fx1BeatDec' || action === 'fx1BeatInc' || action === 'fx2BeatDec' || action === 'fx2BeatInc') {
        if (!pressed) return;
        const d = action.startsWith('fx1') ? 1 : 2;
        const dir = action.endsWith('Inc') ? 1 : -1;
        if (fxControllers[d]) fxControllers[d].stepBeat(dir);
        return;
      }
      const fxBrowseMatch = action.match(/^fx([12])BrowseSlot([123])$/);
      if (fxBrowseMatch) {
        const d = Number(fxBrowseMatch[1]);
        const s = Number(fxBrowseMatch[2]) - 1;
        const delta = raw <= 64 ? raw : (raw - 128);
        if (delta !== 0 && fxControllers[d]) fxControllers[d].cycleSlotEffect(s, delta > 0 ? 1 : -1);
        return;
      }
      const fxDepthMatch = action.match(/^fx([12])Depth([123])$/);
      if (fxDepthMatch) {
        const d = Number(fxDepthMatch[1]);
        const s = Number(fxDepthMatch[2]) - 1;
        if (fxControllers[d]) fxControllers[d].setSlotDepth(s, norm);
        return;
      }

      // ---- PAD MODE BUTTONS ----
      const padModeMatch = action.match(/^padMode(Cue|Loop|Tracking|Sampler|BeatJump|Roll|Trans|ScratchBank)([12])$/);
      if (padModeMatch) {
        if (!pressed) return;
        const kind = padModeMatch[1];
        const d = Number(padModeMatch[2]);
        if (kind === 'Cue') setDeckPadModeUi(d, 'cue', 'HOT CUE');
        else if (kind === 'Loop') setDeckPadModeUi(d, 'loop', 'AUTO LOOP');
        else if (kind === 'Sampler') setDeckPadModeUi(d, 'sampler', 'SAMPLER');
        else if (kind === 'Roll') setDeckPadModeUi(d, 'loop', 'ROLL (mantén pad para Loop Roll)');
        else if (kind === 'Trans') setDeckPadModeUi(d, null, 'TRANS (mantén pad para efecto Gate rítmico)');
        else if (kind === 'ScratchBank') setDeckPadModeUi(d, null, 'SCRATCH BANK (Pad 1-8 carga scratch • SHIFT+Pad vuelve a tu pista)');
        else if (kind === 'Tracking') setDeckPadModeUi(d, 'tricks', 'JUGADAS DE PLATO (Pad 1-8: Baby, Chirp, Transform, Backspin, Rewind, Brake, Spin-Up, Sonicko)');
        else if (kind === 'BeatJump') setDeckPadModeUi(d, null, 'BEAT JUMP');
        return;
      }

      // ---- PERFORMANCE PADS: HOT CUE / CLEAR ----
      const hcMatch = action.match(/^hotcue([12])_([0-7])$/);
      if (hcMatch) {
        const d = Number(hcMatch[1]);
        const idx = Number(hcMatch[2]);
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        if (pressed) {
          engine.ensureResumed();
          const wasSet = dk.hotCues[idx].isSet;
          dk.pressHotCue(idx);
          if (!wasSet) buildDeckPads(d);
          syncHardwareLeds();
        } else if (released) {
          dk.releaseHotCue(idx);
          syncHardwareLeds();
        }
        return;
      }
      const hcClearMatch = action.match(/^hotcueClear([12])_([0-7])$/);
      if (hcClearMatch) {
        if (!pressed) return;
        const d = Number(hcClearMatch[1]);
        const idx = Number(hcClearMatch[2]);
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        dk.clearHotCue(idx);
        buildDeckPads(d);
        syncHardwareLeds();
        setStatus(`Deck ${d}: Hot Cue ${idx + 1} borrado.`);
        return;
      }

      // ---- PERFORMANCE PADS: AUTO LOOP ----
      const alMatch = action.match(/^autoloopPad([12])_([0-7])$/);
      if (alMatch) {
        if (!pressed) return;
        const d = Number(alMatch[1]);
        const idx = Number(alMatch[2]);
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        engine.ensureResumed();
        dk.setAutoLoop(LOOP_PAD_BEATS[idx]);
        if (padModes[d] === 'loop') buildDeckPads(d);
        syncHardwareLeds();
        return;
      }

      // ---- PERFORMANCE PADS: ROLL (MOMENTARY SLIP LOOP ROLL) ----
      const rollMatch = action.match(/^rollPad([12])_([0-7])$/);
      if (rollMatch) {
        const d = Number(rollMatch[1]);
        const idx = Number(rollMatch[2]);
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        const padCh = d === 1 ? 0x97 : 0x99;
        if (pressed) {
          engine.ensureResumed();
          const beats = ROLL_BEATS[idx];
          dk.startLoopRoll(beats);
          activeRollPad[d] = idx;
          midi.sendLed(padCh, 80 + idx, true);
          setStatus(`Deck ${d}: ROLL ${beats < 1 ? `1/${Math.round(1 / beats)}` : beats} Beat(s)`);
        } else if (released && activeRollPad[d] === idx) {
          dk.endLoopRoll();
          activeRollPad[d] = -1;
          midi.sendLed(padCh, 80 + idx, false);
        }
        return;
      }

      // ---- PERFORMANCE PADS: TRANS (MOMENTARY BEAT-SYNCED TRANSFORMER GATE) ----
      const transMatch = action.match(/^transPad([12])_([0-7])$/);
      if (transMatch) {
        const d = Number(transMatch[1]);
        const idx = Number(transMatch[2]);
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        if (pressed) {
          engine.ensureResumed();
          dk.startTransGate(TRANS_DIVS[idx]);
          activeTransPad[d] = idx;
          setStatus(`Deck ${d}: TRANS Pad ${idx + 1} ACTIVO`);
        } else if (released && activeTransPad[d] === idx) {
          dk.stopTransGate();
          activeTransPad[d] = -1;
          setStatus(`Deck ${d}: TRANS desactivado`);
        }
        return;
      }

      // ---- PERFORMANCE PADS: SCRATCH BANK (LOAD SCRATCH / SHIFT+PAD RESTORE) ----
      const sbMatch = action.match(/^scratchBank([12])_([0-7])$/);
      if (sbMatch) {
        if (!pressed) return;
        const d = Number(sbMatch[1]);
        const idx = Number(sbMatch[2]);
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        engine.ensureResumed();
        if (!dk.isScratchBankLoaded && dk.hasTrack) {
          dk.savedBeforeScratchBank = dk.saveTrackSnapshot();
        }
        const sb = engine.getScratchBankTrack(idx);
        dk.loadBuffer(sb.audioBuffer, sb.meta, sb.analysis);
        dk.isScratchBankLoaded = true;
        dk.startFrom(0);
        activeScratchBankPad[d] = idx;
        updateDeckHeader(d);
        syncPitchUiFromDeck(d);
        buildDeckPads(d);
        syncHardwareLeds();
        setStatus(`Deck ${d}: ${sb.meta.song} cargado (SHIFT + Pad para volver a tu canción)`);
        return;
      }
      const sbRetMatch = action.match(/^scratchBankReturn([12])_([0-7])$/);
      if (sbRetMatch) {
        if (!pressed) return;
        const d = Number(sbRetMatch[1]);
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        if (dk.savedBeforeScratchBank) {
          dk.restoreTrackSnapshot(dk.savedBeforeScratchBank);
          dk.savedBeforeScratchBank = null;
          activeScratchBankPad[d] = -1;
          updateDeckHeader(d);
          syncPitchUiFromDeck(d);
          buildDeckPads(d);
          syncHardwareLeds();
          setStatus(`Deck ${d}: pista anterior restaurada desde Scratch Bank.`);
        } else {
          setStatus(`Deck ${d}: no hay pista guardada para restaurar.`);
        }
        return;
      }

      // ---- PERFORMANCE PADS: SAMPLER ----
      const spMatch = action.match(/^samplerPad([12])_([0-7])$/);
      if (spMatch) {
        if (!pressed) return;
        const idx = Number(spMatch[2]);
        engine.triggerSamplerPad(idx % engine.samplerPads.length);
        return;
      }
      if (action.startsWith('samplerStop')) {
        if (!pressed) return;
        engine.stopAllSampler();
        return;
      }

      // ---- PERFORMANCE PADS: BEAT JUMP ----
      const bjMatch = action.match(/^beatjumpPad([12])_([0-7])$/);
      if (bjMatch) {
        if (!pressed) return;
        const d = Number(bjMatch[1]);
        const idx = Number(bjMatch[2]);
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        if (idx === 0) dk.beatJump(-dk.beatJumpSize);
        else if (idx === 1) dk.beatJump(dk.beatJumpSize);
        else if (idx === 2) { dk.beatJumpSize = Math.max(0.25, dk.beatJumpSize / 2); setStatus(`Deck ${d} Beat Jump: ${dk.beatJumpSize} B`); }
        else if (idx === 3) { dk.beatJumpSize = Math.min(32, dk.beatJumpSize * 2); setStatus(`Deck ${d} Beat Jump: ${dk.beatJumpSize} B`); }
        else if (idx === 4) dk.beatJump(-1);
        else if (idx === 5) dk.beatJump(1);
        else if (idx === 6) dk.beatJump(-16);
        else if (idx === 7) dk.beatJump(16);
        return;
      }

      // ---- PERFORMANCE PADS: TRACKING SCRATCH -> DJ SONICKO AUTOMATIC PLATTER TRICKS (PADS 1-8) ----
      const tsMatch = action.match(/^trackingPad([12])_([0-7])$/);
      if (tsMatch) {
        if (!pressed) return;
        const d = Number(tsMatch[1]);
        const idx = Number(tsMatch[2]);
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        const tr = PLATTER_TRICKS[idx];
        if (!tr) return;
        engine.ensureResumed();
        const started = dk.triggerPlatterTrick(tr.id);
        if (started) {
          setStatus(`Deck ${d}: Jugada de plato automática → ${tr.name} (${tr.sub})`);
        } else if (!dk.hasTrack) {
          setStatus(`Carga una pista en Deck ${d} para ejecutar ${tr.name}.`);
        }
      }
    }, (msg) => setStatus(msg), (devs) => {
      const btn = $('btnMidi');
      if (devs.length > 0) {
        btn.classList.add('active-blue');
        btn.title = `MIDI conectado: ${devs.join(', ')} (Clic para mapear controles)`;
      } else {
        btn.classList.remove('active-blue');
        btn.title = 'Conectar / Mapear controlador USB MIDI';
      }
    }, () => {
      // On connect: push full LED states immediately & auto-route 4-channel DDJ-REV1 audio if already permitted
      activateRev1HeadphonesFlow(false);
      syncHardwareLeds();
    });

    midiInstance = midi;

    syncHardwareLeds = () => {
      if (!midiInstance || midiInstance.outputs.length === 0) return;

      // Deck 1 & 2 Transport + Pad LEDs + Channel VU Meters
      [1, 2].forEach((d) => {
        const dk = d === 1 ? engine.deck1 : engine.deck2;
        const stDeck = d === 1 ? 0x90 : 0x91;
        const stPad = d === 1 ? 0x97 : 0x99;
        const stFx = d === 1 ? 0x94 : 0x95;

        midiInstance.sendLed(stDeck, 0x0B, dk.isPlaying);   // Play/Pause
        midiInstance.sendLed(stDeck, 0x0C, dk.hasTrack);    // Cue
        midiInstance.sendLed(stDeck, 0x54, d === 1 ? engine.headphoneCue1 : engine.headphoneCue2); // Headphone Cue (M7-1 / M7-2)
        midiInstance.sendLed(stDeck, 0x58, dk.syncLocked);  // Sync
        midiInstance.sendLed(stDeck, 0x14, dk.loopActive);  // Auto Loop

        // Hot Cues (0x00..0x07), Auto Loops (0x10..0x17), Scratch Bank (0x70..0x77), Sampler (0x30..0x37)
        for (let i = 0; i < 8; i++) {
          midiInstance.sendLed(stPad, i, dk.hotCues[i].isSet);
          midiInstance.sendLed(stPad, 16 + i, dk.loopActive && Math.abs(dk.loopBeats - LOOP_PAD_BEATS[i]) < 0.01);
          midiInstance.sendLed(stPad, 48 + i, i < engine.samplerPads.length);
          midiInstance.sendLed(stPad, 112 + i, activeScratchBankPad[d] === i);
        }

        // FX1 / FX2 Slot Arm LEDs (crucial on DDJ-REV1 so LEVEL/DEPTH knob & LOCK ON transmit slot messages!)
        if (fxControllers[d]) {
          const armedArr = fxControllers[d].getArmedState();
          midiInstance.sendLed(stFx, 0x70, armedArr[0]);
          midiInstance.sendLed(stFx, 0x71, armedArr[1]);
          midiInstance.sendLed(stFx, 0x72, armedArr[2]);
        }

        // Channel VU Meter LEDs (B0:02 / B1:02)
        const peak = Math.min(127, Math.round(dk.readPeakLevel() * 127));
        midiInstance.sendShort(d === 1 ? 0xB0 : 0xB1, 0x02, peak);
      });

      // Master Headphone Cue LED (96:63)
      midiInstance.sendLed(0x96, 0x63, engine.headphoneMasterCue);
    };

    window._initMidi = () => midi.init();

    $('btnMidi').onclick = async () => {
      const devs = midi.access ? midi.bindInputs() : await midi.init();
      if (!devs.length) {
        setStatus('No se detectó controlador USB MIDI. Conecta tu DDJ-REV1/Pioneer/Numark (cierra Serato/Rekordbox si está abierto) y vuelve a pulsar MIDI.');
        return;
      }
      midi.startLearn(midiActions[midiLearnIdx]);
      midiLearnIdx = (midiLearnIdx + 1) % midiActions.length;
    };

    // Keyboard Shortcuts
    window.addEventListener('keydown', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      if (e.repeat) return;
      const k = e.key.toLowerCase();
      if (k === 'q') { toggleDeckPlaySmart(1); }
      else if (k === 'w') { engine.ensureResumed(); engine.deck1.pressMainCue(); }
      else if (k === 's') { engine.deck1.syncToDeck(engine.deck2); syncPitchUiFromDeck(1); updateDeckHeader(1); }
      else if (k === '1') { const ws = engine.deck1.hotCues[0].isSet; engine.ensureResumed(); engine.deck1.pressHotCue(0); if (!ws) buildDeckPads(1); }
      else if (k === '2') { const ws = engine.deck1.hotCues[1].isSet; engine.ensureResumed(); engine.deck1.pressHotCue(1); if (!ws) buildDeckPads(1); }
      else if (k === '3') { const ws = engine.deck1.hotCues[2].isSet; engine.ensureResumed(); engine.deck1.pressHotCue(2); if (!ws) buildDeckPads(1); }
      else if (k === '4') { const ws = engine.deck1.hotCues[3].isSet; engine.ensureResumed(); engine.deck1.pressHotCue(3); if (!ws) buildDeckPads(1); }
      else if (k === 'p') { toggleDeckPlaySmart(2); }
      else if (k === 'o') { engine.ensureResumed(); engine.deck2.pressMainCue(); }
      else if (k === 'l') { engine.deck2.syncToDeck(engine.deck1); syncPitchUiFromDeck(2); updateDeckHeader(2); }
      else if (k === '7') { const ws = engine.deck2.hotCues[0].isSet; engine.ensureResumed(); engine.deck2.pressHotCue(0); if (!ws) buildDeckPads(2); }
      else if (k === '8') { const ws = engine.deck2.hotCues[1].isSet; engine.ensureResumed(); engine.deck2.pressHotCue(1); if (!ws) buildDeckPads(2); }
      else if (k === '9') { const ws = engine.deck2.hotCues[2].isSet; engine.ensureResumed(); engine.deck2.pressHotCue(2); if (!ws) buildDeckPads(2); }
      else if (k === '0') { const ws = engine.deck2.hotCues[3].isSet; engine.ensureResumed(); engine.deck2.pressHotCue(3); if (!ws) buildDeckPads(2); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); syncCrossfaderUi(Math.max(-1, engine.crossfader - 0.12)); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); syncCrossfaderUi(Math.min(1, engine.crossfader + 0.12)); }
      else if (e.key === '+' || e.key === '=') { e.preventDefault(); zoomWaveIn(); }
      else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoomWaveOut(); }
      else if (e.key === ' ') { e.preventDefault(); triggerAutoMix(6); }
    });
    window.addEventListener('keyup', (e) => {
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      const k = e.key.toLowerCase();
      if (k === 'w') engine.deck1.releaseMainCue();
      else if (k === 'o') engine.deck2.releaseMainCue();
      else if (k === '1') engine.deck1.releaseHotCue(0);
      else if (k === '2') engine.deck1.releaseHotCue(1);
      else if (k === '3') engine.deck1.releaseHotCue(2);
      else if (k === '4') engine.deck1.releaseHotCue(3);
      else if (k === '7') engine.deck2.releaseHotCue(0);
      else if (k === '8') engine.deck2.releaseHotCue(1);
      else if (k === '9') engine.deck2.releaseHotCue(2);
      else if (k === '0') engine.deck2.releaseHotCue(3);
    });
  }

  // ==================== 60 FPS ANIMATION LOOP ====================
  function renderLoop() {
    if (viewMode === 'vertical') {
      visuals.renderVerticalCenterWaveforms($('centerWaveCanvas'), engine.deck1, engine.deck2, waveformWindowSec);
    } else {
      visuals.renderHorizontalWaveforms($('horizontalWaveCanvas'), engine.deck1, engine.deck2, waveformWindowSec);
      visuals.renderCenterVuBridge($('centerWaveCanvas'), engine.deck1, engine.deck2);
    }

    visuals.renderWhitePlatter($('d1PlatterCanvas'), engine.deck1, '#1ea7fd');
    visuals.renderWhitePlatter($('d2PlatterCanvas'), engine.deck2, '#f59e0b');
    visuals.renderOverviewStripe($('d1OverviewCanvas'), engine.deck1, '#1ea7fd');
    visuals.renderOverviewStripe($('d2OverviewCanvas'), engine.deck2, '#f59e0b');
    visuals.renderMasterLedMeter($('masterLedCanvas'), engine.readMasterPeak());

    // Live Smart Beatmatch & Kick Phase Alignment Monitor
    const matchInfo = engine.getBeatMatchInfo();
    const pmCanvas = $('phaseMeterCanvas');
    if (pmCanvas) visuals.renderPhaseMeterCanvas(pmCanvas, matchInfo);
    const bmBpm1 = $('bmBpm1');
    const bmBpm2 = $('bmBpm2');
    const bmStatus = $('beatMatchStatus');
    if (bmBpm1) bmBpm1.textContent = matchInfo.bpm1 > 0 ? matchInfo.bpm1.toFixed(1) : '---.-';
    if (bmBpm2) bmBpm2.textContent = matchInfo.bpm2 > 0 ? matchInfo.bpm2.toFixed(1) : '---.-';
    if (bmStatus) {
      bmStatus.textContent = matchInfo.guidance;
      bmStatus.className = `bm-status ${matchInfo.status}`;
    }

    // Opt-in Gentle Live Phase-Lock Assist (ONLY when user toggled ⚡ ASISTENTE ON!)
    if (
      beatAssistEnabled &&
      matchInfo.bothPlaying &&
      !engine.deck1.scratchActive && !engine.deck2.scratchActive &&
      !engine.deck1.activePlatterTrick && !engine.deck2.activePlatterTrick &&
      matchInfo.bpmDiff <= 0.45
    ) {
      const slaveNum = lastMasterDeckNum === 1 ? 2 : 1;
      const slave = slaveNum === 1 ? engine.deck1 : engine.deck2;
      // phaseDiff = phase2 - phase1 (+ means D2 is ahead -> D2 slow down / D1 speed up)
      const errForSlave = slaveNum === 2 ? matchInfo.phaseDiff : -matchInfo.phaseDiff;
      if (Math.abs(errForSlave) > 0.04 && Math.abs(errForSlave) < 0.38) {
        const corr = Math.max(-0.05, Math.min(0.05, -errForSlave * 0.22));
        slave.setNudge(corr);
        assistNudgedDeck = slaveNum;
      } else if (assistNudgedDeck === slaveNum) {
        slave.setNudge(0);
        assistNudgedDeck = 0;
      }
    } else if (assistNudgedDeck) {
      (assistNudgedDeck === 1 ? engine.deck1 : engine.deck2).setNudge(0);
      assistNudgedDeck = 0;
    }

    // Live transport button glow states
    $('d1Play').classList.toggle('playing', engine.deck1.isPlaying);
    $('d1Play').textContent = engine.deck1.isPlaying ? '❚❚' : '▶';
    $('d2Play').classList.toggle('playing', engine.deck2.isPlaying);
    $('d2Play').textContent = engine.deck2.isPlaying ? '❚❚' : '▶';
    $('d1Sync').classList.toggle('sync-active', engine.deck1.syncLocked);
    $('d2Sync').classList.toggle('sync-active', engine.deck2.syncLocked);
    $('d1KeyLock').classList.toggle('active', engine.deck1.keyLock);
    $('d2KeyLock').classList.toggle('active', engine.deck2.keyLock);
    $('d1LoopToggle').classList.toggle('active-loop', engine.deck1.loopActive);
    $('d2LoopToggle').classList.toggle('active-loop', engine.deck2.loopActive);

    // Highlight active loop beat boxes & active platter trick chips
    [1, 2].forEach((n) => {
      const dk = n === 1 ? engine.deck1 : engine.deck2;
      document.querySelectorAll(`.loop-beat[data-deck="${n}"]`).forEach((b) => {
        b.classList.toggle('active-loop', dk.loopActive && Math.abs(dk.loopBeats - parseFloat(b.dataset.beats)) < 0.01);
      });
      const activeTrId = dk.activePlatterTrick ? dk.activePlatterTrick.id : null;
      document.querySelectorAll(`.trick-chip[data-deck="${n}"]`).forEach((b) => {
        b.classList.toggle('active-trick', activeTrId === b.dataset.trick);
      });
      if (padModes[n] === 'tricks') {
        document.querySelectorAll(`#d${n}PadsGrid .cue-pad[data-trick]`).forEach((p, idx) => {
          const tr = PLATTER_TRICKS[idx];
          if (!tr) return;
          p.style.background = activeTrId === tr.id ? tr.color : (tr.color + '33');
        });
      }
    });

    // Recording clock
    if (engine.isRecording) {
      const s = Math.floor((Date.now() - engine.recStartMs) / 1000);
      $('recElapsed').textContent = formatMinSec(s);
    }

    // Live hardware LED & VU meter sync (deduplicated)
    syncHardwareLeds();

    const nowMs = performance.now();
    const dt = nowMs - lastFrameMs;
    lastFrameMs = nowMs;
    const framePct = Math.min(98, Math.max(4, ((dt - 12) / 28) * 100));
    smoothFrameLoad = smoothFrameLoad * 0.92 + framePct * 0.08;

    requestAnimationFrame(renderLoop);
  }

  function updateClock() {
    const d = new Date();
    $('clockDisplay').textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }

  let lastFrameMs = performance.now();
  let smoothFrameLoad = 12;

  async function pollSystemStats() {
    const bar = $('cpuBarFill');
    const txt = $('cpuPctText');
    const wrap = $('cpuMeterWrap');
    if (!bar || !txt || !wrap) return;

    try {
      const resp = await fetch('/api/system-stats', { cache: 'no-store' });
      if (!resp.ok) throw new Error('no-api');
      const st = await resp.json();
      const cpu = Math.max(0, Math.min(100, Number(st.cpuPercent) || 0));
      bar.style.width = `${Math.max(4, cpu)}%`;
      bar.classList.toggle('warn', cpu >= 50 && cpu < 80);
      bar.classList.toggle('hot', cpu >= 80);
      txt.textContent = `${cpu}%`;
      wrap.title = `CPU Laptop: ${cpu}% (${st.cores} núcleos • Carga ${st.load1m}) | RAM: ${st.ramPercent}% (${st.ramUsedGb} / ${st.ramTotalGb} GB)`;
    } catch {
      const est = Math.max(4, Math.min(99, Math.round(smoothFrameLoad)));
      bar.style.width = `${est}%`;
      bar.classList.toggle('warn', est >= 50 && est < 80);
      bar.classList.toggle('hot', est >= 80);
      txt.textContent = `${est}%`;
      wrap.title = `Carga estimada del motor de audio/UI: ${est}%`;
    }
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
    pollSystemStats();
    setInterval(pollSystemStats, 1200);

    renderCrates();
    renderLibraryTable();
    buildDeckPads(1);
    buildDeckPads(2);
    requestAnimationFrame(renderLoop);

    // Render one immediate frame so initial view is crisp on first paint
    visuals.renderVerticalCenterWaveforms($('centerWaveCanvas'), engine.deck1, engine.deck2, waveformWindowSec);
    visuals.renderWhitePlatter($('d1PlatterCanvas'), engine.deck1, '#1ea7fd');
    visuals.renderWhitePlatter($('d2PlatterCanvas'), engine.deck2, '#f59e0b');
    visuals.renderOverviewStripe($('d1OverviewCanvas'), engine.deck1, '#1ea7fd');
    visuals.renderOverviewStripe($('d2OverviewCanvas'), engine.deck2, '#f59e0b');

    setStatus('PulseDeck Pro listo — Arrastra tus MP3/WAV/AIF o carga canciones desde tu biblioteca.');
    if (typeof window._initMidi === 'function') window._initMidi();
    if (typeof window._autoInitRev1Headphones === 'function') window._autoInitRev1Headphones();
  }

  bootstrap();
})();
