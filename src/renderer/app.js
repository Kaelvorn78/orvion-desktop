'use strict';

let currentConfig = null;
let lastCatalog = null;
let voiceState = { voices: [], styles: [], voice: {}, style: {}, filter: 'all' };
let chats = [];
let currentChat = null;
let activeStreamEl = null;
let privateGuardianTurn = false;
let streamText = '';
let pendingImages = [];
let pollTimer = null;
let windowVisible = true;
let avStream = null;
let avAnim = null;
let avAudioCtx = null;
let toastTimer = null;
let wizardStep = 0;
let activeConfirmResolver = null;
let chatPendingAgent = null;
let lastAppliedLang = null;

const tr = (key, fallback = '') => (window.orvionI18n ? window.orvionI18n.t(key, fallback) : (fallback || key));
const isEn = () => Boolean(window.orvionI18n && window.orvionI18n.isEn && window.orvionI18n.isEn());
const memUnit = () => (isEn() ? 'GB' : 'Go');
const mbUnit = () => (isEn() ? 'MB' : 'Mo');

function showToast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 4200);
}

function askConfirm(title, text) {
  return new Promise((resolve) => {
    const modal = document.getElementById('confirm-modal');
    document.getElementById('confirm-title').textContent = title;
    document.getElementById('confirm-text').textContent = text;
    modal.classList.remove('hidden');
    const done = (val) => {
      activeConfirmResolver = null;
      modal.classList.add('hidden');
      document.getElementById('confirm-ok').onclick = null;
      document.getElementById('confirm-cancel').onclick = null;
      resolve(val);
    };
    activeConfirmResolver = done;
    document.getElementById('confirm-ok').onclick = () => done(true);
    document.getElementById('confirm-cancel').onclick = () => done(false);
    const voiceOn = Boolean(
      (typeof chatAv !== 'undefined' && (chatAv.liveMode || chatAv.wakeMode)) ||
      (document.getElementById('chat-auto-speak') && document.getElementById('chat-auto-speak').checked)
    );
    if (voiceOn && typeof speakChatReply === 'function') {
      speakChatReply(`${title}. Dites d'accord ou ok pour valider, ou non pour annuler.`);
    }
  });
}

function setBadge(id, isUp, labelUp = null, labelDown = null) {
  const el = document.getElementById(id);
  if (!el) return;
  const upTxt = labelUp != null ? labelUp : tr('dash.status.active', 'Actif');
  const downTxt = labelDown != null ? labelDown : tr('dash.status.stopped', 'Arrêté');
  el.textContent = isUp ? upTxt : downTxt;
  el.className = `badge ${isUp ? 'ok' : 'off'}`;
}

function renderEnvBadges(env) {
  for (const [key, info] of Object.entries(env || {})) {
    const el = document.getElementById(`st-${key}`);
    if (!el) continue;
    if (info.configured && info.valid) {
      el.textContent = tr('env.configured', 'Configuré');
      el.className = 'badge-inline ok';
    } else if (info.configured && !info.valid) {
      el.textContent = tr('env.invalid', 'Format invalide');
      el.className = 'badge-inline warn';
    } else {
      el.textContent = tr('env.unset', 'Non renseigné');
      el.className = 'badge-inline';
    }
  }
}

function renderHardwareSummary(media, fromWebRtc = false) {
  const box = document.getElementById('hw-summary');
  box.textContent = '';
  const addLine = (label, text, color) => {
    const div = document.createElement('div');
    const s = document.createElement('strong');
    s.textContent = `${label} : `;
    const val = document.createElement('span');
    val.textContent = text;
    if (color) val.style.color = color;
    div.append(s, val);
    box.appendChild(div);
  };
  if (!media) return addLine(tr('dash.hw.devices', 'Périphériques'), tr('dash.hw.unavailable', 'Indisponible'));
  addLine(
    tr('dash.hw.cam', 'Caméra active'),
    media.cameras.length ? media.cameras.join(', ') : tr('dash.hw.camMissing', 'Aucune détectée (rebranchez votre webcam)'),
    media.cameras.length ? '#4ade80' : '#fbbf24'
  );
  addLine(
    tr('dash.hw.mic', 'Micro actif'),
    media.mics.length ? media.mics.join(', ') : tr('dash.hw.micMissing', 'Aucun détecté (rebranchez micro/casque)'),
    media.mics.length ? '#4ade80' : '#fbbf24'
  );
  if (media.knownMissing && media.knownMissing.length) {
    addLine(tr('dash.hw.unplugged', 'Connus débranchés'), media.knownMissing.slice(0, 3).join(', '), '#94a3b8');
  }
  const privWrap = document.getElementById('hw-privacy-actions');
  if (privWrap) {
    const missingAny = !media.cameras.length || !media.mics.length;
    privWrap.classList.toggle('hidden', !missingAny);
    const camBtn = document.getElementById('btn-open-privacy-cam');
    const micBtn = document.getElementById('btn-open-privacy-mic');
    if (camBtn) camBtn.classList.toggle('hidden', Boolean(media.cameras.length));
    if (micBtn) micBtn.classList.toggle('hidden', Boolean(media.mics.length));
  }

  // Fallback WebRTC si PnP PowerShell ne détecte rien ou est incomplet
  if (!fromWebRtc && (!media.cameras.length || !media.mics.length) && navigator.mediaDevices && typeof navigator.mediaDevices.enumerateDevices === 'function') {
    navigator.mediaDevices.enumerateDevices().then((devices) => {
      const nextCams = [...media.cameras];
      const nextMics = [...media.mics];
      let changed = false;
      for (const d of devices || []) {
        if (d.kind === 'videoinput' && !nextCams.length) {
          const lbl = (d.label || '').trim() || 'Webcam détectée (WebRTC)';
          if (!nextCams.includes(lbl)) { nextCams.push(lbl); changed = true; }
        } else if (d.kind === 'audioinput' && !nextMics.length) {
          const lbl = (d.label || '').trim() || 'Microphone détecté (WebRTC)';
          if (!nextMics.includes(lbl)) { nextMics.push(lbl); changed = true; }
        }
      }
      if (changed) {
        renderHardwareSummary({ ...media, cameras: nextCams, mics: nextMics }, true);
      }
    }).catch(() => {});
  }
}

function renderBriefingSummary(cfg) {
  const b = (cfg && cfg.briefing) || {};
  const unset = tr('briefing.locUnset', 'Non définie');
  const city = b.weatherPrimary ? b.weatherPrimary.name : unset;
  const st = b.stationName ? `${b.stationName}${b.lineId ? ` (${isEn() ? 'Line' : 'Ligne'} ${b.lineId})` : ''}` : unset;
  document.getElementById('briefing-location-summary').textContent = tr('briefing.locSummary', 'Météo : {city} · Gare : {station}')
    .replace('{city}', city)
    .replace('{station}', st);
}

let lastStatusPlatform='';
async function refreshStatus(force = false) {
  try {
    const st = await window.iaLocale.getStatus(force);
    currentConfig = st.config;
    lastStatusPlatform = st.platform;
    if (window.orvionWorkspace) window.orvionWorkspace.syncConfig(currentConfig);
    if (window.orvionI18n && st.config && st.config.language && st.config.language !== lastAppliedLang) {
      lastAppliedLang = st.config.language;
      window.orvionI18n.setLang(st.config.language);
      refreshDynamicI18nViews();
    }

    setBadge('badge-strata', st.strata.up);
    document.getElementById('detail-strata').textContent = st.strata.up
      ? `${tr('dash.detail.model', 'Modèle :')} ${st.strata.modelId || tr('dash.status.active', 'actif')}`
      : (st.strata.installed ? tr('dash.detail.readyStart', 'Prêt à démarrer') : tr('dash.detail.strataMissing', 'Strata non installé'));

    setBadge('badge-ollama', st.ollama.up);
    document.getElementById('detail-ollama').textContent = st.ollama.up
      ? tr('dash.detail.ollamaModels', '{n} modèle(s) disponible(s)').replace('{n}', st.ollama.count)
      : (st.ollama.installed ? tr('dash.detail.readyStart', 'Prêt à démarrer') : tr('dash.detail.ollamaMissing', 'Ollama non installé'));

    setBadge('badge-hermes', st.hermes.up);
    document.getElementById('detail-hermes').textContent = st.hermes.installed ? st.hermes.detail : tr('dash.detail.hermesMissing', 'Hermes non installé');

    const sense = st.orvionSense || { up: false, installed: false, ready: false };
    setBadge('badge-orvion-sense', sense.up);
    document.getElementById('detail-orvion-sense').textContent = sense.up
      ? tr('dash.detail.senseActive', 'Actif · {lic} (port 8790)').replace('{lic}', sense.license || 'GPL-3.0-only')
      : (sense.ready ? tr('dash.detail.senseReady', 'Prêt à démarrer (100 % GPLv3)') : (sense.installed ? tr('dash.detail.senseSetup', 'Environnement à installer (1 clic)') : tr('dash.detail.senseMissing', 'Module absent')));
    const setupBtn = document.getElementById('btn-setup-sense');
    if (sense.needsUpdate && !sense.setupBusy) {
      document.getElementById('detail-orvion-sense').textContent = sense.up
        ? tr('dash.senseStopForUpdate', 'Arrêtez Sense pour le mettre à jour.')
        : tr('dash.senseUpdateNeeded', 'Dépendances à mettre à jour.');
    }
    if (setupBtn && !setupBtn.dataset.busy) {
      setupBtn.classList.toggle('hidden', Boolean(!sense.installed || (sense.ready && !sense.needsUpdate)));
      setupBtn.disabled = Boolean(sense.setupBusy || sense.up);
      setupBtn.dataset.i18n = sense.ready ? 'dash.updateSense' : 'dash.setupSense';
      setupBtn.textContent = tr(setupBtn.dataset.i18n, sense.ready ? 'Mettre à jour Sense' : 'Installer Sense');
    }

    if (st.platform === 'darwin') {
      document.getElementById('primary-engine-name').textContent = isEn() ? 'Native MLX (Apple Silicon)' : 'MLX natif (Apple Silicon)';
      document.getElementById('primary-engine-endpoint').textContent = '127.0.0.1:11435/v1';
      setBadge('badge-strata', Boolean(st.mlx?.up));
      document.getElementById('detail-strata').textContent = st.mlx?.detail || (st.mlx?.ready ? (isEn() ? 'MLX ready' : 'MLX prêt') : (isEn() ? 'Install in Models & Hardware' : 'Installer dans Modèles & Matériel'));
    }
    renderMlxStatus(st.mlx, st.config);
    const upCount = [st.platform === 'darwin' ? st.mlx?.up : st.strata.up, st.ollama.up, st.hermes.up, sense.up].filter(Boolean).length;
    document.getElementById('global-status').textContent = tr('dash.status.servicesCount', '{n} / 4 services actifs').replace('{n}', upCount);
    const svcBadge = document.getElementById('dash-cat-services-badge');
    if (svcBadge) {
      svcBadge.textContent = tr('dash.status.activeBadge', '{n} / 4 actifs').replace('{n}', upCount);
      svcBadge.className = `badge ${upCount >= 2 ? 'ok' : (upCount === 1 ? 'warn' : 'off')}`;
    }
    const dot = document.getElementById('global-status-dot');
    if (dot) {
      dot.classList.remove('ok', 'warn', 'off');
      dot.classList.add(upCount >= 2 ? 'ok' : (upCount === 1 ? 'warn' : 'off'));
    }
    document.getElementById('last-update').textContent = `${tr('dash.status.updated', 'Mis à jour :')} ${st.timestamp}`;

    const hw = st.hwSpec;
    if (hw) {
      document.getElementById('sidebar-tier').textContent = hw.tier ? hw.tier.label : 'v3.0.1';
      document.getElementById('ram-info').textContent = `${hw.freeRamGB} / ${hw.totalRamGB} ${memUnit()}`;
      const ramBar = document.getElementById('ram-bar');
      if (ramBar && hw.totalRamGB > 0) {
        const usedPct = Math.min(100, Math.max(0, Math.round(((hw.totalRamGB - hw.freeRamGB) / hw.totalRamGB) * 100)));
        ramBar.style.width = `${usedPct}%`;
      }
      const cpuBadge = document.getElementById('cpu-pct-badge');
      if (cpuBadge && typeof hw.cpuPct === 'number') {
        cpuBadge.textContent = `CPU ${hw.cpuPct}%`;
      }
      document.getElementById('disk-info').textContent = hw.disk
        ? `${tr('dash.disk.free', 'Disque libre :')} ${hw.disk.freeGB} / ${hw.disk.totalGB} ${memUnit()}`
        : `${hw.logicalCores} threads CPU`;

      if (hw.unifiedMemory) {
        document.getElementById('gpu-vram').textContent = `${hw.totalRamGB} Go partagés`;
        document.getElementById('gpu-bar').style.width = '0%';
        document.getElementById('gpu-name').textContent = `${hw.cpuModel} · Metal`;
      } else if (hw.gpu && hw.gpu.totalMiB > 0) {
        const usedGb = (hw.gpu.usedMiB / 1024).toFixed(1);
        const totalGb = (hw.gpu.totalMiB / 1024).toFixed(1);
        const pct = Math.min(100, Math.round((hw.gpu.usedMiB / hw.gpu.totalMiB) * 100));
        document.getElementById('gpu-vram').textContent = hw.gpu.exact
          ? `${usedGb} / ${totalGb} ${memUnit()}`
          : `~${totalGb} ${memUnit()}`;
        document.getElementById('gpu-bar').style.width = `${pct}%`;
        document.getElementById('gpu-name').textContent = `${hw.gpu.name} (${hw.gpu.vendor.toUpperCase()})`;
      } else {
        document.getElementById('gpu-vram').textContent = tr('dash.gpu.cpuOnly', 'CPU seul');
        document.getElementById('gpu-bar').style.width = '0%';
        document.getElementById('gpu-name').textContent = hw.cpuModel;
      }
    }

    document.getElementById('strata-speed').textContent = st.strata.lastTokPerSec
      ? `${st.strata.lastTokPerSec.toFixed(1)} tok/s`
      : '—';

    document.getElementById('toggle-autostart').checked = Boolean(st.autostart);
    document.getElementById('autostart-label').textContent = st.platform === 'darwin'
      ? (st.autostart ? (isEn() ? 'Login item enabled' : 'Ouverture de session activée') : (isEn() ? 'Login item disabled' : 'Ouverture de session désactivée'))
      : (st.autostart ? tr('dash.autostart.on', 'Auto Windows activé') : tr('dash.autostart.off', 'Auto Windows désactivé'));
    const uiCfg = (st.config && st.config.ui) || {};
    document.getElementById('toggle-tray').checked = Boolean(uiCfg.minimizeToTray);
    document.getElementById('toggle-watchdog').checked = Boolean(uiCfg.watchdogEnabled);
    document.getElementById('toggle-offline-strict').checked = Boolean(uiCfg.offlineStrict);
    const updChk = document.getElementById('toggle-check-updates');
    if (updChk) updChk.checked = Boolean(uiCfg.checkUpdates);
    document.getElementById('toggle-simple-mode').checked = Boolean(uiCfg.simpleMode);
    document.body.classList.toggle('simple-mode', Boolean(uiCfg.simpleMode));
    applyTheme((uiCfg && uiCfg.theme) || 'dark');
    if (typeof applyDashboardPrefs === 'function') {
      applyDashboardPrefs(uiCfg, false);
    }
    if (typeof syncGeneralSettingsUi === 'function') syncGeneralSettingsUi();

    if (st.config && !document.getElementById('custom-url').value) {
      document.getElementById('custom-url').value = st.config.endpointUrl || '';
      document.getElementById('custom-model').value = st.config.activeModel || '';
    }

    if (st.platform === 'darwin') {
      for (const selector of ['[data-svc="strata"]', '[data-svc="hermes"]', '#btn-open-strata-desktop', '#btn-dictation', '#btn-mode-minority', '#chat-gestures', '#chat-gesture-target', '#btn-chat-minority', '#btn-rag-ocr-image', 'option[value="strata"]', 'option[value="both"]']) {
        for (const node of document.querySelectorAll(selector)) {
          node.disabled = true;
          node.title = 'Disponible après adaptation native macOS';
          if (node.type === 'checkbox') node.checked = false;
        }
      }
      const audioLabel=document.getElementById('chat-audio-label');
      if(audioLabel) audioLabel.textContent='Audio macOS :';
      const gestureLabel=document.querySelector('[data-i18n="chat.gestures"]');
      if(gestureLabel) gestureLabel.textContent='Gestes système (à porter)';
      const gestureTarget=document.getElementById('chat-gesture-target');
      if(gestureTarget) gestureTarget.classList.add('hidden');
      for(const b of document.querySelectorAll('#chat-audio-ctrl [data-win-act^="media_"]')){
        b.disabled=true;b.title='Touches multimédia système : portage macOS à venir';
      }
      const stateBtn=document.querySelector('[data-win-act="pc_status"]');
      if(stateBtn) stateBtn.textContent='💻 État Mac';
      const voiceCtrl=document.getElementById('chat-voice-ctrl');
      if(voiceCtrl && !voiceCtrl.dataset.macInit){voiceCtrl.checked=false;voiceCtrl.dataset.macInit='1';}
      const camSend=document.getElementById('chat-send-cam');
      if(camSend){
        camSend.disabled=st.config?.engine==='mlx';
        if(camSend.disabled){camSend.checked=false;camSend.title='MLX-LM texte : choisissez un LLM multimodal pour joindre une image.';}
      }
      const mode = document.querySelector('option[value="both"]');
      if (mode && mode.parentElement.value === 'both') mode.parentElement.value = 'mic';
    }
    renderHardwareSummary(st.media);
    renderEnvBadges(st.envStatus);
    renderBriefingSummary(st.config);

    if (st.config && !st.config.onboardingDone && document.getElementById('wizard-modal').classList.contains('hidden')) {
      openWizard();
    }
  } catch {
    document.getElementById('global-status').textContent = tr('dash.status.error', 'Erreur statut');
    const dot = document.getElementById('global-status-dot');
    if (dot) {
      dot.classList.remove('ok', 'warn');
      dot.classList.add('off');
    }
  }
}

// ---------------------------------------------------------------------------
// MLX uses the same local chat API as the other engines, but owns its
// dedicated model, Python environment and process. No network install at launch.
let mlxUiBusy = false;
function renderMlxStatus(state, cfg) {
  const card = document.getElementById('mlx-card');
  if (!card) return;
  card.classList.toggle('hidden', !state?.supported);
  if (!state?.supported) return;
  document.getElementById('mlx-goal').value = cfg?.mlxGoal || 'balanced';
  document.getElementById('mlx-status').textContent = state.up
    ? 'Actif · ' + (cfg?.engine === 'mlx' ? 'moteur sélectionné' : 'serveur prêt')
    : state.detail || ((state.installedIds || []).length ? 'Modèles MLX installés : '+state.installedIds.length : 'Sélectionnez un modèle compatible dans le catalogue.');
  document.getElementById('btn-mlx-stop').disabled = !(state.up || state.starting);
  document.getElementById('btn-mlx-cancel').classList.toggle('hidden', !state.installing && !mlxUiBusy);
}
document.getElementById('mlx-goal').addEventListener('change', async e => {
  currentConfig = await window.iaLocale.saveConfig({mlxGoal:e.target.value});
  await loadCatalog(true);
});
async function installOrActivateMlx(m, button) {
  if (mlxUiBusy) return;
  if (!m.isInstalled && !(await askConfirm('Installer '+m.name, 'Télécharger ce modèle (~'+m.diskGB+' Gio) et MLX dans un environnement Orvion isolé ? Aucun abonnement requis.'))) return;
  mlxUiBusy = true; button.disabled = true;
  try {
    let result;
    if (!m.isInstalled) {
      document.getElementById('btn-mlx-cancel').classList.remove('hidden');
      result = await window.iaLocale.mlxSetup(m.id);
    } else {
      document.getElementById('mlx-progress').textContent = 'Chargement et test local du modèle…';
      result = await window.iaLocale.mlxActivate(m.id);
    }
    showToast(result.ok ? result.message : result.error);
    document.getElementById('mlx-progress').textContent = result.ok ? result.message : result.error;
  } finally { mlxUiBusy = false; await refreshStatus(true); await loadCatalog(true); }
}
document.getElementById('btn-mlx-cancel').addEventListener('click', ()=>window.iaLocale.mlxCancel());
document.getElementById('btn-local-benchmark').addEventListener('click', async e => {
  const button=e.currentTarget, line=document.getElementById('mlx-progress');
  button.disabled=true; line.textContent='Mesure locale : même prompt, un moteur à la fois…';
  try {
    const r=await window.iaLocale.localBenchmark();
    if(!r.ok){line.textContent=r.error;return;}
    const v=r.result;
    line.textContent=r.engine.toUpperCase()+' · premier texte '+v.ttftMs+' ms · total '+v.elapsedMs+' ms · '+(v.tokensPerSecond===null?'débit non communiqué par le serveur':v.tokensPerSecond+' tokens/s effectifs (usage API)');
  } finally {button.disabled=false;}
});
document.getElementById('btn-mlx-stop').addEventListener('click', async () => {
  const result = await window.iaLocale.mlxStop();
  showToast(result.ok ? result.message : result.error);
  await refreshStatus(true);
});
window.iaLocale.onMlxProgress(d => { document.getElementById('mlx-progress').textContent = d.line || ''; });

// Hardware & Adaptive LLM Catalog
// ---------------------------------------------------------------------------
async function loadCatalog(force = false) {
  const banner = document.getElementById('hw-banner');
  banner.textContent = tr('models.banner.scanning', 'Analyse matérielle et vérification des moteurs…');
  lastCatalog = await window.iaLocale.getHardwareCatalog(force);
  renderCatalogBanner();
  renderCatalogCards();
}

function renderCatalogBanner() {
  if (!lastCatalog) return;
  const banner = document.getElementById('hw-banner');
  const { hw, installedEngines, ollamaModels } = lastCatalog;
  renderMlxStatus(lastCatalog.mlx, currentConfig);

  banner.textContent = '';
  const left = document.createElement('div');
  const gText = hw.unifiedMemory
    ? (isEn() ? 'Apple Silicon / Metal — unified memory' : 'Apple Silicon / Metal — mémoire unifiée')
    : (hw.gpu ? `${hw.gpu.name} (${(hw.gpu.totalMiB / 1024).toFixed(1)} ${memUnit()} VRAM)` : tr('models.banner.noGpu', 'Pas de GPU dédié'));
  const strong = document.createElement('strong');
  strong.textContent = `${tr('models.banner.detected', 'Profil détecté :')} ${hw.tier.label}`;
  const sub = document.createElement('div');
  sub.className = 'muted small';
  sub.textContent = `${gText} · ${hw.cpuModel} (${hw.logicalCores} threads) · RAM ${hw.totalRamGB} ${memUnit()} · ${tr('models.banner.freeDisk', 'Disque libre')} ${hw.disk ? hw.disk.freeGB : '?'} ${memUnit()}`;
  left.append(strong, sub);

  const right = document.createElement('div');
  right.className = 'model-meta';
  const mkChip = (label, ok) => {
    const sp = document.createElement('span');
    sp.className = `badge ${ok ? 'ok' : 'off'}`;
    sp.textContent = `${label} ${ok ? '✓' : '✗'}`;
    return sp;
  };
  right.append(
    hw.unifiedMemory ? mkChip('MLX', Boolean(lastCatalog.mlx?.installedIds?.length)) : mkChip('Strata', installedEngines.strata),
    mkChip(`Ollama (${ollamaModels.length})`, installedEngines.ollama),
    mkChip('Hermes', installedEngines.hermes),
    mkChip('Orvion Sense', installedEngines.orvionSense)
  );
  banner.append(left, right);
}

function renderCatalogCards() {
  if (!lastCatalog) return;
  const filter = document.getElementById('model-filter').value;
  const grid = document.getElementById('catalog-grid');
  grid.textContent = '';

  const fitMap = {
    optimal: [tr('models.fit.optimal', 'Optimal'), 'ok'],
    good: [tr('models.fit.good', 'Fluide'), 'info'],
    tight: [tr('models.fit.tight', 'Limite'), 'warn'],
    incompatible: [tr('models.fit.incompatible', 'Incompatible'), 'off'],
  };

  let items = lastCatalog.recommendations;
  if (filter === 'usable') items = items.filter((m) => m.fit === 'optimal' || m.fit === 'good');
  else if (filter === 'uncensored') items = items.filter((m) => m.uncensored);
  else if (filter === 'installed') items = items.filter((m) => m.isInstalled);

  for (const m of items) {
    const card = document.createElement('div');
    card.className = 'card model-card';

    const top = document.createElement('div');
    top.className = 'service-top';
    const titleWrap = document.createElement('div');
    const nm = document.createElement('div');
    nm.className = 'service-name';
    nm.textContent = m.name;
    const ep = document.createElement('div');
    ep.className = 'service-endpoint';
    ep.textContent = `${m.engine.toUpperCase()} · ${m.params || (isEn() ? 'Local model' : 'Modèle local')} · ${m.diskGB ? '~' + m.diskGB + ' ' + memUnit() + ' ' + tr('models.card.disk', 'disque') : (isEn() ? 'size TBD' : 'taille à mesurer')}`;
    titleWrap.append(nm, ep);

    const [fitLabel, fitCls] = fitMap[m.fit] || ['—', ''];
    const badge = document.createElement('span');
    badge.className = `badge ${fitCls}`;
    badge.textContent = fitLabel;
    top.append(titleWrap, badge);

    const desc = document.createElement('div');
    desc.className = 'muted small';
    desc.textContent = `${m.description} — ${m.reason}`;

    const meta = document.createElement('div');
    meta.className = 'model-meta';
    const mkTag = (txt, cls = '') => {
      const s = document.createElement('span');
      s.className = `badge ${cls}`;
      s.textContent = txt;
      return s;
    };
    meta.append(mkTag(m.speedEstimate, 'info'));
    meta.append(mkTag(m.uncensored ? tr('models.card.uncensored', 'Non censuré') : tr('models.card.standard', 'Standard'), m.uncensored ? 'warn' : ''));
    if (m.isInstalled) meta.append(mkTag(tr('models.card.installed', 'Installé'), 'ok'));

    const params = document.createElement('div');
    params.className = 'model-params';
    const rp = m.recommendedParams;
    params.textContent = tr('models.card.autoTune', 'Auto-réglage pour ce PC : contexte {ctx} · KV {kv} · vision {vision} · écoute {asr}.')
      .replace('{ctx}', rp.context)
      .replace('{kv}', rp.kv)
      .replace('{vision}', rp.vision)
      .replace('{asr}', rp.asrDevice.toUpperCase()) + (rp.note && !isEn() ? ` ${rp.note}` : '');

    const actions = document.createElement('div');
    actions.className = 'service-actions';

    const applyBtn = document.createElement('button');
    applyBtn.className = 'btn btn-sm btn-primary';
    applyBtn.textContent = m.engine === 'mlx'
      ? (m.isInstalled ? (isEn() ? 'Activate MLX & tune' : 'Activer MLX & adapter') : (isEn() ? 'Install MLX + model' : 'Installer MLX + modèle'))
      : (m.isInstalled ? tr('models.btn.activate', 'Activer & adapter') : tr('models.btn.apply', 'Appliquer ce profil'));
    applyBtn.disabled = m.fit === 'incompatible';
    applyBtn.addEventListener('click', async () => {
      if (m.engine==='mlx') return installOrActivateMlx(m,applyBtn);
      if (m.uncensored && !(await askConfirm(
        'Modèle non censuré',
        `Vous activez « ${m.name} », dont les garde-fous de refus sont réduits. Gardez un usage légal et vérifiez les réponses importantes.`
      ))) return;
      const res = await window.iaLocale.applyModelSelection(m);
      showToast(res.ok ? res.message : res.error);
      refreshStatus(true);
    });
    actions.appendChild(applyBtn);

    if (m.engine === 'ollama' && !m.isInstalled) {
      const dlBtn = document.createElement('button');
      dlBtn.className = 'btn btn-sm btn-ghost';
      dlBtn.textContent = tr('models.btn.download', 'Télécharger ({gb} Go)').replace('{gb}', m.diskGB);
      dlBtn.disabled = !lastCatalog.installedEngines.ollama || m.fit === 'incompatible';
      dlBtn.addEventListener('click', async () => {
        if (m.uncensored && !(await askConfirm(
          'Téléchargement modèle non censuré',
          `Télécharger ${m.pullTag} (~${m.diskGB} Go) via Ollama ? Usage légal et responsable uniquement.`
        ))) return;
        document.getElementById('pull-status').textContent = `Téléchargement de ${m.pullTag}…`;
        const r = await window.iaLocale.ollamaPull(m.pullTag);
        document.getElementById('pull-status').textContent = r.ok ? `${m.pullTag} téléchargé !` : `Échec : ${r.error || r.code}`;
        loadCatalog(true);
      });
      actions.appendChild(dlBtn);
    } else if (m.engine === 'ollama' && m.isInstalled) {
      const rmBtn = document.createElement('button');
      rmBtn.className = 'btn btn-sm btn-danger';
      rmBtn.textContent = tr('models.btn.delete', 'Supprimer');
      rmBtn.addEventListener('click', async () => {
        if (!(await askConfirm('Supprimer le modèle', `Supprimer ${m.pullTag} du disque ?`))) return;
        const r = await window.iaLocale.ollamaRemove(m.pullTag);
        showToast(r.ok ? r.message : r.error);
        loadCatalog(true);
      });
      actions.appendChild(rmBtn);
    } else if (m.engine === 'strata' && !m.isInstalled && (m.pack === 'Compact' || m.pack === 'Balanced-v3')) {
      const dlBtn = document.createElement('button');
      dlBtn.className = 'btn btn-sm btn-ghost';
      dlBtn.textContent = tr('models.btn.downloadSha', 'Télécharger ({gb} Go · SHA-256)').replace('{gb}', m.diskGB);
      dlBtn.disabled = m.fit === 'incompatible';
      dlBtn.addEventListener('click', async () => {
        if (!(await askConfirm(
          'Téléchargement Strata + SHA-256',
          `Télécharger le pack ${m.name} (~${m.diskGB} Go) avec reprise automatique et vérification SHA-256 ? Usage légal et responsable uniquement.`
        ))) return;
        document.getElementById('btn-strata-dl-cancel').classList.remove('hidden');
        document.getElementById('strata-dl-bar-wrap').classList.remove('hidden');
        document.getElementById('pull-status').textContent = `Téléchargement ${m.pack} démarré…`;
        const r = await window.iaLocale.strataDownloadStart(m.pack);
        document.getElementById('btn-strata-dl-cancel').classList.add('hidden');
        document.getElementById('pull-status').textContent = r.ok ? `✓ Pack ${m.pack} vérifié et prêt !` : r.error;
        if (r.ok) loadCatalog(true);
      });
      actions.appendChild(dlBtn);
    } else if (m.engine === 'strata' && !m.isInstalled && m.sourceUrl) {
      const lnkBtn = document.createElement('button');
      lnkBtn.className = 'btn btn-sm btn-ghost';
      lnkBtn.textContent = 'Page Hugging Face';
      lnkBtn.addEventListener('click', () => window.iaLocale.openUrl(m.sourceUrl));
      actions.appendChild(lnkBtn);
    }

    card.append(top, desc, meta, params, actions);
    grid.appendChild(card);
  }
}

// ---------------------------------------------------------------------------
// Streaming Markdown Chat with persistent history
// ---------------------------------------------------------------------------
let chatListExpanded = false;
const CHAT_LIST_DEFAULT_LIMIT = 8;

function formatRelativeAge(iso) {
  if (!iso) return '';
  const ms = Date.now() - new Date(iso).getTime();
  if (!Number.isFinite(ms) || ms < 0) return '1m';
  const mins = Math.max(1, Math.floor(ms / 60000));
  if (mins < 60) return `${mins}m`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  return `${days}${isEn() ? 'd' : 'j'}`;
}

async function loadChats() {
  chats = await window.iaLocale.listChats();
  renderChatList();
}

function renderChatList() {
  const list = document.getElementById('chat-history-list');
  const qEl = document.getElementById('chat-search-input');
  const toggleBtn = document.getElementById('btn-chat-show-toggle');
  const query = qEl ? qEl.value.trim().toLowerCase() : '';
  list.textContent = '';
  const visible = query
    ? chats.filter((c) => String(c.title || '').toLowerCase().includes(query))
    : chats;
  if (!visible.length && query) {
    const empty = document.createElement('div');
    empty.className = 'muted small';
    empty.style.padding = '8px 10px';
    empty.textContent = tr('sidebar.noChats', 'Aucune discussion trouvée.');
    list.appendChild(empty);
    if (toggleBtn) toggleBtn.classList.add('hidden');
    return;
  }
  const hasOverflow = !query && visible.length > CHAT_LIST_DEFAULT_LIMIT;
  const shown = hasOverflow && !chatListExpanded ? visible.slice(0, CHAT_LIST_DEFAULT_LIMIT) : visible;
  for (const c of shown) {
    const row = document.createElement('div');
    row.className = `chat-item ${currentChat && currentChat.id === c.id ? 'active' : ''}`;
    row.addEventListener('click', () => openChat(c));

    const title = document.createElement('button');
    title.type = 'button';
    title.className = 'chat-item-title';
    title.textContent = c.title || tr('chat.defaultTitle', 'Discussion');

    const time = document.createElement('span');
    time.className = 'chat-item-time';
    time.textContent = formatRelativeAge(c.updatedAt || c.createdAt);

    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'chat-del';
    del.textContent = '×';
    del.setAttribute('aria-label', `${tr('workspace.deleteChat', 'Supprimer la discussion')} ${c.title || ''}`);
    del.addEventListener('click', async (e) => {
      e.stopPropagation();
      chats = await window.iaLocale.deleteChat(c.id);
      if (currentChat && currentChat.id === c.id) newChat();
      else renderChatList();
    });
    row.append(title, time, del);
    list.appendChild(row);
  }
  if (toggleBtn) {
    if (hasOverflow) {
      toggleBtn.classList.remove('hidden');
      toggleBtn.textContent = chatListExpanded
        ? tr('sidebar.showLess', 'Afficher moins')
        : tr('sidebar.showMore', 'Afficher plus');
    } else {
      toggleBtn.classList.add('hidden');
    }
  }
}

function renderChatEmptyState(box) {
  const wrap = document.createElement('div');
  wrap.className = 'chat-empty chat-empty-card';
  const t = document.createElement('h3');
  t.className = 'chat-empty-title';
  t.textContent = tr('chat.emptyTitle', 'Que puis-je faire pour vous ?');
  wrap.appendChild(t);
  box.appendChild(wrap);
}

function newChat() {
  if (activeStreamEl) { showToast('Interrompez la génération avant de changer de discussion.'); return; }
  window.orvionIntelligenceStart?.();
  chatPendingAgent = null;
  const newTitle = tr('chat.newTitle', 'Nouvelle discussion');
  currentChat = { id: null, title: newTitle, messages: [] };
  document.getElementById('chat-current-title').textContent = newTitle;
  const box = document.getElementById('chat-messages');
  box.textContent = '';
  renderChatEmptyState(box);
  document.getElementById('chat-meta').textContent = tr('chat.metaReady', 'Prêt · streaming actif');
  renderChatList();
}

