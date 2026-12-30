/* SPDX-License-Identifier: GPL-3.0-only */
'use strict';

(() => {
  const api = window.iaLocale;
  const el = (id) => document.getElementById(id);

  const POSE_LABELS = {
    point: '☝ Curseur',
    pinch: '🤏 Pincement',
    right_pinch: '👌 Clic droit',
    scroll: '✌ Défilement',
    task_view: '🤟 Vue tâches',
    fist: '✊ Poing',
    open_palm: '✋ Paume',
    thumb_up: '👍 Pouce levé',
    other: 'Main',
    unknown: '—',
  };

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

  async function populateCameras(selectedId = '') {
    const sel = el('sel-mr-cam');
    if (!sel || !navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const cams = devices.filter((d) => d.kind === 'videoinput');
      const cur = selectedId || sel.value || '';
      sel.textContent = '';
      const def = document.createElement('option');
      def.value = '';
      def.textContent = 'Caméra par défaut';
      sel.appendChild(def);
      cams.forEach((cam, idx) => {
        const opt = document.createElement('option');
        opt.value = cam.deviceId;
        opt.textContent = cam.label || `Caméra ${idx + 1}`;
        sel.appendChild(opt);
      });
      if (cur && cams.some((c) => c.deviceId === cur)) sel.value = cur;
    } catch { /* non-fatal */ }
  }

  async function initConfig() {
    try {
      const cfg = await api.getConfig();
      const port = (cfg && cfg.ports && cfg.ports.orvionSense) || 8790;
      senseBase = `http://127.0.0.1:${port}`;
    } catch { /* default 8790 */ }
    await populateCameras();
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
        el('mr-status').textContent = 'MediaPipe 21 pts · filtre 1€ · hystérésis pincement (CPU, 0 Mo VRAM).';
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

  function drawHands(hands, holdProgress = 0, holdLabel = '') {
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

    const sens = Number((el('sel-mr-sens') && el('sel-mr-sens').value) || 1.0);
    const margin = Math.max(0.06, Math.min(0.24, 0.10 + (sens - 1.0) * 0.08));

    // Cadre ergonomique adapté à la sensibilité choisie
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.24)';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 4]);
    ctx.strokeRect(w * margin, h * margin, w * (1 - 2 * margin), h * (1 - margin - margin * 1.15));
    ctx.setLineDash([]);

    if (!vid || !Array.isArray(hands) || !hands.length) return;

    hands.forEach((hand, hIdx) => {
      const lm = hand.landmarks || [];
      if (lm.length < 21) return;

      const isPinch = hand.pose === 'pinch';
      const isThumb = hand.pose === 'thumb_up';
      ctx.strokeStyle = isPinch ? '#f472b6' : isThumb ? '#4ade80' : '#38bdf8';
      ctx.lineWidth = 2.2;
      ctx.shadowColor = isPinch ? '#ec4899' : isThumb ? '#22c55e' : '#0ea5e9';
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

      // Réticule cyan précis sur le bout de l'index en mode pointeur
      if (hand.pose === 'point' && lm[8]) {
        const ix = lm[8].x * w;
        const iy = lm[8].y * h;
        ctx.beginPath();
        ctx.strokeStyle = '#38bdf8';
        ctx.lineWidth = 1.6;
        ctx.arc(ix, iy, 11, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(ix - 15, iy); ctx.lineTo(ix - 7, iy);
        ctx.moveTo(ix + 7, iy); ctx.lineTo(ix + 15, iy);
        ctx.moveTo(ix, iy - 15); ctx.lineTo(ix, iy - 7);
        ctx.moveTo(ix, iy + 7); ctx.lineTo(ix, iy + 15);
        ctx.stroke();
      }

      // Halo d'énergie sur pincement pouce + index
      if (isPinch && lm[4] && lm[8]) {
        const mx = ((lm[4].x + lm[8].x) / 2) * w;
        const my = ((lm[4].y + lm[8].y) / 2) * h;
        ctx.beginPath();
        ctx.strokeStyle = '#f472b6';
        ctx.lineWidth = 2;
        ctx.arc(mx, my, 14, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Arc de progression holographique pendant un maintien (main principale)
      if (hIdx === 0 && holdProgress > 0.05) {
        const anchor = isPinch && lm[4] && lm[8]
          ? { x: (lm[4].x + lm[8].x) / 2, y: (lm[4].y + lm[8].y) / 2 }
          : (hand.palm || lm[9]);
        const cx = anchor.x * w;
        const cy = anchor.y * h;
        const startA = -Math.PI / 2;
        const endA = startA + Math.PI * 2 * Math.min(1, holdProgress);
        ctx.beginPath();
        ctx.strokeStyle = 'rgba(224, 242, 254, 0.25)';
        ctx.lineWidth = 3.5;
        ctx.arc(cx, cy, 24, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.strokeStyle = isPinch ? '#f472b6' : '#38bdf8';
        ctx.lineWidth = 4;
        ctx.arc(cx, cy, 24, startA, endA);
        ctx.stroke();
        if (holdLabel) {
          ctx.shadowBlur = 0;
          ctx.font = 'bold 10px Segoe UI, sans-serif';
          ctx.fillStyle = '#e0f2fe';
          ctx.textAlign = 'center';
          ctx.fillText(holdLabel, cx, cy - 30);
        }
      }
      ctx.shadowBlur = 0;
    });
  }

  function scheduleNextFrame(delayMs = 36) {
    if (!running) return;
    if (loopTimer) clearTimeout(loopTimer);
    loopTimer = setTimeout(() => {
      loopTimer = null;
      if (running) requestAnimationFrame(processFrame);
    }, delayMs);
  }

  async function processFrame() {
    if (!running || inFlight || !stream) return;
    const vid = el('mr-video');
    if (vid.readyState < 2 || !vid.videoWidth) {
      scheduleNextFrame(60);
      return;
    }

    const cap = el('mr-capture');
    cap.width = 416;
    cap.height = 234;
    const cctx = cap.getContext('2d');
    cctx.drawImage(vid, 0, 0, cap.width, cap.height);

    const t0 = performance.now();
    inFlight = true;
    try {
      const blob = await new Promise((resolve) => cap.toBlob(resolve, 'image/jpeg', 0.68));
      if (!blob || !running) return;
      const fd = new FormData();
      fd.append('image', blob, 'frame.jpg');
      fd.append('mode', el('sel-mr-mode').value);
      fd.append('sensitivity', String((el('sel-mr-sens') && el('sel-mr-sens').value) || '1.0'));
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
      drawHands(data.hands || [], Number(data.hold_progress || 0), data.hold_label || '');

      if (data.hands && data.hands.length) {
        const labels = data.hands
          .map((h) => `${h.handedness || 'Main'} : ${POSE_LABELS[h.pose] || h.pose}`)
          .join(' | ');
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
      const elapsed = performance.now() - t0;
      scheduleNextFrame(Math.max(8, 40 - elapsed));
    }
  }

  function stopTracking() {
    running = false;
    if (loopTimer) { clearTimeout(loopTimer); loopTimer = null; }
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
    const camId = (el('sel-mr-cam') && el('sel-mr-cam').value) || '';
    const videoOpts = camId
      ? { deviceId: { exact: camId }, width: 640, height: 360 }
      : { width: 640, height: 360 };
    try {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: videoOpts });
      } catch {
        stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 } });
      }
      el('mr-video').srcObject = stream;
      await el('mr-video').play().catch(() => {});
      await populateCameras(camId);
      running = true;
      frameCounter = 0;
      lastFpsAt = Date.now();
      el('btn-mr-toggle').textContent = 'Mettre en pause';
      el('btn-mr-toggle').classList.remove('btn-primary');
      el('btn-mr-toggle').classList.add('btn-danger');
      el('mr-status').textContent = 'Suivi 21 pts actif (filtre 1€) · Échap = arrêt immédiat.';
      scheduleNextFrame(10);
    } catch (err) {
      el('mr-status').textContent = `Caméra inaccessible : ${err.message}`;
    }
  }

  const LEGEND_DEFAULT = [
    '☝ Index → curseur air mouse',
    '🤏 Pincement → clic / glisser',
    '👌 Pouce+majeur → clic droit',
    '✌ 2 doigts → défilement',
    '🤟 3 doigts → Vue tâches',
    '✊ Poing lancer → ancrer fenêtre',
    '✋ Paume G/D → bureau virtuel',
    '🤏🤏 2 mains → zoom · ✋✋ bureau',
  ];
  const LEGEND_EDGE = [
    '☝ Index → curseur sur Edge',
    '🤏 Pincement → clic / glisser',
    '✌ 2 doigts → défiler la page',
    '✋ Paume D/G → onglet suiv./préc.',
    '✊ Poing G/D → page préc./suiv.',
    '✊ Poing H/B → nouvel / fermer onglet',
    '🤟 3 doigts → actualiser (F5)',
    '👍 Pouce → lecture vocale Edge',
  ];

  function updateLegend() {
    const box = el('mr-legend');
    if (!box) return;
    const isEdge = el('sel-mr-mode') && el('sel-mr-mode').value === 'edge';
    const items = isEdge ? LEGEND_EDGE : LEGEND_DEFAULT;
    box.textContent = '';
    for (const txt of items) {
      const sp = document.createElement('span');
      sp.textContent = txt;
      box.appendChild(sp);
    }
  }

  el('btn-mr-toggle').onclick = () => {
    if (running) stopTracking();
    else startTracking();
  };
  el('sel-mr-mode').onchange = () => {
    updateLegend();
    const isEdge = el('sel-mr-mode').value === 'edge';
    showOsd(isEdge ? 'Mode 🌐 Edge activé' : 'Mode Windows activé');
  };
  el('btn-mr-open-edge').onclick = async () => {
    const r = await api.windowsControlAction('edge_open', '', false);
    showOsd((r && r.ok) ? 'Microsoft Edge prêt' : ((r && r.error) || 'Edge indisponible'));
  };
  el('sel-mr-cam').onchange = () => {
    if (running) {
      stopTracking();
      startTracking();
    }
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

  updateLegend();
  initConfig();
})();
