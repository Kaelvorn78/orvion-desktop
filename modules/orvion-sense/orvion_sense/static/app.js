/* SPDX-License-Identifier: GPL-3.0-only */
'use strict';

const state = {
  stream: null,
  audioCtx: null,
  analyser: null,
  meterRaf: null,
  recorder: null,
  recChunks: [],
  recStartedAt: 0,
  recTimer: null,
  motionTimer: null,
  history: [],
  activeVoice: '',
  wakeWord: 'orvion',
  // Streaming vocal FIFO
  audioQueue: [],
  playingAudio: false,
  currentAudioUrl: null,
  interacting: false,
  interactAbort: null,
  // Veille mains libres (VAD WebAudio)
  wakeEnabled: false,
  wakeArmed: false,
  wakeArmedUntil: 0,
  wakeBusy: false,
  wakeRecorder: null,
  wakeChunks: [],
  wakeSpeechStart: 0,
  wakeLastVoiceAt: 0,
  wakeRaf: null,
};

const el = (id) => document.getElementById(id);

function setOrb(mode) {
  const orb = el('orb');
  orb.classList.remove('active', 'speaking');
  if (mode === 'active') orb.classList.add('active');
  if (mode === 'speaking') orb.classList.add('speaking');
}

function playChime(freqA = 660, freqB = 880) {
  try {
    const ctx = state.audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freqA, now);
    osc.frequency.setValueAtTime(freqB, now + 0.08);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.23);
  } catch {
    // non-blocking audio cue
  }
}

