'use strict';

const el = (id) => document.getElementById(id);

const sbState = {
  senseBase: 'http://127.0.0.1:8790',
  stream: null,
  audioCtx: null,
  analyser: null,
  recorder: null,
  recChunks: [],
  audioQueue: [],
  playingAudio: false,
  currentAudioUrl: null,
  interactAbort: null,
  interacting: false,
  gestureEngine: null,
  // Wake word VAD
  wakeEnabled: false,
  wakeArmed: false,
  wakeArmedUntil: 0,
  wakeBusy: false,
  wakeRecorder: null,
  wakeChunks: [],
  wakeSpeechStart: 0,
  wakeLastVoiceAt: 0,
  wakeRaf: null,
  // Adaptive WAV 16 kHz capture
  micDeviceId: '',
  vadSensitivity: 'normal',
  manualCapture: null,
  wakeCapture: null,
};

let osdTimer = null;
function showOsd(msg) {
  const node = el('osd');
  node.textContent = msg;
  node.classList.remove('hidden');
  clearTimeout(osdTimer);
  osdTimer = setTimeout(() => node.classList.add('hidden'), 1800);
}

function setOrb(mode) {
  const orb = el('orb');
  orb.classList.remove('listening', 'speaking');
  if (mode === 'listening') orb.classList.add('listening');
  if (mode === 'speaking') orb.classList.add('speaking');
}

function updateClock() {
  const now = new Date();
  el('clock').textContent = now.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  el('date').textContent = now.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' });
}

async function refreshStatus() {
  try {
    const st = await window.iaLocale.getStatus(false);
    const sensePort = (st.config && st.config.ports && st.config.ports.orvionSense) || 8790;
    sbState.senseBase = `http://127.0.0.1:${sensePort}`;
    if (st.config && st.config.voice) {
      sbState.micDeviceId = st.config.voice.micDeviceId || '';
      sbState.vadSensitivity = st.config.voice.vadSensitivity || 'normal';
    }
    const llmUp = Boolean((st.strata && st.strata.up) || (st.ollama && st.ollama.up));
    const llmName = st.strata && st.strata.up ? 'Strata' : st.ollama && st.ollama.up ? 'Ollama' : 'Arrêté';
    el('pill-llm').textContent = `LLM : ${llmName}`;
    el('pill-llm').className = `pill ${llmUp ? 'ok' : ''}`;
    const senseUp = Boolean(st.orvionSense && st.orvionSense.up);
    el('pill-sense').textContent = `Sense : ${senseUp ? 'Actif' : 'Arrêté'}`;
    el('pill-sense').className = `pill ${senseUp ? 'ok' : ''}`;
  } catch {
    // non-fatal
  }
}

async function refreshWeather() {
  try {
    const w = await window.iaLocale.getStandbyWeather();
    if (w && w.ok) {
      el('weather').textContent = `${w.city} · ${w.tempC} °C`;
    } else {
      el('weather').textContent = '';
    }
  } catch {
    el('weather').textContent = '';
  }
}

function stopAudioQueue() {
  if (sbState.interactAbort) {
    sbState.interactAbort.abort();
    sbState.interactAbort = null;
  }
  sbState.audioQueue = [];
  sbState.playingAudio = false;
  const p = el('player');
  p.pause();
  p.removeAttribute('src');
  if (sbState.currentAudioUrl) {
    URL.revokeObjectURL(sbState.currentAudioUrl);
    sbState.currentAudioUrl = null;
  }
  el('btn-stop-audio').classList.add('hidden');
  setOrb('');
}

function playNextAudio() {
  if (sbState.playingAudio) return;
  const b64 = sbState.audioQueue.shift();
  if (!b64) {
    el('btn-stop-audio').classList.add('hidden');
    if (!sbState.interacting) setOrb('');
    return;
  }
  sbState.playingAudio = true;
  el('btn-stop-audio').classList.remove('hidden');
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }));
  sbState.currentAudioUrl = url;
  const p = el('player');
  p.src = url;
  setOrb('speaking');
  const done = () => {
    sbState.playingAudio = false;
    if (sbState.currentAudioUrl === url) {
      URL.revokeObjectURL(url);
      sbState.currentAudioUrl = null;
    }
    playNextAudio();
  };
  p.onended = done;
  p.onerror = done;
  p.play().catch(done);
}

function stopMedia() {
  stopWakeLoop();
  if (sbState.manualCapture) { sbState.manualCapture.stop(); sbState.manualCapture = null; }
  if (sbState.gestureEngine) sbState.gestureEngine.stop();
  if (sbState.audioCtx) { sbState.audioCtx.close().catch(() => {}); sbState.audioCtx = null; }
  if (sbState.stream) { sbState.stream.getTracks().forEach((t) => t.stop()); sbState.stream = null; }
  el('preview-cam').srcObject = null;
  el('preview-cam').classList.add('hidden');
  el('btn-cam').textContent = 'Activer cam / micro';
}