function openChat(chat) {
  if (activeStreamEl) { showToast('Interrompez la génération avant de changer de discussion.'); return; }
  window.orvionIntelligenceStart?.();
  activateTab('chat');
  chatPendingAgent = null;
  currentChat = structuredClone(chat);
  document.getElementById('chat-current-title').textContent = chat.title;
  const box = document.getElementById('chat-messages');
  box.textContent = '';
  for (const m of chat.messages || []) {
    appendMessageBubble(m.role, m.content);
  }
  renderChatList();
}

function appendMessageBubble(role, content) {
  const box = document.getElementById('chat-messages');
  const empty = box.querySelector('.chat-empty');
  if (empty) empty.remove();
  const div = document.createElement('div');
  div.className = `msg ${role}`;
  if (role === 'assistant' && window.renderSafeMarkdown) {
    window.renderSafeMarkdown(div, content);
    if (content && content !== '…') {
      const act = document.createElement('div');
      act.className = 'msg-actions';
      const readBtn = document.createElement('button');
      readBtn.type = 'button';
      readBtn.className = 'md-copy-btn';
      readBtn.textContent = 'Lire à voix haute';
      readBtn.addEventListener('click', async () => {
        const vKey = (currentConfig && currentConfig.voice && currentConfig.voice.activeVoice) || 'fr_FR-siwis-medium';
        const ls = Number((currentConfig && currentConfig.voice && currentConfig.voice.lengthScale) || 1.0);
        readBtn.textContent = 'Synthèse…';
        const r = await window.iaLocale.previewVoice(vKey, content.slice(0, 600), ls);
        readBtn.textContent = 'Lire à voix haute';
        if (!r.ok) return showToast(r.error);
        const audio = new Audio(r.dataUrl);
        audio.play().catch(() => {});
      });
      act.appendChild(readBtn);
      div.appendChild(act);
    }
  } else {
    div.textContent = content;
  }
  box.appendChild(div);
  box.scrollTop = box.scrollHeight;
  return div;
}

function renderPendingImages() {
  const wrap = document.getElementById('chat-attachments');
  wrap.textContent = '';
  if (!pendingImages.length) {
    wrap.classList.add('hidden');
    return;
  }
  wrap.classList.remove('hidden');
  pendingImages.forEach((img, idx) => {
    const chip = document.createElement('span');
    chip.className = 'chip';
    chip.style.display = 'inline-flex';
    chip.style.alignItems = 'center';
    chip.style.gap = '6px';
    const thumb = document.createElement('img');
    thumb.src = img.dataUrl;
    thumb.className = 'attach-img';
    const nm = document.createElement('span');
    nm.textContent = img.name.slice(0, 18);
    const del = document.createElement('button');
    del.type = 'button';
    del.className = 'chat-del';
    del.textContent = '×';
    del.addEventListener('click', () => {
      pendingImages.splice(idx, 1);
      renderPendingImages();
    });
    chip.append(thumb, nm, del);
    wrap.appendChild(chip);
  });
}

function attachImageFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  if (file.size > 8 * 1024 * 1024) return showToast('Image trop lourde (max 8 Mo).');
  const reader = new FileReader();
  reader.onload = () => {
    pendingImages.push({ name: file.name, dataUrl: reader.result });
    renderPendingImages();
  };
  reader.readAsDataURL(file);
}

// ---------------------------------------------------------------------------
// Onboarding Wizard
// ---------------------------------------------------------------------------
let wizardUiMode = 'essential';

function openWizard() {
  wizardStep = 0;
  wizardUiMode = (currentConfig && currentConfig.onboardingDone && currentConfig.ui && !currentConfig.ui.simpleMode)
    ? 'expert'
    : 'essential';
  document.getElementById('wizard-modal').classList.remove('hidden');
  renderWizardStep();
}

async function renderWizardStep() {
  const title = document.getElementById('wizard-title');
  const body = document.getElementById('wizard-body');
  const nextBtn = document.getElementById('wizard-next');
  body.textContent = '';

  if (wizardStep === 0) {
    title.textContent = '1/3 · Audit de votre ordinateur';
    const cat = await window.iaLocale.getHardwareCatalog(false);
    lastCatalog = cat;
    const p = document.createElement('div');
    p.className = 'wizard-step';
    const best = cat.recommendations.find((m) => m.fit === 'optimal') || cat.recommendations[0];
    p.textContent =
      `Matériel détecté : ${cat.hw.tier.label}\n` +
      `• Processeur : ${cat.hw.cpuModel} (${cat.hw.logicalCores} threads)\n` +
      `• RAM : ${cat.hw.totalRamGB} Go · Disque libre : ${cat.hw.disk ? cat.hw.disk.freeGB : '?'} Go\n` +
      `• Meilleur LLM recommandé : ${best ? best.name : '—'} (${best ? best.speedEstimate : ''})`;
    p.style.whiteSpace = 'pre-line';
    body.appendChild(p);
    nextBtn.textContent = 'Suivant';
  } else if (wizardStep === 1) {
    title.textContent = '2/3 · Quel usage souhaitez-vous ?';
    const curProfile = (currentConfig && currentConfig.profile) || 'full';
    const opts = [
      ['chat', 'Chat local seul', 'Le plus léger : uniquement votre LLM local (Strata ou Ollama).'],
      ['telegram', 'Chat + Telegram', 'Pilotez votre agent et recevez le briefing matinal sur téléphone.'],
      ['full', 'Pile complète (Voix & Vision)', 'LLM local + Telegram + Orvion Sense (voix Piper, Whisper & miroir WebRTC 100 % GPLv3).'],
    ];
    const wrap = document.createElement('div');
    wrap.className = 'wizard-options';
    for (const [val, heading, desc] of opts) {
      const card = document.createElement('div');
      card.className = `wizard-opt ${curProfile === val ? 'selected' : ''}`;
      const st = document.createElement('strong');
      st.textContent = heading;
      const d = document.createElement('div');
      d.className = 'muted small';
      d.textContent = desc;
      card.append(st, d);
      card.addEventListener('click', () => {
        wrap.querySelectorAll('.wizard-opt').forEach((x) => x.classList.remove('selected'));
        card.classList.add('selected');
        if (currentConfig) currentConfig.profile = val;
      });
      wrap.appendChild(card);
    }
    body.appendChild(wrap);
    nextBtn.textContent = 'Suivant';
  } else {
    title.textContent = '3/3 · Niveau d’interface & finalisation';
    const p = document.createElement('div');
    p.className = 'wizard-step';
    p.textContent = 'Choisissez votre confort au démarrage (modifiable à tout moment via « Mode simple » dans la barre latérale) :';
    body.appendChild(p);

    const wrap = document.createElement('div');
    wrap.className = 'wizard-options';
    const uiOpts = [
      [
        'essential',
        '✨ Interface Essentielle (recommandé)',
        'Vue épurée pour démarrer en 1 minute : Modes essentiels, Services locaux, Chat IA et Actions rapides (disposition Essentiel + Mode simple).',
      ],
      [
        'expert',
        '⚙ Interface Complète (Expert)',
        'Tableau de bord complet avec graphes PC temps réel, alertes ressources, profils Drag & Drop, MCP, Arena et réglages avancés.',
      ],
    ];
    for (const [val, heading, desc] of uiOpts) {
      const card = document.createElement('div');
      card.className = `wizard-opt ${wizardUiMode === val ? 'selected' : ''}`;
      card.dataset.wizardUi = val;
      const st = document.createElement('strong');
      st.textContent = heading;
      const d = document.createElement('div');
      d.className = 'muted small';
      d.textContent = desc;
      card.append(st, d);
      card.addEventListener('click', () => {
        wrap.querySelectorAll('.wizard-opt').forEach((x) => x.classList.remove('selected'));
        card.classList.add('selected');
        wizardUiMode = val;
      });
      wrap.appendChild(card);
    }
    body.appendChild(wrap);
    nextBtn.textContent = 'Terminer';
  }
}

// ---------------------------------------------------------------------------
// Events wiring
// ---------------------------------------------------------------------------
const tabHistory = ['chat'];
let tabHistoryIdx = 0;
let navigatingHistory = false;

function updateNavHistoryButtons() {
  const backBtn = document.getElementById('btn-nav-back');
  const fwdBtn = document.getElementById('btn-nav-forward');
  if (backBtn) backBtn.disabled = tabHistoryIdx <= 0;
  if (fwdBtn) fwdBtn.disabled = tabHistoryIdx >= tabHistory.length - 1;
}

const SETTINGS_TABS = new Set(['general', 'models', 'voice', 'knowledge', 'briefing', 'logs']);
let lastSettingsTab = 'general';

function activateTab(tabName) {
  const btn = document.querySelector(`.nav-btn[data-tab="${tabName}"]`);
  const panel = document.getElementById(`tab-${tabName}`);
  if (!btn || !panel) return;
  const inSettings = SETTINGS_TABS.has(tabName);
  if (inSettings) lastSettingsTab = tabName;
  if (!navigatingHistory && tabHistory[tabHistoryIdx] !== tabName) {
    tabHistory.splice(tabHistoryIdx + 1);
    tabHistory.push(tabName);
    tabHistoryIdx = tabHistory.length - 1;
  }
  updateNavHistoryButtons();
  document.querySelectorAll('.nav-btn').forEach((b) => { b.classList.remove('active'); b.removeAttribute('aria-current'); });
  document.querySelectorAll('.tab').forEach((t) => t.classList.remove('active'));
  btn.classList.add('active');
  btn.setAttribute('aria-current', 'page');
  document.body.dataset.activeTab = tabName;
  panel.classList.add('active');
  const appEl = document.querySelector('.app');
  if (appEl) appEl.classList.toggle('in-settings', inSettings);
  const subnav = document.getElementById('settings-subnav');
  if (subnav) subnav.classList.toggle('hidden', !inSettings);
  const settingsBtn = document.getElementById('btn-sidebar-settings');
  if (settingsBtn) settingsBtn.classList.toggle('active', inSettings);
  if (tabName === 'general' && typeof syncGeneralSettingsUi === 'function') syncGeneralSettingsUi();
  if (tabName !== 'models' && typeof leaveArenaUi === 'function') leaveArenaUi();
  if (tabName === 'models') { loadCatalog(false); if (typeof loadArenaTargets === 'function') loadArenaTargets(); }
  if (tabName === 'voice') loadVoicesStyle();
  if (tabName === 'knowledge') loadKnowledgeTab();
  if (tabName === 'agent') loadAgentTab();
  if (tabName === 'logs') { loadLog(); loadSecurityPanel(); }
  if (tabName === 'chat') loadChats();
  if (typeof resetMetricsPolling === 'function') resetMetricsPolling();
}

document.querySelectorAll('.nav-btn').forEach((btn) => {
  btn.addEventListener('click', () => activateTab(btn.dataset.tab));
});
document.querySelectorAll('[data-goto-tab]').forEach((btn) => {
  btn.addEventListener('click', () => activateTab(btn.dataset.gotoTab));
});
document.querySelectorAll('[data-open-dialog]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const trigger = document.getElementById(btn.dataset.openDialog);
    if (trigger) trigger.click();
  });
});

const sidebarSettingsBtn = document.getElementById('btn-sidebar-settings');
if (sidebarSettingsBtn) {
  sidebarSettingsBtn.addEventListener('click', () => activateTab(lastSettingsTab));
}
const brandChatBtn = document.getElementById('btn-brand-chat');
if (brandChatBtn) {
  brandChatBtn.addEventListener('click', () => activateTab('chat'));
}

const navBackBtn = document.getElementById('btn-nav-back');
if (navBackBtn) {
  navBackBtn.addEventListener('click', () => {
    if (tabHistoryIdx <= 0) return;
    tabHistoryIdx -= 1;
    navigatingHistory = true;
    activateTab(tabHistory[tabHistoryIdx]);
    navigatingHistory = false;
  });
}
const navForwardBtn = document.getElementById('btn-nav-forward');
if (navForwardBtn) {
  navForwardBtn.addEventListener('click', () => {
    if (tabHistoryIdx >= tabHistory.length - 1) return;
    tabHistoryIdx += 1;
    navigatingHistory = true;
    activateTab(tabHistory[tabHistoryIdx]);
    navigatingHistory = false;
  });
}
const appRootEl = document.querySelector('.app');
const sidebarCollapseBtn = document.getElementById('btn-sidebar-collapse');
if (sidebarCollapseBtn && appRootEl) {
  sidebarCollapseBtn.addEventListener('click', () => appRootEl.classList.toggle('sidebar-collapsed'));
}
const searchFocusBtn = document.getElementById('btn-search-focus');
if (searchFocusBtn) {
  searchFocusBtn.addEventListener('click', () => {
    if (appRootEl) appRootEl.classList.remove('sidebar-collapsed');
    const qEl = document.getElementById('chat-search-input');
    if (qEl) { qEl.focus(); qEl.select(); }
  });
}
const chatShowToggleBtn = document.getElementById('btn-chat-show-toggle');
if (chatShowToggleBtn) {
  chatShowToggleBtn.addEventListener('click', () => {
    chatListExpanded = !chatListExpanded;
    renderChatList();
  });
}

document.getElementById('btn-mode-max').addEventListener('click', async () => {
  const res = await window.iaLocale.applyMode('ia-max');
  showToast(res.ok ? res.message : res.error);
  setTimeout(() => refreshStatus(true), 2500);
});
document.getElementById('btn-mode-standby').addEventListener('click', async () => {
  stopAvTest();
  await window.iaLocale.openStandby();
});
document.getElementById('btn-mode-game').addEventListener('click', async () => {
  showToast('Libération de la VRAM…');
  const res = await window.iaLocale.applyMode('game');
  showToast(res.ok ? res.message : res.error);
  refreshStatus(true);
});
document.getElementById('btn-mode-desk').addEventListener('click', async () => {
  showToast('Activation du Mode Bureau…');
  const res = await window.iaLocale.applyMode('desk');
  showToast(res.ok ? res.message : res.error);
  setTimeout(() => refreshStatus(true), 2000);
});
document.getElementById('btn-stop-all').addEventListener('click', async () => {
  showToast('Arrêt des services…');
  const res = await window.iaLocale.applyMode('off');
  showToast(res.message || res.error || 'Terminé.');
  refreshStatus(true);
});
document.getElementById('btn-refresh').addEventListener('click', () => refreshStatus(true));
document.getElementById('btn-run-doctor-dash').addEventListener('click', () => {
  document.querySelector('[data-tab="logs"]').click();
  runDoctorUi();
});
document.getElementById('toggle-watchdog').addEventListener('change', async (e) => {
  await window.iaLocale.saveConfig({ ui: { watchdogEnabled: e.target.checked } });
  showToast(e.target.checked ? 'Watchdog activé (auto-relance douce).' : 'Watchdog désactivé.');
});
document.getElementById('toggle-simple-mode').addEventListener('change', async (e) => {
  document.body.classList.toggle('simple-mode', e.target.checked);
  await window.iaLocale.saveConfig({ ui: { simpleMode: e.target.checked } });
});
document.getElementById('toggle-offline-strict').addEventListener('change', async (e) => {
  await window.iaLocale.saveConfig({ ui: { offlineStrict: e.target.checked } });
  showToast(e.target.checked ? 'Mode Hors-Ligne strict activé.' : 'Mode Hors-Ligne strict désactivé.');
});
document.getElementById('btn-strata-dl-cancel').addEventListener('click', () => window.iaLocale.strataDownloadCancel());
window.iaLocale.onStrataDlProgress((d) => {
  const txt = d.phase === 'verify'
    ? `Vérification SHA-256 : ${d.file} (${d.index}/${d.total})`
    : d.phase === 'ok'
      ? `✓ ${d.file} (${d.index}/${d.total})`
      : `${d.pack} : ${d.file} — ${d.pct}% (${d.index}/${d.total})`;
  document.getElementById('pull-status').textContent = txt;
  document.getElementById('strata-dl-bar').style.width = `${d.pct || 0}%`;
});

document.querySelectorAll('[data-svc]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const res = await window.iaLocale.serviceAction(btn.dataset.svc, btn.dataset.act);
    showToast(res.ok ? res.message : res.error);
    setTimeout(() => refreshStatus(true), 2000);
  });
});
document.querySelectorAll('[data-open-url]').forEach((btn) => {
  btn.addEventListener('click', () => window.iaLocale.openUrl(btn.dataset.openUrl));
});
document.getElementById('btn-open-strata-desktop').addEventListener('click', () => window.iaLocale.openApp('strataDesktop'));
document.getElementById('btn-open-openwork').addEventListener('click', () => window.iaLocale.openApp('openwork'));
document.getElementById('btn-setup-sense').addEventListener('click', async () => {
  const btn = document.getElementById('btn-setup-sense');
  const wrap = document.getElementById('sense-setup-progress-wrap');
  const bar = document.getElementById('sense-setup-bar');
  const line = document.getElementById('sense-setup-line');
  btn.dataset.busy = '1';
  btn.disabled = true;
  btn.textContent = tr('dash.senseInstalling', 'Installation en cours…');
  if (wrap) wrap.classList.remove('hidden');
  if (bar) bar.style.width = '5%';
  if (line) line.textContent = btn.textContent;
  try {
    const res = await window.iaLocale.setupOrvionSense();
    if (line) line.textContent = res.ok ? res.message : res.error;
    showToast(res.ok ? res.message : res.error);
  } catch (err) {
    if (line) line.textContent = err.message;
    showToast(err.message);
  } finally {
    delete btn.dataset.busy;
    btn.disabled = false;
    btn.textContent = tr(btn.dataset.i18n, 'Installer Sense');
    refreshStatus(true);
  }
});
window.iaLocale.onSenseSetupProgress((d) => {
  const wrap = document.getElementById('sense-setup-progress-wrap');
  const bar = document.getElementById('sense-setup-bar');
  const line = document.getElementById('sense-setup-line');
  if (wrap) wrap.classList.remove('hidden');
  if (bar && typeof d.pct === 'number') bar.style.width = `${d.pct}%`;
  if (line && d.line) line.textContent = d.line;
});
document.getElementById('btn-open-privacy-cam').addEventListener('click', () => window.iaLocale.openWindowsSettings('webcam'));
document.getElementById('btn-open-privacy-mic').addEventListener('click', () => window.iaLocale.openWindowsSettings('microphone'));
function refreshDynamicI18nViews() {
  try { renderCatalogBanner(); } catch {}
  try { renderCatalogCards(); } catch {}
  try { renderStyleGrid(); } catch {}
  try { renderVoicesGrid(); } catch {}
  try { refreshRoutinesUi(); } catch {}
  try { loadMcpUi(true); } catch {}
  try { renderPromptsModalList(); } catch {}
  try { refreshWebStatusUi(); } catch {}
  try { refreshFacesUi(); } catch {}
  try { if (currentConfig) renderBriefingSummary(currentConfig); } catch {}
  try {
    const sampleEl = document.getElementById('voice-sample-text');
    if (sampleEl) {
      const frDef = 'Bonjour ! Je suis Orvion, ton assistant IA local et libre.';
      const enDef = 'Hello! I am Orvion, your local open-source AI assistant.';
      if (sampleEl.value === frDef || sampleEl.value === enDef || !sampleEl.value.trim()) {
        sampleEl.value = tr('voice.sampleDefault', enDef);
      }
    }
  } catch {}
  try {
    if (currentChat && (!currentChat.messages || !currentChat.messages.length)) newChat();
  } catch {}
  try { renderChatList(); } catch {}
  try { if (window.orvionWorkspace) window.orvionWorkspace.syncConfig(currentConfig); } catch {}
  try { applyPlatformShortcuts(); } catch {}
  try { syncGeneralSettingsUi(); } catch {}
}

document.getElementById('btn-lang-toggle').addEventListener('click', async () => {
  const next = window.orvionI18n.getLang() === 'fr' ? 'en' : 'fr';
  lastAppliedLang = next;
  window.orvionI18n.setLang(next);
  refreshDynamicI18nViews();
  currentConfig = await window.iaLocale.saveConfig({ language: next });
  refreshStatus(false);
});
function applyTheme(theme) {
  const mode = theme === 'light' ? 'light' : 'dark';
  document.documentElement.setAttribute('data-theme', mode);
  const btn = document.getElementById('btn-theme-toggle');
  if (btn) btn.textContent = mode === 'light' ? '☾' : '☀';
  if (typeof dashCharts !== 'undefined' && dashCharts) dashCharts.renderAll();
}
document.getElementById('btn-theme-toggle').addEventListener('click', async () => {
  const cur = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  const next = cur === 'light' ? 'dark' : 'light';
  applyTheme(next);
  currentConfig = await window.iaLocale.saveConfig({ ui: { theme: next } });
  syncGeneralSettingsUi();
});
document.getElementById('btn-quickbar').addEventListener('click', () => window.iaLocale.openQuickBar());
document.getElementById('toggle-check-updates').addEventListener('change', async (e) => {
  await window.iaLocale.saveConfig({ ui: { checkUpdates: e.target.checked } });
  showToast(e.target.checked ? 'Vérification des mises à jour activée (opt-in).' : 'Vérification des mises à jour désactivée.');
});
document.getElementById('btn-check-updates').addEventListener('click', () => checkForUpdatesUi(true));
document.getElementById('btn-update-dismiss').addEventListener('click', () => {
  document.getElementById('update-banner').classList.add('hidden');
});
let latestUpdateUrl = 'https://github.com/Kaelvorn78/orvion-desktop/releases/latest';
document.getElementById('btn-update-open').addEventListener('click', () => window.iaLocale.openUrl(latestUpdateUrl));

async function checkForUpdatesUi(manual = false) {
  const res = await window.iaLocale.checkUpdates();
  if (!res.ok) {
    if (manual) showToast(res.error || 'Vérification impossible.');
    return;
  }
  if (res.hasUpdate) {
    latestUpdateUrl = res.url;
    const banner = document.getElementById('update-banner');
    document.getElementById('update-banner-text').textContent =
      `Nouvelle version disponible : v${res.latestVersion} (installée : v${res.currentVersion}).`;
    banner.classList.remove('hidden');
  } else if (manual) {
    showToast(`Vous utilisez déjà la dernière version (v${res.currentVersion}).`);
  }
}
document.getElementById('btn-open-wizard').addEventListener('click', openWizard);
document.getElementById('btn-reset-wizard').addEventListener('click', openWizard);

document.getElementById('toggle-autostart').addEventListener('change', async (e) => {
  const res = await window.iaLocale.toggleAutostart(e.target.checked);
  showToast(res.ok ? (res.enabled ? 'Démarrage auto activé.' : 'Démarrage auto désactivé.') : res.error);
  refreshStatus(true);
});
document.getElementById('toggle-tray').addEventListener('change', async (e) => {
  await window.iaLocale.saveConfig({ ui: { minimizeToTray: e.target.checked } });
  showToast(e.target.checked ? 'Réduction dans la barre système activée.' : 'La fermeture quittera l’application.');
});

// Models
document.getElementById('btn-rescan-hw').addEventListener('click', () => loadCatalog(true));
document.getElementById('model-filter').addEventListener('change', renderCatalogCards);
document.getElementById('btn-install-ollama').addEventListener('click', async () => {
  const r = await window.iaLocale.installOllama();
  showToast(r.message);
});
document.getElementById('btn-apply-custom').addEventListener('click', async () => {
  const endpointUrl = document.getElementById('custom-url').value.trim();
  const activeModel = document.getElementById('custom-model').value.trim();
  if (!endpointUrl) return showToast('Entrez une URL valide.');
  const r = await window.iaLocale.applyModelSelection({ engine: 'custom', endpointUrl, activeModel });
  showToast(r.message);
  refreshStatus(true);
});
window.iaLocale.onPullProgress((d) => {
  if (d.line) document.getElementById('pull-status').textContent = `${d.tag} : ${d.line.slice(-60)}`;
});

// Chat streaming (throttlé via requestAnimationFrame ~35 ms pour des réponses ultra-fluides)
let streamRafId = null;
let streamLastRenderAt = 0;
let streamLastMeta = '';

function flushStreamRender() {
  if (streamRafId !== null) {
    cancelAnimationFrame(streamRafId);
    streamRafId = null;
  }
  if (!activeStreamEl) return;
  window.renderSafeMarkdown(activeStreamEl, streamText);
  const box = document.getElementById('chat-messages');
  box.scrollTop = box.scrollHeight;
  if (streamLastMeta) {
    document.getElementById('chat-meta').textContent = streamLastMeta;
  }
  streamLastRenderAt = performance.now();
}

function scheduleStreamRender() {
  if (streamRafId !== null) return;
  const elapsed = performance.now() - streamLastRenderAt;
  if (elapsed >= 35) {
    streamRafId = requestAnimationFrame(() => {
      streamRafId = null;
      flushStreamRender();
    });
  } else {
    streamRafId = requestAnimationFrame(() => {
      streamRafId = null;
      if (performance.now() - streamLastRenderAt >= 35) flushStreamRender();
      else scheduleStreamRender();
    });
  }
}

window.iaLocale.onChatChunk((d) => {
  if (!activeStreamEl) return;
  streamText += d.delta;
  streamLastMeta = `Génération… ${d.tokens} tokens (${d.tokPerSec} tok/s)`;
  scheduleStreamRender();
  const autoSpeak = document.getElementById('chat-auto-speak') && document.getElementById('chat-auto-speak').checked;
  if (!privateGuardianTurn && (chatAv.liveMode || autoSpeak)) {
    chatAv.streamSpeechBuf += d.delta;
    const { sentences, rest } = popReadySentences(chatAv.streamSpeechBuf);
    chatAv.streamSpeechBuf = rest;
    for (const s of sentences) {
      enqueueChatTtsSentence(s);
    }
  }
});

const chatSearchInput = document.getElementById('chat-search-input');
if (chatSearchInput) {
  chatSearchInput.addEventListener('input', () => renderChatList());
}

async function runInlineFileOrganization(requestText) {
  if (!currentChat) newChat();
  const chat = currentChat;
  if (!chat.messages.length) {
    chat.title = requestText.slice(0, 48);
    document.getElementById('chat-current-title').textContent = chat.title;
  }
  appendMessageBubble('user', requestText);
  chat.messages.push({ role: 'user', content: requestText });
  document.getElementById('chat-meta').textContent = 'Préparation du classement local…';
  let preview;
  try { preview = await window.iaLocale.fileOrganizePreview(); }
  catch { preview = { ok: false, error: 'Impossible de préparer le classement.' }; }
  if (currentChat !== chat) { if (preview && preview.id) await window.iaLocale.fileOrganizeCancel(preview.id); return; }
  const persistSummary = async (message) => {
    chat.messages.push({ role: 'assistant', content: message });
    const saved = await window.iaLocale.saveChat({ ...chat, model: 'local-file-organizer' });
    chat.id = saved.id;
    loadChats();
    if (currentChat === chat) document.getElementById('chat-meta').textContent = 'Classement local';
    if (currentChat === chat && (chatAv.liveMode || chatAv.wakeMode || document.getElementById('chat-auto-speak').checked)) speakChatReply(message);
  };
  if (!preview || !preview.ok) {
    const message = preview && preview.canceled ? 'Classement annulé. Rien n’a été modifié.' : ((preview && preview.error) || 'Aucun classement préparé.');
    appendMessageBubble('assistant', message);
    await persistSummary(message);
    return;
  }
  const box = document.getElementById('chat-messages');
  const card = document.createElement('section');
  card.className = 'file-organize-card card';
  const heading = document.createElement('h3');
  heading.textContent = 'Aperçu du classement';
  const folder = document.createElement('p');
  folder.className = 'muted small';
  folder.textContent = preview.folder;
  const notice = document.createElement('p');
  const count = preview.files.length;
  notice.textContent = `${count} fichier(s) · ${(preview.totalBytes / 1048576).toFixed(1)} Mo. Les originaux restent à leur place.`
    + (preview.capped ? ' Lot limité : d’autres fichiers peuvent rester à traiter.' : '')
    + (preview.skipped ? ` ${preview.skipped} élément(s) ignoré(s).` : '');
  const list = document.createElement('ul');
  list.className = 'file-organize-list';
  for (const entry of preview.files) {
    const row = document.createElement('li');
    const name = document.createElement('span'); name.textContent = entry.name;
    const category = document.createElement('strong'); category.textContent = entry.category;
    row.append(name, category); list.appendChild(row);
  }
  const actions = document.createElement('div'); actions.className = 'header-actions';
  const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'btn btn-ghost'; cancel.textContent = 'Annuler';
  const apply = document.createElement('button'); apply.type = 'button'; apply.className = 'btn btn-primary'; apply.textContent = 'Créer les copies';
  apply.dataset.fileOrganizeApply = 'true';
  const result = document.createElement('p'); result.className = 'muted'; result.setAttribute('role', 'status');
  actions.append(cancel, apply);
  card.append(heading, folder, notice, list, actions, result); box.appendChild(card); box.scrollTop = box.scrollHeight;
  document.getElementById('chat-meta').textContent = 'Aperçu prêt · validation nécessaire';
  if (chatAv.liveMode || chatAv.wakeMode || document.getElementById('chat-auto-speak').checked) speakChatReply(`J'ai préparé ${count} fichiers. Vérifie la liste à l’écran et confirme si tu veux créer les copies.`);
  const disable = () => { cancel.disabled = true; apply.disabled = true; };
  cancel.addEventListener('click', async () => {
    disable();
    await window.iaLocale.fileOrganizeCancel(preview.id);
    result.textContent = 'Annulé. Aucun fichier modifié.';
    if (currentChat === chat) await persistSummary(result.textContent);
  });
  apply.addEventListener('click', async () => {
    if (currentChat !== chat) return;
    disable();
    result.textContent = 'En attente de la confirmation Windows…';
    let res;
    try { res = await window.iaLocale.fileOrganizeCopy(preview.id); } catch { res = { ok: false, error: 'Classement interrompu.' }; }
    const copied = (res && res.copied && res.copied.length) || 0;
    const failed = (res && res.failures && res.failures.length) || 0;
    const message = res && res.canceled ? 'Classement annulé. Aucun fichier modifié.'
      : (res && res.error ? res.error : `${copied} copie(s) créée(s), ${failed} fichier(s) non copié(s). Les originaux n’ont pas été déplacés.`);
    result.textContent = message;
    if (res && res.output) {
      const location = document.createElement('p'); location.className = 'muted small'; location.textContent = res.output; card.appendChild(location);
    }
    if (currentChat === chat) await persistSummary(message);
  });
}