function appendSources(container, sources) {
  if (!Array.isArray(sources) || sources.length === 0) return;
  const srcWrap = document.createElement('div');
  srcWrap.className = 'sources';
  for (const s of sources.slice(0, 5)) {
    if (!s || typeof s.url !== 'string' || !/^https?:\/\//i.test(s.url)) continue;
    const a = document.createElement('a');
    a.className = 'source-link';
    a.href = s.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.textContent = s.title || s.url;
    srcWrap.appendChild(a);
  }
  if (srcWrap.childNodes.length > 0) container.appendChild(srcWrap);
}

function addMessage(role, text, meta = '', sources = []) {
  const box = el('messages');
  const empty = box.querySelector('.msg-empty');
  if (empty) empty.remove();
  const node = document.createElement('div');
  node.className = `msg ${role}`;
  const body = document.createElement('div');
  body.textContent = text;
  node.appendChild(body);
  appendSources(node, sources);
  const metaNode = document.createElement('div');
  metaNode.className = 'msg-meta';
  if (meta) {
    metaNode.textContent = meta;
    node.appendChild(metaNode);
  }
  box.appendChild(node);
  box.scrollTop = box.scrollHeight;
  return { node, body, metaNode };
}

function stopAudioQueue() {
  if (state.interactAbort) {
    state.interactAbort.abort();
    state.interactAbort = null;
  }
  state.audioQueue = [];
  state.playingAudio = false;
  const player = el('player');
  player.pause();
  player.removeAttribute('src');
  if (state.currentAudioUrl) {
    URL.revokeObjectURL(state.currentAudioUrl);
    state.currentAudioUrl = null;
  }
  el('btn-stop-audio').classList.add('hidden');
  setOrb('');
}

function _playNextInQueue() {
  if (state.playingAudio) return;
  const nextB64 = state.audioQueue.shift();
  if (!nextB64) {
    el('btn-stop-audio').classList.add('hidden');
    if (!state.interacting) setOrb('');
    return;
  }
  state.playingAudio = true;
  el('btn-stop-audio').classList.remove('hidden');
  const raw = atob(nextB64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  const blob = new Blob([bytes], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  state.currentAudioUrl = url;
  const player = el('player');
  player.src = url;
  setOrb('speaking');
  const finish = () => {
    state.playingAudio = false;
    if (state.currentAudioUrl === url) {
      URL.revokeObjectURL(url);
      state.currentAudioUrl = null;
    }
    _playNextInQueue();
  };
  player.onended = finish;
  player.onerror = finish;
  player.play().catch(finish);
}

function enqueueBase64Wav(b64) {
  if (!b64) return;
  state.audioQueue.push(b64);
  _playNextInQueue();
}

async function refreshStatus() {
  try {
    const r = await fetch('/api/status');
    const data = await r.json();
    const llmPill = el('pill-llm');
    if (data.llm && data.llm.online) {
      llmPill.textContent = `LLM : ${data.llm.model}`;
      llmPill.className = 'pill ok';
    } else {
      llmPill.textContent = 'LLM : hors-ligne';
      llmPill.className = 'pill err';
    }
    el('pill-asr').textContent = `ASR : ${data.asr.model} (${data.asr.device.toUpperCase()})`;
    el('pill-asr').className = 'pill ok';
    const ttsPill = el('pill-tts');
    ttsPill.textContent = `TTS : ${data.tts.voice} (${data.tts.installed_voices} inst.)`;
    ttsPill.className = data.tts.installed_voices > 0 ? 'pill ok' : 'pill warn';
    state.activeVoice = data.tts.voice;
    if (data.asr && data.asr.wake_word) {
      state.wakeWord = data.asr.wake_word;
    }
    if (data.config && data.config.theme) {
      applySenseTheme(data.config.theme);
    }
  } catch {
    el('pill-llm').textContent = 'Serveur : erreur';
    el('pill-llm').className = 'pill err';
  }
}

function applySenseTheme(theme) {
  const mode = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', mode);
  const btn = el('btn-sense-theme');
  if (btn) btn.textContent = mode === 'light' ? '☾' : '☀';
}

function toggleKioskMode(force) {
  const next = typeof force === 'boolean' ? force : !document.body.classList.contains('kiosk-mode');
  document.body.classList.toggle('kiosk-mode', next);
  const btn = el('btn-kiosk');
  if (btn) btn.textContent = next ? 'Quitter kiosque' : 'Kiosque';
}

async function refreshWidgets() {
  const timeEl = el('w-time');
  const dateEl = el('w-date');
  const now = new Date();
  if (timeEl) timeEl.textContent = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (dateEl) dateEl.textContent = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
  try {
    const r = await fetch('/api/widgets');
    if (!r.ok) return;
    const data = await r.json();
    if (data.weather && typeof data.weather.temp_c === 'number') {
      el('w-weather').textContent = `${data.weather.city} : ${data.weather.temp_c}°C`;
    } else {
      el('w-weather').textContent = data.offline_strict ? 'Mode hors-ligne' : 'Météo indisponible';
    }
    if (data.workspace && data.workspace.name) {
      el('w-ws').textContent = `Espace : ${data.workspace.name}`;
    }
    const evts = data.events || [];
    if (evts.length) {
      const first = evts[0];
      const dt = new Date(first.start);
      const hhmm = first.all_day ? 'Journée' : dt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      el('w-agenda').textContent = `${hhmm} — ${first.summary}${evts.length > 1 ? ` (+${evts.length - 1})` : ''}`;
    } else {
      el('w-agenda').textContent = 'Aucun rendez-vous proche';
    }
    const rems = data.reminders || [];
    el('w-reminders').textContent = rems.length
      ? `Rappel : ${rems[0].text} (${rems.length} actif${rems.length > 1 ? 's' : ''})`
      : '';
    if (data.theme) applySenseTheme(data.theme);
  } catch {
    // non-blocking widget refresh
  }
}

async function refreshAsrSettings() {
  try {
    const r = await fetch('/api/asr/models');
    const data = await r.json();
    const sel = el('sel-whisper');
    sel.textContent = '';
    for (const m of data.models || []) {
      const opt = document.createElement('option');
      opt.value = m.id;
      opt.textContent = `${m.label} (~${m.size_mb} Mo)`;
      sel.appendChild(opt);
    }
    sel.value = data.active || 'base';
    el('sel-lang').value = data.language || '';
    el('inp-wake').value = data.wake_word || 'orvion';
    state.wakeWord = data.wake_word || 'orvion';
  } catch {
    // non-fatal
  }
}

async function saveAsrSettings() {
  const model = el('sel-whisper').value;
  const language = el('sel-lang').value;
  const wake = (el('inp-wake').value || 'orvion').trim().toLowerCase();
  const msg = el('asr-save-msg');
  msg.textContent = 'Enregistrement…';
  try {
    const r = await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ asr_model: model, asr_language: language, wake_word: wake }),
    });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || 'Erreur config');
    state.wakeWord = data.config.wake_word || 'orvion';
    msg.textContent = `Enregistré : Whisper ${model} · mot « ${state.wakeWord} » (chargement à la prochaine écoute).`;
    await refreshStatus();
  } catch (err) {
    msg.textContent = `Erreur : ${err.message}`;
  }
}