async function toggleMedia() {
  if (sbState.stream) {
    stopMedia();
    el('status-line').textContent = 'Caméra et micro coupés.';
    return;
  }
  let stream = null;
  const audioOpts = window.OrvionAudioCapture
    ? window.OrvionAudioCapture.getAudioConstraints(sbState.micDeviceId)
    : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: audioOpts });
  } catch {
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch {
      try {
        stream = window.OrvionAudioCapture
          ? await window.OrvionAudioCapture.openMicStream(sbState.micDeviceId)
          : await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
      } catch {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        } catch (err) {
          el('status-line').textContent = `Caméra/micro indisponibles : ${err.message}`;
          return;
        }
      }
    }
  }
  sbState.stream = stream;
  el('btn-cam').textContent = 'Couper cam / micro';
  if (stream.getVideoTracks().length) {
    const vid = el('preview-cam');
    vid.srcObject = stream;
    vid.classList.remove('hidden');
    if (sbState.gestureEngine) sbState.gestureEngine.start(vid);
  }
  if (stream.getAudioTracks().length) {
    sbState.audioCtx = new AudioContext();
    const src = sbState.audioCtx.createMediaStreamSource(stream);
    sbState.analyser = sbState.audioCtx.createAnalyser();
    sbState.analyser.fftSize = 512;
    src.connect(sbState.analyser);
    if (el('chk-wake').checked) startWakeLoop();
  }
  el('status-line').textContent = 'Écoute prête · Gestes et veille disponibles.';
}

async function sendSenseInteraction({ text = '', audioBlob = null, audioName = 'speech.wav', screenCapture = false }) {
  stopAudioQueue();
  const fd = new FormData();
  if (text) fd.append('text', text);
  if (audioBlob) fd.append('audio', audioBlob, audioName);
  if (screenCapture) fd.append('screen_capture', 'true');
  fd.append('speak', 'true');
  fd.append('allow_control', 'true');
  fd.append('web_search', 'auto');

  const ctrl = new AbortController();
  sbState.interactAbort = ctrl;
  sbState.interacting = true;
  setOrb('listening');
  el('status-line').textContent = 'Traitement local…';

  let fullReply = '';
  try {
    const resp = await fetch(`${sbState.senseBase}/api/interact/stream`, {
      method: 'POST',
      body: fd,
      signal: ctrl.signal,
    });
    if (!resp.ok || !resp.body) throw new Error(`Orvion Sense HTTP ${resp.status}`);
    const reader = resp.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buf = '';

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

      if (evName === 'control') {
        showOsd(payload.message || payload.action);
        if (payload.action === 'standby_off') {
          setTimeout(() => closeStandby(), 900);
        }
      } else if (evName === 'token') {
        fullReply += payload.delta || '';
        el('reply-box').textContent = fullReply;
      } else if (evName === 'audio') {
        sbState.audioQueue.push(payload.wav_b64);
        playNextAudio();
      } else if (evName === 'done') {
        if (payload.reply) el('reply-box').textContent = payload.reply;
        el('status-line').textContent = 'Mode veille actif · Prêt.';
      } else if (evName === 'error') {
        el('status-line').textContent = `Erreur : ${payload.detail || 'inconnue'}`;
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const blocks = buf.split(/\r?\n\r?\n/);
      buf = blocks.pop() || '';
      for (const blk of blocks) {
        if (blk.trim()) handleBlock(blk);
      }
    }
    if (buf.trim()) handleBlock(buf);
  } catch (err) {
    if (err.name !== 'AbortError') {
      el('status-line').textContent = `Sense indisponible : ${err.message}`;
    }
  } finally {
    sbState.interacting = false;
    sbState.interactAbort = null;
    if (!sbState.playingAudio) setOrb('');
  }
}