document.getElementById('btn-chat-new').addEventListener('click', () => {
  activateTab('chat');
  newChat();
  const inp = document.getElementById('chat-input');
  if (inp) inp.focus();
});
const organizeFilesBtn = document.getElementById('btn-organize-files');
if (organizeFilesBtn) {
  organizeFilesBtn.addEventListener('click', async () => {
    const send = document.getElementById('btn-chat-send');
    if (send.disabled) return;
    send.disabled = true;
    try { await runInlineFileOrganization(tr('workspace.organizeFiles', 'Classer des fichiers')); }
    finally { send.disabled = false; }
  });
}
const chatInputAutoEl = document.getElementById('chat-input');
if (chatInputAutoEl) {
  chatInputAutoEl.addEventListener('input', () => {
    chatInputAutoEl.style.height = 'auto';
    chatInputAutoEl.style.height = `${Math.min(168, Math.max(44, chatInputAutoEl.scrollHeight))}px`;
  });
}
document.getElementById('btn-chat-stop').addEventListener('click', () => window.iaLocale.chatStreamAbort());
document.getElementById('chat-input').addEventListener('keydown', (e) => {
  const useCtrlEnter = Boolean(currentConfig && currentConfig.ui && currentConfig.ui.sendKey === 'ctrl-enter');
  if (useCtrlEnter) {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      document.getElementById('chat-form').requestSubmit();
    }
  } else if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    document.getElementById('chat-form').requestSubmit();
  }
});
document.getElementById('chat-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (activeStreamEl || document.getElementById('btn-chat-send').disabled) return;
  const input = document.getElementById('chat-input');
  const text = input.value.trim();
  if (!text) return;
  if (!currentChat) newChat();
  const guardianPriorTitle = currentChat.title;

  input.value = '';
  document.getElementById('btn-chat-send').disabled = true;
  document.getElementById('btn-chat-stop').classList.remove('hidden');

  if (!currentChat.messages.length) {
    currentChat.title = text.slice(0, 48);
    document.getElementById('chat-current-title').textContent = currentChat.title;
  }
  let userText = text;
  if (typeof expandClientSlashPrompt === 'function') {
    const exp = expandClientSlashPrompt(userText);
    if (exp.expanded) {
      userText = exp.text;
      showToast(`Commande /${exp.slug} appliquée (${exp.title}).`);
    }
  }
  // Réponse immédiate si l'utilisateur dit/écrit uniquement « Orvion »
  const wakeOnlyNorm = userText.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  if (/^(?:hey|salut|bonjour|ok|dis)?\s*(?:orvion|orion|orbion|orvian|orvillon|horvion|aurion|orvyon)[!?.,;:]*$/.test(wakeOnlyNorm)) {
    const greet = getWakeReplyGreeting();
    appendMessageBubble('user', userText);
    appendMessageBubble('assistant', greet);
    currentChat.messages.push({ role: 'user', content: userText });
    currentChat.messages.push({ role: 'assistant', content: greet });
    const savedWake = await window.iaLocale.saveChat({ ...currentChat, model: 'wake-word' });
    currentChat.id = savedWake.id;
    loadChats();
    document.getElementById('btn-chat-send').disabled = false;
    document.getElementById('btn-chat-stop').classList.add('hidden');
    if (chatAv.wakeMode) {
      chatAv.wakeArmed = true;
      chatAv.wakeArmedUntil = Date.now() + 18000;
      setLiveHud('hearing', greet, 'Posez votre question maintenant…');
    } else if (chatAv.liveMode) {
      setLiveHud('speaking', greet, 'Parlez naturellement');
    }
    speakChatReply(greet);
    return;
  }
  if (await tryHandlePendingConfirmation(userText, { fromChatSubmit: true })) {
    document.getElementById('btn-chat-send').disabled = false;
    document.getElementById('btn-chat-stop').classList.add('hidden');
    return;
  }
  const dirRes = await window.iaLocale.chatParseDirective(
    userText,
    Boolean(document.getElementById('chat-agent-mode') && document.getElementById('chat-agent-mode').checked),
    Boolean(document.getElementById('chat-voice-ctrl') && document.getElementById('chat-voice-ctrl').checked)
  );
  if (dirRes && dirRes.faceIntent) {
    appendMessageBubble('user', userText);
    currentChat.messages.push({ role: 'user', content: userText });
    document.getElementById('chat-meta').textContent = 'Reconnaissance faciale locale…';
    const fRes = await identifyChatFace({ manual: true, announceInChat: true });
    let replyMsg;
    if (fRes && fRes.ok && fRes.matched && fRes.profile) {
      const pct = Math.round((fRes.score || 0) * 100);
      replyMsg = `Bonjour ${fRes.profile.name} ! Je t’ai reconnu devant la caméra (similarité ${pct} %).`;
    } else if (fRes && fRes.error) {
      replyMsg = `Reconnaissance faciale indisponible : ${fRes.error}`;
    } else if (fRes && fRes.faceDetected === false) {
      replyMsg = 'Je ne vois aucun visage devant la caméra pour le moment.';
    } else {
      replyMsg = 'Je ne reconnais aucun visage enregistré devant la caméra — utilise « + Visage » dans Audio / Vidéo pour t’enregistrer.';
    }
    appendMessageBubble('assistant', replyMsg);
    currentChat.messages.push({ role: 'assistant', content: replyMsg });
    const savedFace = await window.iaLocale.saveChat({ ...currentChat, model: 'face-recognition' });
    currentChat.id = savedFace.id;
    loadChats();
    document.getElementById('chat-meta').textContent = 'Reconnaissance faciale terminée';
    document.getElementById('btn-chat-send').disabled = false;
    document.getElementById('btn-chat-stop').classList.add('hidden');
    if (fRes && !fRes.matched && document.getElementById('chat-auto-speak') && document.getElementById('chat-auto-speak').checked) {
      speakChatReply(replyMsg);
    }
    return;
  }
  if (dirRes && dirRes.directive) {
    const d = dirRes.directive;
    if (d.mode === 'file_organize') {
      try { await runInlineFileOrganization(userText); }
      finally {
        document.getElementById('btn-chat-send').disabled = false;
        document.getElementById('btn-chat-stop').classList.add('hidden');
      }
      return;
    }
    if (d.mode === 'web_error') {
      appendMessageBubble('user', userText);
      appendMessageBubble('error', d.error || 'URL non autorisée.');
      document.getElementById('btn-chat-send').disabled = false;
      document.getElementById('btn-chat-stop').classList.add('hidden');
      return;
    }
    if (d.mode === 'web') {
      try {
        await runInlineChatWeb(userText, d.url);
      } finally {
        document.getElementById('btn-chat-send').disabled = false;
        document.getElementById('btn-chat-stop').classList.add('hidden');
      }
      return;
    }
    if (d.mode === 'agent') {
      try {
        await runInlineChatAgent(userText, d.goal);
      } finally {
        document.getElementById('btn-chat-send').disabled = false;
        document.getElementById('btn-chat-stop').classList.add('hidden');
      }
      return;
    }
  }
  if (!dirRes?.localDiagnostic && document.getElementById('chat-voice-ctrl') && document.getElementById('chat-voice-ctrl').checked) {
    const cmdRes = await window.iaLocale.chatAudioCommand(userText, false);
    if (cmdRes && cmdRes.matched) {
      if (cmdRes.action === 'screen_vision') {
        const cap = await window.iaLocale.capturePrimaryScreen();
        if (cap && cap.ok && cap.dataUrl) {
          pendingImages.push({ name: cap.name || 'ecran.jpg', dataUrl: cap.dataUrl });
          renderPendingImages();
        }
      } else {
        let finalCmd = cmdRes;
        if (cmdRes.needsConfirmation) {
          const ok = await askConfirm('Confirmer l’action Windows', cmdRes.message || 'Exécuter cette action ?');
          if (!ok) {
            document.getElementById('btn-chat-send').disabled = false;
            document.getElementById('btn-chat-stop').classList.add('hidden');
            return;
          }
          finalCmd = await window.iaLocale.chatAudioCommand(userText, true);
        }
        appendMessageBubble('user', userText);
        const replyMsg = (finalCmd && finalCmd.message) || 'Action exécutée.';
        appendMessageBubble(finalCmd && finalCmd.ok ? 'assistant' : 'error', replyMsg);
        currentChat.messages.push({ role: 'user', content: userText });
        currentChat.messages.push({ role: 'assistant', content: replyMsg });
        const savedCmd = await window.iaLocale.saveChat({ ...currentChat, model: 'audio-control' });
        currentChat.id = savedCmd.id;
        loadChats();
        showChatGestureOsd(replyMsg.slice(0, 60));
        document.getElementById('chat-meta').textContent = finalCmd && finalCmd.ok ? 'Commande audio/PC exécutée' : 'Commande non exécutée';
        document.getElementById('btn-chat-send').disabled = false;
        document.getElementById('btn-chat-stop').classList.add('hidden');
        if ((chatAv.liveMode || chatAv.wakeMode || (document.getElementById('chat-auto-speak') && document.getElementById('chat-auto-speak').checked)) && finalCmd) {
          speakChatReply(replyMsg);
        }
        return;
      }
    }
  }
  const imagesSnap = pendingImages.slice();
  if (!imagesSnap.length && chatAv.stream && document.getElementById('chat-send-cam') && document.getElementById('chat-send-cam').checked) {
    const camFrame = captureChatCameraFrame();
    if (camFrame) imagesSnap.push({ name: 'camera.jpg', dataUrl: camFrame });
  }
  pendingImages = [];
  renderPendingImages();
  appendMessageBubble('user', imagesSnap.length ? `${userText} [${imagesSnap.length} image(s)]` : userText);
  const apiContent = imagesSnap.length
    ? [{ type: 'text', text: userText }, ...imagesSnap.map((im) => ({ type: 'image_url', image_url: { url: im.dataUrl } }))]
    : userText;
  currentChat.messages.push({ role: 'user', content: apiContent });

  streamText = '';
  chatAv.streamSpeechBuf = '';
  chatAv.streamSpokenCount = 0;
  activeStreamEl = appendMessageBubble('assistant', '…');
  document.getElementById('chat-meta').textContent = 'Connexion au LLM…';
  if (chatAv.liveMode) setLiveHud('thinking', 'En direct — Réflexion…', 'Parlez pour interrompre');

  const intelligenceRequest = window.orvionIntelligenceRequest ? window.orvionIntelligenceRequest() : {};
  const guardianRequest = window.orvionGuardianRequest ? window.orvionGuardianRequest() : {};
  privateGuardianTurn = guardianRequest.guardianMemory === true;
  const res = await window.iaLocale.chatStreamStart({
    ...intelligenceRequest,
    ...guardianRequest,
    messages: currentChat.messages,
    effort: document.getElementById('chat-effort').value,
    useRag: document.getElementById('chat-use-rag').checked,
    oralMode: Boolean(chatAv.liveMode),
    recognizedUser: chatAv.activeFace ? chatAv.activeFace.name : '',
  });

  flushStreamRender();
  document.getElementById('btn-chat-send').disabled = false;
  document.getElementById('btn-chat-stop').classList.add('hidden');

  if (res.intelligence && window.orvionIntelligenceFinish) window.orvionIntelligenceFinish(res.intelligence);
  if (!res.ok) {
    activeStreamEl.className = 'msg error';
    activeStreamEl.textContent = `Erreur : ${res.error}`;
    currentChat.messages.pop();
    if (privateGuardianTurn) {
      currentChat.title = guardianPriorTitle;
      document.getElementById('chat-current-title').textContent = guardianPriorTitle;
    }
    activeStreamEl = null;
    privateGuardianTurn = false;
    document.getElementById('chat-meta').textContent = 'Échec.';
    return;
  }

  if (res.aborted && !res.reply && !streamText) {
    activeStreamEl.textContent = 'Génération interrompue.';
    activeStreamEl = null;
    document.getElementById('chat-meta').textContent = 'Génération interrompue.';
    if (privateGuardianTurn) {
      currentChat.messages.pop();
      currentChat.title = guardianPriorTitle;
      document.getElementById('chat-current-title').textContent = guardianPriorTitle;
      privateGuardianTurn = false;
      return;
    }
    const savedAbort = await window.iaLocale.saveChat({ ...currentChat, model: res.model });
    currentChat.id = savedAbort.id;
    loadChats();
    return;
  }

  window.renderSafeMarkdown(activeStreamEl, res.reply || streamText || '(Vide)');
  const prev = activeStreamEl;
  const finalTxt = res.reply || streamText;
  if (Array.isArray(res.ragSources) && res.ragSources.length) {
    const srcWrap = document.createElement('div');
    srcWrap.className = 'rag-sources';
    res.ragSources.forEach((docName) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'badge info rag-src-btn';
      b.title = 'Ouvrir le fichier source';
      b.textContent = `Doc : ${docName}`;
      b.addEventListener('click', async () => {
        const or = await window.iaLocale.ragOpenSource(docName);
        if (!or.ok) showToast(or.error || 'Ouverture impossible.');
      });
      srcWrap.appendChild(b);
    });
    prev.appendChild(srcWrap);
  }
  if (finalTxt) {
    const act = document.createElement('div');
    act.className = 'msg-actions';
    const rb = document.createElement('button');
    rb.type = 'button';
    rb.className = 'md-copy-btn';
    rb.textContent = 'Lire à voix haute';
    rb.addEventListener('click', async () => {
      const vKey = (currentConfig && currentConfig.voice && currentConfig.voice.activeVoice) || 'fr_FR-siwis-medium';
      const ls = Number((currentConfig && currentConfig.voice && currentConfig.voice.lengthScale) || 1.0);
      rb.textContent = 'Synthèse…';
      const vr = await window.iaLocale.previewVoice(vKey, finalTxt.slice(0, 600), ls);
      rb.textContent = 'Lire à voix haute';
      if (!vr.ok) return showToast(vr.error);
      new Audio(vr.dataUrl).play().catch(() => {});
    });
    act.appendChild(rb);
    prev.appendChild(act);
  }
  if (privateGuardianTurn) {
    currentChat.messages.pop();
    currentChat.title = guardianPriorTitle;
    document.getElementById('chat-current-title').textContent = guardianPriorTitle;
    privateGuardianTurn = false;
    activeStreamEl = null;
    const banner = document.createElement('span');
    banner.className = 'badge info';
    banner.textContent = 'Coffre · réponse temporaire non enregistrée';
    prev.append(banner);
    document.getElementById('chat-meta').textContent = 'Réponse temporaire (coffre local)';
    return;
  }
  currentChat.messages.push({ role: 'assistant', content: finalTxt });
  activeStreamEl = null;
  document.getElementById('chat-meta').textContent = res.localDiagnostic
    ? 'Diagnostic local • mesures réelles'
    : res.aborted
    ? 'Génération interrompue.'
    : (res.intelligence
      ? `${res.intelligence.requestedMode === 'autopilot' ? 'Autopilot' : 'Swarm'} · ${(res.intelligence.models && res.intelligence.models.length) || 0} modèle(s) · ${res.tokens ?? '—'} tokens · ${res.elapsedSec} s`
      : `${res.tokens} tokens en ${res.elapsedSec} s (${res.tokPerSec || '—'} tok/s)`);

  const saved = await window.iaLocale.saveChat({ ...currentChat, model: res.model });
  currentChat.id = saved.id;
  loadChats();
  if (typeof maybeSuggestMemoryFromText === 'function') {
    maybeSuggestMemoryFromText(userText);
  }
  const autoSpeak = document.getElementById('chat-auto-speak') && document.getElementById('chat-auto-speak').checked;
  if ((chatAv.liveMode || autoSpeak) && !res.aborted) {
    if (chatAv.streamSpokenCount > 0) {
      const tail = cleanSentenceForTts(chatAv.streamSpeechBuf);
      chatAv.streamSpeechBuf = '';
      if (tail) enqueueChatTtsSentence(tail);
    } else if (finalTxt) {
      speakChatReply(finalTxt);
    }
  } else if (chatAv.liveMode && !chatAv.playingTts && !chatAv.ttsQueue.length) {
    chatAv.liveCooldownUntil = Date.now() + 300;
    setLiveHud('listening', 'En direct — À l’écoute…', 'Parlez naturellement · parlez pour interrompre');
  }
});

// ---------------------------------------------------------------------------
// Chat IA — Communication audio/visuelle & Pilotage audio Windows
// ---------------------------------------------------------------------------
const chatAv = {
  stream: null,
  audioCtx: null,
  analyser: null,
  meterRaf: null,
  micRecorder: null,
  micChunks: [],
  micStream: null,
  ttsQueue: [],
  playingTts: false,
  ttsAudio: null,
  gestureEngine: null,
  osdTimer: null,
  vadEnabled: false,
  vadRecorder: null,
  vadChunks: [],
  vadSpeechStart: 0,
  vadLastVoiceAt: 0,
  vadBusy: false,
  // Mode Direct (conversation vocale temps réel + streaming TTS + barge-in)
  liveMode: false,
  liveAudioStream: null,
  liveAudioCtx: null,
  liveAnalyser: null,
  liveRaf: null,
  liveRecorder: null,
  liveChunks: [],
  liveSpeechStart: 0,
  liveLastVoiceAt: 0,
  liveCooldownUntil: 0,
  bargeInSince: 0,
  streamSpeechBuf: '',
  streamSpokenCount: 0,
  ttsPrefetch: null,
  ttsGenId: 0,
  // Mode Veille « Dis Orvion »
  wakeMode: false,
  wakeArmed: false,
  wakeArmedUntil: 0,
  wakeAudioStream: null,
  wakeAudioCtx: null,
  wakeAnalyser: null,
  wakeRaf: null,
  wakeRecorder: null,
  wakeChunks: [],
  wakeSpeechStart: 0,
  wakeLastVoiceAt: 0,
  // Reconnaissance faciale connectée au Chat IA
  activeFace: null,
  faceTimer: null,
  faceInitTimer: null,
  faceBusy: false,
  // Capture WAV 16 kHz adaptative + pre-roll
  camVadCapture: null,
  micManualCapture: null,
  liveCapture: null,
  wakeCapture: null,
};

function getWakeReplyGreeting() {
  const st = (currentConfig && currentConfig.style) || {};
  if (st.language === 'en') return "Yes, I'm listening!";
  if (st.addressForm === 'vous') return 'Oui, je vous écoute !';
  return "Oui, je t'écoute !";
}

function playWakeChime() {
  try {
    const ctx = chatAv.wakeAudioCtx || chatAv.liveAudioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, now);
    osc.frequency.setValueAtTime(880, now + 0.08);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.23);
  } catch { /* non-blocking */ }
}

function setLiveHud(mode, label, hint) {
  const orb = document.getElementById('live-orb');
  const lbl = document.getElementById('live-state-label');
  const h = document.getElementById('live-hint');
  if (orb) orb.className = `live-orb ${mode || 'listening'}`;
  if (lbl && label) lbl.textContent = label;
  if (h && hint) h.textContent = hint;
}

function cleanSentenceForTts(raw) {
  return String(raw || '')
    .replace(/```[\s\S]*?```/g, ' (bloc de code omis) ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/[#*_>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function popReadySentences(buffer) {
  const src = String(buffer || '');
  const sentences = [];
  let rest = src;
  const re = /^([\s\S]*?[.!?…])(?:\s+|$)/;
  while (true) {
    const m = rest.match(re);
    if (!m) break;
    const candidate = cleanSentenceForTts(m[1]);
    // Éviter de découper des abréviations trop courtes
    if (candidate.length < 18 && rest.length < 120) break;
    if (candidate) sentences.push(candidate.slice(0, 360));
    rest = rest.slice(m[0].length);
  }
  return { sentences, rest };
}

function showChatGestureOsd(label) {
  const osd = document.getElementById('chat-gesture-osd');
  if (!osd) return;
  osd.textContent = label;
  osd.classList.remove('hidden');
  clearTimeout(chatAv.osdTimer);
  chatAv.osdTimer = setTimeout(() => osd.classList.add('hidden'), 1800);
}

function stopChatAudio() {
  chatAv.ttsGenId += 1;
  chatAv.ttsQueue = [];
  chatAv.ttsPrefetch = null;
  chatAv.playingTts = false;
  if (chatAv.ttsAudio) {
    chatAv.ttsAudio.pause();
    chatAv.ttsAudio = null;
  }
  const stopBtn = document.getElementById('btn-chat-audio-stop');
  if (stopBtn) stopBtn.classList.add('hidden');
}

function splitForTts(text, maxChunk = 340, maxChunks = 4) {
  const clean = String(text || '')
    .replace(/```[\s\S]*?```/g, ' (bloc de code omis) ')
    .replace(/[#*_`>~]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean) return [];
  const parts = clean.match(/[^.!?]+[.!?]*/g) || [clean];
  const chunks = [];
  let cur = '';
  for (const p of parts) {
    const piece = p.trim();
    if (!piece) continue;
    if ((cur + ' ' + piece).trim().length <= maxChunk) {
      cur = (cur + ' ' + piece).trim();
    } else {
      if (cur) chunks.push(cur);
      cur = piece.slice(0, maxChunk);
    }
    if (chunks.length >= maxChunks) break;
  }
  if (cur && chunks.length < maxChunks) chunks.push(cur);
  return chunks;
}

function startTtsPrefetch() {
  if (chatAv.ttsPrefetch || !chatAv.ttsQueue.length) return;
  const nextText = chatAv.ttsQueue[0];
  const genId = chatAv.ttsGenId;
  const vKey = (currentConfig && currentConfig.voice && currentConfig.voice.activeVoice) || 'fr_FR-siwis-medium';
  const ls = Number((currentConfig && currentConfig.voice && currentConfig.voice.lengthScale) || 1.0);
  chatAv.ttsPrefetch = {
    genId,
    text: nextText,
    promise: window.iaLocale.previewVoice(vKey, nextText, ls),
  };
}

function enqueueChatTtsSentence(sentence) {
  const clean = cleanSentenceForTts(sentence).slice(0, 360);
  if (!clean) return;
  chatAv.streamSpokenCount += 1;
  chatAv.ttsQueue.push(clean);
  if (!chatAv.playingTts) playNextChatTts();
  else startTtsPrefetch();
}

async function playNextChatTts() {
  if (chatAv.playingTts) return;
  const next = chatAv.ttsQueue.shift();
  const stopBtn = document.getElementById('btn-chat-audio-stop');
  if (!next) {
    if (stopBtn) stopBtn.classList.add('hidden');
    if (chatAv.liveMode && !activeStreamEl) {
      chatAv.liveCooldownUntil = Date.now() + 380;
      setLiveHud('listening', 'En direct — À l’écoute…', 'Parlez naturellement · parlez pour interrompre');
    } else if (chatAv.wakeMode && !activeStreamEl) {
      chatAv.liveCooldownUntil = Date.now() + 380;
      const wakeLabel = (currentConfig && currentConfig.voice && currentConfig.voice.wakeWord) || 'orvion';
      if (chatAv.wakeArmed && Date.now() < chatAv.wakeArmedUntil) {
        setLiveHud('hearing', getWakeReplyGreeting(), 'Posez votre question maintenant…');
      } else {
        setLiveHud('listening', `Veille « ${wakeLabel} » active`, `Dites « ${wakeLabel} » pour me parler`);
      }
    }
    return;
  }
  const genId = chatAv.ttsGenId;
  chatAv.playingTts = true;
  if (stopBtn) stopBtn.classList.remove('hidden');
  if (chatAv.liveMode) setLiveHud('speaking', 'En direct — Orvion parle…', 'Parlez pour interrompre');

  let vrPromise;
  if (chatAv.ttsPrefetch && chatAv.ttsPrefetch.genId === genId && chatAv.ttsPrefetch.text === next) {
    vrPromise = chatAv.ttsPrefetch.promise;
    chatAv.ttsPrefetch = null;
  } else {
    const vKey = (currentConfig && currentConfig.voice && currentConfig.voice.activeVoice) || 'fr_FR-siwis-medium';
    const ls = Number((currentConfig && currentConfig.voice && currentConfig.voice.lengthScale) || 1.0);
    vrPromise = window.iaLocale.previewVoice(vKey, next, ls);
  }
  // Pré-synthétiser la phrase suivante pendant que celle-ci se charge/joue
  startTtsPrefetch();

  const vr = await vrPromise;
  if (!chatAv.playingTts || genId !== chatAv.ttsGenId) return;
  if (!vr || !vr.ok) {
    chatAv.playingTts = false;
    chatAv.ttsQueue = [];
    chatAv.ttsPrefetch = null;
    if (stopBtn) stopBtn.classList.add('hidden');
    if (vr && vr.error) showToast(vr.error);
    if (chatAv.liveMode) setLiveHud('listening', 'En direct — À l’écoute…', 'Démarrez Orvion Sense pour la voix');
    return;
  }
  const audio = new Audio(vr.dataUrl);
  chatAv.ttsAudio = audio;
  const finish = () => {
    if (chatAv.ttsAudio === audio) chatAv.ttsAudio = null;
    if (genId !== chatAv.ttsGenId) return;
    chatAv.playingTts = false;
    playNextChatTts();
  };
  audio.onended = finish;
  audio.onerror = finish;
  audio.play().catch(finish);
}

function speakChatReply(text) {
  stopChatAudio();
  const chunks = splitForTts(text);
  if (!chunks.length) return;
  chatAv.ttsQueue = chunks;
  playNextChatTts();
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const s = String(reader.result || '');
      resolve(s.includes(',') ? s.split(',')[1] : '');
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function getSelectedMicDeviceId() {
  const chatSel = document.getElementById('chat-mic-select');
  if (chatSel && chatSel.value) return chatSel.value;
  return (currentConfig && currentConfig.voice && currentConfig.voice.micDeviceId) || '';
}

function getSelectedVadSensitivity() {
  const el = document.getElementById('voice-vad-sensitivity');
  if (el && el.value) return el.value;
  return (currentConfig && currentConfig.voice && currentConfig.voice.vadSensitivity) || 'normal';
}

function drawChatRmsMeter(rms) {
  const canvas = document.getElementById('chat-av-meter');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const pct = Math.min(1, Number(rms || 0) * 5.2);
  ctx.fillStyle = pct > 0.25 ? '#22c55e' : '#38bdf8';
  ctx.fillRect(0, 0, Math.round(canvas.width * pct), canvas.height);
}

async function populateMicSelectors(selectedId = '') {
  const ids = ['voice-mic-device', 'chat-mic-select'];
  const targetVal = selectedId !== undefined && selectedId !== null
    ? String(selectedId)
    : ((currentConfig && currentConfig.voice && currentConfig.voice.micDeviceId) || '');
  let audioInputs = [];
  try {
    if (navigator.mediaDevices && navigator.mediaDevices.enumerateDevices) {
      const devices = await navigator.mediaDevices.enumerateDevices();
      audioInputs = devices.filter((d) => d.kind === 'audioinput');
    }
  } catch { /* non-fatal */ }

  for (const elId of ids) {
    const sel = document.getElementById(elId);
    if (!sel) continue;
    sel.textContent = '';
    const defOpt = document.createElement('option');
    defOpt.value = '';
    defOpt.textContent = 'Micro par défaut Windows';
    sel.appendChild(defOpt);
    audioInputs.forEach((dev, i) => {
      const opt = document.createElement('option');
      opt.value = dev.deviceId;
      opt.textContent = dev.label || `Microphone ${i + 1}`;
      sel.appendChild(opt);
    });
    if (targetVal && audioInputs.some((d) => d.deviceId === targetVal)) {
      sel.value = targetVal;
    } else {
      sel.value = '';
    }
  }
}

async function transcribeAndSubmitChatBlob(blob, mimeType) {
  const statusEl = document.getElementById('chat-av-status');
  if (statusEl) statusEl.textContent = 'Transcription Whisper CPU…';
  const b64 = await blobToBase64(blob);
  const res = await window.iaLocale.senseTranscribeAudio(b64, mimeType || 'audio/wav');
  if (!res || !res.ok) {
    if (statusEl) statusEl.textContent = (res && res.error) || 'Erreur ASR';
    showToast((res && res.error) || 'Orvion Sense requis pour la dictée vocale.');
    return;
  }
  if (!res.text) {
    if (statusEl) statusEl.textContent = 'Aucune parole détectée.';
    return;
  }
  const modelTag = res.model ? ` · Whisper ${res.model}` : '';
  if (statusEl) statusEl.textContent = `Transcrit en ${res.elapsedMs || 0} ms${modelTag} : « ${res.text.slice(0, 42)} »`;
  if (await tryHandlePendingConfirmation(res.text, { fromVoice: true })) {
    return;
  }
  const input = document.getElementById('chat-input');
  input.value = res.text;
  document.getElementById('chat-form').requestSubmit();
}

async function tryHandlePendingConfirmation(rawText, { fromVoice = false, fromChatSubmit = false } = {}) {
  const clean = String(rawText || '').trim();
  if (!clean) return false;
  if (!activeConfirmResolver && !chatPendingAgent) return false;

  const parsed = await window.iaLocale.chatParseDirective(clean, false);
  const intent = parsed && parsed.confirmIntent;
  if (!intent) return false;

  if (activeConfirmResolver) {
    if (intent === 'approve') {
      const resolveFn = activeConfirmResolver;
      resolveFn(true);
      showToast(`✓ Validé (« ${clean} »)`);
      return true;
    }
    if (intent === 'reject') {
      const resolveFn = activeConfirmResolver;
      resolveFn(false);
      showToast(`✗ Annulé (« ${clean} »)`);
      return true;
    }
    return false;
  }

  if (chatPendingAgent && chatPendingAgent.hasPending()) {
    if (fromVoice || fromChatSubmit) {
      appendMessageBubble('user', clean);
      currentChat.messages.push({ role: 'user', content: clean });
    }
    if (intent === 'approve') {
      await chatPendingAgent.approveNext();
      return true;
    }
    if (intent === 'reject') {
      const norm = clean.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
      if (/\b(annul|stop|arret|cancel|refus)/i.test(norm)) {
        await chatPendingAgent.cancelAll();
      } else {
        await chatPendingAgent.skipNext();
      }
      return true;
    }
    if (intent === 'synthesize') {
      await chatPendingAgent.synthesize();
      return true;
    }
  }

  if (chatPendingAgent && !chatPendingAgent.hasPending() && intent === 'synthesize') {
    if (fromVoice || fromChatSubmit) {
      appendMessageBubble('user', clean);
      currentChat.messages.push({ role: 'user', content: clean });
    }
    await chatPendingAgent.synthesize();
    return true;
  }
  return false;
}

async function toggleChatMic() {
  const btn = document.getElementById('btn-chat-mic');
  if (chatAv.micManualCapture && chatAv.micManualCapture.isManualRecording()) {
    const out = chatAv.micManualCapture.stopManual();
    chatAv.micManualCapture.stop();
    chatAv.micManualCapture = null;
    btn.classList.remove('recording');
    btn.title = window.orvionI18n ? window.orvionI18n.t('chat.mic', 'Dicter au micro') : 'Dicter au micro';
    btn.setAttribute('aria-label', btn.title);
    if (chatAv.micStream) {
      chatAv.micStream.getTracks().forEach((t) => t.stop());
      chatAv.micStream = null;
    }
    if (out && out.blob && out.blob.size > 1000) {
      await transcribeAndSubmitChatBlob(out.blob, 'audio/wav');
    }
    return;
  }
  if (chatAv.micRecorder && chatAv.micRecorder.state === 'recording') {
    chatAv.micRecorder.stop();
    return;
  }
  stopChatAudio();
  try {
    let stream = null;
    let ownsStream = false;
    if (chatAv.stream && chatAv.stream.getAudioTracks().length) {
      stream = new MediaStream(chatAv.stream.getAudioTracks());
    } else if (window.OrvionAudioCapture) {
      stream = await window.OrvionAudioCapture.openMicStream(getSelectedMicDeviceId());
      ownsStream = true;
    } else {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      ownsStream = true;
    }
    chatAv.micStream = ownsStream ? stream : null;

    if (window.OrvionAudioCapture) {
      const cap = window.OrvionAudioCapture.createAdaptiveRecorder({
        stream,
        sensitivity: getSelectedVadSensitivity(),
        preRollMs: 450,
        autoVad: false,
        onLevel: (rms) => drawChatRmsMeter(rms),
      });
      cap.startManual();
      chatAv.micManualCapture = cap;
    } else {
      chatAv.micChunks = [];
      const rec = new MediaRecorder(stream);
      chatAv.micRecorder = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chatAv.micChunks.push(ev.data);
      };
      rec.onstop = async () => {
        btn.classList.remove('recording');
        btn.title = window.orvionI18n ? window.orvionI18n.t('chat.mic', 'Dicter au micro') : 'Dicter au micro';
        btn.setAttribute('aria-label', btn.title);
        if (chatAv.micStream) {
          chatAv.micStream.getTracks().forEach((t) => t.stop());
          chatAv.micStream = null;
        }
        const mime = rec.mimeType || 'audio/webm';
        const blob = new Blob(chatAv.micChunks, { type: mime });
        chatAv.micRecorder = null;
        await transcribeAndSubmitChatBlob(blob, mime);
      };
      rec.start();
    }
    btn.classList.add('recording');
    btn.title = window.orvionI18n ? window.orvionI18n.t('chat.stop', 'Stop') : 'Stop';
    btn.setAttribute('aria-label', btn.title);
    const panel = document.getElementById('chat-av-panel');
    if (panel) panel.classList.remove('hidden');
    populateMicSelectors(getSelectedMicDeviceId());
    const st = document.getElementById('chat-av-status');
    if (st) st.textContent = 'Écoute WAV 16 kHz… cliquez à nouveau pour envoyer.';
  } catch (err) {
    showToast(`Micro indisponible : ${err.message}`);
  }
}

function captureChatCameraFrame() {
  const video = document.getElementById('chat-cam-video');
  const canvas = document.getElementById('chat-cam-canvas');
  if (!video || !canvas || !chatAv.stream || video.readyState < 2 || !video.videoWidth) return null;
  const maxW = 640;
  const scale = Math.min(1, maxW / video.videoWidth);
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.8);
}

function drawChatMeterLoop() {
  if (!chatAv.analyser) return;
  const canvas = document.getElementById('chat-av-meter');
  const ctx = canvas ? canvas.getContext('2d') : null;
  const data = new Uint8Array(chatAv.analyser.fftSize);
  chatAv.analyser.getByteTimeDomainData(data);
  let sum = 0;
  for (let i = 0; i < data.length; i += 1) {
    const v = (data[i] - 128) / 128;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / data.length);
  if (ctx && canvas) {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const pct = Math.min(1, rms * 5.2);
    ctx.fillStyle = pct > 0.25 ? '#22c55e' : '#38bdf8';
    ctx.fillRect(0, 0, Math.round(canvas.width * pct), canvas.height);
  }

  // Mains libres VAD local (uniquement si actif, hors lecture TTS et hors envoi en cours)
  const now = Date.now();
  if (chatAv.vadEnabled && chatAv.stream && !chatAv.playingTts && !chatAv.vadBusy && !activeStreamEl && !chatAv.micRecorder) {
    if (rms >= 0.045) {
      chatAv.vadLastVoiceAt = now;
      if (!chatAv.vadRecorder) {
        const audioOnly = new MediaStream(chatAv.stream.getAudioTracks());
        chatAv.vadChunks = [];
        const rec = new MediaRecorder(audioOnly);
        chatAv.vadRecorder = rec;
        chatAv.vadSpeechStart = now;
        rec.ondataavailable = (ev) => { if (ev.data.size > 0) chatAv.vadChunks.push(ev.data); };
        rec.onstop = async () => {
          const dur = Date.now() - chatAv.vadSpeechStart;
          const mime = rec.mimeType || 'audio/webm';
          const blob = new Blob(chatAv.vadChunks, { type: mime });
          chatAv.vadRecorder = null;
          if (dur >= 550 && blob.size > 1500) {
            chatAv.vadBusy = true;
            try { await transcribeAndSubmitChatBlob(blob, mime); } finally { chatAv.vadBusy = false; }
          }
        };
        rec.start();
        const st = document.getElementById('chat-av-status');
        if (st) st.textContent = 'Mains libres : parole détectée…';
      }
    } else if (chatAv.vadRecorder && now - chatAv.vadLastVoiceAt > 1100) {
      chatAv.vadRecorder.stop();
    }
  }

  chatAv.meterRaf = requestAnimationFrame(drawChatMeterLoop);
}

function stopChatCamera() {
  if (chatAv.meterRaf) { cancelAnimationFrame(chatAv.meterRaf); chatAv.meterRaf = null; }
  if (chatAv.faceInitTimer) { clearTimeout(chatAv.faceInitTimer); chatAv.faceInitTimer = null; }
  if (chatAv.faceTimer) { clearInterval(chatAv.faceTimer); chatAv.faceTimer = null; }
  if (chatAv.camVadCapture) { chatAv.camVadCapture.stop(); chatAv.camVadCapture = null; }
  if (chatAv.vadRecorder && chatAv.vadRecorder.state === 'recording') chatAv.vadRecorder.stop();
  chatAv.vadRecorder = null;
  if (chatAv.gestureEngine) chatAv.gestureEngine.stop();
  if (chatAv.stream) {
    chatAv.stream.getTracks().forEach((t) => t.stop());
    chatAv.stream = null;
  }
  if (chatAv.audioCtx) {
    chatAv.audioCtx.close().catch(() => {});
    chatAv.audioCtx = null;
    chatAv.analyser = null;
  }
  const video = document.getElementById('chat-cam-video');
  if (video) video.srcObject = null;
  const ph = document.getElementById('chat-cam-placeholder');
  if (ph) ph.classList.remove('hidden');
  const btn = document.getElementById('btn-chat-cam');
  if (btn) btn.textContent = window.orvionI18n ? window.orvionI18n.t('chat.camStart', 'Activer caméra') : 'Activer caméra';
  const lookBtn = document.getElementById('btn-chat-look');
  if (lookBtn) lookBtn.disabled = true;
  const faceIdBtn = document.getElementById('btn-chat-face-id');
  if (faceIdBtn) faceIdBtn.disabled = true;
  const faceEnrollBtn = document.getElementById('btn-chat-face-enroll');
  if (faceEnrollBtn) faceEnrollBtn.disabled = true;
  const st = document.getElementById('chat-av-status');
  if (st) st.textContent = 'Caméra inactive';
}

async function toggleChatCamera() {
  if (chatAv.stream) {
    stopChatCamera();
    return;
  }
  try {
    const micId = getSelectedMicDeviceId();
    const audioOpts = window.OrvionAudioCapture
      ? window.OrvionAudioCapture.getAudioConstraints(micId)
      : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 }, audio: audioOpts });
    } catch {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 360 },
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      });
    }
    chatAv.stream = stream;
    const video = document.getElementById('chat-cam-video');
    video.srcObject = stream;
    await video.play().catch(() => {});
    document.getElementById('chat-cam-placeholder').classList.add('hidden');
    document.getElementById('btn-chat-cam').textContent = 'Couper caméra';
    document.getElementById('btn-chat-look').disabled = false;
    const faceIdBtn = document.getElementById('btn-chat-face-id');
    if (faceIdBtn) faceIdBtn.disabled = false;
    const faceEnrollBtn = document.getElementById('btn-chat-face-enroll');
    if (faceEnrollBtn) faceEnrollBtn.disabled = false;
    document.getElementById('chat-av-status').textContent = 'Caméra & micro actifs (100 % local)';
    populateMicSelectors(micId);

    if (window.OrvionAudioCapture && stream.getAudioTracks().length) {
      chatAv.camVadCapture = window.OrvionAudioCapture.createAdaptiveRecorder({
        stream,
        sensitivity: getSelectedVadSensitivity(),
        preRollMs: 450,
        silenceMs: 900,
        minSpeechMs: 420,
        autoVad: true,
        isPaused: () => Boolean(!chatAv.vadEnabled || chatAv.playingTts || chatAv.vadBusy || activeStreamEl || chatAv.micManualCapture || chatAv.micRecorder),
        onLevel: (rms) => drawChatRmsMeter(rms),
        onSpeechStart: () => {
          const st = document.getElementById('chat-av-status');
          if (st) st.textContent = 'Mains libres : parole détectée…';
        },
        onUtterance: async (wavBlob, mime) => {
          chatAv.vadBusy = true;
          try { await transcribeAndSubmitChatBlob(wavBlob, mime); } finally { chatAv.vadBusy = false; }
        },
      });
    } else {
      chatAv.audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = chatAv.audioCtx.createMediaStreamSource(stream);
      chatAv.analyser = chatAv.audioCtx.createAnalyser();
      chatAv.analyser.fftSize = 512;
      src.connect(chatAv.analyser);
      drawChatMeterLoop();
    }

    if (document.getElementById('chat-face-auto') && document.getElementById('chat-face-auto').checked) {
      if (chatAv.faceInitTimer) clearTimeout(chatAv.faceInitTimer);
      chatAv.faceInitTimer = setTimeout(() => {
        chatAv.faceInitTimer = null;
        if (chatAv.stream && document.getElementById('chat-face-auto') && document.getElementById('chat-face-auto').checked) {
          identifyChatFace({ manual: false });
        }
      }, 1200);
    }
    if (chatAv.faceTimer) clearInterval(chatAv.faceTimer);
    chatAv.faceTimer = setInterval(() => {
      if (
        chatAv.stream &&
        document.getElementById('chat-face-auto') &&
        document.getElementById('chat-face-auto').checked &&
        !activeStreamEl &&
        !chatAv.playingTts
      ) {
        identifyChatFace({ manual: false });
      }
    }, 15000);

    if (window.OrvionGestureEngine) {
      if (!chatAv.gestureEngine) {
        const EDGE_OPTICAL_MAP = {
          swipe_right: { action: 'browser_next_tab', label: '🌐 Glisser droite → Onglet suivant' },
          swipe_left: { action: 'browser_prev_tab', label: '🌐 Glisser gauche → Onglet précédent' },
          swipe_up: { action: 'browser_scroll_up', label: '🌐 Glisser haut → Remonter Edge' },
          swipe_down: { action: 'browser_scroll_down', label: '🌐 Glisser bas → Descendre Edge' },
          hand_hold: { action: 'browser_refresh', label: '🌐 Paume haute → Actualiser Edge' },
        };
        chatAv.gestureEngine = new window.OrvionGestureEngine({
          gesturesEnabled: document.getElementById('chat-gestures').checked,
          onGesture: async (g) => {
            const targetEl = document.getElementById('chat-gesture-target');
            const isEdge = Boolean(targetEl && targetEl.value === 'edge');
            const mapped = isEdge && EDGE_OPTICAL_MAP[g.gesture] ? EDGE_OPTICAL_MAP[g.gesture] : g;
            showChatGestureOsd(mapped.label);
            if (!isEdge && mapped.action === 'media_play_pause' && chatAv.playingTts) {
              stopChatAudio();
              return;
            }
            const r = await window.iaLocale.windowsControlAction(mapped.action, '', false);
            if (!r.ok && r.error) showChatGestureOsd(r.error.slice(0, 42));
          },
        });
      }
      chatAv.gestureEngine.start(video, 80);
    }
  } catch (err) {
    showToast(`Caméra / micro inaccessible : ${err.message}`);
  }
}