async function refreshVoices() {
  const r = await fetch('/api/voices');
  const data = await r.json();
  state.activeVoice = data.active;
  const list = el('voice-list');
  list.textContent = '';

  const voiceEntries = Array.isArray(data.all_voices) ? data.all_voices : (data.voices || []);
  for (const v of voiceEntries) {
    const item = document.createElement('div');
    item.className = `voice-item ${v.id === data.active ? 'active' : ''}`;

    const info = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'voice-title';
    title.textContent = v.label;
    const tag = document.createElement('span');
    tag.className = `engine-tag ${v.engine === 'kokoro' ? 'kokoro' : ''}`;
    tag.textContent = v.engine === 'kokoro' ? 'Kokoro' : 'Piper';
    title.appendChild(tag);
    const sub = document.createElement('div');
    sub.className = 'voice-sub';
    sub.textContent = `${v.license} · ${v.size_mb} Mo${v.installed ? ' · Installée' : ''}`;
    info.appendChild(title);
    info.appendChild(sub);

    const action = document.createElement('div');
    const btn = document.createElement('button');
    btn.className = 'btn btn-tiny ' + (v.installed ? 'btn-primary' : 'btn-ghost');
    if (v.installed) {
      btn.textContent = v.id === data.active ? 'Active' : 'Activer';
      btn.disabled = v.id === data.active;
      btn.onclick = async () => {
        await fetch('/api/config', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tts_voice: v.id }),
        });
        await refreshVoices();
        await refreshStatus();
      };
    } else {
      btn.textContent = 'Télécharger';
      btn.onclick = async () => {
        btn.disabled = true;
        btn.textContent = 'Téléchargement…';
        try {
          const resp = await fetch(`/api/voices/${encodeURIComponent(v.id)}/download`, { method: 'POST' });
          if (!resp.ok) throw new Error(await resp.text());
          await refreshVoices();
          await refreshStatus();
        } catch (err) {
          btn.disabled = false;
          btn.textContent = 'Réessayer';
          addMessage('assistant', `Échec téléchargement voix : ${err.message}`);
        }
      };
    }
    action.appendChild(btn);
    item.appendChild(info);
    item.appendChild(action);
    list.appendChild(item);
  }
}

function captureCameraBlob() {
  return new Promise((resolve) => {
    const video = el('camera');
    if (!state.stream || !video.videoWidth) {
      resolve(null);
      return;
    }
    const canvas = el('snapshot-canvas');
    canvas.width = Math.min(video.videoWidth, 960);
    canvas.height = Math.round(canvas.width * (video.videoHeight / video.videoWidth));
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob((blob) => resolve(blob), 'image/jpeg', 0.85);
  });
}

function startAudioMeter(stream) {
  state.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const source = state.audioCtx.createMediaStreamSource(stream);
  state.analyser = state.audioCtx.createAnalyser();
  state.analyser.fftSize = 256;
  source.connect(state.analyser);
  const data = new Uint8Array(state.analyser.frequencyBinCount);
  const canvas = el('audio-meter');
  const ctx = canvas.getContext('2d');

  const draw = () => {
    state.analyser.getByteFrequencyData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i += 1) sum += data[i];
    const level = Math.min(1, (sum / data.length) / 90);
    ctx.fillStyle = '#020617';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = level > 0.65 ? '#22c55e' : '#38bdf8';
    ctx.fillRect(2, 2, Math.max(2, (canvas.width - 4) * level), canvas.height - 4);
    state.meterRaf = requestAnimationFrame(draw);
  };
  draw();
}