async function toggleTalk() {
  if (!sbState.stream || !sbState.stream.getAudioTracks().length) {
    await toggleMedia();
    if (!sbState.stream || !sbState.stream.getAudioTracks().length) return;
  }
  if (sbState.manualCapture && sbState.manualCapture.isManualRecording()) {
    const out = sbState.manualCapture.stopManual();
    sbState.manualCapture.stop();
    sbState.manualCapture = null;
    el('btn-talk').textContent = 'Parler';
    el('btn-talk').classList.remove('recording');
    if (out && out.blob && out.blob.size > 1000) {
      await sendSenseInteraction({ audioBlob: out.blob, audioName: 'speech.wav' });
    }
    return;
  }
  if (sbState.recorder && sbState.recorder.state === 'recording') {
    sbState.recorder.stop();
    return;
  }
  stopAudioQueue();
  if (window.OrvionAudioCapture) {
    const cap = window.OrvionAudioCapture.createAdaptiveRecorder({
      stream: sbState.stream,
      sensitivity: sbState.vadSensitivity || 'normal',
      preRollMs: 450,
      autoVad: false,
    });
    cap.startManual();
    sbState.manualCapture = cap;
  } else {
    sbState.recChunks = [];
    const rec = new MediaRecorder(new MediaStream(sbState.stream.getAudioTracks()));
    sbState.recorder = rec;
    rec.ondataavailable = (ev) => { if (ev.data.size > 0) sbState.recChunks.push(ev.data); };
    rec.onstop = async () => {
      el('btn-talk').textContent = 'Parler';
      el('btn-talk').classList.remove('recording');
      const blob = new Blob(sbState.recChunks, { type: rec.mimeType || 'audio/webm' });
      await sendSenseInteraction({ audioBlob: blob, audioName: 'speech.webm' });
    };
    rec.start();
  }
  el('btn-talk').textContent = 'Stop & envoyer';
  el('btn-talk').classList.add('recording');
  el('status-line').textContent = 'Je vous écoute (WAV 16 kHz)…';
  setOrb('listening');
}

function stopWakeLoop() {
  sbState.wakeEnabled = false;
  if (sbState.wakeCapture) { sbState.wakeCapture.stop(); sbState.wakeCapture = null; }
  if (sbState.wakeRaf) { cancelAnimationFrame(sbState.wakeRaf); sbState.wakeRaf = null; }
  if (sbState.wakeRecorder && sbState.wakeRecorder.state === 'recording') {
    try { sbState.wakeRecorder.stop(); } catch { /* ignore */ }
  }
  sbState.wakeRecorder = null;
}

function startWakeLoop() {
  if (!sbState.stream || !sbState.stream.getAudioTracks().length) return;
  stopWakeLoop();
  sbState.wakeEnabled = true;

  if (window.OrvionAudioCapture) {
    sbState.wakeCapture = window.OrvionAudioCapture.createAdaptiveRecorder({
      stream: sbState.stream,
      sensitivity: sbState.vadSensitivity || 'normal',
      preRollMs: 450,
      silenceMs: 780,
      minSpeechMs: 300,
      maxSpeechMs: 6500,
      autoVad: true,
      isPaused: () => Boolean(
        sbState.playingAudio ||
        sbState.interacting ||
        sbState.wakeBusy ||
        (sbState.manualCapture && sbState.manualCapture.isManualRecording()) ||
        (sbState.recorder && sbState.recorder.state === 'recording')
      ),
      onUtterance: async (wavBlob) => {
        if (!sbState.wakeEnabled) return;
        sbState.wakeBusy = true;
        try {
          if (sbState.wakeArmed && Date.now() < sbState.wakeArmedUntil) {
            sbState.wakeArmed = false;
            await sendSenseInteraction({ audioBlob: wavBlob, audioName: 'speech.wav' });
            return;
          }
          const fd = new FormData();
          fd.append('audio', wavBlob, 'wake.wav');
          const r = await fetch(`${sbState.senseBase}/api/wake/check`, { method: 'POST', body: fd });
          const data = await r.json();
          if (data.triggered) {
            document.body.classList.remove('dimmed');
            showOsd('Orvion activé');
            if (data.command && data.command.trim()) {
              await sendSenseInteraction({ text: data.command.trim() });
            } else {
              const greet = "Oui, je t'écoute !";
              sbState.wakeArmed = true;
              sbState.wakeArmedUntil = Date.now() + 15000;
              el('status-line').textContent = `${greet} Posez votre question.`;
              el('reply-box').textContent = greet;
              try {
                const tr = await fetch(`${sbState.senseBase}/api/tts`, {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json' },
                  body: JSON.stringify({ text: greet }),
                });
                if (tr.ok) {
                  const arr = new Uint8Array(await tr.arrayBuffer());
                  let bin = '';
                  for (let i = 0; i < arr.length; i += 1) bin += String.fromCharCode(arr[i]);
                  sbState.audioQueue.push(btoa(bin));
                  playNextAudio();
                }
              } catch { /* non-blocking */ }
            }
          }
        } catch { /* ignore */ } finally {
          sbState.wakeBusy = false;
        }
      },
    });
    return;
  }

  if (!sbState.analyser) return;
  const buf = new Float32Array(sbState.analyser.fftSize);
  const tick = () => {
    if (!sbState.wakeEnabled) return;
    sbState.analyser.getFloatTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i += 1) sum += buf[i] * buf[i];
    const rms = Math.sqrt(sum / buf.length);
    const now = Date.now();
    const pause = sbState.playingAudio || sbState.interacting || (sbState.recorder && sbState.recorder.state === 'recording');

    if (!pause && !sbState.wakeBusy) {
      if (rms > 0.025) {
        sbState.wakeLastVoiceAt = now;
        if (!sbState.wakeRecorder) {
          sbState.wakeChunks = [];
          sbState.wakeSpeechStart = now;
          const rec = new MediaRecorder(new MediaStream(sbState.stream.getAudioTracks()));
          sbState.wakeRecorder = rec;
          rec.ondataavailable = (ev) => { if (ev.data.size > 0) sbState.wakeChunks.push(ev.data); };
          rec.onstop = async () => {
            const chunks = sbState.wakeChunks;
            sbState.wakeRecorder = null;
            if (!chunks.length || !sbState.wakeEnabled) return;
            const blob = new Blob(chunks, { type: rec.mimeType || 'audio/webm' });
            sbState.wakeBusy = true;
            try {
              if (sbState.wakeArmed && Date.now() < sbState.wakeArmedUntil) {
                sbState.wakeArmed = false;
                await sendSenseInteraction({ audioBlob: blob });
                return;
              }
              const fd = new FormData();
              fd.append('audio', blob, 'wake.webm');
              const r = await fetch(`${sbState.senseBase}/api/wake/check`, { method: 'POST', body: fd });
              const data = await r.json();
              if (data.triggered) {
                document.body.classList.remove('dimmed');
                showOsd('Orvion activé');
                if (data.command && data.command.trim()) {
                  await sendSenseInteraction({ text: data.command.trim() });
                } else {
                  const greet = "Oui, je t'écoute !";
                  sbState.wakeArmed = true;
                  sbState.wakeArmedUntil = Date.now() + 15000;
                  el('status-line').textContent = `${greet} Posez votre question.`;
                  el('reply-box').textContent = greet;
                  try {
                    const tr = await fetch(`${sbState.senseBase}/api/tts`, {
                      method: 'POST',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ text: greet }),
                    });
                    if (tr.ok) {
                      const arr = new Uint8Array(await tr.arrayBuffer());
                      let bin = '';
                      for (let i = 0; i < arr.length; i += 1) bin += String.fromCharCode(arr[i]);
                      sbState.audioQueue.push(btoa(bin));
                      playNextAudio();
                    }
                  } catch { /* non-blocking */ }
                }
              }
            } catch { /* ignore */ } finally {
              sbState.wakeBusy = false;
            }
          };
          rec.start();
        }
      } else if (sbState.wakeRecorder && (now - sbState.wakeLastVoiceAt > 950 || now - sbState.wakeSpeechStart > 6000)) {
        try { sbState.wakeRecorder.stop(); } catch { sbState.wakeRecorder = null; }
      }
    }
    sbState.wakeRaf = requestAnimationFrame(tick);
  };
  sbState.wakeRaf = requestAnimationFrame(tick);
}