function updateChatFaceBadge(profile, score) {
  const badge = document.getElementById('chat-face-badge');
  if (!badge) return;
  if (!profile || !profile.name) {
    badge.classList.add('hidden');
    badge.textContent = '';
    return;
  }
  const pct = Number.isFinite(Number(score)) ? `${Math.round(Number(score) * 100)} %` : '—';
  const wsInfo = profile.workspace_id ? ` · espace ${profile.workspace_id}` : '';
  badge.textContent = `👤 ${profile.name}`;
  badge.title = `Personne reconnue : ${profile.name} (similarité ${pct}${wsInfo}) — cliquer pour ré-identifier`;
  badge.classList.remove('hidden');
}

async function identifyChatFace({ manual = false, announceInChat = false } = {}) {
  if (chatAv.faceBusy) return { ok: false, busy: true };
  chatAv.faceBusy = true;
  const statusEl = document.getElementById('chat-av-status');
  try {
    if (!chatAv.stream && manual) {
      const panel = document.getElementById('chat-av-panel');
      if (panel) panel.classList.remove('hidden');
      await toggleChatCamera();
      const video = document.getElementById('chat-cam-video');
      const deadline = Date.now() + 1200;
      while (video && !video.videoWidth && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    const frame = captureChatCameraFrame();
    if (!frame) {
      if (manual && statusEl) statusEl.textContent = 'Caméra inactive ou non prête.';
      return { ok: false, error: 'Caméra inactive ou non prête.' };
    }
    const b64 = frame.includes(',') ? frame.split(',')[1] : '';
    if (!b64) return { ok: false, error: 'Capture caméra vide.' };
    const r = await window.iaLocale.facesIdentify(b64);
    if (!r || !r.ok) {
      if (manual) {
        if (statusEl) statusEl.textContent = (r && r.error) || 'Erreur Orvion Sense';
        showToast((r && r.error) || 'Démarrez Orvion Sense pour la reconnaissance faciale.');
      }
      return { ok: false, error: (r && r.error) || 'Orvion Sense indisponible.' };
    }
    if (!r.face_detected) {
      if (manual && statusEl) statusEl.textContent = 'Aucun visage détecté.';
      return { ok: true, faceDetected: false, matched: false };
    }
    if (r.matched && r.profile) {
      const isNewPerson = !chatAv.activeFace || chatAv.activeFace.id !== r.profile.id;
      chatAv.activeFace = { ...r.profile, score: r.score, identifiedAt: Date.now() };
      updateChatFaceBadge(r.profile, r.score);
      const greet = `Bonjour ${r.profile.name} !`;
      const pct = Math.round((r.score || 0) * 100);
      if (statusEl) statusEl.textContent = `Reconnu : ${r.profile.name} (${pct} %)`;
      showChatGestureOsd(`👤 ${greet}`);
      const wsSel = document.getElementById('workspace-select');
      if (r.profile.workspace_id && wsSel && wsSel.value !== r.profile.workspace_id) {
        await window.iaLocale.workspacesSwitch(r.profile.workspace_id);
        await refreshWorkspaces();
        if (typeof loadKnowledgeTab === 'function') loadKnowledgeTab();
      }
      const autoSpeakOn = Boolean(document.getElementById('chat-auto-speak') && document.getElementById('chat-auto-speak').checked);
      if (manual || announceInChat || (isNewPerson && (chatAv.liveMode || chatAv.wakeMode || autoSpeakOn))) {
        speakChatReply(greet);
      }
      return { ok: true, faceDetected: true, matched: true, profile: r.profile, score: r.score };
    }
    if (manual && statusEl) statusEl.textContent = `Visage inconnu (score max ${Math.round((r.score || 0) * 100)} %).`;
    return { ok: true, faceDetected: true, matched: false, score: r.score || 0 };
  } catch (err) {
    if (manual && statusEl) statusEl.textContent = `Erreur reconnaissance : ${err.message}`;
    return { ok: false, error: err.message };
  } finally {
    chatAv.faceBusy = false;
  }
}

async function enrollChatFace() {
  if (!chatAv.stream) {
    showToast('Activez d’abord la caméra.');
    return;
  }
  const vals = await askForm(
    'Enregistrer votre visage',
    '0 photo stockée — seuls les vecteurs géométriques 478 pts sont enregistrés localement.',
    [{ id: 'name', label: 'Prénom / Nom', placeholder: 'Ex. Alice' }]
  );
  if (!vals || !vals.name || !vals.name.trim()) return;
  const frame = captureChatCameraFrame();
  if (!frame) return showToast('Capture caméra impossible.');
  const b64 = frame.includes(',') ? frame.split(',')[1] : '';
  const wsSel = document.getElementById('workspace-select');
  const wsId = (wsSel && wsSel.value) || '';
  const r = await window.iaLocale.facesEnroll(b64, vals.name.trim(), wsId);
  if (!r || !r.ok) {
    showToast((r && r.error) || 'Échec de l’enregistrement du visage.');
    return;
  }
  chatAv.activeFace = { ...r.face, score: 1, identifiedAt: Date.now() };
  updateChatFaceBadge(r.face, 1);
  const statusEl = document.getElementById('chat-av-status');
  if (statusEl) statusEl.textContent = `Visage enregistré : ${r.face.name} (0 photo stockée)`;
  showToast(`Visage de « ${r.face.name} » enregistré et associé au Chat IA.`);
  if (typeof refreshFacesUi === 'function') refreshFacesUi();
}

async function runInlineChatWeb(userText, url) {
  appendMessageBubble('user', userText);
  currentChat.messages.push({ role: 'user', content: userText });
  const bubble = appendMessageBubble('assistant', `🌐 Connexion à ${url}…`);
  document.getElementById('chat-meta').textContent = 'Lecture Web autorisée…';

  let res = await window.iaLocale.webSummarizePage(url, { authorized: false });
  if (res && res.needsAuthorization) {
    const ok = await askConfirm(
      'Autoriser l’accès Internet',
      `Orvion souhaite consulter « ${res.domain} » (${res.url}). Autoriser cet accès ?`
    );
    if (!ok) {
      const cancelMsg = `Accès Internet annulé pour ${res.domain}.`;
      bubble.textContent = cancelMsg;
      currentChat.messages.push({ role: 'assistant', content: cancelMsg });
      document.getElementById('chat-meta').textContent = 'Accès Web annulé';
      return;
    }
    res = await window.iaLocale.webSummarizePage(url, { authorized: true, alwaysAllow: false });
    if (typeof refreshWebStatusUi === 'function') refreshWebStatusUi();
  }

  if (!res || !res.ok) {
    bubble.className = 'msg error';
    bubble.textContent = (res && res.error) || 'Impossible de lire cette page web.';
    currentChat.messages.pop();
    document.getElementById('chat-meta').textContent = 'Échec lecture Web';
    return;
  }

  const contentText = res.summary || res.text || '';
  const md = `**${res.title || url}**\n_${res.url || url}_\n\n${contentText}`;
  window.renderSafeMarkdown(bubble, md);

  const act = document.createElement('div');
  act.className = 'msg-actions';
  const readBtn = document.createElement('button');
  readBtn.type = 'button';
  readBtn.className = 'md-copy-btn';
  readBtn.textContent = '🔊 Lire à voix haute';
  readBtn.addEventListener('click', () => {
    speakChatReply(`${res.title || ''}. ${contentText.slice(0, 900)}`);
  });
  const idxBtn = document.createElement('button');
  idxBtn.type = 'button';
  idxBtn.className = 'md-copy-btn';
  idxBtn.textContent = '📚 Indexer (RAG)';
  idxBtn.addEventListener('click', async () => {
    const ir = await window.iaLocale.webIndexPage(res);
    if (ir && ir.ok) showToast(`Page « ${res.title} » indexée dans le RAG local.`);
    else showToast((ir && ir.error) || 'Indexation impossible.');
  });
  act.append(readBtn, idxBtn);
  bubble.appendChild(act);

  currentChat.messages.push({ role: 'assistant', content: md });
  const saved = await window.iaLocale.saveChat({ ...currentChat, model: 'web-reader' });
  currentChat.id = saved.id;
  loadChats();
  document.getElementById('chat-meta').textContent = 'Page Web résumée';
  if (chatAv.liveMode || (document.getElementById('chat-auto-speak') && document.getElementById('chat-auto-speak').checked)) {
    speakChatReply(`${res.title || ''}. ${contentText.slice(0, 900)}`);
  }
}

async function runInlineChatAgent(userText, goal) {
  appendMessageBubble('user', userText);
  currentChat.messages.push({ role: 'user', content: userText });

  const box = document.getElementById('chat-messages');
  const empty = box.querySelector('.chat-empty');
  if (empty) empty.remove();

  const card = document.createElement('div');
  card.className = 'msg assistant chat-agent-card';
  const header = document.createElement('div');
  header.className = 'chat-agent-header';
  const titleEl = document.createElement('strong');
  titleEl.textContent = '🤖 Agent supervisé';
  const guardBadge = document.createElement('span');
  guardBadge.className = 'badge warn';
  guardBadge.textContent = 'Validation humaine obligatoire';
  header.append(titleEl, guardBadge);

  const stepsWrap = document.createElement('div');
  stepsWrap.className = 'chat-agent-steps';
  const loading = document.createElement('div');
  loading.className = 'muted small';
  loading.textContent = `Planification des étapes pour : « ${goal} »…`;
  stepsWrap.appendChild(loading);

  card.append(header, stepsWrap);
  box.appendChild(card);
  box.scrollTop = box.scrollHeight;
  document.getElementById('chat-meta').textContent = 'Planification agent…';

  const planRes = await window.iaLocale.agentPlan(goal);
  if (!planRes || !planRes.ok || !Array.isArray(planRes.steps) || !planRes.steps.length) {
    stepsWrap.textContent = '';
    const errDiv = document.createElement('div');
    errDiv.className = 'small';
    errDiv.textContent = (planRes && planRes.error) || 'Aucune étape générée pour cet objectif.';
    stepsWrap.appendChild(errDiv);
    document.getElementById('chat-meta').textContent = 'Planification vide';
    return;
  }

  const inlineSteps = planRes.steps.map((s) => ({ ...s, _state: '', _output: '' }));
  const executedResults = [];

  const getNextPendingIndex = () => inlineSteps.findIndex((s) => !s._state);
  const isVoiceReplyOn = () => Boolean(
    chatAv.liveMode ||
    chatAv.wakeMode ||
    (document.getElementById('chat-auto-speak') && document.getElementById('chat-auto-speak').checked)
  );

  const announceStep = (idx) => {
    if (idx < 0 || !inlineSteps[idx] || !isVoiceReplyOn()) return;
    speakChatReply(`Étape ${idx + 1} : ${inlineSteps[idx].description}. Dites d'accord ou ok pour valider.`);
  };

  let synthBtn = null;
  const doSynthesize = async () => {
    if (synthBtn) {
      synthBtn.disabled = true;
      synthBtn.textContent = 'Synthèse…';
    }
    const sr = await window.iaLocale.agentSynthesize(goal, executedResults);
    if (synthBtn) {
      synthBtn.disabled = false;
      synthBtn.textContent = '📝 Synthétiser dans le chat';
    }
    const summaryText = (sr && sr.summary) || 'Aucune étape exécutée.';
    appendMessageBubble('assistant', summaryText);
    currentChat.messages.push({ role: 'assistant', content: summaryText });
    const saved = await window.iaLocale.saveChat({ ...currentChat, model: 'supervised-agent' });
    currentChat.id = saved.id;
    loadChats();
    if (isVoiceReplyOn()) {
      speakChatReply(summaryText);
    }
  };

  const advanceAfterStep = async () => {
    const nextIdx = getNextPendingIndex();
    if (nextIdx >= 0) {
      document.getElementById('chat-meta').textContent = `Étape ${nextIdx + 1} / ${inlineSteps.length} en attente — dites « d'accord » / « ok »`;
      announceStep(nextIdx);
    } else {
      chatPendingAgent = null;
      document.getElementById('chat-meta').textContent = 'Plan terminé';
      if (executedResults.length > 0) {
        await doSynthesize();
      }
    }
  };

  const executeStepAt = async (idx) => {
    const step = inlineSteps[idx];
    if (!step || step._state) return;
    const r = await window.iaLocale.agentExecuteStep(step, true);
    if (r && r.ok) {
      step._state = 'done';
      step._output = r.output || 'Exécuté.';
      executedResults.push({ tool: step.tool, output: step._output });
      if (r.speak) speakChatReply(r.speak);
    } else {
      step._output = `Erreur : ${(r && r.error) || 'échec'}`;
    }
    renderInlineSteps();
    box.scrollTop = box.scrollHeight;
    if (step._state === 'done') {
      await advanceAfterStep();
    }
  };

  const skipStepAt = async (idx) => {
    const step = inlineSteps[idx];
    if (!step || step._state) return;
    step._state = 'skipped';
    renderInlineSteps();
    await advanceAfterStep();
  };

  const cancelAllSteps = async () => {
    inlineSteps.forEach((s) => { if (!s._state) s._state = 'skipped'; });
    renderInlineSteps();
    chatPendingAgent = null;
    const cancelTxt = 'Actions restantes annulées.';
    appendMessageBubble('assistant', cancelTxt);
    currentChat.messages.push({ role: 'assistant', content: cancelTxt });
    document.getElementById('chat-meta').textContent = 'Plan annulé';
    if (isVoiceReplyOn()) speakChatReply(cancelTxt);
  };

  const renderInlineSteps = () => {
    stepsWrap.textContent = '';
    const nextPendingIdx = getNextPendingIndex();
    inlineSteps.forEach((step, idx) => {
      const sCard = document.createElement('div');
      const isNext = !step._state && idx === nextPendingIdx;
      sCard.className = `agent-step ${step._state || ''} ${isNext ? 'next-pending' : ''}`.trim();
      const sHead = document.createElement('div');
      sHead.className = 'settings-row';
      const sTitle = document.createElement('strong');
      sTitle.textContent = `${idx + 1}. ${step.description}`;
      const sBadge = document.createElement('span');
      sBadge.className = 'badge info';
      sBadge.textContent = `${step.tool} · ${step.risk}`;
      sHead.append(sTitle, sBadge);
      sCard.appendChild(sHead);

      const sArgs = document.createElement('div');
      sArgs.className = 'muted small';
      sArgs.textContent = JSON.stringify(step.args || {});
      sCard.appendChild(sArgs);

      if (step._output) {
        const sOut = document.createElement('div');
        sOut.className = 'small';
        sOut.style.whiteSpace = 'pre-wrap';
        sOut.textContent = step._output;
        sCard.appendChild(sOut);
      }

      if (!step._state) {
        const sRow = document.createElement('div');
        sRow.className = 'service-actions';
        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.className = 'btn btn-sm btn-primary';
        okBtn.textContent = '✅ Valider & exécuter';
        okBtn.addEventListener('click', async () => {
          okBtn.disabled = true;
          await executeStepAt(idx);
          if (!step._state) okBtn.disabled = false;
        });
        const skipBtn = document.createElement('button');
        skipBtn.type = 'button';
        skipBtn.className = 'btn btn-sm btn-ghost';
        skipBtn.textContent = '⏭ Ignorer';
        skipBtn.addEventListener('click', () => skipStepAt(idx));
        sRow.append(okBtn, skipBtn);
        sCard.appendChild(sRow);
      }
      stepsWrap.appendChild(sCard);
    });
  };

  renderInlineSteps();

  const footer = document.createElement('div');
  footer.className = 'chat-agent-footer';
  synthBtn = document.createElement('button');
  synthBtn.type = 'button';
  synthBtn.className = 'btn btn-sm btn-primary';
  synthBtn.textContent = '📝 Synthétiser dans le chat';
  synthBtn.addEventListener('click', doSynthesize);
  const voiceHint = document.createElement('span');
  voiceHint.className = 'muted small';
  voiceHint.textContent = "Dites ou tapez « d'accord » / « ok » pour valider l'étape suivante, « ignore » pour passer, ou « synthétise ».";
  footer.append(synthBtn, voiceHint);
  card.appendChild(footer);
  box.scrollTop = box.scrollHeight;

  chatPendingAgent = {
    hasPending: () => getNextPendingIndex() >= 0,
    approveNext: () => executeStepAt(getNextPendingIndex()),
    skipNext: () => skipStepAt(getNextPendingIndex()),
    cancelAll: () => cancelAllSteps(),
    synthesize: () => doSynthesize(),
  };

  document.getElementById('chat-meta').textContent = `Plan prêt (${inlineSteps.length} étape(s)) — dites « d'accord » / « ok » ou validez`;
  announceStep(0);
}

document.getElementById('btn-chat-av-toggle').addEventListener('click', () => {
  const panel = document.getElementById('chat-av-panel');
  panel.classList.toggle('hidden');
  const open = !panel.classList.contains('hidden');
  const avBtn = document.getElementById('btn-chat-av-toggle');
  if (avBtn) avBtn.classList.toggle('active', open);
  const rpBtn = document.getElementById('btn-win-rightpanel');
  if (rpBtn) rpBtn.classList.toggle('active', open);
  if (open) populateMicSelectors(getSelectedMicDeviceId());
});
const winRightPanelBtn = document.getElementById('btn-win-rightpanel');
if (winRightPanelBtn) {
  winRightPanelBtn.addEventListener('click', () => {
    const chatTab = document.getElementById('tab-chat');
    const panel = document.getElementById('chat-av-panel');
    if (!chatTab || !panel) return;
    if (!chatTab.classList.contains('active')) {
      activateTab('chat');
      panel.classList.remove('hidden');
    } else {
      panel.classList.toggle('hidden');
    }
    const open = !panel.classList.contains('hidden');
    winRightPanelBtn.classList.toggle('active', open);
    const avBtn = document.getElementById('btn-chat-av-toggle');
    if (avBtn) avBtn.classList.toggle('active', open);
    if (open) populateMicSelectors(getSelectedMicDeviceId());
  });
}
const chatMoreBtn = document.getElementById('btn-chat-more');
if (chatMoreBtn) chatMoreBtn.addEventListener('click', () => { if (typeof openCmdPalette === 'function') openCmdPalette(); });
const chatRefreshBtn = document.getElementById('btn-chat-refresh');
if (chatRefreshBtn) chatRefreshBtn.addEventListener('click', () => refreshStatus(true));
document.getElementById('chat-mic-select').addEventListener('change', async (e) => {
  const micDeviceId = e.target.value || '';
  const voiceSel = document.getElementById('voice-mic-device');
  if (voiceSel) voiceSel.value = micDeviceId;
  if (!currentConfig.voice) currentConfig.voice = {};
  currentConfig.voice.micDeviceId = micDeviceId;
  await window.iaLocale.saveConfig({ voice: { ...currentConfig.voice, micDeviceId } });
  showToast('Microphone mémorisé pour la dictée, le Direct et la veille.');
});
document.getElementById('btn-chat-audio-stop').addEventListener('click', stopChatAudio);
document.getElementById('btn-chat-mic').addEventListener('click', toggleChatMic);
document.getElementById('btn-chat-cam').addEventListener('click', toggleChatCamera);
document.getElementById('btn-chat-face-id').addEventListener('click', () => identifyChatFace({ manual: true }));
document.getElementById('btn-chat-face-enroll').addEventListener('click', enrollChatFace);
document.getElementById('chat-face-badge').addEventListener('click', () => {
  if (chatAv.stream) {
    identifyChatFace({ manual: true });
  } else {
    chatAv.activeFace = null;
    updateChatFaceBadge(null);
    showToast('Badge de reconnaissance réinitialisé (activez la caméra pour ré-identifier).');
  }
});
document.getElementById('chat-face-auto').addEventListener('change', (e) => {
  const st = document.getElementById('chat-av-status');
  if (st) st.textContent = e.target.checked ? 'Reconnaissance auto activée' : 'Reconnaissance auto coupée';
  if (e.target.checked && chatAv.stream) identifyChatFace({ manual: false });
});
document.getElementById('btn-chat-look').addEventListener('click', () => {
  const frame = captureChatCameraFrame();
  if (!frame) return showToast('Activez d’abord la caméra.');
  pendingImages.push({ name: 'camera.jpg', dataUrl: frame });
  renderPendingImages();
  const inp = document.getElementById('chat-input');
  if (!inp.value.trim()) inp.value = 'Décris brièvement ce que tu vois sur la caméra.';
  document.getElementById('chat-form').requestSubmit();
});
document.getElementById('chat-gestures').addEventListener('change', (e) => {
  if (chatAv.gestureEngine) chatAv.gestureEngine.setGesturesEnabled(e.target.checked);
  showChatGestureOsd(e.target.checked ? 'Gestes activés' : 'Gestes coupés');
});
document.getElementById('chat-handsfree').addEventListener('change', async (e) => {
  chatAv.vadEnabled = e.target.checked;
  if (e.target.checked && !chatAv.stream) {
    await toggleChatCamera();
  }
  const st = document.getElementById('chat-av-status');
  if (st) st.textContent = e.target.checked ? 'Mains libres VAD actif' : 'Mains libres coupé';
});
document.querySelectorAll('#chat-audio-ctrl [data-win-act]').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const act = btn.dataset.winAct;
    const r = await window.iaLocale.windowsControlAction(act, '', false);
    if (r && r.ok) {
      const msg = r.spoken_reply || r.message || act;
      showChatGestureOsd(msg);
      if (act === 'pc_status') {
        appendMessageBubble('assistant', msg);
        if (chatAv.liveMode || chatAv.wakeMode || (document.getElementById('chat-auto-speak') && document.getElementById('chat-auto-speak').checked)) {
          speakChatReply(msg);
        }
      }
    } else {
      showToast((r && r.error) || 'Démarrez Orvion Sense pour piloter l’audio Windows.');
    }
  });
});
const voiceHelpBtn = document.getElementById('btn-chat-voice-help');
if (voiceHelpBtn) {
  voiceHelpBtn.addEventListener('click', () => {
    if(lastStatusPlatform==='darwin'){appendMessageBubble('assistant','**Commandes natives macOS** : Monte / baisse / coupe le son, ouvre Edge, état du Mac. Activez volontairement Pilotage audio pour utiliser les commandes écrites ou vocales. Gestes et touches média restent désactivés dans cette préversion.');return;}
    const helpMd = [
      '**Commandes vocales & écrites — PC, Windows & Edge**',
      '- **Système** : *« État du PC »*, *« Recherche Windows »*, *« Paramètres rapides »*, *« Notifications Windows »*, *« Capture d\'écran »*, *« Historique presse-papiers »*, *« Panneau émojis »*',
      '- **Fenêtres & Bureaux** : *« Vue des tâches »*, *« Nouveau bureau virtuel »*, *« Bureau suivant / précédent »*, *« Fenêtre à gauche / droite »*, *« Agrandis / Réduis la fenêtre »*, *« Affiche le bureau »*, *« Ferme la fenêtre »* *(confirmation)*',
      '- **Apps & Dossiers** : *« Ouvre Calculatrice / Bloc-notes / Paint / Explorateur / Téléchargements / Documents / Outlook classique / Word / Excel / PowerPoint / Chrome / Firefox / Terminal / Gestionnaire des tâches / Paramètres Son / Bluetooth / Wi-Fi / Microsoft Store »*',
      '- **Agent supervisé** : *« Prépare un plan pour… »* → étapes proposées, validation avant exécution.',
      '- **Classement local** : *« Classe mes fichiers »* → choisissez le dossier, contrôlez l’aperçu, confirmez les copies. Aucun original supprimé ou déplacé.',
      '- **Édition & Clavier** : *« Copie »*, *« Colle »*, *« Coupe »*, *« Ctrl Z »*, *« Ctrl Y »*, *« Sélectionne tout »*, *« Sauvegarde »*, *« Appuie sur Entrée / Échap »*, *« Tape au clavier <texte> »* (écritures et actions sensibles à confirmer).',
      '- **Audio & Modes** : *« Monte / Baisse / Coupe le son »*, *« Pause / Lecture / Suivant / Précédent »*, *« Active le mode veille »*, *« Active Minority Report »*',
      '- **Microsoft Edge** : *« Ouvre Edge »*, *« Cherche sur Edge <requête> »*, *« Va sur wikipedia / youtube / github »*, *« Nouvel onglet »*, *« Ferme l\'onglet »*, *« Onglet suivant / précédent »*, *« Page précédente / suivante »*, *« Actualise »*, *« Descends / Remonte »*, *« Lis la page dans Edge »*',
      '- **Alimentation (confirmation obligatoire)** : *« Verrouille le PC »*, *« Mets le PC en veille »*, *« Redémarre le PC »*, *« Éteins le PC »* → répondez *« d\'accord »* / *« ok »* ou *« non »*.',
    ].join('\n');
    appendMessageBubble('assistant', helpMd);
  });
}
function interruptLiveConversation() {
  if (activeStreamEl) {
    window.iaLocale.chatStreamAbort();
  }
  stopChatAudio();
  chatAv.streamSpeechBuf = '';
  chatAv.bargeInSince = 0;
  chatAv.liveCooldownUntil = 0;
  if (chatAv.liveMode) {
    setLiveHud('listening', 'En direct — Interrompu, à l’écoute…', 'Parlez naturellement');
  }
}

function liveLoop() {
  if (!chatAv.liveMode || !chatAv.liveAnalyser) return;
  const data = new Uint8Array(chatAv.liveAnalyser.fftSize);
  chatAv.liveAnalyser.getByteTimeDomainData(data);
  let sum = 0;
  for (let i = 0; i < data.length; i += 1) {
    const v = (data[i] - 128) / 128;
    sum += v * v;
  }
  const rms = Math.sqrt(sum / data.length);
  const canvas = document.getElementById('chat-av-meter');
  if (canvas && !chatAv.analyser) {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const pct = Math.min(1, rms * 5.2);
    ctx.fillStyle = pct > 0.25 ? '#22c55e' : '#38bdf8';
    ctx.fillRect(0, 0, Math.round(canvas.width * pct), canvas.height);
  }

  const now = Date.now();
  const isBusySpeaking = Boolean(chatAv.playingTts || activeStreamEl);

  // Interruption naturelle (barge-in) : voix soutenue >= 220 ms pendant qu'Orvion parle/génère
  if (isBusySpeaking && !chatAv.liveRecorder) {
    if (rms >= 0.095) {
      if (!chatAv.bargeInSince) chatAv.bargeInSince = now;
      else if (now - chatAv.bargeInSince >= 220) {
        interruptLiveConversation();
      }
    } else {
      chatAv.bargeInSince = 0;
    }
    chatAv.liveRaf = requestAnimationFrame(liveLoop);
    return;
  }

  // Tour de parole VAD continu avec annulation d'écho
  if (!chatAv.vadBusy && !activeStreamEl && !chatAv.playingTts && !chatAv.micRecorder && now >= chatAv.liveCooldownUntil) {
    if (rms >= 0.042) {
      chatAv.liveLastVoiceAt = now;
      if (!chatAv.liveRecorder && chatAv.liveAudioStream) {
        chatAv.liveChunks = [];
        const rec = new MediaRecorder(chatAv.liveAudioStream);
        chatAv.liveRecorder = rec;
        chatAv.liveSpeechStart = now;
        rec.ondataavailable = (ev) => { if (ev.data.size > 0) chatAv.liveChunks.push(ev.data); };
        rec.onstop = async () => {
          const dur = Date.now() - chatAv.liveSpeechStart;
          const mime = rec.mimeType || 'audio/webm';
          const blob = new Blob(chatAv.liveChunks, { type: mime });
          chatAv.liveRecorder = null;
          if (!chatAv.liveMode) return;
          if (dur >= 450 && blob.size > 1400) {
            chatAv.vadBusy = true;
            setLiveHud('thinking', 'En direct — Transcription & réflexion…', 'Parlez pour interrompre');
            try {
              await transcribeAndSubmitChatBlob(blob, mime);
            } finally {
              chatAv.vadBusy = false;
              if (chatAv.liveMode && !chatAv.playingTts && !activeStreamEl) {
                setLiveHud('listening', 'En direct — À l’écoute…', 'Parlez naturellement · parlez pour interrompre');
              }
            }
          } else if (chatAv.liveMode) {
            setLiveHud('listening', 'En direct — À l’écoute…', 'Parlez naturellement · parlez pour interrompre');
          }
        };
        rec.start();
        setLiveHud('hearing', 'En direct — Vous parlez…', 'Relâchez / silence pour envoyer');
      }
    } else if (chatAv.liveRecorder && (now - chatAv.liveLastVoiceAt > 950 || now - chatAv.liveSpeechStart > 18000)) {
      chatAv.liveRecorder.stop();
    }
  }

  chatAv.liveRaf = requestAnimationFrame(liveLoop);
}

function stopLiveConversation() {
  chatAv.liveMode = false;
  if (chatAv.liveRaf) { cancelAnimationFrame(chatAv.liveRaf); chatAv.liveRaf = null; }
  if (chatAv.liveCapture) { chatAv.liveCapture.stop(); chatAv.liveCapture = null; }
  if (chatAv.liveRecorder && chatAv.liveRecorder.state === 'recording') chatAv.liveRecorder.stop();
  chatAv.liveRecorder = null;
  if (chatAv.liveAudioStream) {
    chatAv.liveAudioStream.getTracks().forEach((t) => t.stop());
    chatAv.liveAudioStream = null;
  }
  if (chatAv.liveAudioCtx) {
    chatAv.liveAudioCtx.close().catch(() => {});
    chatAv.liveAudioCtx = null;
    chatAv.liveAnalyser = null;
  }
  stopChatAudio();
  const bar = document.getElementById('chat-live-bar');
  if (bar) bar.classList.add('hidden');
  const btn = document.getElementById('btn-chat-live');
  if (btn) {
    btn.classList.remove('recording');
    btn.title = window.orvionI18n ? window.orvionI18n.t('chat.live', 'Direct') : 'Direct';
    btn.setAttribute('aria-label', btn.title);
  }
}