async function populateDevices() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const camSel = el('sel-camera');
    const micSel = el('sel-mic');
    const prevCam = camSel.value;
    const prevMic = micSel.value;
    camSel.textContent = '';
    micSel.textContent = '';

    const cams = devices.filter((d) => d.kind === 'videoinput');
    const mics = devices.filter((d) => d.kind === 'audioinput');

    const camDef = document.createElement('option');
    camDef.value = '';
    camDef.textContent = cams.length ? 'Caméra : défaut' : 'Aucune caméra détectée';
    camSel.appendChild(camDef);
    cams.forEach((d, idx) => {
      const opt = document.createElement('option');
      opt.value = d.deviceId;
      opt.textContent = d.label || `Caméra ${idx + 1}`;
      camSel.appendChild(opt);
    });

    const micDef = document.createElement('option');
    micDef.value = '';
    micDef.textContent = mics.length ? 'Micro : défaut' : 'Aucun micro détecté';
    micSel.appendChild(micDef);
    mics.forEach((d, idx) => {
      const opt = document.createElement('option');
      opt.value = d.deviceId;
      opt.textContent = d.label || `Micro ${idx + 1}`;
      micSel.appendChild(opt);
    });

    if (prevCam) camSel.value = prevCam;
    if (prevMic) micSel.value = prevMic;
  } catch {
    // ignore permission-restricted enumeration errors
  }
}

function updateWakePill(label, cls = '') {
  const pill = el('pill-wake');
  pill.textContent = label;
  pill.className = cls ? `pill ${cls}` : 'pill';
}

function stopWakeLoop() {
  state.wakeEnabled = false;
  state.wakeArmed = false;
  if (state.wakeRaf) {
    cancelAnimationFrame(state.wakeRaf);
    state.wakeRaf = null;
  }
  if (state.wakeRecorder && state.wakeRecorder.state === 'recording') {
    try { state.wakeRecorder.stop(); } catch {}
  }
  state.wakeRecorder = null;
  updateWakePill('Veille : off');
}

function startWakeLoop() {
  if (!state.stream || state.stream.getAudioTracks().length === 0 || !state.analyser) {
    el('chk-wake').checked = false;
    addMessage('assistant', 'Activez d’abord le micro pour utiliser le mot d’activation.');
    return;
  }
  state.wakeEnabled = true;
  state.wakeArmed = false;
  updateWakePill(`Veille : « ${state.wakeWord} »`, 'ok');

  const timeData = new Uint8Array(state.analyser.fftSize);
  const VOICE_THRESHOLD = 0.025;
  const SILENCE_MS = 850;
  const MAX_CHUNK_MS = 6500;
  const MIN_SPEECH_MS = 450;

  const tick = () => {
    if (!state.wakeEnabled || !state.analyser || !state.stream) return;
    const now = Date.now();
    if (state.wakeArmed && now > state.wakeArmedUntil) {
      state.wakeArmed = false;
      updateWakePill(`Veille : « ${state.wakeWord} »`, 'ok');
    }

    const paused =
      state.playingAudio ||
      state.interacting ||
      state.wakeBusy ||
      (state.recorder && state.recorder.state === 'recording');

    if (!paused) {
      state.analyser.getByteTimeDomainData(timeData);
      let sumSq = 0;
      for (let i = 0; i < timeData.length; i += 1) {
        const v = (timeData[i] - 128) / 128;
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / timeData.length);

      if (rms >= VOICE_THRESHOLD) {
        state.wakeLastVoiceAt = now;
        if (!state.wakeRecorder) {
          state.wakeSpeechStart = now;
          state.wakeChunks = [];
          const audioStream = new MediaStream(state.stream.getAudioTracks());
          const rec = new MediaRecorder(audioStream);
          state.wakeRecorder = rec;
          rec.ondataavailable = (ev) => {
            if (ev.data.size > 0) state.wakeChunks.push(ev.data);
          };
          rec.onstop = async () => {
            const chunks = state.wakeChunks;
            const duration = Date.now() - state.wakeSpeechStart;
            state.wakeRecorder = null;
            if (!state.wakeEnabled || duration < MIN_SPEECH_MS || chunks.length === 0) return;
            const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
            await handleWakeUtterance(blob);
          };
          rec.start();
          updateWakePill(state.wakeArmed ? 'Écoute commande…' : 'Voix détectée…', 'warn');
        }
      } else if (state.wakeRecorder && state.wakeRecorder.state === 'recording') {
        const silentFor = now - state.wakeLastVoiceAt;
        const totalFor = now - state.wakeSpeechStart;
        if (silentFor >= SILENCE_MS || totalFor >= MAX_CHUNK_MS) {
          state.wakeRecorder.stop();
        }
      }
    }

    state.wakeRaf = requestAnimationFrame(tick);
  };
  tick();
}

