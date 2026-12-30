'use strict';

/**
 * Capture audio 16 kHz mono WAV haute précision (100 % CSP-safe, zéro Blob worker) :
 * - Traitement navigateur : echoCancellation, noiseSuppression, autoGainControl
 * - Tampon circulaire pre-roll (450 ms par défaut) pour ne jamais couper la 1re syllabe
 * - Plancher de bruit adaptatif (EMA) + hystérésis attaque/maintien
 * - Mode manuel push-to-talk (startManual / stopManual) + détection barge-in
 */
(function initOrvionAudioCapture() {
  const TARGET_RATE = 16000;
  const SENSITIVITY_BASE_MIN = {
    high: 0.013,
    normal: 0.022,
    low: 0.038,
  };

  function downsampleTo16k(inputFloat32, inputSampleRate) {
    if (!inputFloat32 || !inputFloat32.length) return new Float32Array(0);
    const srcRate = Number(inputSampleRate) || TARGET_RATE;
    if (srcRate === TARGET_RATE) {
      return new Float32Array(inputFloat32);
    }
    const ratio = srcRate / TARGET_RATE;
    const outLen = Math.max(1, Math.floor(inputFloat32.length / ratio));
    const out = new Float32Array(outLen);
    let offsetResult = 0;
    let offsetBuffer = 0;
    while (offsetResult < outLen) {
      const nextOffsetBuffer = Math.min(inputFloat32.length, Math.round((offsetResult + 1) * ratio));
      let accum = 0;
      let count = 0;
      for (let i = offsetBuffer; i < nextOffsetBuffer; i += 1) {
        accum += inputFloat32[i];
        count += 1;
      }
      out[offsetResult] = count > 0 ? accum / count : 0;
      offsetResult += 1;
      offsetBuffer = nextOffsetBuffer;
    }
    return out;
  }

  function encodeWav16k(float32Samples) {
    const samples = float32Samples || new Float32Array(0);
    const numSamples = samples.length;
    const dataBytes = numSamples * 2;
    const buffer = new ArrayBuffer(44 + dataBytes);
    const view = new DataView(buffer);

    const writeAscii = (offset, str) => {
      for (let i = 0; i < str.length; i += 1) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeAscii(0, 'RIFF');
    view.setUint32(4, 36 + dataBytes, true);
    writeAscii(8, 'WAVE');
    writeAscii(12, 'fmt ');
    view.setUint32(16, 16, true); // PCM chunk size
    view.setUint16(20, 1, true); // PCM format
    view.setUint16(22, 1, true); // mono
    view.setUint32(24, TARGET_RATE, true);
    view.setUint32(28, TARGET_RATE * 2, true); // byte rate
    view.setUint16(32, 2, true); // block align
    view.setUint16(34, 16, true); // bits per sample
    writeAscii(36, 'data');
    view.setUint32(40, dataBytes, true);

    let offset = 44;
    for (let i = 0; i < numSamples; i += 1) {
      const s = Math.max(-1, Math.min(1, samples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
    return new Blob([buffer], { type: 'audio/wav' });
  }

  function getAudioConstraints(deviceId = '') {
    const base = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      channelCount: 1,
    };
    const id = String(deviceId || '').trim();
    if (id) {
      base.deviceId = { exact: id };
    }
    return base;
  }

  async function openMicStream(deviceId = '') {
    const id = String(deviceId || '').trim();
    if (id) {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: getAudioConstraints(id) });
      } catch {
        // Fallback automatique si le microphone mémorisé a été débranché
      }
    }
    return navigator.mediaDevices.getUserMedia({ audio: getAudioConstraints('') });
  }

  function concatFloat32(chunks) {
    let total = 0;
    for (const c of chunks) total += c.length;
    const out = new Float32Array(total);
    let pos = 0;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    return out;
  }

  function createAdaptiveRecorder({
    stream,
    sensitivity = 'normal',
    preRollMs = 450,
    silenceMs = 850,
    minSpeechMs = 350,
    maxSpeechMs = 18000,
    autoVad = true,
    onLevel = null,
    onSpeechStart = null,
    onUtterance = null,
    isPaused = null,
    onBargeIn = null,
    bargeInMs = 220,
    bargeInFactor = 2.1,
  } = {}) {
    if (!stream || !stream.getAudioTracks || !stream.getAudioTracks().length) {
      throw new Error('Flux audio absent.');
    }

    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
    const source = audioCtx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
    const processor = audioCtx.createScriptProcessor(4096, 1, 1);
    const muteGain = audioCtx.createGain();
    muteGain.gain.value = 0;

    const preRollCap = Math.max(1600, Math.round((TARGET_RATE * Math.max(0, Number(preRollMs) || 450)) / 1000));
    const preRollRing = new Float32Array(preRollCap);
    let preRollWrite = 0;
    let preRollFilled = 0;

    let currentSens = SENSITIVITY_BASE_MIN[sensitivity] ? sensitivity : 'normal';
    let noiseFloor = 0.009;
    let speaking = false;
    let manualActive = false;
    let speechChunks = [];
    let speechStartAt = 0;
    let lastVoiceAt = 0;
    let bargeInSince = 0;
    let stopped = false;

    const pushPreRoll = (samples) => {
      if (!samples.length || preRollCap <= 0) return;
      if (samples.length >= preRollCap) {
        preRollRing.set(samples.subarray(samples.length - preRollCap), 0);
        preRollWrite = 0;
        preRollFilled = preRollCap;
        return;
      }
      const firstPart = Math.min(samples.length, preRollCap - preRollWrite);
      preRollRing.set(samples.subarray(0, firstPart), preRollWrite);
      if (firstPart < samples.length) {
        preRollRing.set(samples.subarray(firstPart), 0);
      }
      preRollWrite = (preRollWrite + samples.length) % preRollCap;
      preRollFilled = Math.min(preRollCap, preRollFilled + samples.length);
    };

    const readPreRoll = () => {
      const out = new Float32Array(preRollFilled);
      if (preRollFilled === 0) return out;
      if (preRollFilled < preRollCap) {
        out.set(preRollRing.subarray(0, preRollFilled), 0);
      } else {
        const tail = preRollCap - preRollWrite;
        out.set(preRollRing.subarray(preRollWrite), 0);
        out.set(preRollRing.subarray(0, preRollWrite), tail);
      }
      return out;
    };

    const flushUtterance = (isManual = false) => {
      const chunks = speechChunks;
      const startTs = speechStartAt;
      speechChunks = [];
      speaking = false;
      manualActive = false;
      if (!chunks.length) return null;
      const merged = concatFloat32(chunks);
      const durationMs = Math.round((merged.length / TARGET_RATE) * 1000);
      const blob = encodeWav16k(merged);
      if (isManual) return { blob, mimeType: 'audio/wav', durationMs };
      if (durationMs >= minSpeechMs && typeof onUtterance === 'function') {
        try {
          onUtterance(blob, 'audio/wav', durationMs || Math.max(0, Date.now() - startTs));
        } catch { /* non-fatal */ }
      }
      return { blob, mimeType: 'audio/wav', durationMs };
    };

    processor.onaudioprocess = (ev) => {
      if (stopped) return;
      const input = ev.inputBuffer.getChannelData(0);
      const pcm16 = downsampleTo16k(input, audioCtx.sampleRate);
      if (!pcm16.length) return;

      let sum = 0;
      for (let i = 0; i < pcm16.length; i += 1) {
        sum += pcm16[i] * pcm16[i];
      }
      const rms = Math.sqrt(sum / pcm16.length);

      const baseMin = SENSITIVITY_BASE_MIN[currentSens] || SENSITIVITY_BASE_MIN.normal;
      const onset = Math.max(baseMin, noiseFloor * 2.6);
      const sustain = onset * 0.62;

      if (typeof onLevel === 'function') {
        try { onLevel(rms, onset, speaking || manualActive); } catch { /* ignore */ }
      }

      const now = Date.now();
      const paused = typeof isPaused === 'function' ? Boolean(isPaused()) : false;

      if (manualActive) {
        speechChunks.push(pcm16);
        return;
      }

      if (paused) {
        pushPreRoll(pcm16);
        if (typeof onBargeIn === 'function' && !speaking) {
          const bargeThreshold = Math.max(0.068, onset * bargeInFactor);
          if (rms >= bargeThreshold) {
            if (!bargeInSince) bargeInSince = now;
            else if (now - bargeInSince >= bargeInMs) {
              bargeInSince = 0;
              try { onBargeIn(); } catch { /* ignore */ }
            }
          } else {
            bargeInSince = 0;
          }
        }
        return;
      }
      bargeInSince = 0;

      if (!autoVad) {
        pushPreRoll(pcm16);
        if (rms < onset) {
          noiseFloor = Math.max(0.004, Math.min(0.055, noiseFloor * 0.96 + rms * 0.04));
        }
        return;
      }

      if (!speaking) {
        if (rms >= onset) {
          speaking = true;
          speechStartAt = now;
          lastVoiceAt = now;
          const pre = readPreRoll();
          speechChunks = pre.length ? [pre, pcm16] : [pcm16];
          if (typeof onSpeechStart === 'function') {
            try { onSpeechStart(rms, onset); } catch { /* ignore */ }
          }
        } else {
          // Mise à jour douce du plancher de bruit ambiant
          noiseFloor = Math.max(0.004, Math.min(0.055, noiseFloor * 0.96 + rms * 0.04));
          pushPreRoll(pcm16);
        }
      } else {
        speechChunks.push(pcm16);
        if (rms >= sustain) {
          lastVoiceAt = now;
        }
        if (now - lastVoiceAt >= silenceMs || now - speechStartAt >= maxSpeechMs) {
          flushUtterance(false);
        }
      }
    };

    source.connect(processor);
    processor.connect(muteGain);
    muteGain.connect(audioCtx.destination);

    return {
      setSensitivity(nextSens) {
        if (SENSITIVITY_BASE_MIN[nextSens]) currentSens = nextSens;
      },
      startManual() {
        if (stopped) return;
        const pre = readPreRoll();
        speechChunks = pre.length ? [pre] : [];
        speechStartAt = Date.now();
        lastVoiceAt = speechStartAt;
        speaking = false;
        manualActive = true;
      },
      stopManual() {
        if (stopped || !manualActive) return null;
        return flushUtterance(true);
      },
      isManualRecording() {
        return manualActive;
      },
      isSpeaking() {
        return speaking || manualActive;
      },
      getNoiseFloor() {
        return noiseFloor;
      },
      stop() {
        if (stopped) return;
        stopped = true;
        speechChunks = [];
        speaking = false;
        manualActive = false;
        try { processor.disconnect(); } catch { /* ignore */ }
        try { source.disconnect(); } catch { /* ignore */ }
        try { muteGain.disconnect(); } catch { /* ignore */ }
        audioCtx.close().catch(() => {});
      },
    };
  }

  window.OrvionAudioCapture = {
    TARGET_RATE,
    downsampleTo16k,
    encodeWav16k,
    getAudioConstraints,
    openMicStream,
    createAdaptiveRecorder,
  };
})();