async function startLiveConversation() {
  if (chatAv.liveMode) {
    stopLiveConversation();
    return;
  }
  if (chatAv.wakeMode) stopChatWakeMode();
  try {
    // Vérifier / démarrer Orvion Sense automatiquement si arrêté
    const st = await window.iaLocale.getStatus(false);
    const senseUp = Boolean(st && st.services && st.services.orvionSense && st.services.orvionSense.up);
    if (!senseUp) {
      showToast('Démarrage d’Orvion Sense pour le mode Direct…');
      await window.iaLocale.serviceAction('orvionSense', 'start');
    }
    const stream = window.OrvionAudioCapture
      ? await window.OrvionAudioCapture.openMicStream(getSelectedMicDeviceId())
      : await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    chatAv.liveAudioStream = stream;
    chatAv.liveMode = true;
    chatAv.liveCooldownUntil = Date.now() + 250;
    chatAv.bargeInSince = 0;

    const autoChk = document.getElementById('chat-auto-speak');
    if (autoChk) { autoChk.checked = true; if (window.orvionWorkspace) window.orvionWorkspace.syncModes(); }
    document.getElementById('chat-live-bar').classList.remove('hidden');
    const btn = document.getElementById('btn-chat-live');
    if (btn) {
      btn.classList.add('recording');
      btn.title = window.orvionI18n ? window.orvionI18n.t('chat.liveStop', 'Quitter le direct') : 'Quitter le direct';
      btn.setAttribute('aria-label', btn.title);
    }
    setLiveHud('listening', 'En direct — À l’écoute…', 'Parlez naturellement · parlez pour interrompre');

    if (window.OrvionAudioCapture) {
      chatAv.liveCapture = window.OrvionAudioCapture.createAdaptiveRecorder({
        stream,
        sensitivity: getSelectedVadSensitivity(),
        preRollMs: 450,
        silenceMs: 800,
        minSpeechMs: 360,
        maxSpeechMs: 18000,
        autoVad: true,
        isPaused: () => Boolean(chatAv.playingTts || activeStreamEl || chatAv.vadBusy || chatAv.micManualCapture || chatAv.micRecorder || Date.now() < chatAv.liveCooldownUntil),
        onBargeIn: () => {
          if (chatAv.playingTts || activeStreamEl) interruptLiveConversation();
        },
        onLevel: (rms) => {
          if (!chatAv.camVadCapture) drawChatRmsMeter(rms);
        },
        onSpeechStart: () => {
          setLiveHud('hearing', 'En direct — Vous parlez…', 'Silence pour envoyer');
        },
        onUtterance: async (wavBlob, mime) => {
          if (!chatAv.liveMode) return;
          chatAv.vadBusy = true;
          setLiveHud('thinking', 'En direct — Transcription & réflexion…', 'Parlez pour interrompre');
          try {
            await transcribeAndSubmitChatBlob(wavBlob, mime);
          } finally {
            chatAv.vadBusy = false;
            if (chatAv.liveMode && !chatAv.playingTts && !activeStreamEl) {
              setLiveHud('listening', 'En direct — À l’écoute…', 'Parlez naturellement · parlez pour interrompre');
            }
          }
        },
      });
    } else {
      chatAv.liveAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = chatAv.liveAudioCtx.createMediaStreamSource(stream);
      chatAv.liveAnalyser = chatAv.liveAudioCtx.createAnalyser();
      chatAv.liveAnalyser.fftSize = 512;
      src.connect(chatAv.liveAnalyser);
      liveLoop();
    }
  } catch (err) {
    stopLiveConversation();
    showToast(`Mode Direct impossible : ${err.message}`);
  }
}

function stopChatWakeMode() {
  chatAv.wakeMode = false;
  chatAv.wakeArmed = false;
  if (chatAv.wakeRaf) { cancelAnimationFrame(chatAv.wakeRaf); chatAv.wakeRaf = null; }
  if (chatAv.wakeCapture) { chatAv.wakeCapture.stop(); chatAv.wakeCapture = null; }
  if (chatAv.wakeRecorder && chatAv.wakeRecorder.state === 'recording') chatAv.wakeRecorder.stop();
  chatAv.wakeRecorder = null;
  if (chatAv.wakeAudioStream) {
    chatAv.wakeAudioStream.getTracks().forEach((t) => t.stop());
    chatAv.wakeAudioStream = null;
  }
  if (chatAv.wakeAudioCtx) {
    chatAv.wakeAudioCtx.close().catch(() => {});
    chatAv.wakeAudioCtx = null;
    chatAv.wakeAnalyser = null;
  }
  if (!chatAv.liveMode) {
    const bar = document.getElementById('chat-live-bar');
    if (bar) bar.classList.add('hidden');
  }
  const btn = document.getElementById('btn-chat-wake');
  if (btn) {
    btn.classList.remove('recording');
    const title = window.orvionI18n ? window.orvionI18n.t('chat.wakeTitle', 'Dites « Orvion » pour qu’il vous réponde à la voix') : 'Dites « Orvion » pour qu’il vous réponde à la voix';
    btn.title = title;
    btn.setAttribute('aria-label', title);
  }
}

function wakeLoop() {
  if (!chatAv.wakeMode || !chatAv.wakeAnalyser) return;
  const now = Date.now();
  const wakeLabel = (currentConfig && currentConfig.voice && currentConfig.voice.wakeWord) || 'orvion';
  if (chatAv.wakeArmed && now > chatAv.wakeArmedUntil) {
    chatAv.wakeArmed = false;
    setLiveHud('listening', `Veille « ${wakeLabel} » active`, `Dites « ${wakeLabel} » pour me parler`);
  }

  const busy = chatAv.playingTts || activeStreamEl || chatAv.vadBusy || now < chatAv.liveCooldownUntil;
  if (!busy) {
    const data = new Uint8Array(chatAv.wakeAnalyser.fftSize);
    chatAv.wakeAnalyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i += 1) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / data.length);
    if (rms >= 0.036) {
      chatAv.wakeLastVoiceAt = now;
      if (!chatAv.wakeRecorder && chatAv.wakeAudioStream) {
        chatAv.wakeChunks = [];
        const rec = new MediaRecorder(chatAv.wakeAudioStream);
        chatAv.wakeRecorder = rec;
        chatAv.wakeSpeechStart = now;
        rec.ondataavailable = (ev) => { if (ev.data.size > 0) chatAv.wakeChunks.push(ev.data); };
        rec.onstop = async () => {
          const dur = Date.now() - chatAv.wakeSpeechStart;
          const mime = rec.mimeType || 'audio/webm';
          const blob = new Blob(chatAv.wakeChunks, { type: mime });
          chatAv.wakeRecorder = null;
          if (!chatAv.wakeMode || dur < 380 || blob.size < 1200) return;

          chatAv.vadBusy = true;
          try {
            if (chatAv.wakeArmed && Date.now() < chatAv.wakeArmedUntil) {
              chatAv.wakeArmed = false;
              setLiveHud('thinking', 'Traitement de votre demande…', '');
              await transcribeAndSubmitChatBlob(blob, mime);
              return;
            }
            const b64 = await blobToBase64(blob);
            const res = await window.iaLocale.senseWakeCheck(b64, mime, wakeLabel);
            if (res && res.ok && res.triggered) {
              playWakeChime();
              if (res.command && res.command.trim()) {
                setLiveHud('thinking', `« ${wakeLabel} » — Réflexion…`, res.command.trim().slice(0, 48));
                const inp = document.getElementById('chat-input');
                inp.value = res.command.trim();
                document.getElementById('chat-form').requestSubmit();
              } else {
                const greet = getWakeReplyGreeting();
                chatAv.wakeArmed = true;
                chatAv.wakeArmedUntil = Date.now() + 18000;
                appendMessageBubble('assistant', greet);
                setLiveHud('hearing', greet, 'Posez votre question maintenant…');
                speakChatReply(greet);
              }
            }
          } finally {
            chatAv.vadBusy = false;
          }
        };
        rec.start();
      }
    } else if (chatAv.wakeRecorder && (now - chatAv.wakeLastVoiceAt > 850 || now - chatAv.wakeSpeechStart > 7000)) {
      chatAv.wakeRecorder.stop();
    }
  }
  chatAv.wakeRaf = requestAnimationFrame(wakeLoop);
}

async function startChatWakeMode() {
  if (chatAv.wakeMode) {
    stopChatWakeMode();
    return;
  }
  if (chatAv.liveMode) stopLiveConversation();
  try {
    const st = await window.iaLocale.getStatus(false);
    const senseUp = Boolean(st && st.services && st.services.orvionSense && st.services.orvionSense.up);
    if (!senseUp) {
      showToast('Démarrage d’Orvion Sense pour « Dis Orvion »…');
      await window.iaLocale.serviceAction('orvionSense', 'start');
    }
    const stream = window.OrvionAudioCapture
      ? await window.OrvionAudioCapture.openMicStream(getSelectedMicDeviceId())
      : await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    chatAv.wakeAudioStream = stream;
    chatAv.wakeMode = true;
    chatAv.wakeArmed = false;
    chatAv.liveCooldownUntil = Date.now() + 250;

    const autoChk = document.getElementById('chat-auto-speak');
    if (autoChk) { autoChk.checked = true; if (window.orvionWorkspace) window.orvionWorkspace.syncModes(); }
    const wakeLabel = (currentConfig && currentConfig.voice && currentConfig.voice.wakeWord) || 'orvion';
    document.getElementById('chat-live-bar').classList.remove('hidden');
    const btn = document.getElementById('btn-chat-wake');
    if (btn) {
      btn.classList.add('recording');
      const activeTitle = `Veille « ${wakeLabel} » active`;
      btn.title = activeTitle;
      btn.setAttribute('aria-label', activeTitle);
    }
    setLiveHud('listening', `Veille « ${wakeLabel} » active`, `Dites « ${wakeLabel} » pour qu’il vous réponde`);

    if (window.OrvionAudioCapture) {
      chatAv.wakeCapture = window.OrvionAudioCapture.createAdaptiveRecorder({
        stream,
        sensitivity: getSelectedVadSensitivity(),
        preRollMs: 450,
        silenceMs: 750,
        minSpeechMs: 300,
        maxSpeechMs: 7000,
        autoVad: true,
        isPaused: () => {
          const curWake = (currentConfig && currentConfig.voice && currentConfig.voice.wakeWord) || 'orvion';
          if (chatAv.wakeArmed && Date.now() > chatAv.wakeArmedUntil) {
            chatAv.wakeArmed = false;
            setLiveHud('listening', `Veille « ${curWake} » active`, `Dites « ${curWake} » pour me parler`);
          }
          return Boolean(chatAv.playingTts || activeStreamEl || chatAv.vadBusy || chatAv.micManualCapture || chatAv.micRecorder || Date.now() < chatAv.liveCooldownUntil);
        },
        onUtterance: async (wavBlob, mime) => {
          if (!chatAv.wakeMode) return;
          const curWake = (currentConfig && currentConfig.voice && currentConfig.voice.wakeWord) || 'orvion';
          chatAv.vadBusy = true;
          try {
            if (chatAv.wakeArmed && Date.now() < chatAv.wakeArmedUntil) {
              chatAv.wakeArmed = false;
              setLiveHud('thinking', 'Traitement de votre demande…', '');
              await transcribeAndSubmitChatBlob(wavBlob, mime);
              return;
            }
            const b64 = await blobToBase64(wavBlob);
            const res = await window.iaLocale.senseWakeCheck(b64, mime, curWake);
            if (res && res.ok && res.triggered) {
              playWakeChime();
              if (res.command && res.command.trim()) {
                setLiveHud('thinking', `« ${curWake} » — Réflexion…`, res.command.trim().slice(0, 48));
                const inp = document.getElementById('chat-input');
                inp.value = res.command.trim();
                document.getElementById('chat-form').requestSubmit();
              } else {
                const greet = getWakeReplyGreeting();
                chatAv.wakeArmed = true;
                chatAv.wakeArmedUntil = Date.now() + 18000;
                appendMessageBubble('assistant', greet);
                setLiveHud('hearing', greet, 'Posez votre question maintenant…');
                speakChatReply(greet);
              }
            }
          } finally {
            chatAv.vadBusy = false;
          }
        },
      });
    } else {
      chatAv.wakeAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const src = chatAv.wakeAudioCtx.createMediaStreamSource(stream);
      chatAv.wakeAnalyser = chatAv.wakeAudioCtx.createAnalyser();
      chatAv.wakeAnalyser.fftSize = 512;
      src.connect(chatAv.wakeAnalyser);
      wakeLoop();
    }
  } catch (err) {
    stopChatWakeMode();
    showToast(`Veille vocale impossible : ${err.message}`);
  }
}

document.getElementById('btn-mode-minority').addEventListener('click', () => window.iaLocale.toggleMinority());
document.getElementById('btn-chat-minority').addEventListener('click', () => window.iaLocale.toggleMinority());
document.getElementById('btn-chat-wake').addEventListener('click', startChatWakeMode);
document.getElementById('btn-chat-live').addEventListener('click', startLiveConversation);
document.getElementById('btn-live-interrupt').addEventListener('click', interruptLiveConversation);
document.getElementById('btn-live-stop').addEventListener('click', () => {
  stopLiveConversation();
  stopChatWakeMode();
});
window.addEventListener('beforeunload', () => {
  stopLiveConversation();
  stopChatWakeMode();
  stopChatAudio();
  stopChatCamera();
});

// Telegram & calendars forms
document.getElementById('btn-save-telegram').addEventListener('click', async () => {
  const updates = {};
  const tok = document.getElementById('in-TELEGRAM_BOT_TOKEN').value.trim();
  const uid = document.getElementById('in-TELEGRAM_ALLOWED_USERS').value.trim();
  if (tok) updates.TELEGRAM_BOT_TOKEN = tok;
  if (uid) updates.TELEGRAM_ALLOWED_USERS = uid;
  if (!Object.keys(updates).length) return showToast('Rien à modifier.');
  const res = await window.iaLocale.saveEnvSecrets(updates);
  document.getElementById('in-TELEGRAM_BOT_TOKEN').value = '';
  document.getElementById('in-TELEGRAM_ALLOWED_USERS').value = '';
  renderEnvBadges(res.envStatus);
  showToast('Paramètres Telegram enregistrés (masqués).');
});
document.getElementById('btn-test-telegram').addEventListener('click', async () => {
  const out = document.getElementById('telegram-test-result');
  out.textContent = 'Vérification auprès de Telegram…';
  const res = await window.iaLocale.testTelegramBot();
  out.textContent = res.ok ? `✓ Bot valide : @${res.username} (${res.name})` : `✗ ${res.error}`;
});
document.getElementById('btn-save-calendars').addEventListener('click', async () => {
  const updates = {};
  for (const k of ['CALENDAR_ICS_GOOGLE', 'CALENDAR_ICS_ICLOUD', 'CALENDAR_ICS_OUTLOOK', 'CALENDAR_ICS_AUTRE']) {
    const v = document.getElementById(`in-${k}`).value.trim();
    if (v) {
      updates[k] = v;
      document.getElementById(`in-${k}`).value = '';
    }
  }
  if (!Object.keys(updates).length) return showToast('Entrez au moins un lien .ics.');
  const res = await window.iaLocale.saveEnvSecrets(updates);
  renderEnvBadges(res.envStatus);
  showToast('Calendriers enregistrés (URLs masquées).');
});
document.getElementById('btn-test-calendars').addEventListener('click', async () => {
  const out = document.getElementById('calendars-test-result');
  out.textContent = 'Test des flux .ics en cours…';
  const results = await window.iaLocale.testCalendars();
  out.textContent = results.map((r) => `${r.status === 'ok' ? '✓' : r.status === 'empty' ? '·' : '✗'} ${r.label} : ${r.detail}`).join(' | ');
});
document.getElementById('btn-open-env').addEventListener('click', () => window.iaLocale.openEnv());
document.getElementById('btn-preview-briefing').addEventListener('click', async () => {
  const box = document.getElementById('briefing-preview');
  box.textContent = 'Chargement temps réel…';
  const res = await window.iaLocale.runBriefingPreview();
  box.textContent = res.output || res.error || 'Vide.';
});
document.getElementById('btn-send-briefing').addEventListener('click', async () => {
  const res = await window.iaLocale.triggerTelegramBriefing();
  showToast(res.ok ? res.message : res.error);
});

// Briefing location search
document.getElementById('btn-search-city').addEventListener('click', async () => {
  const q = document.getElementById('search-city-input').value.trim();
  const list = document.getElementById('city-results');
  list.textContent = '';
  const results = await window.iaLocale.searchCity(q);
  for (const r of results) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = `${r.name} (${r.country})`;
    chip.addEventListener('click', async () => {
      const cfg = await window.iaLocale.saveConfig({ briefing: { weatherPrimary: { name: r.name, lat: r.lat, lon: r.lon } } });
      renderBriefingSummary(cfg);
      showToast(`Ville météo enregistrée : ${r.name}`);
      list.textContent = '';
    });
    list.appendChild(chip);
  }
});
document.getElementById('btn-search-station').addEventListener('click', async () => {
  const q = document.getElementById('search-station-input').value.trim();
  const list = document.getElementById('station-results');
  list.textContent = '';
  const results = await window.iaLocale.searchStation(q);
  for (const r of results) {
    const lineId = r.lines[0] || '';
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.textContent = `${r.name} (${r.city}${lineId ? ` · Ligne ${lineId}` : ''})`;
    chip.addEventListener('click', async () => {
      const cfg = await window.iaLocale.saveConfig({ briefing: { stationId: r.id, stationName: r.name, lineId } });
      renderBriefingSummary(cfg);
      showToast(`Gare enregistrée : ${r.name}`);
      list.textContent = '';
    });
    list.appendChild(chip);
  }
});

// ---------------------------------------------------------------------------
// Voices & Style Tab (Orvion Sense / Piper TTS 100 % GPLv3)
// ---------------------------------------------------------------------------
async function loadVoicesStyle() {
  const data = await window.iaLocale.getVoicesStyle();
  voiceState = { ...voiceState, ...data };
  const v = voiceState.voice || {};
  const s = voiceState.style || {};

  const speedEl = document.getElementById('voice-speed');
  const ls = Number(v.lengthScale || 1.0);
  speedEl.value = ls <= 0.92 ? '0.85' : ls >= 1.08 ? '1.15' : '1';
  document.getElementById('voice-asr-model').value = v.asrModel || 'small';
  document.getElementById('voice-asr-beam').value = String(v.asrBeamSize || 3);
  document.getElementById('voice-vad-sensitivity').value = v.vadSensitivity || 'normal';
  document.getElementById('voice-asr-hotwords').value = v.asrHotwords || '';
  document.getElementById('voice-wake-word').value = v.wakeWord || 'orvion';
  document.getElementById('style-language').value = s.language || 'fr';
  document.getElementById('style-address').value = s.addressForm || 'tu';
  document.getElementById('style-custom-prompt').value = s.customPrompt || '';
  await populateMicSelectors(v.micDeviceId || '');

  renderStyleGrid();
  renderVoicesGrid();
}

function renderStyleGrid() {
  const grid = document.getElementById('style-grid');
  grid.textContent = '';
  const selectedId = (voiceState.style && voiceState.style.presetId) || 'warm';
  for (const st of voiceState.styles || []) {
    const card = document.createElement('div');
    card.className = `style-card ${st.id === selectedId ? 'selected' : ''}`;
    const name = document.createElement('strong');
    name.textContent = tr(`style.${st.id}.name`, st.name);
    name.style.fontSize = '13px';
    const desc = document.createElement('div');
    desc.className = 'muted small';
    desc.textContent = tr(`style.${st.id}.tagline`, st.tagline);
    card.append(name, desc);
    card.addEventListener('click', () => {
      voiceState.style.presetId = st.id;
      renderStyleGrid();
    });
    grid.appendChild(card);
  }
}

function renderVoicesGrid() {
  const grid = document.getElementById('voices-grid');
  grid.textContent = '';
  const filter = voiceState.filter || 'all';
  const curId = (voiceState.voice && voiceState.voice.activeVoice) || 'fr_FR-siwis-medium';
  const curVoice = (voiceState.voices || []).find((x) => x.id === curId) || (voiceState.voices || [])[0];
  document.getElementById('voice-selected-summary').textContent = curVoice
    ? `${tr('voice.activePrefix', 'Active :')} ${curVoice.gender === 'female' ? '♀' : '♂'} ${curVoice.name} (${curVoice.license})`
    : '';

  const items = (voiceState.voices || []).filter((v) => filter === 'all' || v.gender === filter);
  for (const v of items) {
    const isSelected = v.id === curId;
    const card = document.createElement('div');
    card.className = `card voice-card ${isSelected ? 'selected' : ''}`;

    const top = document.createElement('div');
    top.className = 'service-top';
    const nm = document.createElement('div');
    nm.className = 'service-name';
    nm.textContent = `${v.gender === 'female' ? '♀' : '♂'} ${v.name}`;

    const tags = document.createElement('div');
    tags.className = 'model-meta';
    const t1 = document.createElement('span');
    t1.className = 'badge info';
    t1.textContent = v.tag;
    const tLic = document.createElement('span');
    tLic.className = 'badge';
    tLic.textContent = v.license;
    const tEng = document.createElement('span');
    tEng.className = v.engine === 'kokoro' ? 'engine-badge' : 'badge';
    tEng.textContent = v.engine === 'macos' ? 'macOS' : v.engine === 'kokoro' ? 'Kokoro' : 'Piper';
    const t2 = document.createElement('span');
    t2.className = `badge ${v.installed ? 'ok' : 'warn'}`;
    t2.textContent = v.installed ? tr('voice.installed', 'Installée') : (v.engine === 'macos' ? (isEn() ? 'Install in macOS' : 'À installer dans macOS') : `${v.sizeMb} ${mbUnit()}`);
    tags.append(tEng, t1, tLic, t2);
    top.append(nm, tags);

    const desc = document.createElement('div');
    desc.className = 'muted small';
    desc.textContent = v.desc;

    const actions = document.createElement('div');
    actions.className = 'service-actions';
    const selBtn = document.createElement('button');
    selBtn.className = `btn btn-sm ${isSelected ? 'btn-primary' : 'btn-ghost'}`;
    selBtn.textContent = isSelected ? tr('voice.selected', 'Sélectionnée') : tr('voice.choose', 'Choisir');
    selBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      voiceState.voice.activeVoice = v.id;
      renderVoicesGrid();
    });
    actions.appendChild(selBtn);

    if (v.installed) {
      const playBtn = document.createElement('button');
      playBtn.className = 'btn btn-sm btn-ghost';
      playBtn.textContent = tr('voice.testBtn', 'Écouter');
      playBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        await runVoicePreview(v.id);
      });
      actions.appendChild(playBtn);
    } else {
      const dlBtn = document.createElement('button');
      dlBtn.className = 'btn btn-sm btn-ghost';
      dlBtn.textContent = tr('voice.download', 'Télécharger ({mb} Mo)').replace('{mb}', v.sizeMb);
      dlBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        dlBtn.disabled = true;
        dlBtn.textContent = tr('voice.downloading', 'Téléchargement…');
        const r = await window.iaLocale.downloadSenseVoice(v.voiceId);
        showToast(r.ok ? r.message : r.error);
        await loadVoicesStyle();
      });
      actions.appendChild(dlBtn);
    }

    card.append(top, desc, actions);
    card.addEventListener('click', () => {
      voiceState.voice.activeVoice = v.id;
      renderVoicesGrid();
    });
    grid.appendChild(card);
  }
}

async function runVoicePreview(voiceKey) {
  const status = document.getElementById('voice-preview-status');
  const player = document.getElementById('voice-audio-player');
  const text = document.getElementById('voice-sample-text').value.trim();
  const lengthScale = Number(document.getElementById('voice-speed').value || 1.0);
  const spec = (voiceState.voices || []).find((x) => x.id === voiceKey);
  const label = spec ? spec.name : voiceKey;
  status.textContent = `Synthèse locale avec « ${label} » (Piper CPU)…`;
  player.classList.add('hidden');
  const res = await window.iaLocale.previewVoice(voiceKey, text, lengthScale);
  if (!res.ok) {
    status.textContent = `✗ ${res.error}`;
    return;
  }
  status.textContent = `✓ Aperçu prêt : « ${label} »`;
  player.src = res.dataUrl;
  player.classList.remove('hidden');
  player.play().catch(() => {});
}

document.querySelectorAll('.voice-filter').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.voice-filter').forEach((b) => b.classList.remove('active'));
    btn.classList.add('active');
    voiceState.filter = btn.dataset.vg;
    renderVoicesGrid();
  });
});

document.getElementById('btn-preview-voice').addEventListener('click', async () => {
  const target = (voiceState.voice && voiceState.voice.activeVoice) || 'fr_FR-siwis-medium';
  await runVoicePreview(target);
});

document.getElementById('btn-preload-asr').addEventListener('click', async () => {
  const btn = document.getElementById('btn-preload-asr');
  const model = document.getElementById('voice-asr-model').value || 'small';
  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = 'Préchargement…';
  showToast(`Chargement local de Whisper « ${model} »…`);
  const r = await window.iaLocale.sensePreloadAsr(model);
  btn.disabled = false;
  btn.textContent = orig;
  showToast(r && r.ok ? r.message : ((r && r.error) || 'Préchargement impossible.'));
});

document.getElementById('btn-save-voice-style').addEventListener('click', async () => {
  const payload = {
    voice: {
      activeVoice: (voiceState.voice && voiceState.voice.activeVoice) || 'fr_FR-siwis-medium',
      lengthScale: Number(document.getElementById('voice-speed').value || 1.0),
      wakeWord: document.getElementById('voice-wake-word').value.trim() || 'orvion',
      asrModel: document.getElementById('voice-asr-model').value || 'small',
      asrBeamSize: Number(document.getElementById('voice-asr-beam').value || 3),
      vadSensitivity: document.getElementById('voice-vad-sensitivity').value || 'normal',
      asrHotwords: document.getElementById('voice-asr-hotwords').value.trim(),
      micDeviceId: document.getElementById('voice-mic-device').value || '',
    },
    style: {
      presetId: (voiceState.style && voiceState.style.presetId) || 'warm',
      language: document.getElementById('style-language').value,
      addressForm: document.getElementById('style-address').value,
      customPrompt: document.getElementById('style-custom-prompt').value.trim(),
    },
  };
  const res = await window.iaLocale.applyVoiceStyle(payload);
  if (res.ok) {
    currentConfig = res.config;
    if (chatAv.camVadCapture) chatAv.camVadCapture.setSensitivity(payload.voice.vadSensitivity);
    if (chatAv.liveCapture) chatAv.liveCapture.setSensitivity(payload.voice.vadSensitivity);
    if (chatAv.wakeCapture) chatAv.wakeCapture.setSensitivity(payload.voice.vadSensitivity);
    const chatMic = document.getElementById('chat-mic-select');
    if (chatMic) chatMic.value = payload.voice.micDeviceId;
    const msg = `Appliqué sur : ${res.synced.join(', ')}${res.warnings.length ? ` (⚠ ${res.warnings.join(' ; ')})` : ''}`;
    showToast(msg);
  }
});

// Logs & Diagnostic
async function loadLog() {
  const target = document.getElementById('log-select').value;
  const res = await window.iaLocale.readLog(target);
  const box = document.getElementById('log-content');
  box.textContent = res.content || 'Vide.';
  box.scrollTop = box.scrollHeight;
}
document.getElementById('btn-log-refresh').addEventListener('click', loadLog);
document.getElementById('log-select').addEventListener('change', loadLog);
document.getElementById('btn-diag-copy').addEventListener('click', async () => {
  const r = await window.iaLocale.exportDiagnostic('copy');
  if (r.ok) showToast(r.message);
});
document.getElementById('btn-diag-save').addEventListener('click', async () => {
  const r = await window.iaLocale.exportDiagnostic('save');
  if (r.ok) showToast(r.message);
});

// Wizard buttons
document.getElementById('wizard-cancel').addEventListener('click', async () => {
  document.getElementById('wizard-modal').classList.add('hidden');
  await window.iaLocale.saveConfig({ onboardingDone: true });
});
document.getElementById('wizard-next').addEventListener('click', async () => {
  if (wizardStep < 2) {
    wizardStep += 1;
    renderWizardStep();
  } else {
    document.getElementById('wizard-modal').classList.add('hidden');
    const isEssential = wizardUiMode === 'essential';
    const uiPatch = isEssential
      ? { simpleMode: true, dashboardLayout: 'focus', dashboardShowCharts: false, dashboardCategoryFilter: 'all' }
      : { simpleMode: false, dashboardLayout: 'standard', dashboardShowCharts: true, dashboardCategoryFilter: 'all' };
    currentConfig = await window.iaLocale.saveConfig({
      onboardingDone: true,
      profile: (currentConfig && currentConfig.profile) || 'full',
      ui: uiPatch,
    });
    document.body.classList.toggle('simple-mode', uiPatch.simpleMode);
    if (typeof applyDashboardPrefs === 'function') {
      applyDashboardPrefs(uiPatch, false);
    }
    showToast(isEssential ? 'Interface Essentielle activée (modifiable via Mode simple).' : 'Interface Complète (Expert) activée.');
    refreshStatus(true);
  }
});

// Logs, Doctor, Security & Backups
async function runDoctorUi() {
  const box = document.getElementById('doctor-results');
  box.textContent = 'Diagnostic en cours…';
  const checks = await window.iaLocale.runDoctor();
  box.textContent = '';
  for (const c of checks) {
    const row = document.createElement('div');
    row.className = 'doctor-row';
    const left = document.createElement('span');
    left.textContent = `${c.name} — ${c.detail}`;
    const right = document.createElement('div');
    right.style.display = 'flex';
    right.style.gap = '6px';
    right.style.alignItems = 'center';
    if (Array.isArray(c.settingsActions)) {
      for (const act of c.settingsActions) {
        const sb = document.createElement('button');
        sb.className = 'btn btn-sm btn-ghost';
        sb.textContent = act === 'webcam' ? 'Paramètres Caméra' : 'Paramètres Micro';
        sb.addEventListener('click', () => window.iaLocale.openWindowsSettings(act));
        right.appendChild(sb);
      }
    }
    const b = document.createElement('span');
    b.className = `badge ${c.status === 'ok' ? 'ok' : c.status === 'warn' ? 'warn' : c.status === 'error' ? 'off' : 'info'}`;
    b.textContent = c.status === 'ok' ? 'OK' : c.status === 'warn' ? 'Attention' : c.status === 'error' ? 'Erreur' : 'Info';
    right.appendChild(b);
    row.append(left, right);
    box.appendChild(row);
  }
}

async function loadSecurityPanel() {
  const vs = await window.iaLocale.vaultStatus();
  const badge = document.getElementById('vault-api-state');
  badge.textContent = vs.keys.includes('customApiKey') ? 'Chiffrée (DPAPI)' : vs.available ? 'Vide' : 'DPAPI indispo';
  badge.className = `badge-inline ${vs.keys.includes('customApiKey') ? 'ok' : ''}`;

  const backups = await window.iaLocale.listBackups();
  const bBox = document.getElementById('backups-list');
  bBox.textContent = '';
  if (!backups.length) {
    const s = document.createElement('span');
    s.className = 'muted small';
    s.textContent = 'Aucune sauvegarde créée pour le moment (automatique avant chaque modification).';
    bBox.appendChild(s);
    return;
  }
  for (const bk of backups.slice(0, 8)) {
    const row = document.createElement('div');
    row.className = 'backup-row';
    const nm = document.createElement('span');
    nm.textContent = bk.name;
    const btn = document.createElement('button');
    btn.className = 'btn btn-sm btn-ghost';
    btn.textContent = 'Restaurer';
    btn.addEventListener('click', async () => {
      if (!(await askConfirm('Restaurer cette sauvegarde ?', `Restaurer « ${bk.name} » ? Un backup de la version actuelle sera d'abord créé.`))) return;
      const r = await window.iaLocale.restoreBackup(bk.name);
      showToast(r.ok ? `Restauré : ${r.restored}` : r.error);
      loadSecurityPanel();
    });
    row.append(nm, btn);
    bBox.appendChild(row);
  }
}

document.getElementById('btn-run-doctor').addEventListener('click', runDoctorUi);
document.getElementById('btn-refresh-backups').addEventListener('click', loadSecurityPanel);
document.getElementById('btn-vault-save').addEventListener('click', async () => {
  const val = document.getElementById('in-vault-api').value.trim();
  const r = await window.iaLocale.vaultSave('customApiKey', val);
  document.getElementById('in-vault-api').value = '';
  showToast(r.ok ? 'Clé chiffrée dans le coffre-fort Windows DPAPI.' : r.error);
  loadSecurityPanel();
});
document.getElementById('btn-pin-save').addEventListener('click', async () => {
  const pin = document.getElementById('in-pin-set').value.trim();
  const r = await window.iaLocale.pinSet(pin);
  document.getElementById('in-pin-set').value = '';
  showToast(r.ok ? (r.enabled ? 'Verrouillage PIN activé.' : 'Verrouillage PIN désactivé.') : r.error);
});
document.getElementById('btn-tighten-acl').addEventListener('click', async () => {
  const r = await window.iaLocale.tightenEnvAcl();
  document.getElementById('security-status').textContent = r.ok ? `✓ ${r.message}` : `✗ ${r.error}`;
});
document.getElementById('btn-export-profile').addEventListener('click', async () => {
  const r = await window.iaLocale.exportProfile();
  if (r.ok) showToast(r.message);
});
document.getElementById('btn-import-profile').addEventListener('click', async () => {
  const r = await window.iaLocale.importProfile();
  if (r.ok) { showToast(r.message); refreshStatus(true); }
  else if (!r.canceled) showToast(r.error);
});

// Image attachments & drag-and-drop in chat
document.getElementById('btn-chat-image').addEventListener('click', () => document.getElementById('chat-image-input').click());
document.getElementById('btn-chat-screen').addEventListener('click', async () => {
  const r = await window.iaLocale.capturePrimaryScreen();
  if (!r || !r.ok) return showToast((r && r.error) || 'Capture écran impossible.');
  pendingImages.push({ name: r.name, dataUrl: r.dataUrl });
  renderPendingImages();
  showToast('Capture de l’écran principal jointe au message.');
});
document.getElementById('chat-image-input').addEventListener('change', (e) => {
  [...(e.target.files || [])].forEach(attachImageFile);
  e.target.value = '';
});
const chatMsgsEl = document.getElementById('chat-messages');
chatMsgsEl.addEventListener('dragover', (e) => { e.preventDefault(); chatMsgsEl.classList.add('drag-over'); });
chatMsgsEl.addEventListener('dragleave', () => chatMsgsEl.classList.remove('drag-over'));
chatMsgsEl.addEventListener('drop', (e) => {
  e.preventDefault();
  chatMsgsEl.classList.remove('drag-over');
  [...(e.dataTransfer?.files || [])].forEach(attachImageFile);
});

// Live Camera & Mic test (WebAudio vu-meter + webcam video)
function stopAvTest() {
  if (avAnim) { cancelAnimationFrame(avAnim); avAnim = null; }
  if (avStream) { avStream.getTracks().forEach((t) => t.stop()); avStream = null; }
  if (avAudioCtx) { avAudioCtx.close().catch(() => {}); avAudioCtx = null; }
  const vid = document.getElementById('cam-preview');
  vid.srcObject = null;
  vid.classList.add('hidden');
}
document.getElementById('btn-test-av-stop').addEventListener('click', () => {
  stopAvTest();
  document.getElementById('av-test-status').textContent = 'Test arrêté.';
});
document.getElementById('btn-test-av-start').addEventListener('click', async () => {
  stopAvTest();
  const status = document.getElementById('av-test-status');
  status.textContent = 'Demande d’accès micro / caméra…';
  try {
    avStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
  } catch {
    try {
      avStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      status.textContent = 'Micro OK (aucune caméra branchée).';
    } catch (err2) {
      status.textContent = `Aucun micro/caméra détecté : ${err2.message}`;
      return;
    }
  }
  if (avStream.getVideoTracks().length) {
    const vid = document.getElementById('cam-preview');
    vid.srcObject = avStream;
    vid.classList.remove('hidden');
    status.textContent = '✓ Caméra et micro actifs ! Parlez pour voir le vu-mètre.';
  }
  const canvas = document.getElementById('mic-meter');
  const ctx = canvas.getContext('2d');
  avAudioCtx = new AudioContext();
  const src = avAudioCtx.createMediaStreamSource(avStream);
  const analyser = avAudioCtx.createAnalyser();
  analyser.fftSize = 256;
  src.connect(analyser);
  const data = new Uint8Array(analyser.frequencyBinCount);
  const draw = () => {
    analyser.getByteFrequencyData(data);
    const avg = data.reduce((a, b) => a + b, 0) / data.length;
    ctx.fillStyle = '#070b14';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const w = Math.min(canvas.width, Math.round((avg / 128) * canvas.width));
    ctx.fillStyle = avg > 60 ? '#22c55e' : '#38bdf8';
    ctx.fillRect(0, 0, w, canvas.height);
    avAnim = requestAnimationFrame(draw);
  };
  draw();
});