async function handleWakeUtterance(blob) {
  state.wakeBusy = true;
  try {
    if (state.wakeArmed) {
      state.wakeArmed = false;
      updateWakePill(`Veille : « ${state.wakeWord} »`, 'ok');
      await sendInteraction({ audioBlob: blob, includeCamera: el('chk-send-cam').checked });
      return;
    }
    const fd = new FormData();
    fd.append('audio', blob, 'wake.webm');
    fd.append('wake_word', state.wakeWord);
    const r = await fetch('/api/wake/check', { method: 'POST', body: fd });
    if (!r.ok) return;
    const data = await r.json();
    if (data.triggered) {
      playChime();
      if (data.command) {
        updateWakePill(`Activé : « ${state.wakeWord} »`, 'ok');
        await sendInteraction({ text: data.command, includeCamera: el('chk-send-cam').checked });
      } else {
        const greet = "Oui, je t'écoute !";
        state.wakeArmed = true;
        state.wakeArmedUntil = Date.now() + 15000;
        updateWakePill(greet, 'warn');
        setOrb('active');
        addMessage('assistant', greet);
        try {
          const tr = await fetch('/api/tts', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ text: greet }),
          });
          if (tr.ok) {
            const arr = new Uint8Array(await tr.arrayBuffer());
            let bin = '';
            for (let i = 0; i < arr.length; i += 1) bin += String.fromCharCode(arr[i]);
            enqueueBase64Wav(btoa(bin));
          }
        } catch { /* non-blocking */ }
      }
    } else if (state.wakeEnabled) {
      updateWakePill(`Veille : « ${state.wakeWord} »`, 'ok');
    }
  } catch {
    // ignore transient wake errors
  } finally {
    state.wakeBusy = false;
  }
}

async function toggleMedia() {
  if (state.stream) {
    stopMedia();
    return;
  }
  const camId = el('sel-camera').value;
  const micId = el('sel-mic').value;
  const videoConstraint = camId ? { deviceId: { exact: camId } } : true;
  const audioConstraint = micId ? { deviceId: { exact: micId } } : true;

  let stream = null;
  let camOk = false;
  let micOk = false;
  let lastErr = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: audioConstraint });
    camOk = stream.getVideoTracks().length > 0;
    micOk = stream.getAudioTracks().length > 0;
  } catch (err) {
    lastErr = err;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: videoConstraint, audio: false });
      camOk = stream.getVideoTracks().length > 0;
    } catch (e2) {
      lastErr = e2;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: audioConstraint });
        micOk = stream.getAudioTracks().length > 0;
      } catch (e3) {
        lastErr = e3;
      }
    }
  }

  if (!stream) {
    const code = lastErr && lastErr.name ? lastErr.name : '';
    const hint = code === 'NotAllowedError'
      ? ' Vérifiez Paramètres Windows → Confidentialité et sécurité → Caméra & Microphone (autoriser l’accès), puis rechargez la page.'
      : code === 'NotFoundError'
        ? ' Aucune caméra ni micro détecté par le navigateur. Vérifiez le branchement USB et les paramètres de confidentialité Windows.'
        : '';
    addMessage('assistant', `Accès caméra/micro impossible (${code || 'erreur'}) : ${lastErr ? lastErr.message : ''}.${hint}`);
    await populateDevices();
    return;
  }

  state.stream = stream;
  el('btn-media').textContent = 'Couper caméra & micro';
  if (camOk) {
    el('camera').srcObject = stream;
    el('video-placeholder').classList.add('hidden');
    el('btn-look').disabled = false;
    if (el('chk-motion').checked) startMotionLoop();
    if (gestureEngine) gestureEngine.start(el('camera'));
  } else {
    el('video-placeholder').textContent = 'Micro actif uniquement — caméra bloquée dans Confidentialité Windows ou absente.';
    addMessage('assistant', 'Micro activé, mais la caméra est bloquée ou indisponible. Vérifiez Paramètres Windows → Confidentialité et sécurité → Caméra.');
  }
  if (micOk) {
    el('btn-talk').disabled = false;
    startAudioMeter(stream);
    if (el('chk-wake').checked) startWakeLoop();
  } else {
    addMessage('assistant', 'Caméra activée, mais le micro est bloqué ou indisponible. Vérifiez Paramètres Windows → Confidentialité et sécurité → Microphone.');
  }
  await populateDevices();
}

