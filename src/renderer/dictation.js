'use strict';

(() => {
  const api = window.iaLocale;
  const dotEl = document.getElementById('dict-dot');
  const statusEl = document.getElementById('dict-status');
  const levelEl = document.getElementById('dict-level');

  let state = 'idle'; // 'idle' | 'recording' | 'busy'
  let activeStream = null;
  let recorder = null;
  let hideTimer = null;
  let autoStopTimer = null;

  function clearTimers() {
    if (hideTimer) { clearTimeout(hideTimer); hideTimer = null; }
    if (autoStopTimer) { clearTimeout(autoStopTimer); autoStopTimer = null; }
  }

  function setUi(mode, text) {
    dotEl.className = `dot ${mode === 'recording' ? 'rec' : mode === 'busy' ? 'work' : mode === 'ok' ? 'ok' : ''}`;
    statusEl.textContent = text;
    if (mode !== 'recording') levelEl.style.width = '0%';
  }

  function scheduleHide(delayMs = 1500) {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = setTimeout(() => {
      state = 'idle';
      api.dictationHide();
    }, delayMs);
  }

  function releaseAudio() {
    if (autoStopTimer) { clearTimeout(autoStopTimer); autoStopTimer = null; }
    if (recorder) {
      try { recorder.stop(); } catch { /* ignore */ }
      recorder = null;
    }
    if (activeStream) {
      try { activeStream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      activeStream = null;
    }
  }

  function blobToBase64(blob) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const res = String(reader.result || '');
        const idx = res.indexOf(',');
        resolve(idx >= 0 ? res.slice(idx + 1) : '');
      };
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
  }

  async function finalizeBlob(blob) {
    if (state === 'busy') return;
    state = 'busy';
    releaseAudio();
    if (!blob || blob.size < 1600) {
      setUi('idle', 'Aucune voix captée.');
      scheduleHide(1100);
      return;
    }
    setUi('busy', 'Transcription Whisper CPU…');
    try {
      const b64 = await blobToBase64(blob);
      const tr = await api.senseTranscribeAudio(b64, 'audio/wav');
      if (!tr || !tr.ok) {
        setUi('idle', (tr && tr.error) || 'Orvion Sense arrêté.');
        scheduleHide(2200);
        return;
      }
      const text = String(tr.text || '').trim();
      if (!text) {
        setUi('idle', 'Aucun texte détecté.');
        scheduleHide(1200);
        return;
      }
      setUi('busy', `Insertion : « ${text.slice(0, 34)}${text.length > 34 ? '…' : ''} »`);
      const inj = await api.dictationInjectText(`${text} `);
      if (inj && inj.ok) {
        setUi('ok',inj.copied?'✓ Copié : collez dans votre application.':`✓ Dicté : ${text.slice(0, 42)}${text.length > 42 ? '…' : ''}`);
      } else {
        setUi('ok', (inj && inj.error) || 'Copié dans le presse-papiers.');
      }
      scheduleHide(1500);
    } catch (err) {
      setUi('idle', `Erreur : ${err.message}`);
      scheduleHide(2200);
    }
  }

  async function startDictation(opts = {}) {
    clearTimers();
    if (opts.theme) {
      document.documentElement.setAttribute('data-theme', opts.theme === 'light' ? 'light' : 'dark');
    }
    if (!window.OrvionAudioVad) {
      setUi('idle', 'Module audio indisponible.');
      scheduleHide(1800);
      return;
    }
    try {
      state = 'recording';
      setUi('recording', 'À l’écoute… (parlez puis Ctrl+Alt+D)');
      activeStream = await window.OrvionAudioVad.openMicStream(opts.micDeviceId || '');
      recorder = window.OrvionAudioVad.createAdaptiveRecorder({
        stream: activeStream,
        sensitivity: opts.vadSensitivity || 'normal',
        preRollMs: 450,
        silenceMs: 2000,
        minSpeechMs: 350,
        maxSpeechMs: 30000,
        autoVad: true,
        onLevel: (rms) => {
          const pct = Math.min(100, Math.round(rms * 420));
          levelEl.style.width = `${pct}%`;
        },
        onUtterance: (blob) => {
          if (state === 'recording') finalizeBlob(blob);
        },
      });
      autoStopTimer = setTimeout(() => {
        if (state === 'recording' && recorder) {
          const out = recorder.stopManual ? recorder.stopManual() : null;
          finalizeBlob(out && out.blob ? out.blob : null);
        }
      }, 30000);
    } catch (err) {
      releaseAudio();
      state = 'idle';
      setUi('idle', `Micro inaccessible : ${err.message}`);
      scheduleHide(2200);
    }
  }

  api.onDictationToggle((opts) => {
    if (state === 'recording') {
      const out = recorder && recorder.stopManual ? recorder.stopManual() : null;
      finalizeBlob(out && out.blob ? out.blob : null);
    } else if (state === 'idle') {
      startDictation(opts || {});
    }
  });
})();