// Command Palette (Ctrl+K)
function getCommands() {
  const en = isEn();
  return [
    [en ? 'Orvion Guardian (emergency pause, encrypted vault & log)' : 'Orvion Guardian (pause, coffre chiffré & journal)', () => document.getElementById('btn-guardian')?.click()],
    [en ? 'Orvi Always-On (scheduled local tasks)' : 'Orvi Always-On (tâches locales planifiées)', () => document.getElementById('btn-alwayson')?.click()],
    [en ? 'Local Intelligence (Autopilot, Swarm, Mesh & benchmarks)' : 'Intelligence locale (Autopilot, Swarm, Mesh & benchmarks)', () => document.getElementById('btn-intelligence-settings')?.click()],
    [en ? 'Customize Orvi companion' : 'Personnaliser le compagnon Orvi', () => document.getElementById('btn-companion-profile')?.click()],
    [en ? 'Desktop mini-widget (clock, mic, CPU/VRAM)' : 'Mini-widget bureau (horloge, micro, CPU/VRAM)', () => window.iaLocale.toggleMiniWidget()],
    [en ? 'Prompt library & slash commands' : 'Bibliothèque de prompts & commandes slash', () => { const b = document.getElementById('btn-chat-prompts'); if (b) b.click(); }],
    [en ? 'Universal Windows dictation (Ctrl+Alt+D)' : 'Dictée universelle Windows (Ctrl+Alt+D)', () => window.iaLocale.toggleDictation()],
    [en ? 'Local meeting notes (PC Audio + Mic)' : 'Compte-rendu de réunion local (Audio PC + Micro)', () => { document.querySelector('[data-tab="knowledge"]').click(); setTimeout(() => { const el = document.getElementById('meeting-title-input'); if (el) el.focus(); }, 100); }],
    [en ? 'Routine: Work Mode' : 'Routine : Mode Travail', () => runRoutineUi('work')],
    [en ? 'Routine: Evening / Game Mode' : 'Routine : Mode Soirée / Jeu', () => runRoutineUi('evening-game')],
    [en ? 'Max AI Mode (start all)' : 'Mode IA Max (tout démarrer)', () => document.getElementById('btn-mode-max').click()],
    [en ? 'Full-screen Standby Mode (Ctrl+Shift+O)' : 'Mode Veille plein écran (Ctrl+Shift+O)', () => document.getElementById('btn-mode-standby').click()],
    [en ? 'Capture screen into AI Chat' : 'Capturer l’écran dans le Chat IA', () => { document.querySelector('[data-tab="chat"]').click(); document.getElementById('btn-chat-screen').click(); }],
    [en ? 'Game Mode (free ~15 GB VRAM)' : 'Mode Jeu (libérer ~15 Go VRAM)', () => document.getElementById('btn-mode-game').click()],
    [en ? 'Desk Mode (text + Telegram)' : 'Mode Bureau (texte + Telegram)', () => document.getElementById('btn-mode-desk').click()],
    [en ? 'Stop all services' : 'Tout arrêter', () => document.getElementById('btn-stop-all').click()],
    [en ? 'Open Dashboard' : 'Ouvrir Tableau de bord', () => document.querySelector('[data-tab="dashboard"]').click()],
    [en ? 'Open Models & Hardware' : 'Ouvrir Modèles & Matériel', () => document.querySelector('[data-tab="models"]').click()],
    [en ? 'Open Voice & Style' : 'Ouvrir Voix & Style', () => document.querySelector('[data-tab="voice"]').click()],
    [en ? 'Open AI Chat' : 'Ouvrir Chat IA', () => document.querySelector('[data-tab="chat"]').click()],
    [en ? 'Open Memory & Documents (RAG)' : 'Ouvrir Mémoire & Documents (RAG)', () => document.querySelector('[data-tab="knowledge"]').click()],
    [en ? 'Open Telegram & Calendars' : 'Ouvrir Telegram & Calendriers', () => document.querySelector('[data-tab="briefing"]').click()],
    [en ? 'Run Doctor (All checks)' : 'Lancer Doctor (Tout tester)', () => { document.querySelector('[data-tab="logs"]').click(); runDoctorUi(); }],
    [en ? 'New chat' : 'Nouvelle discussion', () => { document.querySelector('[data-tab="chat"]').click(); newChat(); }],
    [en ? 'Copy anonymized diagnostics' : 'Copier diagnostic anonymisé', () => document.getElementById('btn-diag-copy').click()],
  ];
}
function openCmdPalette() {
  const modal = document.getElementById('cmd-modal');
  modal.classList.remove('hidden');
  const input = document.getElementById('cmd-search');
  input.value = '';
  renderCmdList('');
  input.focus();
}
function renderCmdList(q) {
  const list = document.getElementById('cmd-list');
  list.textContent = '';
  const f = q.toLowerCase();
  for (const [label, fn] of getCommands().filter(([l]) => l.toLowerCase().includes(f))) {
    const item = document.createElement('div');
    item.className = 'cmd-item';
    item.textContent = label;
    item.addEventListener('click', () => {
      document.getElementById('cmd-modal').classList.add('hidden');
      fn();
    });
    list.appendChild(item);
  }
}
const isMacPlatform = /mac/i.test(
  (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || navigator.userAgent || ''
);
if (isMacPlatform) document.body.classList.add('platform-mac');

const winMinBtn = document.getElementById('btn-win-min');
const winMaxBtn = document.getElementById('btn-win-max');
const winFsBtn = document.getElementById('btn-win-fullscreen');
const winCloseBtn = document.getElementById('btn-win-close');
if (winMinBtn) {
  winMinBtn.addEventListener('click', () => {
    if (window.iaLocale && window.iaLocale.windowMinimize) window.iaLocale.windowMinimize();
  });
}
if (winMaxBtn) {
  winMaxBtn.addEventListener('click', async () => {
    if (window.iaLocale && window.iaLocale.windowToggleMaximize) {
      const r = await window.iaLocale.windowToggleMaximize();
      if (r && typeof r.maximized === 'boolean') winMaxBtn.classList.toggle('is-maximized', r.maximized);
    }
  });
}
if (winFsBtn) {
  winFsBtn.addEventListener('click', async () => {
    if (window.iaLocale && window.iaLocale.windowToggleFullscreen) {
      const r = await window.iaLocale.windowToggleFullscreen();
      if (r && typeof r.fullScreen === 'boolean') winFsBtn.classList.toggle('active', r.fullScreen);
    }
  });
}
if (winCloseBtn) {
  winCloseBtn.addEventListener('click', () => {
    if (window.iaLocale && window.iaLocale.windowClose) window.iaLocale.windowClose();
  });
}
if (window.iaLocale && window.iaLocale.onWindowState) {
  window.iaLocale.onWindowState((st) => {
    if (winMaxBtn && st && typeof st.maximized === 'boolean') {
      winMaxBtn.classList.toggle('is-maximized', st.maximized);
    }
    if (winFsBtn && st && typeof st.fullScreen === 'boolean') {
      winFsBtn.classList.toggle('active', st.fullScreen);
    }
  });
}

function applyPlatformShortcuts() {
  const shortLabel = isMacPlatform ? '⌘K' : 'Ctrl+K';
  const btn = document.getElementById('btn-cmd-palette');
  if (btn) {
    btn.textContent = shortLabel;
    const rawTitle = tr('sidebar.cmd', `Commandes (${shortLabel})`);
    const title = isMacPlatform ? rawTitle.replace(/Ctrl\+K/g, '⌘K') : rawTitle.replace(/⌘K/g, 'Ctrl+K');
    btn.title = title;
    btn.setAttribute('aria-label', title);
  }
  if (isMacPlatform) {
    const h2 = document.querySelector('#cmd-modal h2');
    if (h2 && h2.textContent.includes('Ctrl+K')) {
      h2.textContent = h2.textContent.replace(/Ctrl\+K/g, '⌘K');
    }
    const ctrlEnterBtn = document.querySelector('[data-set-sendkey="ctrl-enter"]');
    if (ctrlEnterBtn) ctrlEnterBtn.textContent = ctrlEnterBtn.textContent.replace(/Ctrl\+/g, '⌘+');
  }
}

applyPlatformShortcuts();
document.getElementById('btn-cmd-palette').addEventListener('click', openCmdPalette);
document.getElementById('cmd-close').addEventListener('click', () => document.getElementById('cmd-modal').classList.add('hidden'));
document.getElementById('cmd-search').addEventListener('input', (e) => renderCmdList(e.target.value));
window.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCmdPalette(); }
  if (e.key === 'Escape') document.getElementById('cmd-modal').classList.add('hidden');
});

// PIN Lock check at launch
(async () => {
  const ps = await window.iaLocale.pinStatus();
  if (ps.enabled) {
    document.getElementById('pin-modal').classList.remove('hidden');
    document.getElementById('pin-unlock-btn').onclick = async () => {
      const r = await window.iaLocale.pinVerify(document.getElementById('pin-unlock-input').value);
      if (r.ok) document.getElementById('pin-modal').classList.add('hidden');
      else document.getElementById('pin-unlock-error').textContent = 'Code PIN incorrect.';
    };
  }
})();

// Smart idle polling: pause when hidden in tray / minimized
function resetPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
  if (windowVisible) {
    pollTimer = setInterval(() => refreshStatus(false), 6000);
  }
  if (typeof resetMetricsPolling === 'function') resetMetricsPolling();
}
window.iaLocale.onWindowVisibility((visible) => {
  windowVisible = Boolean(visible);
  resetPolling();
  if (windowVisible) refreshStatus(false);
});

// ---------------------------------------------------------------------------
// Knowledge Tab (Long-term Memory + Local Offline RAG)
// ---------------------------------------------------------------------------
async function loadKnowledgeTab() {
  const [mem, rag] = await Promise.all([window.iaLocale.memoryGet(), window.iaLocale.ragStatus()]);
  renderMemoryList(mem);
  renderRagDocs(rag);
  if (typeof refreshMeetingsUi === 'function') refreshMeetingsUi();
  if (typeof syncRagWatchUi === 'function') syncRagWatchUi();
}

function renderMemoryList(mem) {
  document.getElementById('toggle-memory-enabled').checked = Boolean(mem && mem.enabled !== false);
  const box = document.getElementById('memory-list');
  box.textContent = '';
  const items = (mem && mem.items) || [];
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'muted small';
    empty.textContent = 'Aucun souvenir enregistré pour le moment.';
    box.appendChild(empty);
    return;
  }
  const catNames = { preference: 'Préf.', fact: 'Fait', project: 'Projet', note: 'Note' };
  for (const item of items) {
    const row = document.createElement('div');
    row.className = 'knowledge-item';
    const content = document.createElement('div');
    const b = document.createElement('span');
    b.className = 'badge info';
    b.style.marginRight = '6px';
    b.textContent = catNames[item.category] || 'Note';
    const txt = document.createElement('span');
    txt.textContent = item.text;
    content.append(b, txt);
    if (item.expiresAt) {
      const exp = document.createElement('span');
      exp.className = 'badge warn';
      exp.style.marginLeft = '6px';
      exp.textContent = `⏳ ${new Date(item.expiresAt).toLocaleDateString('fr-FR')}`;
      content.appendChild(exp);
    }
    const del = document.createElement('button');
    del.className = 'btn btn-sm btn-ghost';
    del.textContent = '×';
    del.addEventListener('click', async () => {
      const r = await window.iaLocale.memoryDelete(item.id);
      if (r && r.ok && r.memory) renderMemoryList(r.memory);
      else if (r && r.error) showToast(r.error);
    });
    row.append(content, del);
    box.appendChild(row);
  }
}

function renderRagDocs(summary) {
  const badge = document.getElementById('rag-summary-badge');
  const embTag = summary.embeddedChunks ? ` · ${summary.embeddedChunks} emb` : '';
  badge.textContent = `${summary.docCount || 0} doc · ${summary.chunkCount || 0} ${tr('knowledge.ragChunks', 'fragments')}${embTag}`;
  const chkEmb = document.getElementById('chk-rag-embeddings');
  const selMod = document.getElementById('sel-rag-model');
  if (chkEmb && typeof summary.embeddingsEnabled === 'boolean') chkEmb.checked = summary.embeddingsEnabled;
  if (selMod && summary.embeddingModel) selMod.value = summary.embeddingModel;
  const box = document.getElementById('rag-docs-list');
  box.textContent = '';
  const docs = (summary && summary.docs) || [];
  if (!docs.length) {
    const empty = document.createElement('div');
    empty.className = 'muted small';
    empty.textContent = tr('knowledge.ragEmpty', 'Aucun document indexé. Ajoutez des fichiers locaux (.txt, .md, .pdf, .docx).');
    box.appendChild(empty);
    return;
  }
  for (const doc of docs) {
    const row = document.createElement('div');
    row.className = 'knowledge-item';
    const left = document.createElement('div');
    const nm = document.createElement('strong');
    nm.textContent = doc.name;
    const meta = document.createElement('div');
    meta.className = 'muted small';
    meta.textContent = `${doc.chunkCount} ${tr('knowledge.ragChunk', 'fragment(s)')} · ${Math.max(1, Math.round((doc.size || 0) / 1024))} ${isEn() ? 'KB' : 'Ko'}`;
    left.append(nm, meta);
    const acts = document.createElement('div');
    acts.style.display = 'flex';
    acts.style.gap = '4px';
    const openBtn = document.createElement('button');
    openBtn.className = 'btn btn-sm btn-ghost';
    openBtn.textContent = tr('knowledge.ragOpen', 'Ouvrir');
    openBtn.addEventListener('click', async () => {
      const or = await window.iaLocale.ragOpenSource(doc.id);
      if (!or.ok) showToast(or.error || 'Ouverture impossible.');
    });
    const del = document.createElement('button');
    del.className = 'btn btn-sm btn-ghost';
    del.textContent = '×';
    del.addEventListener('click', async () => {
      const r = await window.iaLocale.ragRemoveDoc(doc.id);
      if (r && r.ok && r.summary) renderRagDocs(r.summary);
      else if (r && r.error) showToast(r.error);
    });
    acts.append(openBtn, del);
    row.append(left, acts);
    box.appendChild(row);
  }
}

document.getElementById('toggle-memory-enabled').addEventListener('change', async (e) => {
  const r = await window.iaLocale.memoryToggle(e.target.checked);
  renderMemoryList(r.memory);
  showToast(e.target.checked ? 'Mémoire longue activée.' : 'Mémoire longue mise en pause.');
});
document.getElementById('btn-memory-add').addEventListener('click', async () => {
  const input = document.getElementById('memory-input');
  const category = document.getElementById('memory-category').value;
  const ttlEl = document.getElementById('memory-ttl');
  const expiresInDays = ttlEl && ttlEl.value ? Number(ttlEl.value) : null;
  const text = input.value.trim();
  if (!text) return;
  const r = await window.iaLocale.memoryAdd({ category, text, expiresInDays });
  if (r.ok) {
    input.value = '';
    renderMemoryList(r.memory);
    showToast(expiresInDays ? `Souvenir temporaire ajouté (${expiresInDays} j).` : 'Souvenir ajouté et synchronisé.');
  } else showToast(r.error);
});
document.getElementById('memory-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    document.getElementById('btn-memory-add').click();
  }
});
document.getElementById('btn-memory-clear').addEventListener('click', async () => {
  if (!(await askConfirm('Effacer la mémoire longue', 'Supprimer tous les faits enregistrés ?'))) return;
  const r = await window.iaLocale.memoryClear();
  if (r && r.ok && r.memory) renderMemoryList(r.memory);
  else if (r && r.error) showToast(r.error);
});
document.getElementById('btn-rag-add-files').addEventListener('click', async () => {
  const r = await window.iaLocale.ragPickFiles();
  if (r && r.ok) {
    renderRagDocs(r.summary);
    showToast(`${r.added} document(s) indexé(s)${r.errors && r.errors.length ? ` (${r.errors.length} erreur(s))` : ''}.`);
  }
});
document.getElementById('btn-rag-add-folder').addEventListener('click', async () => {
  const r = await window.iaLocale.ragPickFolder();
  if (r && r.ok) {
    renderRagDocs(r.summary);
    showToast(`${r.added} document(s) indexé(s) depuis le dossier.`);
  }
});
document.getElementById('btn-rag-video').addEventListener('click', async () => {
  const btn = document.getElementById('btn-rag-video');
  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = 'Analyse…';
  showToast('Extraction audio + transcription Whisper + images clés en cours…');
  const r = await window.iaLocale.ragAnalyzeVideo();
  btn.disabled = false;
  btn.textContent = orig;
  if (r && r.canceled) return;
  if (r && r.ok) {
    renderRagDocs(r.summary);
    showToast(`Vidéo « ${r.filename} » indexée (${r.durationSec} s, ${r.keyframesCount} images clés).`);
  } else {
    showToast((r && r.error) || 'Analyse vidéo impossible.');
  }
});
document.getElementById('btn-rag-clear').addEventListener('click', async () => {
  if (!(await askConfirm('Vider l’index RAG', 'Retirer tous les documents de l’index local (vos fichiers originaux ne sont pas supprimés) ?'))) return;
  const r = await window.iaLocale.ragClear();
  if (r && r.ok && r.summary) renderRagDocs(r.summary);
  else if (r && r.error) showToast(r.error);
});
document.getElementById('btn-rag-search').addEventListener('click', async () => {
  const q = document.getElementById('rag-search-input').value.trim();
  const box = document.getElementById('rag-search-results');
  box.textContent = '';
  if (!q) return;
  const hits = await window.iaLocale.ragSearch(q);
  if (!hits.length) {
    const empty = document.createElement('div');
    empty.className = 'muted small';
    empty.textContent = 'Aucun extrait correspondant.';
    box.appendChild(empty);
    return;
  }
  for (const h of hits) {
    const item = document.createElement('div');
    item.className = 'knowledge-item';
    const wrap = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `${h.docName} #${h.chunkIndex + 1} (score ${h.score})`;
    const ex = document.createElement('div');
    ex.className = 'muted small';
    ex.textContent = h.excerpt.slice(0, 220);
    wrap.append(title, ex);
    const openBtn = document.createElement('button');
    openBtn.className = 'btn btn-sm btn-ghost';
    openBtn.textContent = 'Ouvrir';
    openBtn.addEventListener('click', async () => {
      const or = await window.iaLocale.ragOpenSource(h.docId || h.docName);
      if (!or.ok) showToast(or.error || 'Ouverture impossible.');
    });
    item.append(wrap, openBtn);
    box.appendChild(item);
  }
});
const ragDrop = document.getElementById('rag-dropzone');
ragDrop.addEventListener('dragover', (e) => { e.preventDefault(); ragDrop.classList.add('drag-over'); });
ragDrop.addEventListener('dragleave', () => ragDrop.classList.remove('drag-over'));
ragDrop.addEventListener('drop', async (e) => {
  e.preventDefault();
  ragDrop.classList.remove('drag-over');
  const paths = [...(e.dataTransfer?.files || [])].map((f) => f.path).filter(Boolean);
  if (!paths.length) return;
  const r = await window.iaLocale.ragAddFiles(paths);
  if (r && r.ok) {
    renderRagDocs(r.summary);
    showToast(`${r.added} document(s) indexé(s).`);
  }
});

// ---------------------------------------------------------------------------
// Reusable sandbox-safe Input Modal + Workspaces + Hybrid RAG + Local Actions
// ---------------------------------------------------------------------------
function askForm(title, desc, fields) {
  return new Promise((resolve) => {
    const modal = document.getElementById('input-modal');
    document.getElementById('input-modal-title').textContent = title;
    document.getElementById('input-modal-desc').textContent = desc || '';
    const container = document.getElementById('input-modal-fields');
    container.textContent = '';
    const inputs = {};
    for (const f of fields) {
      const wrap = document.createElement('div');
      wrap.className = 'field';
      const lbl = document.createElement('label');
      lbl.textContent = f.label;
      let ctrl;
      if (f.type === 'textarea') {
        ctrl = document.createElement('textarea');
        ctrl.rows = 4;
      } else {
        ctrl = document.createElement('input');
        ctrl.type = f.type || 'text';
      }
      ctrl.className = 'input';
      ctrl.placeholder = f.placeholder || '';
      ctrl.value = f.value || '';
      inputs[f.id] = ctrl;
      wrap.append(lbl, ctrl);
      container.appendChild(wrap);
    }
    const okBtn = document.getElementById('input-modal-ok');
    const cancelBtn = document.getElementById('input-modal-cancel');
    const cleanup = (val) => {
      modal.classList.add('hidden');
      okBtn.onclick = null;
      cancelBtn.onclick = null;
      resolve(val);
    };
    okBtn.onclick = () => {
      const out = {};
      for (const [k, el] of Object.entries(inputs)) out[k] = el.value;
      cleanup(out);
    };
    cancelBtn.onclick = () => cleanup(null);
    modal.classList.remove('hidden');
    const first = Object.values(inputs)[0];
    if (first) first.focus();
  });
}

async function refreshWorkspaces() {
  const data = await window.iaLocale.workspacesList();
  const sel = document.getElementById('workspace-select');
  if (!sel || !data) return;
  sel.textContent = '';
  for (const ws of data.workspaces || []) {
    const opt = document.createElement('option');
    opt.value = ws.id;
    opt.textContent = `${ws.icon || '📁'} ${ws.name}`;
    sel.appendChild(opt);
  }
  if (data.active && data.active.id) sel.value = data.active.id;
}

document.getElementById('workspace-select').addEventListener('change', async (e) => {
  const res = await window.iaLocale.workspacesSwitch(e.target.value);
  if (res && res.ok) {
    renderMemoryList(res.memory);
    renderRagDocs(res.rag);
    showToast(`Espace actif : ${res.active.icon || ''} ${res.active.name} (mémoire & RAG isolés).`);
  }
});
document.getElementById('btn-workspace-add').addEventListener('click', async () => {
  const vals = await askForm('Nouvel espace isolé', 'Chaque espace dispose de sa propre mémoire longue et de son propre index RAG.', [
    { id: 'name', label: 'Nom de l’espace', placeholder: 'Ex. Client Alpha, Santé, Recherche…' },
    { id: 'icon', label: 'Icône (optionnel)', value: '📁' },
  ]);
  if (!vals || !vals.name.trim()) return;
  const res = await window.iaLocale.workspacesCreate(vals.name.trim(), vals.icon.trim() || '📁');
  if (!res.ok) return showToast(res.error);
  await refreshWorkspaces();
  loadKnowledgeTab();
  showToast(`Espace « ${res.active.name} » créé et activé.`);
});

async function saveRagOptions() {
  const embeddingsEnabled = document.getElementById('chk-rag-embeddings').checked;
  const embeddingModel = document.getElementById('sel-rag-model').value;
  await window.iaLocale.ragSetOptions({ embeddingsEnabled, embeddingModel });
  showToast(embeddingsEnabled ? `RAG hybride activé (${embeddingModel}).` : 'RAG BM25 seul activé.');
}
document.getElementById('chk-rag-embeddings').addEventListener('change', saveRagOptions);
document.getElementById('sel-rag-model').addEventListener('change', saveRagOptions);
document.getElementById('btn-rag-reindex').addEventListener('click', async () => {
  const btn = document.getElementById('btn-rag-reindex');
  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = 'Calcul…';
  const r = await window.iaLocale.ragReindexEmbeddings();
  btn.disabled = false;
  btn.textContent = orig;
  if (r && r.ok) {
    renderRagDocs(r.summary);
    showToast(`${r.updated} fragment(s) vectorisés avec ${r.model}.`);
  } else {
    showToast((r && r.error) || 'Calcul des embeddings impossible.');
  }
});

async function refreshRemindersUi() {
  const box = document.getElementById('actions-reminders-list');
  if (!box) return;
  const items = await window.iaLocale.actionsRemindersList();
  box.textContent = '';
  for (const r of items || []) {
    const row = document.createElement('div');
    row.className = 'knowledge-item';
    const left = document.createElement('div');
    const dt = new Date(r.dueAt);
    left.textContent = `⏰ ${r.text} — ${dt.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}`;
    const del = document.createElement('button');
    del.className = 'btn btn-sm btn-ghost';
    del.textContent = '×';
    del.addEventListener('click', async () => {
      await window.iaLocale.actionsReminderCancel(r.id);
      refreshRemindersUi();
    });
    row.append(left, del);
    box.appendChild(row);
  }
}

document.getElementById('btn-act-reminder').addEventListener('click', async () => {
  const vals = await askForm('Nouveau rappel / minuteur local', 'Notification Windows locale à l’échéance.', [
    { id: 'text', label: 'Message', placeholder: 'Ex. Vérifier le four / Rappeler Alice' },
    { id: 'minutes', label: 'Dans combien de minutes ?', type: 'number', value: '10' },
  ]);
  if (!vals || !vals.text.trim()) return;
  const r = await window.iaLocale.actionsReminderAdd({ text: vals.text.trim(), delayMinutes: Number(vals.minutes) || 10 });
  if (r && r.ok) {
    showToast(`Rappel programmé : ${r.item.text}`);
    refreshRemindersUi();
  } else showToast((r && r.error) || 'Impossible de créer le rappel.');
});

document.getElementById('btn-act-calendar').addEventListener('click', async () => {
  const out = document.getElementById('actions-output');
  out.textContent = 'Lecture des calendriers .ics…';
  const r = await window.iaLocale.actionsCalendarToday();
  if (!r || !r.configuredCount) {
    out.textContent = 'Aucun calendrier .ics configuré (onglet Telegram & Calendriers).';
    return;
  }
  if (!r.events || !r.events.length) {
    out.textContent = `Aucun rendez-vous prévu sur 48 h.${r.warnings && r.warnings.length ? ` (${r.warnings.join(', ')})` : ''}`;
    return;
  }
  out.textContent = r.events
    .slice(0, 6)
    .map((e) => {
      const hh = e.allDay ? 'Journée' : new Date(e.start).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      return `• [${e.calendar}] ${hh} — ${e.summary}${e.location ? ` (${e.location})` : ''}`;
    })
    .join('\n');
});

document.getElementById('btn-act-folder').addEventListener('click', async () => {
  const out = document.getElementById('actions-output');
  out.textContent = 'Analyse sécurisée en lecture seule…';
  const r = await window.iaLocale.actionsSummarizeFolder();
  if (r && r.canceled) { out.textContent = ''; return; }
  if (r && r.ok) {
    out.textContent = `Synthèse de « ${r.folderName} » (${r.fileCount} fichiers) :\n${r.summary}`;
  } else {
    out.textContent = (r && r.error) || 'Erreur lors du résumé.';
  }
});

document.getElementById('btn-act-draft').addEventListener('click', async () => {
  const vals = await askForm('Préparer un brouillon Markdown', 'Aucune écriture disque avant votre validation explicite.', [
    { id: 'title', label: 'Titre', placeholder: 'Ex. Compte-rendu réunion' },
    { id: 'content', label: 'Contenu', type: 'textarea', placeholder: 'Écrivez votre brouillon…' },
  ]);
  if (!vals || !vals.title.trim() || !vals.content.trim()) return;
  const preview = await window.iaLocale.actionsPrepareDraft({ title: vals.title, content: vals.content, confirmed: false });
  if (preview && preview.needsConfirmation) {
    const ok = await askConfirm(
      'Confirmer la création du brouillon',
      `Enregistrer « ${preview.filename} » dans votre dossier local Orvion\\drafts ?`
    );
    if (!ok) return;
    const saved = await window.iaLocale.actionsPrepareDraft({ title: vals.title, content: vals.content, confirmed: true });
    if (saved && saved.ok) {
      document.getElementById('actions-output').textContent = `Brouillon enregistré : ${saved.filename}`;
      showToast(`Brouillon « ${saved.filename} » enregistré.`);
    }
  }
});

window.iaLocale.onReminderDue((r) => {
  showToast(`⏰ Rappel : ${r.text}`);
  refreshRemindersUi();
});

// ---------------------------------------------------------------------------
// Tab: Agent supervisé (Web & Windows), Lecteur Web autorisé & Visages locaux
// ---------------------------------------------------------------------------
let agentSteps = [];
let agentResults = [];
let lastWebPage = null;
let lastWebSummary = '';
let faceStream = null;

async function loadAgentTab() {
  await Promise.all([refreshWebStatusUi(), refreshFacesUi(), typeof loadMcpUi === 'function' ? loadMcpUi() : null]);
  const wsSel = document.getElementById('face-ws-select');
  if (wsSel) {
    const data = await window.iaLocale.workspacesList();
    wsSel.textContent = '';
    const optNone = document.createElement('option');
    optNone.value = '';
    optNone.textContent = 'Espace : inchangé';
    wsSel.appendChild(optNone);
    for (const w of (data && data.workspaces) || []) {
      const opt = document.createElement('option');
      opt.value = w.id;
      opt.textContent = `${w.icon || '📁'} ${w.name}`;
      wsSel.appendChild(opt);
    }
  }
}

async function refreshWebStatusUi() {
  const st = await window.iaLocale.webStatus();
  const badge = document.getElementById('web-mode-badge');
  if (badge) {
    badge.textContent = st.offlineStrict ? tr('web.offlineBadge', 'Hors-ligne strict') : tr('web.onlineBadge', 'Anti-SSRF · Autorisation');
    badge.className = `badge ${st.offlineStrict ? 'warn' : 'info'}`;
  }
  const box = document.getElementById('web-domains-list');
  if (!box) return;
  box.textContent = '';
  const domains = (st && st.allowedDomains) || [];
  if (!domains.length) {
    const empty = document.createElement('span');
    empty.className = 'muted small';
    empty.textContent = tr('web.domainsEmpty', 'Aucun domaine mémorisé (demande à chaque accès).');
    box.appendChild(empty);
    return;
  }
  for (const d of domains) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'chip';
    chip.title = 'Cliquer pour révoquer l’autorisation';
    chip.textContent = `${d} ×`;
    chip.addEventListener('click', async () => {
      await window.iaLocale.webRevokeDomain(d);
      refreshWebStatusUi();
    });
    box.appendChild(chip);
  }
}

async function runAuthorizedWebAction(url, mode) {
  const out = document.getElementById('web-result-box');
  out.textContent = mode === 'summarize' ? 'Connexion & résumé local…' : 'Lecture de la page…';
  const call = (opts) => (mode === 'summarize'
    ? window.iaLocale.webSummarizePage(url, opts)
    : window.iaLocale.webFetchPage(url, opts));
  let res = await call({ authorized: false });
  if (res && res.needsAuthorization) {
    const ok = await askConfirm(
      'Autoriser l’accès Internet',
      `Orvion souhaite consulter « ${res.domain} » (${res.url}). Autoriser cet accès ?`
    );
    if (!ok) { out.textContent = 'Accès annulé par l’utilisateur.'; return; }
    res = await call({ authorized: true, alwaysAllow: false });
    refreshWebStatusUi();
  }
  if (!res || !res.ok) {
    out.textContent = (res && res.error) || 'Impossible de lire cette page.';
    return;
  }
  lastWebPage = res;
  lastWebSummary = res.summary || res.text || '';
  out.textContent = `${res.title}\n(${res.url})\n\n${lastWebSummary}`;
  if (mode === 'read') {
    speakChatReply(`${res.title}. ${lastWebSummary.slice(0, 900)}`);
  }
}

document.getElementById('btn-web-summarize').addEventListener('click', () => {
  const url = document.getElementById('web-url-input').value.trim();
  if (!url) return showToast('Entrez une URL publique.');
  runAuthorizedWebAction(url, 'summarize');
});
document.getElementById('btn-web-read-aloud').addEventListener('click', async () => {
  const url = document.getElementById('web-url-input').value.trim();
  if (lastWebSummary && (!url || (lastWebPage && lastWebPage.url === url))) {
    speakChatReply(lastWebSummary.slice(0, 900));
    return;
  }
  if (!url) return showToast('Entrez une URL publique.');
  await runAuthorizedWebAction(url, 'read');
});
document.getElementById('btn-web-index').addEventListener('click', async () => {
  if (!lastWebPage) return showToast('Résumez ou lisez d’abord une page web.');
  const r = await window.iaLocale.webIndexPage(lastWebPage);
  if (r && r.ok) showToast(`Page « ${lastWebPage.title} » indexée dans le RAG local.`);
  else showToast((r && r.error) || 'Indexation impossible.');
});

function renderAgentSteps() {
  const box = document.getElementById('agent-steps-list');
  box.textContent = '';
  if (!agentSteps.length) {
    const empty = document.createElement('div');
    empty.className = 'muted small';
    empty.textContent = 'Saisissez un objectif puis cliquez sur « Planifier ». Aucune action ne s’exécute sans votre validation.';
    box.appendChild(empty);
    return;
  }
  agentSteps.forEach((step, idx) => {
    const card = document.createElement('div');
    card.className = `agent-step ${step._state || ''}`;
    const head = document.createElement('div');
    head.className = 'settings-row';
    const title = document.createElement('strong');
    title.textContent = `${idx + 1}. ${step.description}`;
    const badge = document.createElement('span');
    badge.className = 'badge info';
    badge.textContent = `${step.tool} · ${step.risk}`;
    head.append(title, badge);
    card.appendChild(head);

    const argsTxt = document.createElement('div');
    argsTxt.className = 'muted small';
    argsTxt.textContent = JSON.stringify(step.args || {});
    card.appendChild(argsTxt);

    if (step._output) {
      const out = document.createElement('div');
      out.className = 'small';
      out.style.whiteSpace = 'pre-wrap';
      out.textContent = step._output;
      card.appendChild(out);
    }

    if (!step._state) {
      const row = document.createElement('div');
      row.className = 'service-actions';
      const okBtn = document.createElement('button');
      okBtn.className = 'btn btn-sm btn-primary';
      okBtn.textContent = '✅ Valider & exécuter';
      okBtn.addEventListener('click', async () => {
        okBtn.disabled = true;
        const r = await window.iaLocale.agentExecuteStep(step, true);
        if (r && r.ok) {
          step._state = 'done';
          step._output = r.output || 'Exécuté.';
          agentResults.push({ tool: step.tool, output: step._output });
          if (r.speak) speakChatReply(r.speak);
        } else {
          step._output = `Erreur : ${(r && r.error) || 'échec'}`;
          okBtn.disabled = false;
        }
        renderAgentSteps();
      });
      const skipBtn = document.createElement('button');
      skipBtn.className = 'btn btn-sm btn-ghost';
      skipBtn.textContent = '⏭ Ignorer';
      skipBtn.addEventListener('click', () => {
        step._state = 'skipped';
        renderAgentSteps();
      });
      row.append(okBtn, skipBtn);
      card.appendChild(row);
    }
    box.appendChild(card);
  });
}