function stopMedia() {
  stopWakeLoop();
  if (gestureEngine) gestureEngine.stop();
  el('chk-wake').checked = false;
  if (state.motionTimer) {
    clearInterval(state.motionTimer);
    state.motionTimer = null;
  }
  if (state.meterRaf) {
    cancelAnimationFrame(state.meterRaf);
    state.meterRaf = null;
  }
  if (state.audioCtx) {
    state.audioCtx.close().catch(() => {});
    state.audioCtx = null;
  }
  if (state.stream) {
    state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
  }
  el('camera').srcObject = null;
  el('video-placeholder').classList.remove('hidden');
  el('btn-media').textContent = 'Activer caméra & micro';
  el('btn-talk').disabled = true;
  el('btn-look').disabled = true;
  el('pill-motion').textContent = 'Présence : off';
  el('pill-motion').className = 'pill';
}

function startMotionLoop() {
  if (state.motionTimer) clearInterval(state.motionTimer);
  state.motionTimer = setInterval(async () => {
    if (!state.stream) return;
    const blob = await captureCameraBlob();
    if (!blob) return;
    const fd = new FormData();
    fd.append('image', blob, 'frame.jpg');
    try {
      const r = await fetch('/api/vision/motion', { method: 'POST', body: fd });
      const data = await r.json();
      const pill = el('pill-motion');
      if (data.motion) {
        pill.textContent = `Présence : mouvement (${data.score})`;
        pill.className = 'pill warn';
      } else {
        pill.textContent = `Présence : calme (${data.score})`;
        pill.className = 'pill ok';
      }
    } catch {
      // ignore transient errors
    }
  }, 1500);
}

