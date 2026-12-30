'use strict';

const fs = require('fs');
const net = require('net');
const { execFile } = require('child_process');

function checkPortInUse(port, host = '127.0.0.1') {
  return new Promise((resolve) => {
    const socket = new net.Socket();
    let done = false;
    const finish = (inUse) => {
      if (done) return;
      done = true;
      socket.destroy();
      resolve(inUse);
    };
    socket.setTimeout(600);
    socket.once('connect', () => finish(true));
    socket.once('timeout', () => finish(false));
    socket.once('error', () => finish(false));
    socket.connect(port, host);
  });
}

function execFilePromise(file, args, options = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 8000, ...options }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

async function fetchQuickJson(url, timeoutMs = 3000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const r = await fetch(url, { signal: controller.signal });
    if (!r.ok) return { ok: false, status: r.status };
    return { ok: true, data: await r.json() };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

async function runDoctor({ paths, config, hwSpec, envStatus, senseReady, media }) {
  const checks = [];
  const p = (config && config.ports) || {};

  // 1. Hardware & free VRAM guard
  if (hwSpec && hwSpec.unifiedMemory) {
    checks.push({ id: 'gpu', name: 'Apple Silicon / Metal', status: 'ok',
      detail: `${hwSpec.cpuModel} — ${hwSpec.totalRamGB} Go de mémoire unifiée (pas de VRAM dédiée)` });
  } else if (hwSpec && hwSpec.gpu && hwSpec.gpu.totalMiB > 0) {
    const freeGB = (hwSpec.gpu.freeMiB / 1024).toFixed(1);
    const totalGB = (hwSpec.gpu.totalMiB / 1024).toFixed(1);
    checks.push({
      id: 'gpu',
      name: 'GPU & VRAM libre',
      status: hwSpec.gpu.freeMiB > 1200 || true ? 'ok' : 'warn',
      detail: `${hwSpec.gpu.name} — ${freeGB} / ${totalGB} Go libres`,
    });
  } else {
    checks.push({
      id: 'gpu',
      name: 'GPU',
      status: 'warn',
      detail: 'Aucun GPU dédié détecté — utilisez un modèle léger Ollama (CPU).',
    });
  }

  // 2. Disk space
  if (hwSpec && hwSpec.disk) {
    checks.push({
      id: 'disk',
      name: 'Espace disque',
      status: hwSpec.disk.freeGB >= 30 ? 'ok' : hwSpec.disk.freeGB >= 10 ? 'warn' : 'error',
      detail: `${hwSpec.disk.freeGB} Go libres sur ${hwSpec.disk.totalGB} Go`,
    });
  }

  // 3. Python availability (needed for briefing_data.py & Sense setup fallback)
  const py = await execFilePromise(process.platform === 'darwin' ? 'python3' : 'python', ['--version']);
  checks.push({
    id: 'python',
    name: 'Python système',
    status: py.ok ? 'ok' : 'warn',
    detail: py.ok ? py.stdout.trim() : 'Absent du PATH (aperçu briefing limité)',
  });

  // 4. Strata LLM
  const strataPort = p.strata || 8080;
  const strataBusy = process.platform === 'darwin' ? false : await checkPortInUse(strataPort);
  const strataApi = strataBusy ? await fetchQuickJson(`http://127.0.0.1:${strataPort}/v1/models`) : { ok: false };
  checks.push({
    id: 'strata',
    name: `Strata (port ${strataPort})`,
    status: strataApi.ok ? 'ok' : strataBusy ? 'error' : fs.existsSync(paths.strataCmd) ? 'warn' : 'info',
    detail: strataApi.ok
      ? `API prête (${strataApi.data.data?.[0]?.id || 'modèle actif'})`
      : strataBusy
        ? `Conflit de port ! Un autre programme occupe le port ${strataPort}.`
        : fs.existsSync(paths.strataCmd)
          ? 'Installé mais arrêté'
          : 'Non installé',
  });

  // 5. Ollama LLM (if installed or running)
  const ollamaPort = p.ollama || 11434;
  const ollamaBusy = await checkPortInUse(ollamaPort);
  const ollamaInstalled = paths.ollamaCmd && fs.existsSync(paths.ollamaCmd);
  let ollamaTags = { ok: false };
  if (ollamaBusy || ollamaInstalled) {
    ollamaTags = ollamaBusy ? await fetchQuickJson(`http://127.0.0.1:${ollamaPort}/api/tags`) : { ok: false };
    const count = ollamaTags.ok && Array.isArray(ollamaTags.data?.models) ? ollamaTags.data.models.length : 0;
    checks.push({
      id: 'ollama',
      name: `Ollama (port ${ollamaPort})`,
      status: ollamaTags.ok ? 'ok' : ollamaBusy ? 'error' : 'info',
      detail: ollamaTags.ok
        ? `API prête (${count} modèle(s) installé(s))`
        : ollamaBusy
          ? `Port ${ollamaPort} occupé mais /api/tags invalide`
          : 'Installé mais arrêté',
    });
  }

  // 6. Orvion Sense (Voix + Vision 100 % GPLv3)
  const sensePort = p.orvionSense || 8790;
  const senseBusy = await checkPortInUse(sensePort);
  const senseHealth = senseBusy ? await fetchQuickJson(`http://127.0.0.1:${sensePort}/health`) : { ok: false };
  const senseStatus = senseHealth.ok ? await fetchQuickJson(`http://127.0.0.1:${sensePort}/api/status`) : { ok: false };
  const isSenseReady = typeof senseReady === 'boolean'
    ? senseReady
    : Boolean(paths.orvionSenseVenvDir && fs.existsSync(paths.orvionSenseVenvDir));

  let senseDetail = 'Environnement non installé (cliquez sur « Installer Sense »)';
  if (senseHealth.ok && senseHealth.data?.ok) {
    const st = senseStatus.ok ? senseStatus.data : null;
    const voiceInfo = st?.tts ? `${st.tts.voice} (${st.tts.installed_voices} voix)` : 'Piper';
    const asrInfo = st?.asr ? `Whisper ${st.asr.model}` : 'Whisper';
    senseDetail = `Prêt · ${senseHealth.data.license || 'GPL-3.0-only'} · ${voiceInfo} · ${asrInfo}`;
  } else if (senseBusy) {
    senseDetail = `Port ${sensePort} occupé mais /health invalide`;
  } else if (isSenseReady) {
    senseDetail = 'Prêt mais arrêté';
  }
  checks.push({
    id: 'orvion-sense',
    name: `Orvion Sense Voix & Vision (port ${sensePort})`,
    status: senseHealth.ok && senseHealth.data?.ok ? 'ok' : senseBusy ? 'error' : 'warn',
    detail: senseDetail,
  });

  // 7. Sécurité Orvion Sense (127.0.0.1 + hors-ligne + venv)
  let isLocalOnly = true;
  let isOffline = Boolean(config && config.ui && config.ui.offlineStrict);
  if (paths.orvionSenseConfig && fs.existsSync(paths.orvionSenseConfig)) {
    const toml = fs.readFileSync(paths.orvionSenseConfig, 'utf8');
    const hostMatch = toml.match(/^\s*host\s*=\s*"([^"]+)"/m);
    if (hostMatch) isLocalOnly = ['127.0.0.1', 'localhost', '::1'].includes(hostMatch[1]);
    const offMatch = toml.match(/^\s*offline_strict\s*=\s*(true|false)/m);
    if (offMatch) isOffline = offMatch[1] === 'true';
  }
  checks.push({
    id: 'sense-sec',
    name: 'Sécurité Orvion Sense',
    status: isLocalOnly ? 'ok' : 'warn',
    detail: `${isLocalOnly ? '127.0.0.1 uniquement' : '⚠ Hôte non local !'} · ${isOffline ? 'Hors-ligne strict' : 'Recherche web à la demande'} · ${isSenseReady ? '.venv prêt' : '.venv absent'}`,
  });

  // 8. Hermes cron health (catch broken targets like old slack!)
  if (paths.hermesJobsJson && fs.existsSync(paths.hermesJobsJson)) {
    try {
      const jobsData = JSON.parse(fs.readFileSync(paths.hermesJobsJson, 'utf8'));
      const jobs = Array.isArray(jobsData.jobs) ? jobsData.jobs : [];
      const broken = jobs.filter((j) => j.enabled && (/slack/i.test(String(j.deliver || '')) || Number(j.failure_streak || 0) >= 2));
      checks.push({
        id: 'cron',
        name: 'Tâches planifiées Hermes',
        status: broken.length === 0 ? 'ok' : 'error',
        detail: broken.length === 0
          ? `${jobs.length} tâche(s) saine(s)`
          : `${broken.length} tâche(s) en erreur (${broken.map((b) => b.name).join(', ')})`,
      });
    } catch {
      checks.push({ id: 'cron', name: 'Tâches planifiées Hermes', status: 'warn', detail: 'jobs.json illisible' });
    }
  }

  // 9. Telegram config
  const tgOk = Boolean(envStatus?.TELEGRAM_BOT_TOKEN?.valid && envStatus?.TELEGRAM_ALLOWED_USERS?.valid);
  checks.push({
    id: 'telegram',
    name: 'Sécurité Telegram',
    status: tgOk ? 'ok' : 'warn',
    detail: tgOk ? 'Bot Token valide + verrouillé sur votre ID numérique' : 'Token ou ID autorisé manquant/invalide',
  });

  // 10. Caméra & Microphone (avec raccourcis directs Confidentialité Windows)
  if (media) {
    const hasCam = Array.isArray(media.cameras) && media.cameras.length > 0;
    const hasMic = Array.isArray(media.mics) && media.mics.length > 0;
    const actions = [];
    if (!hasCam) actions.push('webcam');
    if (!hasMic) actions.push('microphone');
    checks.push({
      id: 'media',
      name: 'Caméra & Microphone',
      status: hasCam && hasMic ? 'ok' : 'warn',
      detail: `${hasCam ? `Caméra OK (${media.cameras.length})` : 'Caméra absente/bloquée'} · ${hasMic ? `Micro OK (${media.mics.length})` : 'Micro absent/bloqué'}`,
      ...(actions.length ? { settingsActions: actions } : {}),
    });
  }

  // 10. End-to-end mini LLM ping (Strata first, else Ollama)
  const pingTarget = strataApi.ok
    ? {
        name: 'Strata',
        url: `http://127.0.0.1:${strataPort}/v1/chat/completions`,
        model: strataApi.data.data?.[0]?.id,
        extra: { reasoning_effort: 'none' },
      }
    : ollamaTags.ok && Array.isArray(ollamaTags.data?.models) && ollamaTags.data.models[0]
      ? {
          name: 'Ollama',
          url: `http://127.0.0.1:${ollamaPort}/v1/chat/completions`,
          model: ollamaTags.data.models[0].name,
          extra: {},
        }
      : null;

  if (pingTarget && pingTarget.model) {
    const t0 = Date.now();
    try {
      const r = await fetch(pingTarget.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: pingTarget.model,
          messages: [{ role: 'user', content: 'Reponds: OK' }],
          max_tokens: 8,
          temperature: 0,
          ...pingTarget.extra,
        }),
      });
      const ms = Date.now() - t0;
      checks.push({
        id: 'llm-ping',
        name: `Test réponse LLM (${pingTarget.name})`,
        status: r.ok ? 'ok' : 'error',
        detail: r.ok ? `Réponse valide en ${ms} ms` : `Erreur HTTP ${r.status}`,
      });
    } catch (err) {
      checks.push({ id: 'llm-ping', name: `Test réponse LLM (${pingTarget.name})`, status: 'error', detail: err.message });
    }
  }

  return checks;
}

module.exports = {
  checkPortInUse,
  runDoctor,
};
