/* SPDX-License-Identifier: GPL-3.0-only */
'use strict';

(() => {
  const api = window.iaLocale;
  const el = (id) => document.getElementById(id);

  let senseBase = 'http://127.0.0.1:8790';
  let stream = null;
  let running = false;
  let inFlight = false;
  let connections = [
    [0, 1], [1, 2], [2, 3], [3, 4],
    [0, 5], [5, 6], [6, 7], [7, 8],
    [5, 9], [9, 10], [10, 11], [11, 12],
    [9, 13], [13, 14], [14, 15], [15, 16],
    [13, 17], [17, 18], [18, 19], [19, 20],
    [0, 17],
  ];
  let osdTimer = null;
  let frameCounter = 0;
  let lastFpsAt = Date.now();
  let loopTimer = null;

  function showOsd(text) {
    if (!text) return;
    const node = el('mr-osd');
    node.textContent = text;
    node.classList.remove('hidden');
    clearTimeout(osdTimer);
    osdTimer = setTimeout(() => node.classList.add('hidden'), 1400);
  }

  async function initConfig() {
    try {
      const cfg = await api.getConfig();
      const port = (cfg && cfg.ports && cfg.ports.orvionSense) || 8790;
      senseBase = `http://127.0.0.1:${port}`;
    } catch { /* default 8790 */ }
    await checkGestureStatus();
  }

  async function checkGestureStatus() {
    try {
      const r = await fetch(`${senseBase}/api/gestures/status`);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const st = await r.json();
      if (Array.isArray(st.connections) && st.connections.length) connections = st.connections;
      if (st.ready) {
        el('btn-mr-install').classList.add('hidden');
        el('mr-status').textContent = 'MediaPipe 21 points prêt (CPU, 0 Mo VRAM, 2 mains).';
        return true;
      }
      el('btn-mr-install').classList.remove('hidden');
      const miss = [];
      if (!st.mediapipe_installed) miss.push('paquet mediapipe');
      if (!st.model_installed) miss.push('modèle hand_landmarker.task (~7,5 Mo)');
      el('mr-status').textContent = `Manquant : ${miss.join(' + ')}. Cliquez sur « Installer MediaPipe ».`;
      return false;
    } catch {
      el('mr-status').textContent = 'Orvion Sense arrêté : démarrez-le depuis le Tableau de bord.';
      return false;
    }
  }

  async function releaseAllSafe() {
    try {
      await fetch(`${senseBase}/api/gestures/release`, { method: 'POST' });
    } catch { /* ignore */ }
  }

  function clearOverlay() {
    const ov = el('mr-overlay');
    const ctx = ov.getContext('2d');
    ctx.clearRect(0, 0, ov.width, ov.height);
  }

  function drawHands(hands) {
    const ov = el('mr-overlay');
    const vid = el('mr-video');
    const w = ov.clientWidth || 480;
    const h = ov.clientHeight || 270;
    if (ov.width !== w || ov.height !== h) {
      ov.width = w;
      ov.height = h;
    }
    const ctx = ov.getContext('2d');
    ctx.clearRect(0, 0, w, h);

    // Cadre ergonomique discret
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.22)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(w * 0.14, h * 0.14, w * 0.72, h * 0.68);
    ctx.setLineDash([]);

    if (!vid || !Array.isArray(hands) || !hands.length) return;

    for (const hand of hands) {
      const lm = hand.landmarks || [];
      if (lm.length < 21) continue;

      // Os holographiques cyan néon
      ctx.strokeStyle = hand.pose === 'pinch' ? '#f472b6' : '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.shadowColor = hand.pose === 'pinch' ? '#ec4899' : '#0ea5e9';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      for (const [a, b] of connections) {
        if (!lm[a] || !lm[b]) continue;
        ctx.moveTo(lm[a].x * w, lm[a].y * h);
        ctx.lineTo(lm[b].x * w, lm[b].y * h);
      }
      ctx.stroke();

      // 21 articulations
      for (let i = 0; i < lm.length; i += 1) {
        const pt = lm[i];
        const isTip = [4, 8, 12, 16, 20].includes(i);
        ctx.beginPath();
        ctx.fillStyle = isTip ? '#e0f2fe' : '#38bdf8';
        ctx.arc(pt.x * w, pt.y * h, isTip ? 4.2 : 2.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // Halo d'énergie sur pincement pouce + index
      if (hand.pose === 'pinch' && lm[4] && lm[8]) {
        const mx = ((lm[4].x + lm[8].x) / 2) * w;
        const my = ((lm[4].y + lm[8].y) / 2) * h;
        ctx.beginPath();
        ctx.strokeStyle = '#f472b6';
        ctx.lineWidth = 2;
        ctx.arc(mx, my, 14, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.shadowBlur = 0;
    }
  }

  async function processFrame() {
    if (!running || inFlight || !stream) return;
    const vid = el('mr-video');
    if (vid.readyState < 2 || !vid.videoWidth) return;

    const cap = el('mr-capture');
    cap.width = 384;
    cap.height = 216;
    const cctx = cap.getContext('2d');
    cctx.drawImage(vid, 0, 0, cap.width, cap.height);

    inFlight = true;
    try {
      const blob = await new Promise((resolve) => cap.toBlob(resolve, 'image/jpeg', 0.62));
      if (!blob || !running) return;
      const fd = new FormData();
      fd.append('image', blob, 'frame.jpg');
      fd.append('mode', el('sel-mr-mode').value);
      fd.append('execute', 'true');
      const r = await fetch(`${senseBase}/api/gestures/frame`, { method: 'POST', body: fd });
      if (r.status === 409) {
        const err = await r.json().catch(() => ({}));
        stopTracking();
        el('mr-status').textContent = err.detail || 'MediaPipe ou modèle manquant.';
        el('btn-mr-install').classList.remove('hidden');
        return;
      }
      if (!r.ok) return;
      const data = await r.json();
      drawHands(data.hands || []);

      if (data.hands && data.hands.length) {
        const labels = data.hands.map((h) => `${h.handedness || 'Main'}: ${h.pose}`).join(' | ');
        el('mr-pose').textContent = `${labels}${data.dragging ? ' · DRAG' : ''}`;
      } else {
        el('mr-pose').textContent = 'Aucune main détectée';
      }
      if (data.hud_label) showOsd(data.hud_label);
      if (Array.isArray(data.actions) && data.actions[0] && data.actions[0].label) {
        showOsd(data.actions[0].label);
      }

      frameCounter += 1;
      const now = Date.now();
      if (now - lastFpsAt >= 1000) {
        el('mr-fps').textContent = `${Math.round((frameCounter * 1000) / (now - lastFpsAt))} FPS`;
        frameCounter = 0;
        lastFpsAt = now;
      }
    } catch {
      // ignorer les trames isolées en cas de surcharge CPU
    } finally {
      inFlight = false;
    }
  }

  function stopTracking() {
    running = false;
    if (loopTimer) { clearInterval(loopTimer); loopTimer = null; }
    releaseAllSafe();
    clearOverlay();
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      stream = null;
    }
    el('mr-video').srcObject = null;
    el('btn-mr-toggle').textContent = 'Activer suivi';
    el('btn-mr-toggle').classList.remove('btn-danger');
    el('btn-mr-toggle').classList.add('btn-primary');
    el('mr-pose').textContent = 'En pause';
    el('mr-fps').textContent = '0 FPS';
  }

  async function startTracking() {
    const ready = await checkGestureStatus();
    if (!ready) return;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 } });
      el('mr-video').srcObject = stream;
      await el('mr-video').play().catch(() => {});
      running = true;
      frameCounter = 0;
      lastFpsAt = Date.now();
      el('btn-mr-toggle').textContent = 'Mettre en pause';
      el('btn-mr-toggle').classList.remove('btn-primary');
      el('btn-mr-toggle').classList.add('btn-danger');
      el('mr-status').textContent = 'Suivi 21 points actif · Échap = arrêt immédiat.';
      loopTimer = setInterval(processFrame, 52);
    } catch (err) {
      el('mr-status').textContent = `Caméra inaccessible : ${err.message}`;
    }
  }

  el('btn-mr-toggle').onclick = () => {
    if (running) stopTracking();
    else startTracking();
  };
  el('btn-mr-panic').onclick = () => {
    stopTracking();
    showOsd('Arrêt urgence — clics relâchés');
  };
  el('btn-mr-close').onclick = () => {
    stopTracking();
    api.closeMinority();
  };
  el('btn-mr-install').onclick = async () => {
    const btn = el('btn-mr-install');
    btn.disabled = true;
    btn.textContent = 'Installation…';
    el('mr-status').textContent = 'Installation MediaPipe + modèle hand_landmarker.task…';
    const r = await api.setupMediaPipeGestures();
    btn.disabled = false;
    btn.textContent = 'Installer MediaPipe';
    if (r && r.ok) {
      showOsd('MediaPipe prêt !');
      await checkGestureStatus();
    } else {
      el('mr-status').textContent = (r && r.error) || 'Échec installation MediaPipe.';
    }
  };
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      stopTracking();
      showOsd('Arrêt urgence — clics relâchés');
    }
  });
  window.addEventListener('beforeunload', () => stopTracking());

  initConfig();
})();
