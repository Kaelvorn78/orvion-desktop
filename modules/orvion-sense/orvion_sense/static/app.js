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
};

const el = (id) => document.getElementById(id);

function setOrb(mode) {
  const orb = el('orb');
  orb.classList.remove('active', 'speaking');
  if (mode === 'active') orb.classList.add('active');
  if (mode === 'speaking') orb.classList.add('speaking');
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
  if (Array.isArray(sources) && sources.length > 0) {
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
    if (srcWrap.childNodes.length > 0) node.appendChild(srcWrap);
  }
  if (meta) {
    const m = document.createElement('div');
    m.className = 'msg-meta';
    m.textContent = meta;
    node.appendChild(m);
  }
  box.appendChild(node);
  box.scrollTop = box.scrollHeight;
}

function playBase64Wav(b64) {
  if (!b64) return;
  const raw = atob(b64);
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  const blob = new Blob([bytes], { type: 'audio/wav' });
  const url = URL.createObjectURL(blob);
  const player = el('player');
  player.src = url;
  setOrb('speaking');
  player.onended = () => {
    setOrb('');
    URL.revokeObjectURL(url);
  };
  player.onerror = () => {
    setOrb('');
    URL.revokeObjectURL(url);
  };
  player.play().catch(() => setOrb(''));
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
  } catch {
    el('pill-llm').textContent = 'Serveur : erreur';
    el('pill-llm').className = 'pill err';
  }
}

async function refreshVoices() {
  const r = await fetch('/api/voices');
  const data = await r.json();
  state.activeVoice = data.active;
  const list = el('voice-list');
  list.textContent = '';

  for (const v of data.voices) {
    const item = document.createElement('div');
    item.className = `voice-item ${v.id === data.active ? 'active' : ''}`;

    const info = document.createElement('div');
    const title = document.createElement('div');
    title.className = 'voice-title';
    title.textContent = v.label;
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
  } else {
    el('video-placeholder').textContent = 'Micro actif uniquement — caméra bloquée dans Confidentialité Windows ou absente.';
    addMessage('assistant', 'Micro activé, mais la caméra est bloquée ou indisponible. Vérifiez Paramètres Windows → Confidentialité et sécurité → Caméra.');
  }
  if (micOk) {
    el('btn-talk').disabled = false;
    startAudioMeter(stream);
  } else {
    addMessage('assistant', 'Caméra activée, mais le micro est bloqué ou indisponible. Vérifiez Paramètres Windows → Confidentialité et sécurité → Microphone.');
  }
  await populateDevices();
}

function stopMedia() {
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

async function sendInteraction({ text = '', audioBlob = null, includeCamera = false }) {
  const fd = new FormData();
  if (text) fd.append('text', text);
  if (audioBlob) fd.append('audio', audioBlob, 'speech.webm');
  if (includeCamera && state.stream) {
    const imgBlob = await captureCameraBlob();
    if (imgBlob) fd.append('image', imgBlob, 'snapshot.jpg');
  }
  fd.append('history_json', JSON.stringify(state.history.slice(-6)));
  fd.append('speak', 'true');
  fd.append('web_search', el('sel-web').value || 'auto');

  setOrb('active');
  try {
    const r = await fetch('/api/interact', { method: 'POST', body: fd });
    const data = await r.json();
    if (!r.ok) throw new Error(data.detail || 'Erreur serveur');
    if (data.transcript) {
      addMessage('user', data.transcript, data.latencies_ms.asr ? `ASR ${data.latencies_ms.asr} ms` : '');
      state.history.push({ role: 'user', content: data.transcript });
    }
    const webTag = data.web_search_used ? ' · Web ✓' : '';
    const meta = `LLM ${data.latencies_ms.llm} ms${data.latencies_ms.tts ? ` · TTS ${data.latencies_ms.tts} ms` : ''}${webTag}`;
    addMessage('assistant', data.reply || '(réponse vide)', meta, data.sources || []);
    if (data.reply) state.history.push({ role: 'assistant', content: data.reply });
    if (data.tts_warning) addMessage('assistant', `Info voix : ${data.tts_warning}`);
    if (data.audio_wav_b64) {
      playBase64Wav(data.audio_wav_b64);
    } else {
      setOrb('');
    }
  } catch (err) {
    setOrb('');
    addMessage('assistant', `Erreur : ${err.message}`);
  }
}

async function toggleTalk() {
  if (state.recorder && state.recorder.state === 'recording') {
    state.recorder.stop();
    return;
  }
  if (!state.stream) return;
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
  const player = el('player');
  player.src = url;
  setOrb('speaking');
  player.onended = () => {
    setOrb('');
    URL.revokeObjectURL(url);
  };
  player.play().catch(() => setOrb(''));
}

el('btn-media').onclick = toggleMedia;
el('btn-talk').onclick = toggleTalk;
el('btn-look').onclick = () => sendInteraction({
  text: 'Décris brièvement ce que tu vois sur l’image.',
  includeCamera: true,
});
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
el('btn-test-voice').onclick = testVoice;
el('btn-refresh-devices').onclick = populateDevices;

refreshStatus();
refreshVoices();
populateDevices();
setInterval(refreshStatus, 10000);