function closeStandby() {
  stopAudioQueue();
  stopMedia();
  window.iaLocale.closeStandby();
}

sbState.gestureEngine = window.OrvionGestureEngine
  ? new window.OrvionGestureEngine({
      gesturesEnabled: false,
      onGesture: async (g) => {
        document.body.classList.remove('dimmed');
        showOsd(g.label);
        if (g.action === 'media_play_pause' && sbState.playingAudio) {
          stopAudioQueue();
          return;
        }
        const res = await window.iaLocale.windowsControlAction(g.action);
        if (!res.ok) showOsd(res.error || 'Action refusée');
      },
      onPresence: (present) => {
        el('pill-presence').textContent = present ? 'Présence : détectée' : 'Présence : veille';
        el('pill-presence').className = `pill ${present ? 'warn' : ''}`;
        document.body.classList.toggle('dimmed', !present);
      },
    })
  : null;

el('btn-talk').onclick = toggleTalk;
el('btn-screen').onclick = () => sendSenseInteraction({
  text: 'Regarde mon écran et explique ou résume ce qui est affiché.',
  screenCapture: true,
});
el('btn-cam').onclick = toggleMedia;
el('btn-stop-audio').onclick = stopAudioQueue;
el('btn-exit').onclick = closeStandby;
el('chk-wake').onchange = async (e) => {
  if (e.target.checked) {
    if (!sbState.stream) await toggleMedia();
    startWakeLoop();
  } else {
    stopWakeLoop();
  }
};
el('chk-gestures').onchange = async (e) => {
  if (e.target.checked && !sbState.stream) await toggleMedia();
  if (sbState.gestureEngine) sbState.gestureEngine.setGesturesEnabled(e.target.checked);
  showOsd(e.target.checked ? 'Gestes Windows activés' : 'Gestes Windows coupés');
};
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeStandby();
});

updateClock();
setInterval(updateClock, 1000);
refreshStatus();
setInterval(refreshStatus, 8000);
refreshWeather();
setInterval(refreshWeather, 600000);