document.getElementById('btn-agent-plan').addEventListener('click', async () => {
  const goal = document.getElementById('agent-goal-input').value.trim();
  if (!goal) return showToast('Entrez un objectif pour l’agent.');
  const btn = document.getElementById('btn-agent-plan');
  btn.disabled = true;
  btn.textContent = 'Planification…';
  const r = await window.iaLocale.agentPlan(goal);
  btn.disabled = false;
  btn.textContent = window.orvionI18n ? window.orvionI18n.t('agent.plan', 'Planifier') : 'Planifier';
  if (!r || !r.ok) return showToast((r && r.error) || 'Planification impossible.');
  agentSteps = (r.steps || []).map((s) => ({ ...s, _state: '', _output: '' }));
  agentResults = [];
  document.getElementById('agent-summary-wrap').classList.add('hidden');
  renderAgentSteps();
});

document.getElementById('btn-agent-synth').addEventListener('click', async () => {
  const goal = document.getElementById('agent-goal-input').value.trim();
  const r = await window.iaLocale.agentSynthesize(goal, agentResults);
  if (r && r.ok) {
    document.getElementById('agent-summary').textContent = r.summary;
    document.getElementById('agent-summary-wrap').classList.remove('hidden');
  }
});
document.getElementById('btn-agent-speak').addEventListener('click', () => {
  const txt = document.getElementById('agent-summary').textContent.trim();
  if (txt) speakChatReply(txt);
});

async function refreshFacesUi() {
  const st = await window.iaLocale.facesStatus();
  const badge = document.getElementById('face-status-badge');
  const dlBtn = document.getElementById('btn-face-download');
  if (st && st.ready) {
    badge.textContent = tr('face.ready', 'Prêt · {n} profil(s)').replace('{n}', st.profiles_count || 0);
    badge.className = 'badge ok';
    dlBtn.classList.add('hidden');
  } else {
    badge.textContent = st && st.mediapipe_installed ? tr('face.modelMissing', 'Modèle absent') : tr('face.senseRequired', 'Sense requis');
    badge.className = 'badge warn';
    if (st && st.mediapipe_installed && !st.model_installed) dlBtn.classList.remove('hidden');
  }
  const listRes = await window.iaLocale.facesList();
  const box = document.getElementById('faces-list');
  box.textContent = '';
  const faces = (listRes && listRes.faces) || [];
  for (const f of faces) {
    const row = document.createElement('div');
    row.className = 'knowledge-item';
    const left = document.createElement('div');
    left.textContent = `👤 ${f.name}${f.workspace_id ? ` → ${f.workspace_id}` : ''} (${f.samples} éch.)`;
    const del = document.createElement('button');
    del.className = 'btn btn-sm btn-ghost';
    del.textContent = '×';
    del.addEventListener('click', async () => {
      await window.iaLocale.facesDelete(f.id);
      refreshFacesUi();
    });
    row.append(left, del);
    box.appendChild(row);
  }
}

function captureFaceB64() {
  const vid = document.getElementById('face-video');
  const cvs = document.getElementById('face-canvas');
  if (!vid || !cvs || !faceStream || vid.readyState < 2) return null;
  cvs.width = 480;
  cvs.height = Math.round((vid.videoHeight / Math.max(1, vid.videoWidth)) * 480) || 270;
  cvs.getContext('2d').drawImage(vid, 0, 0, cvs.width, cvs.height);
  const url = cvs.toDataURL('image/jpeg', 0.85);
  return url.split(',')[1] || null;
}

document.getElementById('btn-face-cam').addEventListener('click', async () => {
  const btn = document.getElementById('btn-face-cam');
  if (faceStream) {
    faceStream.getTracks().forEach((t) => t.stop());
    faceStream = null;
    document.getElementById('face-video').srcObject = null;
    btn.textContent = 'Activer caméra';
    return;
  }
  try {
    faceStream = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 360 } });
    document.getElementById('face-video').srcObject = faceStream;
    await document.getElementById('face-video').play().catch(() => {});
    btn.textContent = 'Couper caméra';
  } catch (err) {
    showToast(`Caméra inaccessible : ${err.message}`);
  }
});
document.getElementById('btn-face-download').addEventListener('click', async () => {
  const r = await window.iaLocale.facesDownload();
  if (r && r.ok) { showToast('Modèle facial 478 pts prêt !'); refreshFacesUi(); }
  else showToast((r && r.error) || 'Téléchargement impossible.');
});
document.getElementById('btn-face-enroll').addEventListener('click', async () => {
  const name = document.getElementById('face-name-input').value.trim();
  const wsId = document.getElementById('face-ws-select').value;
  if (!name) return showToast('Saisissez d’abord un prénom.');
  const b64 = captureFaceB64();
  if (!b64) return showToast('Activez d’abord la caméra.');
  const r = await window.iaLocale.facesEnroll(b64, name, wsId);
  const resEl = document.getElementById('face-result');
  if (r && r.ok) {
    resEl.textContent = `✓ Visage de « ${r.face.name} » enregistré (${r.face.samples} échantillon(s), 0 photo stockée).`;
    document.getElementById('face-name-input').value = '';
    refreshFacesUi();
  } else {
    resEl.textContent = `✗ ${(r && r.error) || 'Échec enregistrement'}`;
  }
});
document.getElementById('btn-face-identify').addEventListener('click', async () => {
  const b64 = captureFaceB64();
  if (!b64) return showToast('Activez d’abord la caméra.');
  const r = await window.iaLocale.facesIdentify(b64);
  const resEl = document.getElementById('face-result');
  if (!r || !r.ok) { resEl.textContent = `✗ ${(r && r.error) || 'Erreur'}`; return; }
  if (!r.face_detected) { resEl.textContent = 'Aucun visage détecté face à la caméra.'; return; }
  if (r.matched && r.profile) {
    const greet = `Bonjour ${r.profile.name} !`;
    resEl.textContent = `✓ ${greet} (similarité ${Math.round(r.score * 100)} %)`;
    speakChatReply(greet);
    if (r.profile.workspace_id) {
      await window.iaLocale.workspacesSwitch(r.profile.workspace_id);
      refreshWorkspaces();
      loadKnowledgeTab();
    }
  } else {
    resEl.textContent = `Visage inconnu (score max ${Math.round((r.score || 0) * 100)} %).`;
  }
});

window.addEventListener('error', (ev) => {
  console.error('[Orvion renderer error]', ev.message || ev.error);
});
window.addEventListener('unhandledrejection', (ev) => {
  console.error('[Orvion unhandledrejection]', ev.reason);
});

// ---------------------------------------------------------------------------
// Dashboard v2.10.0 — Categories, Layouts, Display Views & Live PC Charts
// ---------------------------------------------------------------------------
const dashCharts = window.OrvionCharts ? new window.OrvionCharts.ResourceChartsManager() : null;
const dashState = {
  layout: 'standard',
  view: 'cards',
  showCharts: true,
  chartStyle: 'area',
  catFilter: 'all',
  collapsed: {},
  chartsPaused: false,
};
let metricsTimer = null;
let metricsBusy = false;

function isDashboardActive() {
  const el = document.getElementById('tab-dashboard');
  return Boolean(el && el.classList.contains('active'));
}

function saveDashboardPrefs(patch) {
  return window.iaLocale.saveConfig({ ui: patch }).then((cfg) => {
    currentConfig = cfg;
  }).catch(() => {});
}

function applyDashboardPrefs(uiCfg = {}, persist = false) {
  const tab = document.getElementById('tab-dashboard');
  if (!tab) return;

  if (['standard', 'monitoring', 'split', 'focus'].includes(uiCfg.dashboardLayout)) {
    dashState.layout = uiCfg.dashboardLayout;
  }
  if (['cards', 'compact', 'list'].includes(uiCfg.dashboardView)) {
    dashState.view = uiCfg.dashboardView;
  }
  if (typeof uiCfg.dashboardShowCharts === 'boolean') {
    dashState.showCharts = uiCfg.dashboardShowCharts;
  }
  if (['area', 'bars', 'gauges'].includes(uiCfg.dashboardChartStyle)) {
    dashState.chartStyle = uiCfg.dashboardChartStyle;
  }
  if (['all', 'modes', 'resources', 'services', 'peripherals', 'actions'].includes(uiCfg.dashboardCategoryFilter)) {
    dashState.catFilter = uiCfg.dashboardCategoryFilter;
  }
  if (typeof uiCfg.dashboardCollapsed === 'object' && uiCfg.dashboardCollapsed) {
    dashState.collapsed = { ...uiCfg.dashboardCollapsed };
  }
  if (Array.isArray(uiCfg.dashboardOrder) && uiCfg.dashboardOrder.length) {
    dashState.order = uiCfg.dashboardOrder.filter((c) => ['modes', 'resources', 'services', 'peripherals', 'actions'].includes(c));
    if (typeof applyDashboardOrderDom === 'function') applyDashboardOrderDom(dashState.order);
  }
  if (Array.isArray(uiCfg.dashboardPresets)) {
    dashState.presets = uiCfg.dashboardPresets;
    if (typeof refreshDashboardPresetsSelect === 'function') refreshDashboardPresetsSelect();
  }
  if (typeof uiCfg.targetDisplayId === 'string') {
    const dSel = document.getElementById('dash-display-select');
    if (dSel && [...dSel.options].some((o) => o.value === uiCfg.targetDisplayId)) {
      dSel.value = uiCfg.targetDisplayId;
    }
  }
  const ra = uiCfg.resourceAlerts;
  if (ra && typeof ra === 'object') {
    const en = document.getElementById('alert-enabled');
    const vr = document.getElementById('alert-vram');
    const rm = document.getElementById('alert-ram');
    const tp = document.getElementById('alert-temp');
    const cp = document.getElementById('alert-cpu');
    if (en) en.checked = ra.enabled !== false;
    if (vr && typeof ra.vramPct === 'number') vr.value = ra.vramPct;
    if (rm && typeof ra.ramPct === 'number') rm.value = ra.ramPct;
    if (tp && typeof ra.gpuTempC === 'number') tp.value = ra.gpuTempC;
    if (cp && typeof ra.cpuPct === 'number') cp.value = ra.cpuPct;
  }

  tab.setAttribute('data-dash-layout', dashState.layout);
  tab.setAttribute('data-dash-view', dashState.view);
  tab.setAttribute('data-cat-filter', dashState.catFilter);

  const layoutSel = document.getElementById('dash-layout-select');
  if (layoutSel && layoutSel.value !== dashState.layout) layoutSel.value = dashState.layout;
  const viewSel = document.getElementById('dash-view-select');
  if (viewSel && viewSel.value !== dashState.view) viewSel.value = dashState.view;
  const styleSel = document.getElementById('dash-chart-style');
  if (styleSel && styleSel.value !== dashState.chartStyle) styleSel.value = dashState.chartStyle;

  const chartsPanel = document.getElementById('dash-charts-panel');
  if (chartsPanel) chartsPanel.classList.toggle('hidden', !dashState.showCharts);
  const chartsBtn = document.getElementById('btn-dash-charts');
  if (chartsBtn) {
    chartsBtn.classList.toggle('btn-primary', dashState.showCharts);
    chartsBtn.classList.toggle('btn-ghost', !dashState.showCharts);
  }

  document.querySelectorAll('.dash-cat-pill').forEach((p) => {
    p.classList.toggle('active', p.dataset.catFilter === dashState.catFilter);
  });
  document.querySelectorAll('.dash-category').forEach((sec) => {
    const cat = sec.dataset.cat;
    const hideByFilter = dashState.catFilter !== 'all' && cat !== dashState.catFilter;
    sec.classList.toggle('hidden', hideByFilter);
    sec.classList.toggle('collapsed', Boolean(dashState.collapsed[cat]) && dashState.catFilter === 'all');
  });

  if (dashCharts) {
    dashCharts.observeCanvases();
    dashCharts.setStyle(dashState.chartStyle);
  }
  resetMetricsPolling();

  if (persist) {
    saveDashboardPrefs({
      dashboardLayout: dashState.layout,
      dashboardView: dashState.view,
      dashboardShowCharts: dashState.showCharts,
      dashboardChartStyle: dashState.chartStyle,
      dashboardCategoryFilter: dashState.catFilter,
      dashboardCollapsed: dashState.collapsed,
    });
  }
}

async function pollSystemMetricsOnce() {
  if (metricsBusy || !window.iaLocale.getSystemMetrics) return;
  metricsBusy = true;
  try {
    const m = await window.iaLocale.getSystemMetrics();
    if (!m) return;
    if (dashCharts) dashCharts.pushSample(m);

    const cpuBadge = document.getElementById('cpu-pct-badge');
    if (cpuBadge) cpuBadge.textContent = `CPU ${m.cpuPct}%`;

    const ramBar = document.getElementById('ram-bar');
    if (ramBar) ramBar.style.width = `${m.ramPct}%`;
    const ramInfo = document.getElementById('ram-info');
    if (ramInfo) ramInfo.textContent = `${m.freeRamGB} / ${m.totalRamGB} Go`;

    if (m.gpu && m.gpu.totalMiB > 0) {
      const gpuBar = document.getElementById('gpu-bar');
      if (gpuBar) gpuBar.style.width = `${m.gpu.vramPct}%`;
      const gpuVram = document.getElementById('gpu-vram');
      if (gpuVram && m.gpu.exact) {
        gpuVram.textContent = `${(m.gpu.usedMiB / 1024).toFixed(1)} / ${(m.gpu.totalMiB / 1024).toFixed(1)} Go`;
      }
    }
    if (typeof m.lastTokPerSec === 'number') {
      const spd = document.getElementById('strata-speed');
      if (spd) spd.textContent = `${m.lastTokPerSec.toFixed(1)} tok/s`;
    }

    const resBadge = document.getElementById('dash-cat-resources-badge');
    if (resBadge) {
      const parts = [`CPU ${m.cpuPct}%`, `RAM ${m.ramPct}%`];
      if (m.gpu && m.gpu.totalMiB > 0) {
        parts.push(`VRAM ${m.gpu.vramPct}%${typeof m.gpu.tempC === 'number' ? ` · ${m.gpu.tempC}°C` : ''}`);
      }
      resBadge.textContent = parts.join(' · ');
    }
    if (typeof renderResourceAlertsBanner === 'function') {
      renderResourceAlertsBanner(m.alerts || []);
    }
  } catch { /* non-fatal */ } finally {
    metricsBusy = false;
  }
}

function resetMetricsPolling() {
  if (metricsTimer) {
    clearInterval(metricsTimer);
    metricsTimer = null;
  }
  if (windowVisible && isDashboardActive() && dashState.showCharts && !dashState.chartsPaused) {
    pollSystemMetricsOnce();
    metricsTimer = setInterval(pollSystemMetricsOnce, 2000);
  }
}

function bindDashboardControls() {
  const layoutSel = document.getElementById('dash-layout-select');
  if (layoutSel) {
    layoutSel.addEventListener('change', (e) => {
      applyDashboardPrefs({ dashboardLayout: e.target.value }, true);
    });
  }
  const viewSel = document.getElementById('dash-view-select');
  if (viewSel) {
    viewSel.addEventListener('change', (e) => {
      applyDashboardPrefs({ dashboardView: e.target.value }, true);
    });
  }
  const chartsBtn = document.getElementById('btn-dash-charts');
  if (chartsBtn) {
    chartsBtn.addEventListener('click', () => {
      applyDashboardPrefs({ dashboardShowCharts: !dashState.showCharts }, true);
    });
  }
  const styleSel = document.getElementById('dash-chart-style');
  if (styleSel) {
    styleSel.addEventListener('change', (e) => {
      applyDashboardPrefs({ dashboardChartStyle: e.target.value }, true);
    });
  }
  const pauseBtn = document.getElementById('btn-charts-pause');
  if (pauseBtn) {
    pauseBtn.addEventListener('click', () => {
      dashState.chartsPaused = !dashState.chartsPaused;
      pauseBtn.textContent = dashState.chartsPaused
        ? (window.orvionI18n ? window.orvionI18n.t('dash.charts.resume', 'Reprendre') : 'Reprendre')
        : (window.orvionI18n ? window.orvionI18n.t('dash.charts.pause', 'Pause') : 'Pause');
      resetMetricsPolling();
    });
  }
  const clearBtn = document.getElementById('btn-charts-clear');
  if (clearBtn) {
    clearBtn.addEventListener('click', () => {
      if (dashCharts) dashCharts.clear();
    });
  }
  document.querySelectorAll('.dash-cat-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      applyDashboardPrefs({ dashboardCategoryFilter: pill.dataset.catFilter || 'all' }, true);
    });
  });
  document.querySelectorAll('.dash-cat-toggle').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cat = btn.dataset.catToggle;
      if (!cat) return;
      const next = { ...dashState.collapsed, [cat]: !dashState.collapsed[cat] };
      applyDashboardPrefs({ dashboardCollapsed: next }, true);
    });
  });
}

// ---------------------------------------------------------------------------
// v3.0.0 — Universal Dictation, Smart Alerts, Routines & Local Meetings
// ---------------------------------------------------------------------------
const dismissedAlertIds = new Set();

function renderResourceAlertsBanner(alerts = []) {
  const banner = document.getElementById('dash-alerts-banner');
  if (!banner) return;
  const visible = (alerts || []).filter((a) => !dismissedAlertIds.has(a.id));
  banner.textContent = '';
  if (!visible.length) {
    banner.classList.add('hidden');
    return;
  }
  banner.classList.remove('hidden');
  for (const a of visible) {
    const pill = document.createElement('div');
    pill.className = `alert-pill ${a.severity === 'critical' ? 'critical' : ''}`;
    const msg = document.createElement('span');
    msg.textContent = `⚠ ${a.message}`;
    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '6px';
    if (a.suggestedAction === 'game_mode') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm btn-warn';
      btn.textContent = a.actionLabel || 'Mode Jeu';
      btn.addEventListener('click', () => document.getElementById('btn-mode-game').click());
      actions.appendChild(btn);
    } else if (a.suggestedAction === 'open_models') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'btn btn-sm btn-ghost';
      btn.textContent = a.actionLabel || 'Modèles';
      btn.addEventListener('click', () => document.querySelector('.nav-btn[data-tab="models"]').click());
      actions.appendChild(btn);
    }
    const dismiss = document.createElement('button');
    dismiss.type = 'button';
    dismiss.className = 'btn btn-sm btn-ghost';
    dismiss.textContent = '×';
    dismiss.title = 'Masquer temporairement';
    dismiss.addEventListener('click', () => {
      dismissedAlertIds.add(a.id);
      renderResourceAlertsBanner(alerts);
    });
    actions.appendChild(dismiss);
    pill.append(msg, actions);
    banner.appendChild(pill);
  }
}

async function refreshRoutinesUi() {
  const box = document.getElementById('routines-list');
  if (!box || !window.iaLocale.routinesList) return;
  const list = await window.iaLocale.routinesList();
  box.textContent = '';
  for (const r of list || []) {
    const card = document.createElement('div');
    card.className = 'routine-card';
    const head = document.createElement('div');
    head.className = 'routine-head';
    const name = document.createElement('span');
    name.className = 'routine-name';
    const rName = r.builtin ? tr(`routines.${r.id}.name`, r.name) : r.name;
    name.textContent = `${r.icon || '⚡'} ${rName}`;
    head.appendChild(name);
    if (!r.builtin) {
      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'chat-del';
      del.title = tr('routines.delTitle', 'Supprimer cette routine');
      del.textContent = '×';
      del.addEventListener('click', async () => {
        await window.iaLocale.routinesDelete(r.id);
        refreshRoutinesUi();
      });
      head.appendChild(del);
    }
    const desc = document.createElement('div');
    desc.className = 'routine-desc';
    desc.textContent = r.builtin
      ? tr(`routines.${r.id}.desc`, r.description || `${(r.steps || []).length} step(s)`)
      : (r.description || `${(r.steps || []).length} ${isEn() ? 'step(s)' : 'étape(s)'}`);
    const actRow = document.createElement('div');
    actRow.className = 'routine-actions';
    const runBtn = document.createElement('button');
    runBtn.type = 'button';
    runBtn.className = 'btn btn-sm btn-primary';
    runBtn.textContent = tr('routines.run', 'Lancer');
    runBtn.addEventListener('click', () => runRoutineUi(r.id));
    actRow.appendChild(runBtn);
    card.append(head, desc, actRow);
    box.appendChild(card);
  }
}

async function runRoutineUi(id) {
  const out = document.getElementById('routines-output');
  if (out) out.textContent = tr('routines.running', 'Exécution de la routine…');
  const res = await window.iaLocale.routinesRun(id);
  if (!res || !res.ok) {
    showToast((res && res.error) || tr('routines.failed', 'Échec de la routine.'));
    if (out) out.textContent = (res && res.error) || tr('routines.failed', 'Échec.');
    return;
  }
  const summary = [`✓ ${res.routine.name}`, ...(res.logLines || [])].join('\n');
  if (out) out.textContent = summary;
  showToast(`Routine « ${res.routine.name} » exécutée.`);
  refreshWorkspaces();
  refreshRemindersUi();
  refreshStatus(true);
  if (res.spokenSummary && typeof speakChatReply === 'function') {
    speakChatReply(res.spokenSummary);
  }
}

// Local Meeting Recorder (WASAPI loopback + mic -> Whisper CPU -> RAG)
const meetingState = {
  active: false,
  startedAt: 0,
  timerId: null,
  chunkTimerId: null,
  audioCtx: null,
  processor: null,
  muteGain: null,
  sysStream: null,
  micStream: null,
  pcmChunks: [],
  transcribing: false,
  mode: 'both',
};

function blobToB64Simple(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const s = String(reader.result || '');
      resolve(s.includes(',') ? s.split(',')[1] : '');
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function drawMeetingMeter(rms) {
  const cvs = document.getElementById('meeting-meter');
  if (!cvs) return;
  const ctx = cvs.getContext('2d');
  ctx.clearRect(0, 0, cvs.width, cvs.height);
  const pct = Math.min(1, rms * 5.2);
  const grad = ctx.createLinearGradient(0, 0, cvs.width, 0);
  grad.addColorStop(0, '#38bdf8');
  grad.addColorStop(0.7, '#22c55e');
  grad.addColorStop(1, '#f43f5e');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, cvs.width * pct, cvs.height);
}

async function flushMeetingAudioChunk(final = false) {
  if (!meetingState.pcmChunks.length || !window.OrvionAudioVad) return;
  if (meetingState.transcribing && !final) return;
  meetingState.transcribing = true;
  const chunks = meetingState.pcmChunks.splice(0, meetingState.pcmChunks.length);
  const statusEl = document.getElementById('meeting-status');
  try {
    let total = 0;
    for (const c of chunks) total += c.length;
    if (total < 8000) return;
    const merged = new Float32Array(total);
    let pos = 0;
    for (const c of chunks) { merged.set(c, pos); pos += c.length; }
    const wav = window.OrvionAudioVad.encodeWav16k(merged);
    if (statusEl) statusEl.textContent = 'Transcription locale Whisper CPU…';
    const b64 = await blobToB64Simple(wav);
    const tr = await window.iaLocale.senseTranscribeAudio(b64, 'audio/wav');
    if (tr && tr.ok && tr.text && tr.text.trim()) {
      const box = document.getElementById('meeting-transcript');
      const nowTxt = new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      box.value = `${box.value ? `${box.value}\n` : ''}[${nowTxt}] ${tr.text.trim()}`;
      box.scrollTop = box.scrollHeight;
      if (statusEl) statusEl.textContent = `Dernière tranche transcrite (${tr.elapsedMs || 0} ms).`;
    } else if (tr && !tr.ok && statusEl) {
      statusEl.textContent = tr.error || 'Whisper indisponible.';
    }
  } catch (err) {
    if (statusEl) statusEl.textContent = `Erreur transcription : ${err.message}`;
  } finally {
    meetingState.transcribing = false;
  }
}

function releaseMeetingStreams() {
  if (meetingState.timerId) { clearInterval(meetingState.timerId); meetingState.timerId = null; }
  if (meetingState.chunkTimerId) { clearInterval(meetingState.chunkTimerId); meetingState.chunkTimerId = null; }
  if (meetingState.processor) { try { meetingState.processor.disconnect(); } catch { /* ignore */ } meetingState.processor = null; }
  if (meetingState.muteGain) { try { meetingState.muteGain.disconnect(); } catch { /* ignore */ } meetingState.muteGain = null; }
  if (meetingState.audioCtx) { try { meetingState.audioCtx.close(); } catch { /* ignore */ } meetingState.audioCtx = null; }
  if (meetingState.sysStream) { try { meetingState.sysStream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ } meetingState.sysStream = null; }
  if (meetingState.micStream) { try { meetingState.micStream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ } meetingState.micStream = null; }
  drawMeetingMeter(0);
}

async function startMeetingCapture() {
  if (meetingState.active || !window.OrvionAudioVad) return;
  const mode = (document.getElementById('meeting-source-select') && document.getElementById('meeting-source-select').value) || 'both';
  meetingState.mode = mode;
  const statusEl = document.getElementById('meeting-status');
  try {
    const micId = (currentConfig && currentConfig.voice && currentConfig.voice.micDeviceId) || '';
    meetingState.micStream = await window.OrvionAudioVad.openMicStream(micId);

    if (mode === 'both' && navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function') {
      try {
        meetingState.sysStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      } catch {
        if (statusEl) statusEl.textContent = 'Loopback audio PC indisponible — capture micro seul.';
        meetingState.mode = 'mic';
      }
    }

    const audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') await audioCtx.resume().catch(() => {});
    const mixer = audioCtx.createGain();
    mixer.gain.value = 1.0;

    const micSrc = audioCtx.createMediaStreamSource(new MediaStream(meetingState.micStream.getAudioTracks()));
    micSrc.connect(mixer);

    if (meetingState.sysStream && meetingState.sysStream.getAudioTracks().length) {
      const sysSrc = audioCtx.createMediaStreamSource(new MediaStream(meetingState.sysStream.getAudioTracks()));
      sysSrc.connect(mixer);
    }

    const processor = audioCtx.createScriptProcessor(4096, 1, 1);
    const muteGain = audioCtx.createGain();
    muteGain.gain.value = 0;
    mixer.connect(processor);
    processor.connect(muteGain);
    muteGain.connect(audioCtx.destination);

    meetingState.audioCtx = audioCtx;
    meetingState.processor = processor;
    meetingState.muteGain = muteGain;
    meetingState.pcmChunks = [];
    meetingState.active = true;
    meetingState.startedAt = Date.now();

    processor.onaudioprocess = (ev) => {
      if (!meetingState.active) return;
      const raw = ev.inputBuffer.getChannelData(0);
      let sum = 0;
      for (let i = 0; i < raw.length; i += 1) sum += raw[i] * raw[i];
      drawMeetingMeter(Math.sqrt(sum / Math.max(1, raw.length)));
      meetingState.pcmChunks.push(window.OrvionAudioVad.downsampleTo16k(raw, audioCtx.sampleRate));
    };

    document.getElementById('btn-meeting-start').classList.add('hidden');
    document.getElementById('btn-meeting-stop').classList.remove('hidden');
    if (statusEl) {
      statusEl.textContent = meetingState.mode === 'both'
        ? 'Capture active (Audio PC + Micro) — transcription toutes les 25 s.'
        : 'Capture active (Micro seul) — transcription toutes les 25 s.';
    }
    meetingState.timerId = setInterval(() => {
      const elapsed = Math.floor((Date.now() - meetingState.startedAt) / 1000);
      const mm = String(Math.floor(elapsed / 60)).padStart(2, '0');
      const ss = String(elapsed % 60).padStart(2, '0');
      const tEl = document.getElementById('meeting-timer');
      if (tEl) tEl.textContent = `${mm}:${ss}`;
    }, 1000);
    meetingState.chunkTimerId = setInterval(() => flushMeetingAudioChunk(false), 25000);
  } catch (err) {
    releaseMeetingStreams();
    meetingState.active = false;
    showToast(`Impossible de démarrer la capture : ${err.message}`);
  }
}

async function stopMeetingCaptureAndSummarize() {
  if (!meetingState.active) return;
  meetingState.active = false;
  const durationSec = Math.round((Date.now() - meetingState.startedAt) / 1000);
  releaseMeetingStreams();
  document.getElementById('btn-meeting-start').classList.remove('hidden');
  document.getElementById('btn-meeting-stop').classList.add('hidden');
  await flushMeetingAudioChunk(true);
  await summarizeMeetingTranscript(durationSec);
}

async function summarizeMeetingTranscript(durationSec = 0) {
  const title = (document.getElementById('meeting-title-input').value || '').trim() || `Réunion ${new Date().toLocaleDateString('fr-FR')}`;
  const transcript = (document.getElementById('meeting-transcript').value || '').trim();
  const statusEl = document.getElementById('meeting-status');
  if (!transcript) {
    if (statusEl) statusEl.textContent = 'Aucune transcription à résumer.';
    return;
  }
  if (statusEl) statusEl.textContent = 'Synthèse structurée LLM + indexation RAG…';
  const r = await window.iaLocale.meetingSummarizeSave({
    title,
    transcript,
    durationSec,
    mode: meetingState.mode,
  });
  if (!r || !r.ok) {
    if (statusEl) statusEl.textContent = (r && r.error) || 'Erreur lors de la synthèse.';
    return;
  }
  document.getElementById('meeting-summary').textContent = r.summary || '';
  if (statusEl) statusEl.textContent = `✓ Compte-rendu enregistré (${r.meeting.filename}) et indexé dans le RAG local !`;
  showToast('Compte-rendu enregistré et ajouté à votre base RAG.');
  refreshMeetingsUi(r.meetings);
  loadKnowledgeTab();
}

async function refreshMeetingsUi(preloaded = null) {
  const box = document.getElementById('meetings-list');
  if (!box || !window.iaLocale.meetingsList) return;
  const list = Array.isArray(preloaded) ? preloaded : await window.iaLocale.meetingsList();
  box.textContent = '';
  if (!list || !list.length) {
    const empty = document.createElement('span');
    empty.className = 'muted small';
    empty.textContent = 'Aucun compte-rendu enregistré.';
    box.appendChild(empty);
    return;
  }
  for (const m of list) {
    const row = document.createElement('div');
    row.className = 'knowledge-item';
    const left = document.createElement('div');
    left.textContent = `📝 ${m.title} (${new Date(m.updatedAt).toLocaleDateString('fr-FR')})`;
    const right = document.createElement('div');
    right.style.display = 'flex';
    right.style.gap = '6px';
    const openBtn = document.createElement('button');
    openBtn.className = 'btn btn-sm btn-ghost';
    openBtn.textContent = 'Ouvrir';
    openBtn.addEventListener('click', () => window.iaLocale.meetingsOpen(m.filename));
    const delBtn = document.createElement('button');
    delBtn.className = 'btn btn-sm btn-ghost';
    delBtn.textContent = '×';
    delBtn.addEventListener('click', async () => {
      const dr = await window.iaLocale.meetingsDelete(m.filename);
      refreshMeetingsUi(dr && dr.meetings);
    });
    right.append(openBtn, delBtn);
    row.append(left, right);
    box.appendChild(row);
  }
}

function bindProductivityV3Controls() {
  const dictBtn = document.getElementById('btn-dictation');
  if (dictBtn) dictBtn.addEventListener('click', () => window.iaLocale.toggleDictation());

  const alertsCfgBtn = document.getElementById('btn-alerts-config');
  if (alertsCfgBtn) {
    alertsCfgBtn.addEventListener('click', () => {
      document.getElementById('dash-alerts-config').classList.toggle('hidden');
    });
  }
  const alertsSaveBtn = document.getElementById('btn-alerts-save');
  if (alertsSaveBtn) {
    alertsSaveBtn.addEventListener('click', async () => {
      const payload = {
        enabled: document.getElementById('alert-enabled').checked,
        vramPct: Number(document.getElementById('alert-vram').value) || 95,
        ramPct: Number(document.getElementById('alert-ram').value) || 92,
        gpuTempC: Number(document.getElementById('alert-temp').value) || 82,
        cpuPct: Number(document.getElementById('alert-cpu').value) || 95,
      };
      dismissedAlertIds.clear();
      currentConfig = await window.iaLocale.saveConfig({ ui: { resourceAlerts: payload } });
      document.getElementById('dash-alerts-config').classList.add('hidden');
      showToast('Seuils d’alerte PC enregistrés.');
      pollSystemMetricsOnce();
    });
  }

  const addRoutineBtn = document.getElementById('btn-routine-add');
  if (addRoutineBtn) {
    addRoutineBtn.addEventListener('click', async () => {
      const vals = await askForm(
        'Nouvelle routine',
        'Créez une routine personnalisée déclenchable en 1 clic ou à la voix (« Lance la routine … »).',
        [
          { id: 'name', label: 'Nom', placeholder: 'Ex. Revue matinale' },
          { id: 'mode', label: 'Mode (ia-max, game, desk, off)', placeholder: 'ia-max' },
          { id: 'reminder', label: 'Rappel optionnel (texte)', placeholder: 'Pause étirements' },
          { id: 'delay', label: 'Dans combien de minutes ?', placeholder: '45' },
        ]
      );
      if (!vals || !vals.name || !vals.name.trim()) return;
      const steps = [];
      const m = (vals.mode || 'ia-max').trim().toLowerCase();
      if (['ia-max', 'game', 'desk', 'off'].includes(m)) steps.push({ type: 'apply_mode', mode: m });
      steps.push({ type: 'pc_status' });
      if (vals.reminder && vals.reminder.trim()) {
        steps.push({ type: 'reminder', text: vals.reminder.trim(), delayMinutes: Number(vals.delay) || 30 });
      }
      const res = await window.iaLocale.routinesSave({
        name: vals.name.trim(),
        icon: '⚡',
        description: `Mode ${m}${vals.reminder ? ` + rappel (${vals.delay || 30} min)` : ''}`,
        steps,
      });
      if (res && res.ok) {
        showToast(`Routine « ${res.routine.name} » créée.`);
        refreshRoutinesUi();
      } else {
        showToast((res && res.error) || 'Erreur création routine.');
      }
    });
  }

  const mQuick = document.getElementById('btn-meeting-quick');
  if (mQuick) {
    mQuick.addEventListener('click', () => {
      document.querySelector('.nav-btn[data-tab="knowledge"]').click();
      setTimeout(() => {
        const el = document.getElementById('meeting-title-input');
        if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.focus(); }
      }, 120);
    });
  }
  const mStart = document.getElementById('btn-meeting-start');
  if (mStart) mStart.addEventListener('click', startMeetingCapture);
  const mStop = document.getElementById('btn-meeting-stop');
  if (mStop) mStop.addEventListener('click', stopMeetingCaptureAndSummarize);
  const mSumText = document.getElementById('btn-meeting-summarize-text');
  if (mSumText) mSumText.addEventListener('click', () => summarizeMeetingTranscript(0));
  const mSpeak = document.getElementById('btn-meeting-speak');
  if (mSpeak) {
    mSpeak.addEventListener('click', () => {
      const txt = (document.getElementById('meeting-summary').textContent || '').trim();
      if (txt) speakChatReply(txt);
    });
  }
}

