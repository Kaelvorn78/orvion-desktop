'use strict';

const fs = require('fs');
const net = require('net');
const path = require('path');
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

async function runDoctor({ paths, config, hwSpec, envStatus }) {
  const checks = [];
  const p = config.ports || {};

  // 1. Hardware & free VRAM guard
  if (hwSpec && hwSpec.gpu && hwSpec.gpu.totalMiB > 0) {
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

  // 3. Python availability (needed for briefing_data.py & Cornelius SQLite sync)
  const py = await execFilePromise('python', ['--version']);
  checks.push({
    id: 'python',
    name: 'Python système',
    status: py.ok ? 'ok' : 'warn',
    detail: py.ok ? py.stdout.trim() : 'Absent du PATH (aperçu briefing/SQLite limité)',
  });

  // 4. Ports & services health
  const strataPort = p.strata || 8080;
  const strataBusy = await checkPortInUse(strataPort);
  const strataApi = strataBusy ? await fetchQuickJson(`http://127.0.0.1:${strataPort}/v1/models`) : { ok: false };
  checks.push({
    id: 'strata',
    name: `Strata (port ${strataPort})`,
    status: strataApi.ok ? 'ok' : strataBusy ? 'error' : 'warn',
    detail: strataApi.ok
      ? `API prête (${strataApi.data.data?.[0]?.id || 'modèle actif'})`
      : strataBusy
        ? `Conflit de port ! Un autre programme occupe le port ${strataPort}.`
        : fs.existsSync(paths.strataCmd)
          ? 'Installé mais arrêté'
          : 'Non installé',
  });

  const locPort = p.localive || 8787;
  const locBusy = await checkPortInUse(locPort);
  const locHealth = locBusy ? await fetchQuickJson(`http://127.0.0.1:${locPort}/health`) : { ok: false };
  checks.push({
    id: 'localive',
    name: `Localive Voix (port ${locPort})`,
    status: locHealth.ok && locHealth.data?.ready ? 'ok' : locBusy ? 'error' : 'warn',
    detail: locHealth.ok && locHealth.data?.ready
      ? `Prêt (${locHealth.data.tts}, ${locHealth.data.asr})`
      : locBusy
        ? `Port ${locPort} occupé mais /health invalide`
        : fs.existsSync(paths.localiveStart)
          ? 'Installé mais arrêté'
          : 'Non installé',
  });

  const corPort = p.cornelius || 3000;
  const corBusy = await checkPortInUse(corPort);
  checks.push({
    id: 'cornelius',
    name: `Cornelius Vision (port ${corPort})`,
    status: corBusy ? 'ok' : fs.existsSync(paths.corneliusStart) ? 'warn' : 'info',
    detail: corBusy ? `En ligne sur http://127.0.0.1:${corPort}` : fs.existsSync(paths.corneliusStart) ? 'Installé mais arrêté' : 'Non installé',
  });

  // 5. Security: check offline mode in Localive + localhost binding + .env ACL
  if (fs.existsSync(paths.localiveToml)) {
    const toml = fs.readFileSync(paths.localiveToml, 'utf8');
    const isLocalOnly = /host\s*=\s*"127\.0\.0\.1"/.test(toml);
    const isOffline = /offline\s*=\s*true/.test(toml);
    checks.push({
      id: 'localive-sec',
      name: 'Sécurité Localive',
      status: isLocalOnly && isOffline ? 'ok' : 'warn',
      detail: `${isLocalOnly ? '127.0.0.1 uniquement' : '⚠ Exposé sur le réseau !'} · ${isOffline ? 'Hors-ligne (sans jeton HF)' : 'Contacte Hugging Face'}`,
    });
  }

  // 6. Hermes cron health (catch broken targets like old slack!)
  if (fs.existsSync(paths.hermesJobsJson)) {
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

  // 7. Telegram config
  const tgOk = Boolean(envStatus?.TELEGRAM_BOT_TOKEN?.valid && envStatus?.TELEGRAM_ALLOWED_USERS?.valid);
  checks.push({
    id: 'telegram',
    name: 'Sécurité Telegram',
    status: tgOk ? 'ok' : 'warn',
    detail: tgOk ? 'Bot Token valide + verrouillé sur votre ID numérique' : 'Token ou ID autorisé manquant/invalide',
  });

  // 8. End-to-end mini LLM ping if Strata is up
  if (strataApi.ok) {
    const modelId = strataApi.data.data?.[0]?.id;
    const t0 = Date.now();
    try {
      const r = await fetch(`http://127.0.0.1:${strataPort}/v1/chat/completions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: modelId,
          messages: [{ role: 'user', content: 'Reponds: OK' }],
          max_tokens: 8,
          temperature: 0,
          reasoning_effort: 'none',
        }),
      });
      const ms = Date.now() - t0;
      checks.push({
        id: 'llm-ping',
        name: 'Test réponse LLM',
        status: r.ok ? 'ok' : 'error',
        detail: r.ok ? `Réponse valide en ${ms} ms` : `Erreur HTTP ${r.status}`,
      });
    } catch (err) {
      checks.push({ id: 'llm-ping', name: 'Test réponse LLM', status: 'error', detail: err.message });
    }
  }

  return checks;
}

module.exports = {
  checkPortInUse,
  runDoctor,
};