async function sendInteraction({ text = '', audioBlob = null, includeCamera = false, screenCapture = false }) {
  stopAudioQueue();
  const fd = new FormData();
  if (text) fd.append('text', text);
  if (audioBlob) fd.append('audio', audioBlob, 'speech.webm');
  if (includeCamera && state.stream) {
    const imgBlob = await captureCameraBlob();
    if (imgBlob) fd.append('image', imgBlob, 'snapshot.jpg');
  }
  if (screenCapture) fd.append('screen_capture', 'true');
  fd.append('allow_control', el('chk-win-control') && el('chk-win-control').checked ? 'true' : 'false');
  fd.append('history_json', JSON.stringify(state.history.slice(-6)));
  fd.append('speak', 'true');
  fd.append('web_search', el('sel-web').value || 'auto');

  const controller = new AbortController();
  state.interactAbort = controller;
  state.interacting = true;
  setOrb('active');

  let assistantUi = null;
  let fullReply = '';
  let transcript = text || '';
  let sources = [];

  try {
    const resp = await fetch('/api/interact/stream', {
      method: 'POST',
      body: fd,
      signal: controller.signal,
    });
    if (!resp.ok || !resp.body) {
      const errData = await resp.json().catch(() => ({ detail: `HTTP ${resp.status}` }));
      throw new Error(errData.detail || 'Erreur serveur');
    }

    const reader = resp.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    const handleBlock = (block) => {
      let evName = 'message';
      let dataStr = '';
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) evName = line.slice(6).trim();
        else if (line.startsWith('data:')) dataStr += line.slice(5).trim();
      }
      if (!dataStr) return;
      let payload;
      try { payload = JSON.parse(dataStr); } catch { return; }

      if (evName === 'meta') {
        transcript = payload.transcript || transcript;
        sources = payload.sources || [];
        if (transcript) {
          addMessage('user', transcript, payload.asr_ms ? `ASR ${payload.asr_ms} ms` : '');
          state.history.push({ role: 'user', content: transcript });
        }
        assistantUi = addMessage('assistant', '…', 'Streaming…');
      } else if (evName === 'token') {
        if (!assistantUi) assistantUi = addMessage('assistant', '', 'Streaming…');
        fullReply += payload.delta || '';
        assistantUi.body.textContent = fullReply;
        el('messages').scrollTop = el('messages').scrollHeight;
      } else if (evName === 'control') {
        showGestureOsd(payload.message || payload.action || 'Action Windows');
        if (payload.needs_confirmation && window.confirm(payload.message || 'Confirmer cette action Windows ?')) {
          fetch('/api/control/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: payload.action, arg: payload.arg || '', confirmed: true }),
          }).catch(() => {});
        }
      } else if (evName === 'audio') {
        enqueueBase64Wav(payload.wav_b64);
      } else if (evName === 'done') {
        const reply = payload.reply || fullReply;
        if (!assistantUi) assistantUi = addMessage('assistant', reply || '(réponse vide)');
        else assistantUi.body.textContent = reply || '(réponse vide)';
        appendSources(assistantUi.node, payload.sources || sources);
        const lat = payload.latencies_ms || {};
        const webTag = payload.web_search_used ? ' · Web ✓' : '';
        assistantUi.metaNode.textContent = `LLM ${lat.llm || 0} ms${lat.tts ? ` · TTS ${lat.tts} ms` : ''}${webTag} · stream`;
        if (!assistantUi.metaNode.parentNode) assistantUi.node.appendChild(assistantUi.metaNode);
        if (reply) state.history.push({ role: 'assistant', content: reply });
        if (payload.tts_warning) addMessage('assistant', `Info voix : ${payload.tts_warning}`);
      } else if (evName === 'error') {
        addMessage('assistant', `Erreur : ${payload.detail || 'inconnu'}`);
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() || '';
      for (const blk of blocks) {
        if (blk.trim()) handleBlock(blk);
      }
    }
    if (buffer.trim()) handleBlock(buffer);
  } catch (err) {
    if (err.name !== 'AbortError') {
      addMessage('assistant', `Erreur : ${err.message}`);
    }
  } finally {
    state.interacting = false;
    state.interactAbort = null;
    if (!state.playingAudio) setOrb('');
  }
}

async function toggleTalk() {
  if (state.recorder && state.recorder.state === 'recording') {
    state.recorder.stop();
    return;
  }
  if (!state.stream) return;
  stopAudioQueue();
  const audioStream = new MediaStream(state.stream.getAudioTracks());
  state.recChunks = [];
  const recorder = new MediaRecorder(audioStream);
  state.recorder = recorder;
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) state.recChunks.push(ev.data);
  };
  recorder.onstop = async () => {
    clearInterval(state.recTimer);
    el('btn-talk').textContent = 'Parler';
    el('btn-talk').classList.remove('recording');
    el('rec-timer').textContent = '0.0 s';
    setOrb('');
    const blob = new Blob(state.recChunks, { type: recorder.mimeType || 'audio/webm' });
    await sendInteraction({ audioBlob: blob, includeCamera: el('chk-send-cam').checked });
  };
  recorder.start();
  state.recStartedAt = Date.now();
  el('btn-talk').textContent = 'Stop & envoyer';
  el('btn-talk').classList.add('recording');
  setOrb('active');
  state.recTimer = setInterval(() => {
    el('rec-timer').textContent = `${((Date.now() - state.recStartedAt) / 1000).toFixed(1)} s`;
  }, 150);
}

async function testVoice() {
  stopAudioQueue();
  const r = await fetch('/api/tts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text: 'Bonjour, je suis Orvion Sense, votre module voix et vision entièrement libre et local.',
    }),
  });
  if (!r.ok) {
    const err = await r.json().catch(() => ({ detail: 'Téléchargez d’abord une voix Piper.' }));
    addMessage('assistant', err.detail);
    return;
  }
  const blob = await r.blob();
  const url = URL.createObjectURL(blob);
  state.currentAudioUrl = url;
  const player = el('player');
  player.src = url;
  setOrb('speaking');
  player.onended = () => {
    setOrb('');
    URL.revokeObjectURL(url);
    state.currentAudioUrl = null;
  };
  player.play().catch(() => setOrb(''));
}

