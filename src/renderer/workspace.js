'use strict';

// Visual companion observes existing renderer state; no extra microphone, requests or agent execution.
(() => {
  const $ = (id) => document.getElementById(id);
  const t = (key, fallback) => window.orvionI18n?.t(key, fallback) || fallback;
  const namePattern = /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} -]{0,31}$/u;
  const paletteOptions = new Set(['blue', 'mint', 'rose']);
  let profile = { name: 'Orvi', palette: 'blue', motion: true };
  let saving = false;
  let configuredLabel='Modèle';

  function setText(el, value) { if (el.textContent !== value) el.textContent = value; }
  function isShown(id) { return !$(id).classList.contains('hidden'); }
  function syncModes() {
    const modes = [
      ['chat-use-rag', 'workspace.ragMode', 'Documents', false],
      ['chat-agent-mode', 'workspace.agentMode', 'Agent activé', true],
      ['chat-auto-speak', 'workspace.speakMode', 'Réponse vocale', false],
      ['chat-voice-ctrl', 'workspace.controlMode', 'Pilotage audio', true],
    ].filter(([id]) => $(id).checked);
    const badges = $('chat-mode-badges');
    const intel=$('chat-intelligence-mode')?.value || 'manual';
    if(intel!=='manual')modes.push(['chat-intelligence-mode',intel==='autopilot'?'intel.autopilot':'intel.swarm',intel==='autopilot'?'Autopilot':'Swarm',false]);
    if($('chat-intelligence-remote')?.checked)modes.push(['chat-intelligence-remote','intel.remote','Mesh',true]);
    setText($('chat-configured-model'),intel==='manual'?configuredLabel:intel==='autopilot'?'Autopilot':'Swarm');
    badges.replaceChildren(...modes.map(([, key, fallback, sensitive]) => {
      const badge = document.createElement('span');
      badge.className = 'mode-indicator' + (sensitive ? ' sensitive' : '');
      badge.textContent = t(key, fallback);
      return badge;
    }));
  }
  function syncState() {
    const orb = $('live-orb');
    let state = 'idle';
    if (isShown('chat-live-bar') && orb.classList.contains('speaking')) state = 'speaking';
    else if (isShown('chat-live-bar') && orb.classList.contains('thinking')) state = 'working';
    else if (isShown('chat-live-bar')) state = 'listening';
    else if (isShown('btn-chat-audio-stop')) state = 'speaking';
    else if (isShown('btn-chat-stop')) state = 'working';
    $('companion-avatar').dataset.state = state;
    setText($('companion-state'), t('companion.' + state,
      {idle:'Au repos', working:'En cours…', listening:'À l’écoute', speaking:'Parle'}[state]));
  }
  function syncConfig(config) {
    if (config && !saving) {
      const name = typeof config.style?.assistantName === 'string' ? config.style.assistantName.trim() : 'Orvi';
      profile = {
        name: namePattern.test(name) ? name : 'Orvi',
        palette: paletteOptions.has(config.ui?.companionPalette) ? config.ui.companionPalette : 'blue',
        motion: config.ui?.companionMotion !== false,
      };
      const model = String(config.activeModel || '').trim();
      const names = {strata:'Strata',ollama:'Ollama',lmstudio:'LM Studio',mlx:'MLX',custom:'API'};
      const engine = names[config.engine] || '';
      configuredLabel=model || engine || t('workspace.modelUnset','Modèle');
      $('btn-chat-models-link').dataset.configured = String(Boolean(model));
      $('btn-chat-models-link').title = t('workspace.modelTitle','Voir ou modifier le modèle configuré') + (model ? ': ' + model : '');
    }
    $('companion-avatar').dataset.palette = profile.palette;
    $('companion-avatar').dataset.motion = profile.motion ? 'on' : 'off';
    setText($('companion-name'), profile.name);
    syncModes();
    syncState();
  }
  window.orvionWorkspace = { syncConfig, syncModes };
  $('btn-chat-models-link').addEventListener('click', () => document.querySelector('.nav-btn[data-tab="models"]').click());
  $('chat-options').addEventListener('change', syncModes);
  $('chat-agent-mode')?.addEventListener('change', syncModes);
  const observer = new MutationObserver(syncState);
  for (const id of ['btn-chat-stop','btn-chat-audio-stop','chat-live-bar','live-orb']) {
    observer.observe($(id), { attributes:true, attributeFilter:['class'] });
  }
  $('btn-companion-profile').addEventListener('click', () => {
    $('companion-name-input').value = profile.name;
    $('companion-palette-input').value = profile.palette;
    $('companion-motion-input').checked = profile.motion;
    $('companion-error').textContent = '';
    $('companion-dialog').showModal();
  });
  $('companion-cancel').addEventListener('click', () => $('companion-dialog').close());
  $('companion-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    if (saving) return;
    const name = $('companion-name-input').value.trim();
    const palette = $('companion-palette-input').value;
    if (!namePattern.test(name) || !paletteOptions.has(palette)) {
      $('companion-error').textContent = t('companion.error','Nom invalide.');
      return;
    }
    $('companion-save').disabled = true;
    saving = true;
    try {
      const cfg = await window.iaLocale.saveConfig({style:{assistantName:name},ui:{companionPalette:palette,companionMotion:$('companion-motion-input').checked}});
      if (!cfg || cfg.style?.assistantName !== name) throw new Error('not saved');
      saving = false;
      syncConfig(cfg);
      $('companion-dialog').close();
    } catch {
      $('companion-error').textContent = t('companion.saveError','Enregistrement impossible.');
    } finally { saving = false; $('companion-save').disabled = false; }
  });
  syncConfig(null);
  window.iaLocale.getConfig().then(syncConfig).catch(() => {});
})();
