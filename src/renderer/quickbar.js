'use strict';

(() => {
  const api = window.iaLocale;
  const promptEl = document.getElementById('qb-prompt');
  const outEl = document.getElementById('qb-output');
  const clipEl = document.getElementById('qb-clip-preview');
  const statusEl = document.getElementById('qb-status');
  const micBtn = document.getElementById('qb-mic');

  let clipboardCache = '';
  let lastReply = '';
  let recorder = null;
  let recChunks = [];
  let manualCapture = null;
  let activeMicStream = null;
  let busy = false;

  async function refreshClipboard() {
    clipboardCache = await api.quickBarReadClipboard();
    if (clipboardCache.trim()) {
      const compact = clipboardCache.replace(/\s+/g, ' ').trim().slice(0, 120);
      clipEl.textContent = `Presse-papiers (${clipboardCache.length} car.) : ${compact}`;
    } else {
      clipEl.textContent = 'Presse-papiers vide.';
    }
  }

  async function runPrompt(text) {
    const clean = String(text || '').trim();
    if (!clean || busy) return;
    busy = true;
    lastReply = '';
    outEl.textContent = '…';
    statusEl.textContent = 'Génération locale…';
    const res = await api.quickBarAsk(clean);
    busy = false;
    if (res && res.ok) {
      lastReply = res.reply || lastReply;
      outEl.textContent = lastReply || '(Réponse vide)';
      statusEl.textContent = `Terminé (${res.model || 'LLM local'})`;
    } else {
      outEl.textContent = `Erreur : ${(res && res.error) || 'LLM local inaccessible'}`;
      statusEl.textContent = 'Erreur';
    }
  }

  api.onQuickBarChunk((data) => {
    if (!data || !data.delta) return;
    if (outEl.textContent === '…') outEl.textContent = '';
    lastReply += data.delta;
    outEl.textContent = lastReply;
    outEl.scrollTop = outEl.scrollHeight;
  });

  api.onQuickBarOpened((data) => {
    if (data && data.theme) {
      document.documentElement.setAttribute('data-theme', data.theme === 'light' ? 'light' : 'dark');
    }
    refreshClipboard();
    promptEl.focus();
    promptEl.select();
  });

  document.getElementById('qb-send').onclick = () => runPrompt(promptEl.value);
  promptEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runPrompt(promptEl.value);
  });
  document.getElementById('qb-close').onclick = () => api.closeQuickBar();
  document.getElementById('qb-copy').onclick = async () => {
    if (!lastReply) return;
    await api.quickBarWriteClipboard(lastReply);
    statusEl.textContent = 'Réponse copiée dans le presse-papiers !';
  };

  document.querySelectorAll('[data-clip-act]').forEach((btn) => {
    btn.onclick = async () => {
      await refreshClipboard();
      if (!clipboardCache.trim()) {
        outEl.textContent = 'Votre presse-papiers est vide. Copiez d’abord du texte.';
        return;
      }
      const act = btn.dataset.clipAct;
      const prompts = {
        summarize: `Résume ce texte de manière claire et concise en français :\n\n${clipboardCache}`,
        translate: `Si ce texte est en anglais traduis-le en français ; sinon traduis-le en anglais :\n\n${clipboardCache}`,
        fix: `Corrige l’orthographe, la grammaire et le style de ce texte sans changer le sens :\n\n${clipboardCache}`,
        explain: `Explique simplement ce texte étape par étape en français :\n\n${clipboardCache}`,
      };
      await runPrompt(prompts[act] || clipboardCache);
    };
  });

  async function sendAudioForDictation(blob, filename) {
    statusEl.textContent = 'Transcription locale (Whisper)…';
    try {
      const cfg = await api.getConfig();
      const port = (cfg && cfg.ports && cfg.ports.orvionSense) || 8790;
      const fd = new FormData();
      fd.append('file', blob, filename);
      const resp = await fetch(`http://127.0.0.1:${port}/api/asr`, { method: 'POST', body: fd });
      if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
      const data = await resp.json();
      if (data.text) {
        promptEl.value = data.text;
        await runPrompt(data.text);
      } else {
        statusEl.textContent = 'Aucun texte détecté.';
      }
    } catch (err) {
      statusEl.textContent = `Dictée indisponible (démarrez Orvion Sense) : ${err.message}`;
    }
  }

  micBtn.onclick = async () => {
    if (manualCapture && manualCapture.isManualRecording()) {
      const out = manualCapture.stopManual();
      manualCapture.stop();
      manualCapture = null;
      micBtn.textContent = '🎙 Dictée';
      micBtn.classList.remove('recording');
      if (activeMicStream) {
        activeMicStream.getTracks().forEach((t) => t.stop());
        activeMicStream = null;
      }
      if (out && out.blob && out.blob.size > 1000) {
        await sendAudioForDictation(out.blob, 'dictation.wav');
      } else {
        statusEl.textContent = 'Audio trop court.';
      }
      return;
    }
    if (recorder && recorder.state === 'recording') {
      recorder.stop();
      return;
    }
    try {
      const cfg = await api.getConfig();
      const micId = (cfg && cfg.voice && cfg.voice.micDeviceId) || '';
      const vadSens = (cfg && cfg.voice && cfg.voice.vadSensitivity) || 'normal';
      const stream = window.OrvionAudioCapture
        ? await window.OrvionAudioCapture.openMicStream(micId)
        : await navigator.mediaDevices.getUserMedia({ audio: true });
      activeMicStream = stream;
      if (window.OrvionAudioCapture) {
        const cap = window.OrvionAudioCapture.createAdaptiveRecorder({
          stream,
          sensitivity: vadSens,
          preRollMs: 450,
          autoVad: false,
        });
        cap.startManual();
        manualCapture = cap;
      } else {
        recChunks = [];
        recorder = new MediaRecorder(stream);
        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) recChunks.push(ev.data);
        };
        recorder.onstop = async () => {
          micBtn.textContent = '🎙 Dictée';
          micBtn.classList.remove('recording');
          stream.getTracks().forEach((t) => t.stop());
          activeMicStream = null;
          const blob = new Blob(recChunks, { type: recorder.mimeType || 'audio/webm' });
          await sendAudioForDictation(blob, 'dictation.webm');
        };
        recorder.start();
      }
      micBtn.textContent = '⏹ Stop';
      micBtn.classList.add('recording');
      statusEl.textContent = 'Écoute WAV 16 kHz…';
    } catch (err) {
      statusEl.textContent = `Micro indisponible : ${err.message}`;
    }
  };

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      api.quickBarAbort();
      api.closeQuickBar();
    }
  });

  refreshClipboard();
})();