let osdTimer = null;
function showGestureOsd(label) {
  const osd = el('gesture-osd');
  if (!osd) return;
  osd.textContent = label;
  osd.classList.remove('hidden');
  clearTimeout(osdTimer);
  osdTimer = setTimeout(() => osd.classList.add('hidden'), 1800);
}

const gestureEngine = window.OrvionGestureEngine
  ? new window.OrvionGestureEngine({
      gesturesEnabled: false,
      onGesture: async (g) => {
        showGestureOsd(g.label);
        playChime(520, 740);
        if (g.action === 'media_play_pause' && state.playingAudio) {
          stopAudioQueue();
          return;
        }
        try {
          const r = await fetch('/api/control/execute', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: g.action }),
          });
          if (!r.ok) {
            const err = await r.json().catch(() => ({}));
            showGestureOsd(err.detail || 'Action refusée');
          }
        } catch {
          showGestureOsd('Serveur Sense injoignable');
        }
      },
      onPresence: (present) => {
        if (!el('chk-motion').checked) {
          const pill = el('pill-motion');
          pill.textContent = present ? 'Présence : détectée' : 'Présence : calme';
          pill.className = present ? 'pill warn' : 'pill ok';
        }
      },
    })
  : null;

el('btn-media').onclick = toggleMedia;
el('btn-talk').onclick = toggleTalk;
el('btn-stop-audio').onclick = stopAudioQueue;
el('btn-look').onclick = () => sendInteraction({
  text: 'Décris brièvement ce que tu vois sur l’image.',
  includeCamera: true,
});
el('btn-screen').onclick = () => sendInteraction({
  text: 'Regarde mon écran et résume ce que tu vois ou explique le point principal.',
  screenCapture: true,
});
el('chk-gestures').onchange = (e) => {
  if (gestureEngine) gestureEngine.setGesturesEnabled(e.target.checked);
  showGestureOsd(e.target.checked ? 'Gestes Windows activés' : 'Gestes Windows coupés');
};
el('btn-send-text').onclick = async () => {
  const inp = el('text-input');
  const txt = inp.value.trim();
  if (!txt) return;
  inp.value = '';
  await sendInteraction({ text: txt, includeCamera: el('chk-send-cam').checked && !!state.stream });
};
el('text-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') el('btn-send-text').click();
});
el('btn-clear').onclick = () => {
  state.history = [];
  const box = el('messages');
  box.textContent = '';
  const empty = document.createElement('div');
  empty.className = 'msg-empty';
  empty.textContent = 'Conversation effacée.';
  box.appendChild(empty);
};
el('chk-motion').onchange = (e) => {
  if (e.target.checked && state.stream) {
    startMotionLoop();
  } else if (state.motionTimer) {
    clearInterval(state.motionTimer);
    state.motionTimer = null;
    el('pill-motion').textContent = 'Présence : off';
    el('pill-motion').className = 'pill';
  }
};
el('chk-wake').onchange = (e) => {
  if (e.target.checked) startWakeLoop();
  else stopWakeLoop();
};
el('btn-test-voice').onclick = testVoice;
el('btn-refresh-devices').onclick = populateDevices;
el('btn-save-asr').onclick = saveAsrSettings;
if (el('btn-kiosk')) el('btn-kiosk').onclick = () => toggleKioskMode();
if (el('btn-sense-theme')) {
  el('btn-sense-theme').onclick = async () => {
    const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
    const next = cur === 'light' ? 'dark' : 'light';
    applySenseTheme(next);
    await fetch('/api/config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ theme: next }),
    }).catch(() => {});
  };
}
document.addEventListener('keydown', (e) => {
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA')) return;
  if (e.key === 'f' || e.key === 'F') toggleKioskMode();
  if (e.key === 'Escape' && document.body.classList.contains('kiosk-mode')) toggleKioskMode(false);
});

refreshStatus();
refreshVoices();
refreshAsrSettings();
refreshWidgets();
populateDevices();
setInterval(refreshStatus, 10000);
setInterval(refreshWidgets, 30000);