// ---------------------------------------------------------------------------
// v3.0.0 Category 2 — Supervised MCP, Watch Folder + OCR, Assisted Memory & Arena
// ---------------------------------------------------------------------------
async function maybeSuggestMemoryFromText(userText) {
  const bar = document.getElementById('chat-memory-suggest');
  if (!bar || !window.iaLocale.memorySuggest) return;
  const suggestions = await window.iaLocale.memorySuggest(userText).catch(() => []);
  bar.textContent = '';
  if (!suggestions || !suggestions.length) {
    bar.classList.add('hidden');
    return;
  }
  const s = suggestions[0];
  const label = document.createElement('span');
  label.textContent = `💡 Mémoriser ? « ${s.text.slice(0, 90)}${s.text.length > 90 ? '…' : ''} »`;
  const actions = document.createElement('div');
  actions.style.display = 'flex';
  actions.style.gap = '6px';

  const savePerm = document.createElement('button');
  savePerm.type = 'button';
  savePerm.className = 'btn btn-sm btn-primary';
  savePerm.textContent = '✓ Permanent';
  savePerm.addEventListener('click', async () => {
    const r = await window.iaLocale.memoryAdd({ category: s.category, text: s.text, expiresInDays: null });
    bar.classList.add('hidden');
    showToast(r && r.ok ? 'Souvenir mémorisé (permanent).' : 'Impossible d’enregistrer.');
  });

  const saveTmp = document.createElement('button');
  saveTmp.type = 'button';
  saveTmp.className = 'btn btn-sm btn-ghost';
  saveTmp.textContent = `⏳ ${s.suggestedTtlDays || 7} jours`;
  saveTmp.addEventListener('click', async () => {
    const days = s.suggestedTtlDays || 7;
    const r = await window.iaLocale.memoryAdd({ category: s.category, text: s.text, expiresInDays: days });
    bar.classList.add('hidden');
    showToast(r && r.ok ? `Souvenir temporaire mémorisé (${days} j).` : 'Impossible d’enregistrer.');
  });

  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'btn btn-sm btn-ghost';
  dismiss.textContent = '×';
  dismiss.addEventListener('click', () => bar.classList.add('hidden'));

  actions.append(savePerm, saveTmp, dismiss);
  bar.append(label, actions);
  bar.classList.remove('hidden');
}

function syncRagWatchUi() {
  const chk = document.getElementById('chk-rag-watch');
  const pEl = document.getElementById('rag-watch-path');
  const ragCfg = (currentConfig && currentConfig.rag) || {};
  if (chk) chk.checked = Boolean(ragCfg.watchEnabled);
  if (pEl) pEl.textContent = ragCfg.watchFolder || 'Documents\\Orvion-RAG';
}

let mcpPresetsCache = [];

async function loadMcpUi(forcePresets = false) {
  const presetSel = document.getElementById('mcp-preset-select');
  const listEl = document.getElementById('mcp-servers-list');
  if (!presetSel || !listEl || !window.iaLocale.mcpList) return;
  if (!mcpPresetsCache.length) {
    mcpPresetsCache = (await window.iaLocale.mcpPresets()) || [];
  }
  if (forcePresets || !presetSel.options.length) {
    const prevVal = presetSel.value;
    presetSel.textContent = '';
    for (const p of mcpPresetsCache) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = tr(`mcp.preset.${p.id}`, p.label);
      presetSel.appendChild(opt);
    }
    if (prevVal) presetSel.value = prevVal;
  }
  const servers = (await window.iaLocale.mcpList()) || [];
  listEl.textContent = '';
  if (!servers.length) {
    const empty = document.createElement('div');
    empty.className = 'muted small';
    empty.textContent = tr('mcp.empty', 'Aucun serveur MCP configuré. Sélectionnez un modèle ci-dessus (Git, SQLite, Fichiers, Obsidian…) pour en ajouter un.');
    listEl.appendChild(empty);
    return;
  }
  for (const s of servers) {
    const row = document.createElement('div');
    row.className = 'mcp-server-row';
    const info = document.createElement('div');
    const title = document.createElement('strong');
    title.textContent = `🔌 ${s.name}`;
    const cmd = document.createElement('div');
    cmd.className = 'mcp-cmd';
    cmd.textContent = `${s.command} ${(s.args || []).join(' ')}`;
    info.append(title, cmd);

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '6px';
    const discBtn = document.createElement('button');
    discBtn.type = 'button';
    discBtn.className = 'btn btn-sm btn-primary';
    discBtn.textContent = tr('mcp.discover', 'Découvrir outils');
    discBtn.addEventListener('click', async () => {
      const out = document.getElementById('mcp-tools-output');
      out.classList.remove('hidden');
      out.textContent = `Connexion stdio à « ${s.name} »…`;
      const r = await window.iaLocale.mcpDiscover(s.id);
      if (!r || !r.ok) {
        out.textContent = `✗ ${(r && r.error) || 'Connexion MCP impossible'}`;
        return;
      }
      if (!r.tools || !r.tools.length) {
        out.textContent = `✓ Connecté à « ${s.name} », mais aucun outil exposé.`;
        return;
      }
      out.textContent = `✓ ${r.tools.length} outil(s) MCP disponible(s) pour « ${s.name} » (aussi utilisables par /agent) :\n\n` +
        r.tools.map((t) => `• ${t.name} — ${t.description || 'Sans description'}`).join('\n');
      showToast(`${r.tools.length} outil(s) MCP découvert(s) pour ${s.name}.`);
    });
    const runBtn = document.createElement('button');
    runBtn.type = 'button';
    runBtn.className = 'btn btn-sm btn-ghost';
    runBtn.textContent = tr('mcp.run', 'Exécuter…');
    runBtn.addEventListener('click', async () => {
      const vals = await askForm(
        `Appeler un outil MCP (${s.name})`,
        'Validation humaine obligatoire avant exécution.',
        [
          { id: 'toolName', label: 'Nom de l’outil', placeholder: 'Ex. list_directory' },
          { id: 'argsJson', label: 'Arguments JSON', placeholder: '{}' },
        ]
      );
      if (!vals || !vals.toolName || !vals.toolName.trim()) return;
      let argsObj = {};
      try { argsObj = vals.argsJson && vals.argsJson.trim() ? JSON.parse(vals.argsJson) : {}; }
      catch { return showToast('Arguments JSON invalides.'); }
      const ok = await askConfirm(
        `Autoriser l’outil MCP ${vals.toolName.trim()} ?`,
        `Serveur : ${s.name}\nArguments : ${JSON.stringify(argsObj)}`
      );
      if (!ok) return;
      const out = document.getElementById('mcp-tools-output');
      out.classList.remove('hidden');
      out.textContent = `Exécution supervisée de ${vals.toolName.trim()}…`;
      const r = await window.iaLocale.mcpCall(s.id, vals.toolName.trim(), argsObj, true);
      out.textContent = r && r.ok
        ? `✓ ${vals.toolName.trim()}\n\n${r.output || '(vide)'}`
        : `✗ ${(r && r.error) || (r && r.output) || 'Échec'}`;
    });
    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'btn btn-sm btn-ghost';
    delBtn.textContent = '×';
    delBtn.addEventListener('click', async () => {
      await window.iaLocale.mcpDelete(s.id);
      loadMcpUi();
    });
    actions.append(discBtn, runBtn, delBtn);
    row.append(info, actions);
    listEl.appendChild(row);
  }
}

let arenaTargetsCache = [];
let arenaUiActive = false;
const arenaBuf = { a: '', b: '' };

async function enterArenaUi(notify = true) {
  arenaUiActive = true;
  if (!window.iaLocale.arenaEnter) return loadArenaTargets();
  const r = await window.iaLocale.arenaEnter().catch(() => null);
  await loadArenaTargets();
  if (notify && r && Array.isArray(r.started) && r.started.length) {
    showToast(`Arena : ${r.started.join(' + ')} activé temporairement pour la comparaison.`);
    refreshStatus(false);
  }
}

async function leaveArenaUi() {
  if (!arenaUiActive) return;
  arenaUiActive = false;
  if (!window.iaLocale.arenaLeave) return;
  const r = await window.iaLocale.arenaLeave().catch(() => null);
  if (r && Array.isArray(r.stopped) && r.stopped.length) {
    showToast(`Arena fermée : ${r.stopped.join(' + ')} remis en veille.`);
    refreshStatus(false);
  }
}

async function loadArenaTargets() {
  const selA = document.getElementById('arena-model-a');
  const selB = document.getElementById('arena-model-b');
  if (!selA || !selB || !window.iaLocale.arenaListTargets) return;
  const r = await window.iaLocale.arenaListTargets();
  arenaTargetsCache = (r && r.targets) || [];
  const fill = (sel, defaultIdx) => {
    sel.textContent = '';
    if (!arenaTargetsCache.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = 'Aucun modèle actif (démarrez Strata ou Ollama)';
      sel.appendChild(opt);
      return;
    }
    arenaTargetsCache.forEach((t, i) => {
      const opt = document.createElement('option');
      opt.value = String(i);
      opt.textContent = t.label;
      if (i === Math.min(defaultIdx, arenaTargetsCache.length - 1)) opt.selected = true;
      sel.appendChild(opt);
    });
  };
  fill(selA, 0);
  fill(selB, arenaTargetsCache.length > 1 ? 1 : 0);
}

function bindCategory2V3Controls() {
  // Watch Folder + OCR Image
  const chkWatch = document.getElementById('chk-rag-watch');
  if (chkWatch) {
    chkWatch.addEventListener('change', async (e) => {
      const r = await window.iaLocale.ragWatchToggle(e.target.checked);
      if (currentConfig) currentConfig.rag = { ...(currentConfig.rag || {}), watchEnabled: r.watchEnabled, watchFolder: r.watchFolder };
      syncRagWatchUi();
      showToast(r.watchEnabled ? `Surveillance RAG active (${r.scanned || 0} fichier(s) indexé(s)).` : 'Surveillance RAG arrêtée.');
      loadKnowledgeTab();
    });
  }
  const pickWatch = document.getElementById('btn-rag-watch-pick');
  if (pickWatch) {
    pickWatch.addEventListener('click', async () => {
      const r = await window.iaLocale.ragWatchPick();
      if (r && r.ok) {
        if (currentConfig) currentConfig.rag = { ...(currentConfig.rag || {}), watchFolder: r.watchFolder };
        syncRagWatchUi();
        showToast(`Dossier surveillé : ${r.watchFolder}`);
      }
    });
  }
  const ocrBtn = document.getElementById('btn-rag-ocr-image');
  if (ocrBtn) {
    ocrBtn.addEventListener('click', async () => {
      ocrBtn.disabled = true;
      ocrBtn.textContent = 'OCR…';
      const r = await window.iaLocale.ragOcrImage();
      ocrBtn.disabled = false;
      ocrBtn.textContent = window.orvionI18n ? window.orvionI18n.t('knowledge.ragOcr', 'OCR Image') : 'OCR Image';
      if (r && r.ok) {
        showToast(`OCR terminé : ${r.added} image(s) indexée(s) dans le RAG.`);
        loadKnowledgeTab();
      } else if (r && !r.canceled) {
        showToast(r.error || 'OCR impossible.');
      }
    });
  }
  if (window.iaLocale.onRagWatchEvent) {
    window.iaLocale.onRagWatchEvent((ev) => {
      if (!ev || !ev.filename) return;
      showToast(`RAG auto : « ${ev.filename} » indexé${ev.isOcr ? ' (OCR)' : ''}.`);
      if (document.getElementById('tab-knowledge').classList.contains('active')) {
        loadKnowledgeTab();
      }
    });
  }

  // MCP add server
  const mcpAdd = document.getElementById('btn-mcp-add');
  if (mcpAdd) {
    mcpAdd.addEventListener('click', async () => {
      const presetId = document.getElementById('mcp-preset-select').value;
      const preset = mcpPresetsCache.find((p) => p.id === presetId) || { label: 'Serveur MCP', command: 'node', args: [] };
      const vals = await askForm(
        `Ajouter serveur MCP — ${preset.label}`,
        preset.description || 'Serveur stdio JSON-RPC local (validation humaine à chaque appel).',
        [
          { id: 'name', label: 'Nom', placeholder: preset.label },
          { id: 'command', label: 'Commande', placeholder: preset.command },
          { id: 'args', label: 'Arguments (séparés par des espaces)', placeholder: (preset.args || []).join(' ') },
        ]
      );
      if (!vals) return;
      const res = await window.iaLocale.mcpSave({
        name: (vals.name || '').trim() || preset.label,
        command: (vals.command || '').trim() || preset.command,
        args: (vals.args || '').trim() || preset.args,
      });
      if (res && res.ok) {
        showToast(`Serveur MCP « ${res.server.name} » ajouté.`);
        loadMcpUi();
      } else showToast((res && res.error) || 'Erreur ajout MCP.');
    });
  }

  // Local Model Arena
  const arenaRefresh = document.getElementById('btn-arena-refresh');
  if (arenaRefresh) arenaRefresh.addEventListener('click', () => enterArenaUi(true));
  const arenaStop = document.getElementById('btn-arena-stop');
  if (arenaStop) arenaStop.addEventListener('click', () => window.iaLocale.arenaAbort());
  if (window.iaLocale.onArenaChunk) {
    window.iaLocale.onArenaChunk((d) => {
      if (!d || (d.side !== 'a' && d.side !== 'b')) return;
      arenaBuf[d.side] += d.delta || '';
      const outEl = document.getElementById(`arena-out-${d.side}`);
      const metaEl = document.getElementById(`arena-meta-${d.side}`);
      if (outEl) {
        if (window.renderSafeMarkdown) window.renderSafeMarkdown(outEl, arenaBuf[d.side]);
        else outEl.textContent = arenaBuf[d.side];
        outEl.scrollTop = outEl.scrollHeight;
      }
      if (metaEl) metaEl.textContent = `${d.tokens} tok · ${d.tokPerSec} tok/s`;
    });
  }
  const arenaRun = document.getElementById('btn-arena-run');
  if (arenaRun) {
    arenaRun.addEventListener('click', async () => {
      const promptText = (document.getElementById('arena-prompt').value || '').trim();
      const idxA = Number(document.getElementById('arena-model-a').value);
      const idxB = Number(document.getElementById('arena-model-b').value);
      const targetA = arenaTargetsCache[idxA];
      const targetB = arenaTargetsCache[idxB];
      if (!promptText || !targetA || !targetB) {
        return showToast('Choisissez 2 modèles actifs et saisissez un prompt.');
      }
      arenaBuf.a = '';
      arenaBuf.b = '';
      document.getElementById('arena-col-a').classList.remove('winner');
      document.getElementById('arena-col-b').classList.remove('winner');
      document.getElementById('arena-name-a').textContent = targetA.label;
      document.getElementById('arena-name-b').textContent = targetB.label;
      document.getElementById('arena-out-a').textContent = '…';
      document.getElementById('arena-out-b').textContent = '…';
      document.getElementById('arena-meta-a').textContent = 'Connexion…';
      document.getElementById('arena-meta-b').textContent = 'Connexion…';
      arenaRun.disabled = true;
      arenaStop.classList.remove('hidden');

      arenaUiActive = true;
      const r = await window.iaLocale.arenaRunCompare({ prompt: promptText, targetA, targetB });
      arenaRun.disabled = false;
      arenaStop.classList.add('hidden');
      if (!r || !r.ok) return showToast((r && r.error) || 'Erreur Arena.');

      const renderFinal = (side, res) => {
        const outEl = document.getElementById(`arena-out-${side}`);
        const metaEl = document.getElementById(`arena-meta-${side}`);
        if (!res || !res.ok) {
          if (outEl) outEl.textContent = `✗ ${(res && res.error) || 'Erreur'}`;
          if (metaEl) metaEl.textContent = 'Erreur';
          return;
        }
        if (window.renderSafeMarkdown) window.renderSafeMarkdown(outEl, res.reply || arenaBuf[side] || '(Vide)');
        else outEl.textContent = res.reply || arenaBuf[side];
        const ttft = typeof res.ttftMs === 'number' ? ` · TTFT ${res.ttftMs} ms` : '';
        if (metaEl) metaEl.textContent = `${res.tokPerSec || '?'} tok/s · ${res.tokens || 0} tok · ${res.elapsedSec || '?'} s${ttft}`;
      };
      renderFinal('a', r.a);
      renderFinal('b', r.b);
      if (r.a && r.b && r.a.ok && r.b.ok && r.a.tokPerSec && r.b.tokPerSec) {
        if (r.a.tokPerSec > r.b.tokPerSec) document.getElementById('arena-col-a').classList.add('winner');
        else if (r.b.tokPerSec > r.a.tokPerSec) document.getElementById('arena-col-b').classList.add('winner');
      }
      showToast(`Comparaison terminée (${r.mode === 'parallel' ? 'parallèle' : 'séquentielle'}).`);
    });
  }
}

// ---------------------------------------------------------------------------
// v3.0.0 Category 3 — Drag & Drop, Named Presets, Slash Prompts, Export & Multi-Screen
// ---------------------------------------------------------------------------
const BUILTIN_DASH_PRESETS = {
  dev: {
    name: 'Dev',
    layout: 'split',
    view: 'compact',
    showCharts: true,
    chartStyle: 'bars',
    order: ['modes', 'services', 'resources', 'actions', 'peripherals'],
    collapsed: { peripherals: true },
  },
  streaming: {
    name: 'Streaming',
    layout: 'focus',
    view: 'cards',
    showCharts: false,
    chartStyle: 'gauges',
    order: ['modes', 'services', 'actions', 'resources', 'peripherals'],
    collapsed: { resources: true },
  },
  monitoring: {
    name: 'Monitoring',
    layout: 'monitoring',
    view: 'cards',
    showCharts: true,
    chartStyle: 'area',
    order: ['resources', 'services', 'modes', 'peripherals', 'actions'],
    collapsed: {},
  },
};

function applyDashboardOrderDom(order = []) {
  const container = document.getElementById('dash-sections');
  if (!container || !Array.isArray(order) || !order.length) return;
  for (const cat of order) {
    const el = container.querySelector(`.dash-category[data-cat="${cat}"]`);
    if (el) container.appendChild(el);
  }
}

function getCurrentDashboardOrder() {
  const container = document.getElementById('dash-sections');
  if (!container) return ['modes', 'resources', 'services', 'peripherals', 'actions'];
  return [...container.querySelectorAll('.dash-category')].map((el) => el.dataset.cat).filter(Boolean);
}

function refreshDashboardPresetsSelect() {
  const sel = document.getElementById('dash-preset-select');
  if (!sel) return;
  const prev = sel.value;
  sel.textContent = '';
  const baseOpts = [
    ['', 'Profil : Personnalisé'],
    ['dev', '💻 Profil : Dev'],
    ['streaming', '🎙 Profil : Streaming'],
    ['monitoring', '📊 Profil : Monitoring'],
  ];
  for (const [val, lbl] of baseOpts) {
    const o = document.createElement('option');
    o.value = val;
    o.textContent = lbl;
    sel.appendChild(o);
  }
  const customs = Array.isArray(dashState.presets) ? dashState.presets : [];
  for (const cp of customs) {
    if (!cp || !cp.id || !cp.name) continue;
    const o = document.createElement('option');
    o.value = `custom:${cp.id}`;
    o.textContent = `⭐ ${cp.name}`;
    sel.appendChild(o);
  }
  if ([...sel.options].some((o) => o.value === prev)) sel.value = prev;
}

function bindDashboardDragDrop() {
  const container = document.getElementById('dash-sections');
  if (!container) return;
  let dragged = null;
  container.querySelectorAll('.dash-category').forEach((sec) => {
    sec.addEventListener('dragstart', (e) => {
      dragged = sec;
      sec.classList.add('dragging');
      if (e.dataTransfer) {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', sec.dataset.cat || '');
      }
    });
    sec.addEventListener('dragend', () => {
      if (dragged) dragged.classList.remove('dragging');
      dragged = null;
      container.querySelectorAll('.dash-category').forEach((el) => el.classList.remove('drag-over'));
    });
    sec.addEventListener('dragover', (e) => {
      if (!dragged || dragged === sec) return;
      e.preventDefault();
      sec.classList.add('drag-over');
    });
    sec.addEventListener('dragleave', () => {
      sec.classList.remove('drag-over');
    });
    sec.addEventListener('drop', (e) => {
      if (!dragged || dragged === sec) return;
      e.preventDefault();
      sec.classList.remove('drag-over');
      const items = [...container.querySelectorAll('.dash-category')];
      const fromIdx = items.indexOf(dragged);
      const toIdx = items.indexOf(sec);
      if (fromIdx < toIdx) container.insertBefore(dragged, sec.nextSibling);
      else container.insertBefore(dragged, sec);
      const order = getCurrentDashboardOrder();
      dashState.order = order;
      saveDashboardPrefs({ dashboardOrder: order });
      showToast('Ordre des catégories enregistré.');
    });
  });
}

async function refreshDisplaysUi() {
  const sel = document.getElementById('dash-display-select');
  if (!sel || !window.iaLocale.listDisplays) return;
  const displays = (await window.iaLocale.listDisplays()) || [];
  const wantId = (currentConfig && currentConfig.ui && currentConfig.ui.targetDisplayId) || '';
  sel.textContent = '';
  const def = document.createElement('option');
  def.value = '';
  def.textContent = '🖥 Écran principal';
  sel.appendChild(def);
  for (const d of displays) {
    const o = document.createElement('option');
    o.value = String(d.id);
    o.textContent = `🖥 ${d.label}`;
    if (wantId && String(d.id) === String(wantId)) o.selected = true;
    sel.appendChild(o);
  }
}

let workspacePromptsCache = [];

async function loadPromptsForActiveWorkspace() {
  if (!window.iaLocale.promptsList) return [];
  workspacePromptsCache = (await window.iaLocale.promptsList()) || [];
  return workspacePromptsCache;
}

function expandClientSlashPrompt(rawText) {
  const text = String(rawText || '').trim();
  const m = text.match(/^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/i);
  if (!m) return { expanded: false, text };
  const slug = m[1].toLowerCase();
  if (slug === 'agent' || slug === 'web') return { expanded: false, text };
  const found = (workspacePromptsCache || []).find((p) => p && String(p.slug).toLowerCase() === slug);
  if (!found) return { expanded: false, text };
  const arg = String(m[2] || '').trim();
  const out = found.template.includes('{{input}}')
    ? found.template.replace(/\{\{input\}\}/g, arg || '(texte à préciser)')
    : (arg ? `${found.template}\n\n${arg}` : found.template);
  return { expanded: true, slug, title: found.title, text: out };
}

function renderPromptsModalList() {
  const box = document.getElementById('prompts-list');
  if (!box) return;
  box.textContent = '';
  for (const p of workspacePromptsCache || []) {
    const row = document.createElement('div');
    row.className = 'prompt-row';
    const info = document.createElement('div');
    info.className = 'prompt-info';
    const title = document.createElement('div');
    title.innerHTML = '';
    const code = document.createElement('code');
    code.textContent = `/${p.slug}`;
    const sp = document.createElement('strong');
    sp.style.marginLeft = '6px';
    sp.textContent = p.builtin ? tr(`prompts.${p.slug}.title`, p.title) : p.title;
    title.append(code, sp);
    const tpl = document.createElement('div');
    tpl.className = 'prompt-tpl';
    tpl.textContent = p.template.replace(/\s+/g, ' ');
    info.append(title, tpl);

    const actions = document.createElement('div');
    actions.style.display = 'flex';
    actions.style.gap = '6px';
    const useBtn = document.createElement('button');
    useBtn.type = 'button';
    useBtn.className = 'btn btn-sm btn-primary';
    useBtn.textContent = tr('prompts.insert', 'Insérer');
    useBtn.addEventListener('click', () => {
      const inp = document.getElementById('chat-input');
      if (inp) {
        inp.value = `/${p.slug} `;
        inp.focus();
      }
      document.getElementById('prompts-modal').classList.add('hidden');
    });
    actions.appendChild(useBtn);
    if (!p.builtin) {
      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'btn btn-sm btn-ghost';
      delBtn.textContent = '×';
      delBtn.addEventListener('click', async () => {
        const r = await window.iaLocale.promptsDelete(p.slug);
        if (r && r.ok) {
          workspacePromptsCache = r.prompts || [];
          renderPromptsModalList();
        }
      });
      actions.appendChild(delBtn);
    }
    row.append(info, actions);
    box.appendChild(row);
  }
}

function bindCategory3V3Controls() {
  bindDashboardDragDrop();
  refreshDashboardPresetsSelect();
  refreshDisplaysUi();
  loadPromptsForActiveWorkspace();

  const presetSel = document.getElementById('dash-preset-select');
  if (presetSel) {
    presetSel.addEventListener('change', () => {
      const val = presetSel.value;
      if (!val) return;
      let preset = BUILTIN_DASH_PRESETS[val];
      if (!preset && val.startsWith('custom:')) {
        const id = val.slice(7);
        preset = (dashState.presets || []).find((p) => p.id === id);
      }
      if (!preset) return;
      applyDashboardOrderDom(preset.order || ['modes', 'resources', 'services', 'peripherals', 'actions']);
      applyDashboardPrefs({
        dashboardLayout: preset.layout,
        dashboardView: preset.view,
        dashboardShowCharts: preset.showCharts,
        dashboardChartStyle: preset.chartStyle,
        dashboardCategoryFilter: 'all',
        dashboardCollapsed: preset.collapsed || {},
      }, true);
      saveDashboardPrefs({ dashboardOrder: getCurrentDashboardOrder() });
      showToast(`Profil « ${preset.name} » appliqué.`);
    });
  }

  const presetSaveBtn = document.getElementById('btn-dash-preset-save');
  if (presetSaveBtn) {
    presetSaveBtn.addEventListener('click', async () => {
      const vals = await askForm(
        'Sauvegarder le profil du tableau de bord',
        'Enregistre disposition, affichage, ordre Drag & Drop, sections repliées et style des graphes.',
        [{ id: 'name', label: 'Nom du profil', placeholder: 'Ex. Mon bureau IA' }]
      );
      if (!vals || !vals.name || !vals.name.trim()) return;
      const name = vals.name.trim().slice(0, 36);
      const id = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) || Date.now().toString(36);
      const entry = {
        id,
        name,
        layout: dashState.layout,
        view: dashState.view,
        showCharts: dashState.showCharts,
        chartStyle: dashState.chartStyle,
        order: getCurrentDashboardOrder(),
        collapsed: { ...dashState.collapsed },
      };
      const next = [...(dashState.presets || []).filter((p) => p.id !== id), entry];
      dashState.presets = next;
      await saveDashboardPrefs({ dashboardPresets: next });
      refreshDashboardPresetsSelect();
      document.getElementById('dash-preset-select').value = `custom:${id}`;
      showToast(`Profil « ${name} » enregistré !`);
    });
  }

  const miniBtn = document.getElementById('btn-mini-widget');
  if (miniBtn) miniBtn.addEventListener('click', () => window.iaLocale.toggleMiniWidget());

  const dispSel = document.getElementById('dash-display-select');
  if (dispSel) {
    dispSel.addEventListener('change', async (e) => {
      const targetDisplayId = String(e.target.value || '');
      currentConfig = await window.iaLocale.saveConfig({ ui: { targetDisplayId } });
      showToast('Écran cible mis à jour pour Mode Veille, AirControl et Mini-widget.');
    });
  }

  const promptsBtn = document.getElementById('btn-chat-prompts');
  const promptsModal = document.getElementById('prompts-modal');
  if (promptsBtn && promptsModal) {
    promptsBtn.addEventListener('click', async () => {
      await loadPromptsForActiveWorkspace();
      renderPromptsModalList();
      promptsModal.classList.remove('hidden');
    });
    document.getElementById('prompts-close').addEventListener('click', () => promptsModal.classList.add('hidden'));
    document.getElementById('btn-prompt-save').addEventListener('click', async () => {
      const slug = (document.getElementById('prompt-slug-input').value || '').trim();
      const title = (document.getElementById('prompt-title-input').value || '').trim();
      const template = (document.getElementById('prompt-template-input').value || '').trim();
      const r = await window.iaLocale.promptsSave({ slug, title, template });
      if (r && r.ok) {
        workspacePromptsCache = r.prompts || [];
        document.getElementById('prompt-slug-input').value = '';
        document.getElementById('prompt-title-input').value = '';
        document.getElementById('prompt-template-input').value = '';
        renderPromptsModalList();
        showToast(`Commande /${r.prompt.slug} enregistrée pour cet espace.`);
      } else {
        showToast((r && r.error) || 'Erreur enregistrement prompt.');
      }
    });
  }

  const expMd = document.getElementById('btn-chat-export-md');
  if (expMd) {
    expMd.addEventListener('click', async () => {
      if (!currentChat || !(currentChat.messages || []).length) return showToast('Aucun message à exporter.');
      const r = await window.iaLocale.chatExportMd(currentChat);
      if (r && r.ok) showToast('Discussion exportée en Markdown.');
    });
  }
  const expPdf = document.getElementById('btn-chat-export-pdf');
  if (expPdf) {
    expPdf.addEventListener('click', async () => {
      if (!currentChat || !(currentChat.messages || []).length) return showToast('Aucun message à exporter.');
      expPdf.disabled = true;
      const r = await window.iaLocale.chatExportPdf(currentChat);
      expPdf.disabled = false;
      if (r && r.ok) showToast('Discussion exportée en PDF.');
      else if (r && !r.canceled) showToast(r.error || 'Erreur export PDF.');
    });
  }
}

function bindAgSubtabs() {
  document.querySelectorAll('.ag-subtabs[data-subscope]').forEach((bar) => {
    const scopeId = bar.dataset.subscope;
    const scopeEl = document.getElementById(scopeId);
    if (!scopeEl) return;
    bar.querySelectorAll('.ag-subtab-btn[data-subfilter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const filter = btn.dataset.subfilter || 'all';
        bar.querySelectorAll('.ag-subtab-btn').forEach((b) => b.classList.toggle('active', b === btn));
        scopeEl.querySelectorAll('[data-subsec]').forEach((el) => {
          const match = filter === 'all' || el.dataset.subsec === filter;
          el.classList.toggle('subsec-hidden', !match);
        });
        if (scopeId === 'tab-models') {
          if (filter === 'arena') enterArenaUi(true);
          else leaveArenaUi();
        }
      });
    });
  });
}

function syncGeneralSettingsUi() {
  const uiCfg = (currentConfig && currentConfig.ui) || {};
  const isSimple = Boolean(uiCfg.simpleMode || document.body.classList.contains('simple-mode'));
  document.querySelectorAll('[data-ui-mode]').forEach((c) => {
    c.classList.toggle('selected', c.dataset.uiMode === (isSimple ? 'essential' : 'expert'));
  });
  const theme = document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark';
  document.querySelectorAll('[data-set-theme]').forEach((b) => {
    b.classList.toggle('active', b.dataset.setTheme === theme);
  });
  const lang = window.orvionI18n ? window.orvionI18n.getLang() : 'fr';
  document.querySelectorAll('[data-set-lang]').forEach((b) => {
    b.classList.toggle('active', b.dataset.setLang === lang);
  });
  const sendKey = uiCfg.sendKey === 'ctrl-enter' ? 'ctrl-enter' : 'enter';
  document.querySelectorAll('[data-set-sendkey]').forEach((b) => {
    b.classList.toggle('active', b.dataset.setSendkey === sendKey);
  });
}

function bindGeneralSettingsControls() {
  const searchInp = document.getElementById('settings-search-input');
  const sidebar = document.getElementById('settings-subnav');
  if (searchInp && sidebar) {
    searchInp.addEventListener('input', () => {
      const q = searchInp.value.trim().toLowerCase();
      sidebar.querySelectorAll('.ag-settings-group').forEach((grp) => {
        let anyVisible = false;
        grp.querySelectorAll('button').forEach((b) => {
          const match = !q || b.textContent.toLowerCase().includes(q);
          b.style.display = match ? '' : 'none';
          if (match) anyVisible = true;
        });
        grp.style.display = anyVisible ? '' : 'none';
      });
    });
  }
  document.querySelectorAll('[data-ui-mode]').forEach((card) => {
    card.addEventListener('click', async () => {
      const simple = card.dataset.uiMode === 'essential';
      const layout = simple ? 'focus' : 'standard';
      document.body.classList.toggle('simple-mode', simple);
      const chk = document.getElementById('toggle-simple-mode');
      if (chk) chk.checked = simple;
      currentConfig = await window.iaLocale.saveConfig({ ui: { simpleMode: simple, dashLayout: layout } });
      if (typeof applyDashboardPrefs === 'function') applyDashboardPrefs((currentConfig && currentConfig.ui) || { dashLayout: layout }, false);
      syncGeneralSettingsUi();
    });
  });
  document.querySelectorAll('[data-set-theme]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const theme = btn.dataset.setTheme === 'light' ? 'light' : 'dark';
      applyTheme(theme);
      currentConfig = await window.iaLocale.saveConfig({ ui: { theme } });
      syncGeneralSettingsUi();
    });
  });
  document.querySelectorAll('[data-set-lang]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const next = btn.dataset.setLang === 'en' ? 'en' : 'fr';
      lastAppliedLang = next;
      if (window.orvionI18n) window.orvionI18n.setLang(next);
      refreshDynamicI18nViews();
      currentConfig = await window.iaLocale.saveConfig({ language: next });
      syncGeneralSettingsUi();
      refreshStatus(false);
    });
  });
  document.querySelectorAll('[data-set-sendkey]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const sendKey = btn.dataset.setSendkey === 'ctrl-enter' ? 'ctrl-enter' : 'enter';
      currentConfig = await window.iaLocale.saveConfig({ ui: { sendKey } });
      syncGeneralSettingsUi();
    });
  });
}

bindDashboardControls();
bindAgSubtabs();
bindGeneralSettingsControls();
bindProductivityV3Controls();
bindCategory2V3Controls();
bindCategory3V3Controls();
refreshRoutinesUi();
renderAgentSteps();

newChat();
loadChats();
refreshWorkspaces();
refreshRemindersUi();
refreshStatus(true).then(() => {
  if (currentConfig && currentConfig.ui && currentConfig.ui.checkUpdates && !currentConfig.ui.offlineStrict) {
    checkForUpdatesUi(false);
  }
  resetMetricsPolling();
});
resetPolling();

window.orvionGuardianStopMedia = () => {
  try { stopLiveConversation(); } catch {}
  try { stopChatWakeMode(); } catch {}
  try { stopChatAudio(); } catch {}
  try { stopChatCamera(); } catch {}
  try { if (chatAv.micStream) chatAv.micStream.getTracks().forEach((t) => t.stop()); } catch {}
  try { if (faceStream) { faceStream.getTracks().forEach((t) => t.stop()); faceStream = null; } } catch {}
  try {
    if (meetingState.active) {
      meetingState.active = false;
      releaseMeetingStreams();
      document.getElementById('btn-meeting-start').classList.remove('hidden');
      document.getElementById('btn-meeting-stop').classList.add('hidden');
      document.getElementById('meeting-status').textContent = 'Guardian : enregistrement arrêté. Texte déjà transcrit conservé.';
    }
  } catch {}
};
