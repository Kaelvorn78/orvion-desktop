'use strict';

const { app, BrowserWindow, Tray, Menu, Notification, ipcMain, shell, dialog, clipboard, nativeImage, safeStorage } = require('electron');
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');

const {
  getDefaultPaths,
  loadConfig,
  saveConfig,
  resolveCronJobId,
  redactSecrets,
} = require('./core/config');
const { detectHardware } = require('./core/hardware');
const { getRecommendations } = require('./core/catalog');
const { getEnvStatus, updateEnvKeys, getEnvSecret } = require('./core/env_store');
const { loadChats, upsertChat, deleteChat } = require('./core/chats');
const {
  FRENCH_VOICES,
  AGENT_STYLES,
  buildSystemPrompt,
  buildCorneliusPersonality,
} = require('./core/voices');
const {
  backupFile,
  listBackups,
  restoreBackup,
  saveVaultSecret,
  readVaultSecret,
  getVaultKeys,
  tightenFileAcl,
  hashPin,
  verifyPin,
} = require('./core/security');
const { runDoctor } = require('./core/doctor');
const { downloadStrataPack } = require('./core/strata_dl');

const PATHS = getDefaultPaths();
let config = null;
let mainWindow = null;
let tray = null;
let isQuitting = false;
let activeChatAbort = null;
let activePullProc = null;
let activeStrataDlAbort = null;

// Watchdog state (auto-relance douce avec backoff)
const desiredServices = new Set();
const watchdogState = {
  strata: { misses: 0, restarts: 0, nextRetryAt: 0 },
  hermes: { misses: 0, restarts: 0, nextRetryAt: 0 },
  localive: { misses: 0, restarts: 0, nextRetryAt: 0 },
  cornelius: { misses: 0, restarts: 0, nextRetryAt: 0 },
};
let watchdogTimer = null;

let hermesCache = { ts: 0, value: { up: false, pid: null, detail: 'Vérification…' } };
let hwDeviceCache = { ts: 0, value: { cameras: [], mics: [], knownMissing: [] } };
let hwSpecCache = { ts: 0, value: null };
let ollamaModelsCache = { ts: 0, value: [] };
let lastTrayLabel = '';

// Single-instance lock so shortcuts focus the running window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

function getSensePaths() {
  const configured = config && config.paths && config.paths.orvionSenseDir;
  const dir = configured && fs.existsSync(configured) ? configured : PATHS.orvionSenseDir;
  return {
    dir,
    start: path.join(dir, 'scripts', 'start.ps1'),
    stop: path.join(dir, 'scripts', 'stop.ps1'),
    venvPy: path.join(dir, '.venv', 'Scripts', 'python.exe'),
  };
}

function userDataDir() {
  return app.getPath('userData');
}

function getStrataCommand(strataArgs) {
  const root = path.resolve(path.dirname(PATHS.strataCmd), '..');
  const bundledPy = path.join(root, 'python', 'python.exe');
  const strataPy = path.join(root, 'strata.py');
  if (fs.existsSync(bundledPy) && fs.existsSync(strataPy)) {
    return {
      file: bundledPy,
      args: [strataPy, ...strataArgs],
      options: {
        cwd: root,
        env: {
          ...process.env,
          PYTHONUTF8: '1',
          PYTHONNOUSERSITE: '1',
          PYTHONHOME: '',
          PYTHONPATH: '',
        },
      },
    };
  }
  const escapedArgs = strataArgs.map((a) => (/\s/.test(String(a)) ? `"${String(a).replace(/"/g, '""')}"` : String(a)));
  return {
    file: 'cmd.exe',
    args: ['/d', '/s', '/c', `"${PATHS.strataCmd}" ${escapedArgs.join(' ')}`],
    options: { windowsVerbatimArguments: true },
  };
}

function spawnStrataDetached(strataArgs) {
  const cmd = getStrataCommand(strataArgs);
  const child = spawn(cmd.file, cmd.args, {
    ...cmd.options,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
  return child;
}

function spawnPsScriptDetached(scriptPath, extraArgs = [], cwd = null, logName = 'service') {
  const logDir = path.join(PATHS.localAppData, 'Orvion', 'logs');
  fs.mkdirSync(logDir, { recursive: true });
  const logFd = fs.openSync(path.join(logDir, `${logName}.log`), 'a');
  const child = spawn(
    'powershell.exe',
    ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...extraArgs],
    {
      ...(cwd ? { cwd } : {}),
      stdio: ['ignore', logFd, logFd],
      windowsHide: true,
    }
  );
  child.unref();
  fs.closeSync(logFd);
  return child;
}

function execStrata(strataArgs, timeout = 20000) {
  const cmd = getStrataCommand(strataArgs);
  return execFilePromise(cmd.file, cmd.args, { ...cmd.options, timeout });
}

function execFilePromise(file, args, options = {}) {
  return new Promise((resolve) => {
    execFile(file, args, { windowsHide: true, timeout: 12000, ...options }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        stdout: String(stdout || ''),
        stderr: String(stderr || ''),
        code: err ? err.code : 0,
      });
    });
  });
}

async function fetchJson(url, timeoutMs = 2500, headers = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, headers });
    if (!res.ok) return { ok: false, status: res.status };
    const data = await res.json();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: err.message };
  } finally {
    clearTimeout(timer);
  }
}

async function fetchOk(url, timeoutMs = 2000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    return { ok: res.ok, status: res.status };
  } catch {
    return { ok: false };
  } finally {
    clearTimeout(timer);
  }
}

function readLastSpeed() {
  try {
    if (!fs.existsSync(PATHS.strataLog)) return null;
    const stats = fs.statSync(PATHS.strataLog);
    const readSize = Math.min(stats.size, 32768);
    const fd = fs.openSync(PATHS.strataLog, 'r');
    const buf = Buffer.alloc(readSize);
    fs.readSync(fd, buf, 0, readSize, stats.size - readSize);
    fs.closeSync(fd);
    const matches = [...buf.toString('utf8').matchAll(/generated in \d+ ms \((\d+(?:\.\d+)?) tok\/s\)/g)];
    return matches.length ? parseFloat(matches[matches.length - 1][1]) : null;
  } catch {
    return null;
  }
}

function getEngineEndpoint(cfg) {
  if (cfg.endpointUrl && cfg.endpointUrl.trim()) return cfg.endpointUrl.trim().replace(/\/+$/, '');
  const p = cfg.ports || {};
  if (cfg.engine === 'ollama') return `http://127.0.0.1:${p.ollama || 11434}/v1`;
  if (cfg.engine === 'lmstudio') return `http://127.0.0.1:${p.lmstudio || 1234}/v1`;
  return `http://127.0.0.1:${p.strata || 8080}/v1`;
}

async function getOllamaModels(force = false) {
  const now = Date.now();
  if (!force && now - ollamaModelsCache.ts < 10000) return ollamaModelsCache.value;
  if (!fs.existsSync(PATHS.ollamaCmd)) {
    ollamaModelsCache = { ts: now, value: [] };
    return [];
  }
  const res = await execFilePromise(PATHS.ollamaCmd, ['list'], { timeout: 6000 });
  const models = [];
  if (res.ok) {
    const lines = res.stdout.split(/\r?\n/).slice(1);
    for (const line of lines) {
      const name = line.trim().split(/\s+/)[0];
      if (name) models.push(name);
    }
  }
  ollamaModelsCache = { ts: now, value: models };
  return models;
}

function detectStrataPackInstalled() {
  try {
    const dir = (config && config.paths && config.paths.strataModelsDir) || PATHS.strataModelsDir;
    if (!fs.existsSync(dir)) return false;
    const stack = [dir];
    while (stack.length) {
      const cur = stack.pop();
      for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
        if (entry.isFile() && /Compact.*\.strata$/i.test(entry.name)) return true;
        if (entry.isDirectory()) stack.push(path.join(cur, entry.name));
      }
    }
  } catch {
    // ignore
  }
  return false;
}

async function getHardwareSpec(force = false) {
  const now = Date.now();
  if (!force && hwSpecCache.value && now - hwSpecCache.ts < 5000) return hwSpecCache.value;
  const modelsDir = (config && config.paths && config.paths.strataModelsDir) || PATHS.strataModelsDir;
  const spec = await detectHardware(modelsDir);
  hwSpecCache = { ts: now, value: spec };
  return spec;
}

async function getHermesStatus(force = false) {
  const now = Date.now();
  if (!force && now - hermesCache.ts < 6000) return hermesCache.value;
  if (!fs.existsSync(PATHS.hermesCmd)) {
    hermesCache = { ts: now, value: { up: false, pid: null, detail: 'Non installé' } };
    return hermesCache.value;
  }
  const res = await execFilePromise(PATHS.hermesCmd, ['gateway', 'status'], { timeout: 8000 });
  const text = `${res.stdout}\n${res.stderr}`;
  const up = /Gateway is running/i.test(text) && !/not running/i.test(text);
  const pidMatch = text.match(/PID:\s*(\d+)/i);
  const value = {
    up,
    pid: pidMatch ? pidMatch[1] : null,
    detail: up ? `Actif (PID ${pidMatch ? pidMatch[1] : '?'})` : 'Arrêté',
  };
  hermesCache = { ts: now, value };
  return value;
}

async function getMediaDevices(force = false) {
  const now = Date.now();
  if (!force && now - hwDeviceCache.ts < 20000) return hwDeviceCache.value;
  const script =
    'Get-PnpDevice -Class Camera,Image,AudioEndpoint -ErrorAction SilentlyContinue | ' +
    'Select-Object Status,Class,FriendlyName | ConvertTo-Json -Compress';
  const res = await execFilePromise('powershell.exe', ['-NoProfile', '-Command', script], { timeout: 8000 });
  let list = [];
  if (res.ok && res.stdout.trim()) {
    try {
      const parsed = JSON.parse(res.stdout.trim());
      list = Array.isArray(parsed) ? parsed : [parsed];
    } catch {
      list = [];
    }
  }
  const cameras = [];
  const mics = [];
  const knownMissing = [];
  for (const d of list) {
    const name = String(d.FriendlyName || '');
    const status = String(d.Status || '');
    const isCamDevice =
      d.Class === 'Camera' ||
      (d.Class === 'Image' && /webcam|cam|video|c920|brio|streamcam|facecam|obsbot|elgato/i.test(name));
    if (isCamDevice) {
      if (status === 'OK') cameras.push(name);
      else knownMissing.push(name);
    } else if (/micro|headset|hands-free|c920|quantum/i.test(name)) {
      if (status === 'OK') mics.push(name);
      else if (/c920|quantum|4\.50btnc/i.test(name) && !knownMissing.includes(name)) {
        knownMissing.push(name);
      }
    }
  }
  const value = { cameras, mics, knownMissing };
  hwDeviceCache = { ts: now, value };
  return value;
}

function notifyUser(title, body) {
  try {
    if (Notification.isSupported()) {
      new Notification({ title, body }).show();
    }
  } catch {
    // non-fatal
  }
}

async function applyOperationalMode(mode) {
  const p = config.ports || {};
  if (mode === 'ia-max') {
    desiredServices.clear();
    ['strata', 'hermes', 'localive', 'cornelius'].forEach((s) => desiredServices.add(s));
    return startAllServices();
  }
  if (mode === 'game') {
    // Libere immediatement ~15,4 Go de VRAM sans toucher a rien d'inutile
    desiredServices.delete('strata');
    desiredServices.delete('localive');
    desiredServices.delete('cornelius');
    await execFilePromise('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Get-NetTCPConnection -LocalPort ${Number(p.localive || 8787)} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }`,
    ]);
    if (fs.existsSync(PATHS.corneliusStop)) {
      await execFilePromise('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PATHS.corneliusStop], {
        cwd: PATHS.corneliusDir,
        timeout: 15000,
      });
    }
    if (fs.existsSync(PATHS.strataCmd)) {
      await execStrata(['launch', '--stop', '--preset', config.strataPreset || 'Qwen4-NonCensure'], 20000);
    }
    return { ok: true, message: 'Mode Jeu actif : VRAM libérée (~15 Go rendus au GPU).' };
  }
  if (mode === 'desk') {
    desiredServices.clear();
    desiredServices.add('strata');
    desiredServices.add('hermes');
    await execFilePromise('powershell.exe', [
      '-NoProfile',
      '-Command',
      `Get-NetTCPConnection -LocalPort ${Number(p.localive || 8787)} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }`,
    ]);
    if (fs.existsSync(PATHS.corneliusStop)) {
      await execFilePromise('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PATHS.corneliusStop], {
        cwd: PATHS.corneliusDir,
        timeout: 15000,
      });
    }
    if (fs.existsSync(PATHS.strataCmd) && !(await fetchOk(`http://127.0.0.1:${p.strata || 8080}/v1/models`, 1500)).ok) {
      spawnStrataDetached(['launch', '--preset', config.strataPreset || 'Qwen4-NonCensure', '--no-tui', '--yes']);
    }
    if (fs.existsSync(PATHS.hermesCmd) && !(await getHermesStatus(true)).up) {
      spawn(PATHS.hermesCmd, ['gateway', 'run'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    }
    return { ok: true, message: 'Mode Bureau actif : Strata + Telegram uniquement (micro/caméra coupés).' };
  }
  if (mode === 'off') {
    desiredServices.clear();
    return stopAllServices();
  }
  return { ok: false, error: 'Mode inconnu.' };
}

function startWatchdogLoop() {
  if (watchdogTimer) clearInterval(watchdogTimer);
  watchdogTimer = setInterval(async () => {
    if (!config || !config.ui || !config.ui.watchdogEnabled || desiredServices.size === 0) return;
    const p = config.ports || {};
    const now = Date.now();
    const checks = [
      ['strata', async () => (await fetchOk(`http://127.0.0.1:${p.strata || 8080}/v1/models`, 2000)).ok, () => {
        if (fs.existsSync(PATHS.strataCmd)) spawnStrataDetached(['launch', '--preset', config.strataPreset || 'Qwen4-NonCensure', '--no-tui', '--yes']);
      }],
      ['hermes', async () => (await getHermesStatus(true)).up, () => {
        if (fs.existsSync(PATHS.hermesCmd)) spawn(PATHS.hermesCmd, ['gateway', 'run'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      }],
      ['localive', async () => (await fetchOk(`http://127.0.0.1:${p.localive || 8787}/health`, 2000)).ok, () => {
        if (fs.existsSync(PATHS.localiveStart)) spawnPsScriptDetached(PATHS.localiveStart, ['-NoBrowser'], PATHS.localiveDir, 'localive');
      }],
      ['cornelius', async () => (await fetchOk(`http://127.0.0.1:${p.cornelius || 3000}`, 2000)).ok, () => {
        if (fs.existsSync(PATHS.corneliusStart)) spawnPsScriptDetached(PATHS.corneliusStart, ['-TimeoutSeconds', '60'], PATHS.corneliusDir, 'cornelius');
      }],
    ];
    for (const [name, probe, relaunch] of checks) {
      if (!desiredServices.has(name)) continue;
      const st = watchdogState[name];
      const ok = await probe();
      if (ok) {
        st.misses = 0;
        continue;
      }
      st.misses += 1;
      if (st.misses >= 2 && now >= st.nextRetryAt && st.restarts < 3) {
        const delaySec = [15, 45, 120][st.restarts] || 120;
        st.restarts += 1;
        st.nextRetryAt = now + delaySec * 1000;
        st.misses = 0;
        relaunch();
        notifyUser('Orvion — Watchdog', `Relance automatique de ${name} (essai ${st.restarts}/3).`);
      }
    }
  }, 20000);
}

function updateTray(upCount = 0, total = 4) {
  if (!tray) return;
  const label = `${upCount}/${total} services actifs`;
  if (label === lastTrayLabel) return;
  lastTrayLabel = label;
  tray.setToolTip(`Orvion — ${label}`);
  const menu = Menu.buildFromTemplate([
    { label: `Orvion (${label})`, enabled: false },
    { type: 'separator' },
    {
      label: 'Afficher la fenêtre',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      },
    },
    { type: 'separator' },
    { label: 'Mode IA Max (tout démarrer)', click: () => applyOperationalMode('ia-max') },
    { label: 'Mode Jeu (libérer VRAM)', click: () => applyOperationalMode('game') },
    { label: 'Mode Bureau (texte + Telegram)', click: () => applyOperationalMode('desk') },
    { label: 'Tout arrêter', click: () => applyOperationalMode('off') },
    { type: 'separator' },
    {
      label: 'Quitter',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
}

function createTray() {
  const iconPath = path.join(__dirname, '..', 'assets', 'icon.png');
  const img = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });
  tray = new Tray(img);
  tray.on('click', () => {
    if (!mainWindow) return;
    if (mainWindow.isVisible()) mainWindow.hide();
    else {
      mainWindow.show();
      mainWindow.focus();
    }
  });
  updateTray(0, 4);
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 830,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#090e19',
    title: 'Orvion v2.2',
    icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.on('show', () => mainWindow.webContents.send('window-visibility', true));
  mainWindow.on('hide', () => mainWindow.webContents.send('window-visibility', false));
  mainWindow.on('minimize', () => mainWindow.webContents.send('window-visibility', false));
  mainWindow.on('restore', () => mainWindow.webContents.send('window-visibility', true));

  mainWindow.on('close', (e) => {
    if (!isQuitting && config && config.ui && config.ui.minimizeToTray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

function allowedLocalUrls() {
  const p = (config && config.ports) || {};
  return new Set([
    `http://127.0.0.1:${p.strata || 8080}`,
    `http://127.0.0.1:${p.localive || 8787}`,
    `http://127.0.0.1:${p.cornelius || 3000}`,
    `http://127.0.0.1:${p.orvionSense || 8790}`,
    `http://127.0.0.1:${p.ollama || 11434}`,
    'https://huggingface.co/SC117/Qwen4-35B-A3B-abliterated-Strata',
    'https://github.com/Niko1221/Strata/releases/latest',
    'https://ollama.com/download',
  ]);
}

function startAllServices() {
  if (fs.existsSync(PATHS.strataStartScript)) {
    spawnPsScriptDetached(PATHS.strataStartScript, [], path.dirname(PATHS.strataStartScript), 'start-all');
    hermesCache.ts = 0;
    return { ok: true, message: 'Démarrage de la pile lancé (Strata → Telegram → Localive → Cornelius).' };
  }
  // Fallback universel si le PC n'a pas encore start-ia-locale.ps1
  if (config.engine === 'strata' && fs.existsSync(PATHS.strataCmd)) {
    spawnStrataDetached(['launch', '--preset', config.strataPreset || 'Qwen4-NonCensure', '--no-tui', '--yes']);
    return { ok: true, message: 'Démarrage de Strata lancé.' };
  }
  if (config.engine === 'ollama' && fs.existsSync(PATHS.ollamaCmd)) {
    spawn(PATHS.ollamaCmd, ['serve'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    return { ok: true, message: 'Serveur Ollama démarré.' };
  }
  return { ok: false, error: 'Aucun moteur local installé. Ouvrez l’onglet Modèles & Matériel.' };
}

async function stopAllServices() {
  if (fs.existsSync(PATHS.strataStopScript)) {
    const res = await execFilePromise(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PATHS.strataStopScript],
      { timeout: 30000 }
    );
    hermesCache.ts = 0;
    return { ok: res.ok, message: res.ok ? 'Tous les services ont été arrêtés.' : res.stderr || 'Erreur lors de l’arrêt.' };
  }
  if (fs.existsSync(PATHS.strataCmd)) {
    await execStrata(['launch', '--stop', '--preset', config.strataPreset || 'Qwen4-NonCensure']);
  }
  hermesCache.ts = 0;
  return { ok: true, message: 'Services arrêtés.' };
}

function updateLocaliveTomlBrain(endpointUrl, modelId, asrDevice, disableRouter) {
  if (!fs.existsSync(PATHS.localiveToml)) return { ok: false, error: 'localive.toml absent.' };
  backupFile(userDataDir(), PATHS.localiveToml);
  const v = (config && config.voice) || {};
  const female = String(v.customFile || v.female || 'Ninon').replace(/"/g, '');
  const male = String(v.male || 'Lucien').replace(/"/g, '');
  const defaultGender = v.defaultGender === 'male' ? 'male' : 'female';
  const waitNotice = v.waitNotice !== false ? 'true' : 'false';
  try {
    const content = [
      '# Ecrit automatiquement par Orvion v2.2',
      '',
      '[server]',
      'host = "127.0.0.1"',
      `port = ${(config.ports && config.ports.localive) || 8787}`,
      '',
      '[huggingface]',
      'offline = true',
      '',
      '[voice]',
      `default = "${defaultGender}"`,
      `female = "${female}"`,
      `male = "${male}"`,
      `wait_notice = ${waitNotice}`,
      'threads = 4',
      '',
      '[asr]',
      'model = "moondream/parakeet-ultra"',
      `device = "${asrDevice === 'cuda' ? 'cuda' : 'cpu'}"`,
      '',
      '[decision]',
      `enabled = ${disableRouter ? 'false' : 'true'}`,
      `dedicated = ${disableRouter ? 'false' : 'true'}`,
      '',
      '[routing]',
      `enabled = ${disableRouter ? 'false' : 'true'}`,
      `gpu_layers = ${disableRouter ? 0 : 99}`,
      '',
      '[brain]',
      `backend = "${endpointUrl.includes(':11434') ? 'ollama' : 'lmstudio'}"`,
      `external_url = "${endpointUrl.replace(/"/g, '')}"`,
      `external_model = "${String(modelId || '').replace(/"/g, '')}"`,
      'reasoning_level = "off"',
      '',
      '[llm]',
      'lmstudio_reasoning = "off"',
      'temperature = 0.2',
      'max_tokens = 400',
      '',
      '[search]',
      'engine = "off"',
      '',
    ].join('\r\n');
    fs.writeFileSync(PATHS.localiveToml, content, 'utf8');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

function writeHermesBriefingConfig(briefing) {
  try {
    fs.mkdirSync(PATHS.hermesHome, { recursive: true });
    const file = path.join(PATHS.hermesHome, 'briefing_config.json');
    fs.writeFileSync(file, JSON.stringify(briefing, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// IPC Handlers
// ---------------------------------------------------------------------------

ipcMain.handle('get-config', () => config);

ipcMain.handle('save-config', (_e, patch) => {
  config = {
    ...config,
    ...patch,
    adaptive: { ...config.adaptive, ...(patch.adaptive || {}) },
    ports: { ...config.ports, ...(patch.ports || {}) },
    briefing: { ...config.briefing, ...(patch.briefing || {}) },
    voice: { ...config.voice, ...(patch.voice || {}) },
    style: { ...config.style, ...(patch.style || {}) },
    ui: { ...config.ui, ...(patch.ui || {}) },
    paths: { ...config.paths, ...(patch.paths || {}) },
  };
  saveConfig(userDataDir(), config);
  if (patch.briefing) writeHermesBriefingConfig(config.briefing);
  return config;
});

ipcMain.handle('get-status', async (_e, force = false) => {
  const p = config.ports || {};
  const [strata, ollama, localive, cornelius, orvionSense, hermes, hwSpec, media] = await Promise.all([
    fetchJson(`http://127.0.0.1:${p.strata || 8080}/v1/models`, 2000),
    fetchJson(`http://127.0.0.1:${p.ollama || 11434}/api/tags`, 1500),
    fetchJson(`http://127.0.0.1:${p.localive || 8787}/health`, 2000),
    fetchOk(`http://127.0.0.1:${p.cornelius || 3000}`, 2000),
    fetchJson(`http://127.0.0.1:${p.orvionSense || 8790}/health`, 2000),
    getHermesStatus(force),
    getHardwareSpec(force),
    getMediaDevices(force),
  ]);

  const strataModelId = strata.ok && strata.data && strata.data.data && strata.data.data[0]
    ? strata.data.data[0].id
    : null;

  const senseUp = orvionSense.ok && Boolean(orvionSense.data && orvionSense.data.ok);
  const upCount = [strata.ok, hermes.up, localive.ok && localive.data && localive.data.ready, cornelius.ok, senseUp].filter(Boolean).length;
  updateTray(upCount, 5);

  return {
    timestamp: new Date().toLocaleTimeString('fr-FR'),
    strata: {
      up: strata.ok,
      modelId: strataModelId,
      lastTokPerSec: readLastSpeed(),
      installed: fs.existsSync(PATHS.strataCmd),
    },
    ollama: {
      up: ollama.ok,
      installed: fs.existsSync(PATHS.ollamaCmd),
      count: ollama.ok && ollama.data && Array.isArray(ollama.data.models) ? ollama.data.models.length : 0,
    },
    hermes: {
      ...hermes,
      installed: fs.existsSync(PATHS.hermesCmd),
    },
    localive: {
      up: localive.ok && Boolean(localive.data && localive.data.ready),
      status: localive.ok && localive.data ? localive.data.status : 'Arrêté',
      tts: localive.ok && localive.data ? localive.data.tts : null,
      asr: localive.ok && localive.data ? localive.data.asr : null,
      brain: localive.ok && localive.data ? localive.data.brain_file : null,
      installed: fs.existsSync(PATHS.localiveStart),
    },
    cornelius: {
      up: cornelius.ok,
      installed: fs.existsSync(PATHS.corneliusStart),
    },
    orvionSense: (() => {
      const sp = getSensePaths();
      return {
        up: senseUp,
        installed: fs.existsSync(sp.start),
        ready: fs.existsSync(sp.venvPy),
        version: orvionSense.ok && orvionSense.data ? orvionSense.data.version : null,
        license: orvionSense.ok && orvionSense.data ? orvionSense.data.license : 'GPL-3.0-only',
      };
    })(),
    hwSpec,
    media,
    envStatus: getEnvStatus(PATHS.hermesEnv),
    autostart: fs.existsSync(PATHS.startupLink),
    apps: {
      strataDesktop: fs.existsSync(PATHS.strataDesktop),
      openwork: fs.existsSync(PATHS.openworkExe),
    },
    config,
  };
});

ipcMain.handle('get-hardware-catalog', async (_e, force = false) => {
  const [hw, ollamaModels] = await Promise.all([getHardwareSpec(force), getOllamaModels(force)]);
  const strataPackInstalled = detectStrataPackInstalled();
  const recommendations = getRecommendations(hw, { ollamaModels, strataPackInstalled });
  return {
    hw,
    installedEngines: {
      strata: fs.existsSync(PATHS.strataCmd),
      ollama: fs.existsSync(PATHS.ollamaCmd),
      localive: fs.existsSync(PATHS.localiveStart),
      cornelius: fs.existsSync(PATHS.corneliusStart),
      hermes: fs.existsSync(PATHS.hermesCmd),
    },
    ollamaModels,
    strataPackInstalled,
    recommendations,
  };
});

ipcMain.handle('apply-model-selection', async (_e, modelInfo) => {
  const hw = await getHardwareSpec(false);
  const adapted = modelInfo.recommendedParams || config.adaptive;
  const p = config.ports || {};

  if (modelInfo.engine === 'ollama') {
    config.engine = 'ollama';
    config.endpointUrl = `http://127.0.0.1:${p.ollama || 11434}/v1`;
    config.activeModel = modelInfo.pullTag || modelInfo.id;
  } else if (modelInfo.engine === 'strata') {
    config.engine = 'strata';
    config.endpointUrl = `http://127.0.0.1:${p.strata || 8080}/v1`;
    config.activeModel = 'qwen4-35b-a3b-custom-qwen4-35b-a3b-abliterated';
  } else if (modelInfo.engine === 'custom') {
    config.engine = 'custom';
    config.endpointUrl = String(modelInfo.endpointUrl || config.endpointUrl).trim().replace(/\/+$/, '');
    config.activeModel = String(modelInfo.activeModel || '').trim();
  }

  config.adaptive = {
    context: adapted.context || '32k',
    kv: adapted.kv || 'q4_0',
    vision: adapted.vision || 'cpu',
    asrDevice: adapted.asrDevice || 'cpu',
    draftVocab: config.adaptive.draftVocab || 'fr',
    disableLocaliveRouter: adapted.disableLocaliveRouter !== false,
  };
  saveConfig(userDataDir(), config);

  // Also adapt Localive automatically so it never OOMs alongside the selected LLM
  let localiveUpdated = false;
  if (fs.existsSync(PATHS.localiveToml) && config.activeModel) {
    const r = updateLocaliveTomlBrain(
      config.endpointUrl,
      config.activeModel,
      config.adaptive.asrDevice,
      config.adaptive.disableLocaliveRouter
    );
    localiveUpdated = r.ok;
  }

  return {
    ok: true,
    config,
    localiveUpdated,
    tier: hw.tier ? hw.tier.label : '',
    message: `Profil adapté appliqué (${config.adaptive.context}, KV ${config.adaptive.kv}, écoute ${config.adaptive.asrDevice.toUpperCase()}).`,
  };
});

ipcMain.handle('ollama-pull', async (_e, tag) => {
  if (!fs.existsSync(PATHS.ollamaCmd)) {
    return { ok: false, error: 'Ollama n’est pas installé sur ce PC.' };
  }
  if (!/^[A-Za-z0-9_./:-]+$/.test(String(tag || ''))) {
    return { ok: false, error: 'Nom de modèle invalide.' };
  }
  if (activePullProc) {
    return { ok: false, error: 'Un téléchargement est déjà en cours.' };
  }
  return new Promise((resolve) => {
    const proc = spawn(PATHS.ollamaCmd, ['pull', tag], { windowsHide: true });
    activePullProc = proc;
    const send = (line) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('pull-progress', { tag, line: line.trim() });
      }
    };
    proc.stdout.on('data', (d) => send(d.toString('utf8')));
    proc.stderr.on('data', (d) => send(d.toString('utf8')));
    proc.on('close', (code) => {
      activePullProc = null;
      ollamaModelsCache.ts = 0;
      resolve({ ok: code === 0, code });
    });
    proc.on('error', (err) => {
      activePullProc = null;
      resolve({ ok: false, error: err.message });
    });
  });
});

ipcMain.handle('ollama-remove', async (_e, tag) => {
  if (!fs.existsSync(PATHS.ollamaCmd) || !/^[A-Za-z0-9_./:-]+$/.test(String(tag || ''))) {
    return { ok: false, error: 'Opération invalide.' };
  }
  const res = await execFilePromise(PATHS.ollamaCmd, ['rm', tag], { timeout: 20000 });
  ollamaModelsCache.ts = 0;
  return { ok: res.ok, message: res.ok ? `Modèle ${tag} supprimé.` : res.stderr };
});

ipcMain.handle('install-ollama', async () => {
  spawn('winget', ['install', '-e', '--id', 'Ollama.Ollama', '--accept-package-agreements', '--accept-source-agreements'], {
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  }).unref();
  return { ok: true, message: 'Installation officielle d’Ollama lancée via winget.' };
});

ipcMain.handle('apply-mode', (_e, mode) => applyOperationalMode(mode));

ipcMain.handle('start-all', () => applyOperationalMode('ia-max'));
ipcMain.handle('stop-all', () => applyOperationalMode('off'));

ipcMain.handle('run-doctor', async () => {
  const hwSpec = await getHardwareSpec(true);
  const envStatus = getEnvStatus(PATHS.hermesEnv);
  return runDoctor({ paths: PATHS, config, hwSpec, envStatus });
});

ipcMain.handle('tighten-env-acl', () => tightenFileAcl(PATHS.hermesEnv));

ipcMain.handle('vault-status', () => ({
  available: safeStorage.isEncryptionAvailable(),
  keys: getVaultKeys(userDataDir()),
}));
ipcMain.handle('vault-save', (_e, key, value) => saveVaultSecret(userDataDir(), safeStorage, key, value));
ipcMain.handle('vault-clear', (_e, key) => saveVaultSecret(userDataDir(), safeStorage, key, ''));

ipcMain.handle('list-backups', () => listBackups(userDataDir()));
ipcMain.handle('restore-backup', (_e, name) => {
  let target = null;
  if (name.startsWith('localive.toml.')) target = PATHS.localiveToml;
  else if (name.startsWith('SOUL.md.')) target = path.join(PATHS.hermesHome, 'SOUL.md');
  else if (name.startsWith('.env.')) target = PATHS.hermesEnv;
  else if (name.startsWith('cornelius.sqlite.')) target = path.join(PATHS.corneliusDir, 'data', 'cornelius.sqlite');
  if (!target) return { ok: false, error: 'Cible de restauration inconnue.' };
  return restoreBackup(userDataDir(), name, target);
});

ipcMain.handle('pin-status', () => ({ enabled: Boolean(config.ui && config.ui.pinHash) }));
ipcMain.handle('pin-set', (_e, newPin) => {
  if (!newPin) {
    config.ui.pinHash = '';
    saveConfig(userDataDir(), config);
    return { ok: true, enabled: false };
  }
  if (!/^\d{4,8}$/.test(String(newPin))) return { ok: false, error: 'Le PIN doit contenir 4 à 8 chiffres.' };
  config.ui.pinHash = hashPin(newPin);
  saveConfig(userDataDir(), config);
  return { ok: true, enabled: true };
});
ipcMain.handle('pin-verify', (_e, pin) => ({ ok: verifyPin(pin, config.ui && config.ui.pinHash) }));

ipcMain.handle('export-profile', async () => {
  const safeProfile = structuredClone(config);
  if (safeProfile.ui) safeProfile.ui.pinHash = '';
  safeProfile.customApiKeyRef = '';
  const res = await dialog.showSaveDialog(mainWindow, {
    title: 'Exporter le profil (sans secrets)',
    defaultPath: 'profil-orvion.json',
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (res.canceled || !res.filePath) return { ok: false, canceled: true };
  fs.writeFileSync(res.filePath, JSON.stringify(safeProfile, null, 2), 'utf8');
  return { ok: true, message: 'Profil exporté (sans aucun mot de passe ni clé).' };
});

ipcMain.handle('import-profile', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Importer un profil JSON',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile'],
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
  try {
    const parsed = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8'));
    if (parsed.ui) delete parsed.ui.pinHash;
    config = {
      ...config,
      ...parsed,
      adaptive: { ...config.adaptive, ...(parsed.adaptive || {}) },
      ports: { ...config.ports, ...(parsed.ports || {}) },
      briefing: { ...config.briefing, ...(parsed.briefing || {}) },
      voice: { ...config.voice, ...(parsed.voice || {}) },
      style: { ...config.style, ...(parsed.style || {}) },
      ui: { ...config.ui, ...(parsed.ui || {}) },
    };
    saveConfig(userDataDir(), config);
    writeHermesBriefingConfig(config.briefing);
    return { ok: true, config, message: 'Profil importé avec succès !' };
  } catch (err) {
    return { ok: false, error: `Fichier JSON invalide : ${err.message}` };
  }
});

ipcMain.handle('strata-download-start', async (_e, packName) => {
  if (config.ui && config.ui.offlineStrict) {
    return { ok: false, error: 'Mode Hors-Ligne strict actif : désactivez-le pour télécharger.' };
  }
  if (activeStrataDlAbort) return { ok: false, error: 'Un téléchargement Strata est déjà en cours.' };
  activeStrataDlAbort = new AbortController();
  const rootDir = (config.paths && config.paths.strataModelsDir) || PATHS.strataModelsDir;
  try {
    const res = await downloadStrataPack(packName, rootDir, activeStrataDlAbort.signal, (prog) => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('strata-dl-progress', { pack: packName, ...prog });
      }
    });
    activeStrataDlAbort = null;
    return res;
  } catch (err) {
    activeStrataDlAbort = null;
    if (err.name === 'AbortError') return { ok: false, canceled: true, error: 'Téléchargement mis en pause (reprise possible).' };
    return { ok: false, error: err.message };
  }
});

ipcMain.handle('strata-download-cancel', () => {
  if (activeStrataDlAbort) activeStrataDlAbort.abort();
  return { ok: true };
});

ipcMain.handle('service-action', async (_e, service, action) => {
  hermesCache.ts = 0;
  if (service === 'strata') {
    if (action === 'start') {
      if (!fs.existsSync(PATHS.strataCmd)) return { ok: false, error: 'Strata non installé.' };
      try {
        spawnStrataDetached(['launch', '--preset', config.strataPreset || 'Qwen4-NonCensure', '--no-tui', '--yes']);
        return { ok: true, message: 'Démarrage de Strata (chargement du modèle en mémoire)…' };
      } catch (err) {
        return { ok: false, error: `Impossible de lancer Strata : ${err.message}` };
      }
    }
    if (action === 'stop') {
      const res = await execStrata(['launch', '--stop', '--preset', config.strataPreset || 'Qwen4-NonCensure'], 20000);
      return res.ok ? { ok: true, message: 'Strata arrêté.' } : { ok: false, error: res.stderr || 'Erreur arrêt Strata.' };
    }
  }
  if (service === 'hermes') {
    if (action === 'start') {
      if (!fs.existsSync(PATHS.hermesCmd)) return { ok: false, error: 'Hermes non installé.' };
      spawn(PATHS.hermesCmd, ['gateway', 'run'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      return { ok: true, message: 'Démarrage de la passerelle Telegram…' };
    }
    if (action === 'stop') {
      await execFilePromise(PATHS.hermesCmd, ['gateway', 'stop'], { timeout: 15000 });
      return { ok: true, message: 'Passerelle Telegram arrêtée.' };
    }
  }
  if (service === 'localive') {
    if (action === 'start') {
      if (!fs.existsSync(PATHS.localiveStart)) return { ok: false, error: 'Localive non installé.' };
      try {
        spawnPsScriptDetached(PATHS.localiveStart, ['-NoBrowser'], PATHS.localiveDir, 'localive');
        return { ok: true, message: 'Démarrage de Localive (voix + écoute CPU)…' };
      } catch (err) {
        return { ok: false, error: `Impossible de lancer Localive : ${err.message}` };
      }
    }
    if (action === 'stop') {
      const port = (config.ports && config.ports.localive) || 8787;
      await execFilePromise('powershell.exe', [
        '-NoProfile',
        '-Command',
        `Get-NetTCPConnection -LocalPort ${Number(port)} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force -ErrorAction SilentlyContinue }`,
      ]);
      return { ok: true, message: 'Localive arrêté.' };
    }
  }
  if (service === 'cornelius') {
    if (action === 'start') {
      if (!fs.existsSync(PATHS.corneliusStart)) return { ok: false, error: 'Cornelius non installé.' };
      try {
        spawnPsScriptDetached(PATHS.corneliusStart, ['-TimeoutSeconds', '60'], PATHS.corneliusDir, 'cornelius');
        return { ok: true, message: 'Démarrage de Cornelius…' };
      } catch (err) {
        return { ok: false, error: `Impossible de lancer Cornelius : ${err.message}` };
      }
    }
    if (action === 'stop') {
      await execFilePromise('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PATHS.corneliusStop], {
        cwd: PATHS.corneliusDir,
        timeout: 20000,
      });
      return { ok: true, message: 'Cornelius arrêté.' };
    }
  }
  if (service === 'orvionSense') {
    const sp = getSensePaths();
    if (action === 'start') {
      if (!fs.existsSync(sp.start)) {
        return { ok: false, error: 'Module Orvion Sense introuvable.' };
      }
      if (!fs.existsSync(sp.venvPy)) {
        return { ok: false, error: `Lancez d’abord "${path.join(sp.dir, 'scripts', 'setup.ps1')}".` };
      }
      try {
        const logDir = path.join(PATHS.localAppData, 'Orvion', 'sense', 'logs');
        fs.mkdirSync(logDir, { recursive: true });
        const logFd = fs.openSync(path.join(logDir, 'orvion-sense.log'), 'a');
        const port = String((config.ports && config.ports.orvionSense) || 8790);
        const child = spawn(sp.venvPy, ['-m', 'orvion_sense'], {
          cwd: sp.dir,
          env: {
            ...process.env,
            PYTHONPATH: sp.dir,
            ORVION_SENSE_HOST: '127.0.0.1',
            ORVION_SENSE_PORT: port,
            HF_HUB_DISABLE_SYMLINKS_WARNING: '1',
            PYTHONUTF8: '1',
          },
          detached: true,
          stdio: ['ignore', logFd, logFd],
          windowsHide: true,
        });
        child.unref();
        fs.closeSync(logFd);
        return { ok: true, message: `Démarrage d’Orvion Sense (127.0.0.1:${port})…` };
      } catch (err) {
        return { ok: false, error: `Impossible de lancer Orvion Sense : ${err.message}` };
      }
    }
    if (action === 'stop') {
      await execFilePromise('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', sp.stop], {
        cwd: sp.dir,
        timeout: 15000,
      });
      return { ok: true, message: 'Orvion Sense arrêté.' };
    }
  }
  return { ok: false, error: 'Action inconnue.' };
});

ipcMain.handle('toggle-autostart', async (_e, enable) => {
  if (enable) {
    const script =
      `$ws = New-Object -ComObject WScript.Shell; ` +
      `$sc = $ws.CreateShortcut('${PATHS.startupLink.replace(/'/g, "''")}'); ` +
      `$sc.TargetPath = 'powershell.exe'; ` +
      `$sc.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "${PATHS.strataStartScript}"'; ` +
      `$sc.WorkingDirectory = '${path.dirname(PATHS.strataStartScript).replace(/'/g, "''")}'; ` +
      `$sc.WindowStyle = 7; ` +
      `$sc.Description = 'Demarre Orvion (Strata, Hermes, Localive, Cornelius)'; ` +
      `$sc.Save()`;
    const res = await execFilePromise('powershell.exe', ['-NoProfile', '-Command', script]);
    return { ok: res.ok, enabled: fs.existsSync(PATHS.startupLink) };
  }
  try {
    if (fs.existsSync(PATHS.startupLink)) fs.unlinkSync(PATHS.startupLink);
    return { ok: true, enabled: false };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Telegram & Calendars (secret-safe forms — no Notepad required)
ipcMain.handle('save-env-secrets', async (_e, updates) => {
  backupFile(userDataDir(), PATHS.hermesEnv);
  const status = updateEnvKeys(PATHS.hermesEnv, updates || {});
  return { ok: true, envStatus: status };
});

ipcMain.handle('test-telegram-bot', async () => {
  if (config.ui && config.ui.offlineStrict) {
    return { ok: false, error: 'Mode Hors-Ligne strict actif : requête externe bloquée.' };
  }
  const token = getEnvSecret(PATHS.hermesEnv, 'TELEGRAM_BOT_TOKEN');
  if (!token) return { ok: false, error: 'Aucun Bot Token enregistré.' };
  const res = await fetchJson(`https://api.telegram.org/bot${token}/getMe`, 8000);
  if (!res.ok || !res.data || !res.data.ok) {
    return { ok: false, error: 'Token refusé par Telegram (vérifiez @BotFather).' };
  }
  const u = res.data.result || {};
  return { ok: true, username: u.username || 'bot', name: u.first_name || 'Bot Telegram' };
});

ipcMain.handle('test-calendars', async () => {
  const keys = [
    ['Google Calendar', 'CALENDAR_ICS_GOOGLE'],
    ['Apple iCloud', 'CALENDAR_ICS_ICLOUD'],
    ['Outlook', 'CALENDAR_ICS_OUTLOOK'],
    ['Autre', 'CALENDAR_ICS_AUTRE'],
  ];
  const results = [];
  for (const [label, key] of keys) {
    let val = getEnvSecret(PATHS.hermesEnv, key);
    if (!val) {
      results.push({ label, status: 'empty', detail: 'Non renseigné' });
      continue;
    }
    try {
      if (val.toLowerCase().startsWith('webcal://')) val = 'https://' + val.slice(9);
      if (/^https?:\/\//i.test(val)) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const r = await fetch(val, { signal: controller.signal });
        clearTimeout(timer);
        if (!r.ok) {
          results.push({ label, status: 'error', detail: `Erreur HTTP ${r.status}` });
        } else {
          const text = await r.text();
          const count = (text.match(/BEGIN:VEVENT/g) || []).length;
          results.push({ label, status: 'ok', detail: `Valide (${count} événements trouvés)` });
        }
      } else if (fs.existsSync(val)) {
        const text = fs.readFileSync(val, 'utf8');
        const count = (text.match(/BEGIN:VEVENT/g) || []).length;
        results.push({ label, status: 'ok', detail: `Fichier local OK (${count} événements)` });
      } else {
        results.push({ label, status: 'error', detail: 'Fichier local introuvable' });
      }
    } catch {
      results.push({ label, status: 'error', detail: 'Impossible de joindre ce calendrier' });
    }
  }
  return results;
});

ipcMain.handle('search-city', async (_e, query) => {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const res = await fetchJson(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=fr&format=json`,
    6000
  );
  if (!res.ok || !res.data || !Array.isArray(res.data.results)) return [];
  return res.data.results.map((r) => ({
    name: `${r.name}${r.admin1 ? ` (${r.admin1})` : ''}`,
    lat: Number(r.latitude),
    lon: Number(r.longitude),
    country: r.country || '',
  }));
});

ipcMain.handle('search-station', async (_e, query) => {
  const q = String(query || '').trim();
  if (q.length < 2) return [];
  const res = await fetchJson(
    `https://enretardchef.fr/api/v1/stations?q=${encodeURIComponent(q)}&lang=fr`,
    6000
  );
  if (!res.ok || !res.data || !Array.isArray(res.data.stations)) return [];
  return res.data.stations.slice(0, 8).map((s) => ({
    id: s.id,
    name: s.name,
    city: s.city || '',
    lines: (s.lines || []).map((l) => l.id),
  }));
});

ipcMain.handle('open-env', () => {
  if (!fs.existsSync(PATHS.hermesEnv)) return { ok: false, error: 'Fichier .env introuvable.' };
  spawn('notepad.exe', [PATHS.hermesEnv], { detached: true, stdio: 'ignore' }).unref();
  return { ok: true };
});

ipcMain.handle('open-url', async (_e, url) => {
  if (!allowedLocalUrls().has(url)) return { ok: false, error: 'URL non autorisée.' };
  await shell.openExternal(url);
  return { ok: true };
});

ipcMain.handle('open-app', (_e, name) => {
  const target = name === 'strataDesktop' ? PATHS.strataDesktop : name === 'openwork' ? PATHS.openworkExe : null;
  if (!target || !fs.existsSync(target)) return { ok: false, error: 'Application non installée.' };
  spawn(target, [], { detached: true, stdio: 'ignore' }).unref();
  return { ok: true };
});

ipcMain.handle('run-briefing-preview', async () => {
  if (!fs.existsSync(PATHS.hermesBriefingScript)) {
    return { ok: false, output: 'Script briefing_data.py non installé.' };
  }
  const res = await execFilePromise('python', [PATHS.hermesBriefingScript], {
    timeout: 25000,
    env: { ...process.env, PYTHONIOENCODING: 'utf-8' },
  });
  return { ok: res.ok, output: redactSecrets(res.stdout || res.stderr || '') };
});

ipcMain.handle('trigger-telegram-briefing', () => {
  if (!fs.existsSync(PATHS.hermesCmd)) return { ok: false, error: 'Hermes non installé.' };
  const jobId = resolveCronJobId(PATHS.hermesJobsJson, config.briefing && config.briefing.jobName);
  if (!jobId) return { ok: false, error: 'Aucune tâche de briefing trouvée dans Hermes.' };
  spawn(PATHS.hermesCmd, ['cron', 'run', jobId], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  return { ok: true, message: `Briefing matinal lancé vers Telegram (tâche ${jobId}).` };
});

ipcMain.handle('read-log', (_e, target) => {
  const map = {
    strata: PATHS.strataLog,
    localive: PATHS.localiveLog,
    cornelius: PATHS.corneliusLog,
    hermes: PATHS.hermesGatewayLog,
  };
  const file = map[target];
  if (!file || !fs.existsSync(file)) return { ok: false, content: 'Journal introuvable.' };
  try {
    const stats = fs.statSync(file);
    const size = Math.min(stats.size, 28000);
    const fd = fs.openSync(file, 'r');
    const buf = Buffer.alloc(size);
    fs.readSync(fd, buf, 0, size, stats.size - size);
    fs.closeSync(fd);
    return { ok: true, content: redactSecrets(buf.toString('utf8').split(/\r?\n/).slice(-140).join('\n')) };
  } catch (err) {
    return { ok: false, content: err.message };
  }
});

ipcMain.handle('export-diagnostic', async (_e, mode = 'copy') => {
  const hw = await getHardwareSpec(true);
  const hermes = await getHermesStatus(true);
  const envSt = getEnvStatus(PATHS.hermesEnv);
  const lines = [
    `=== Diagnostic Orvion v${app.getVersion()} ===`,
    `Date: ${new Date().toISOString()}`,
    `OS: ${hw.platform} ${hw.arch}`,
    `CPU: ${hw.cpuModel} (${hw.logicalCores} threads)`,
    `RAM: ${hw.freeRamGB} / ${hw.totalRamGB} Go libres`,
    `GPU: ${hw.gpu ? `${hw.gpu.name} (${hw.gpu.vendor}, ${hw.gpu.usedMiB}/${hw.gpu.totalMiB} MiB, driver ${hw.gpu.driver})` : 'Aucun GPU dédié détecté'}`,
    `Disque: ${hw.disk ? `${hw.disk.freeGB} / ${hw.disk.totalGB} Go libres` : 'inconnu'}`,
    `Moteur actif: ${config.engine} | Endpoint: ${getEngineEndpoint(config)}`,
    `Profil adaptatif: ctx=${config.adaptive.context}, kv=${config.adaptive.kv}, vision=${config.adaptive.vision}, asr=${config.adaptive.asrDevice}`,
    `Hermes: ${hermes.detail}`,
    `Clés présentes (masquées): ${Object.entries(envSt).filter(([, v]) => v.configured).map(([k]) => k).join(', ') || 'aucune'}`,
    '',
    '--- Tail Strata Log ---',
    fs.existsSync(PATHS.strataLog) ? fs.readFileSync(PATHS.strataLog, 'utf8').split(/\r?\n/).slice(-25).join('\n') : '(absent)',
    '',
    '--- Tail Localive Log ---',
    fs.existsSync(PATHS.localiveLog) ? fs.readFileSync(PATHS.localiveLog, 'utf8').split(/\r?\n/).slice(-25).join('\n') : '(absent)',
  ];
  const report = redactSecrets(lines.join('\n'));
  if (mode === 'save') {
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Enregistrer le rapport de diagnostic anonymisé',
      defaultPath: 'diagnostic-orvion.txt',
      filters: [{ name: 'Texte', extensions: ['txt'] }],
    });
    if (res.canceled || !res.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(res.filePath, report, 'utf8');
    return { ok: true, message: 'Rapport anonymisé enregistré.' };
  }
  clipboard.writeText(report);
  return { ok: true, message: 'Rapport anonymisé copié dans le presse-papiers.' };
});

// ---------------------------------------------------------------------------
// Voices & Style (Localive Phonon FR + Hermes SOUL.md + Cornelius + Chat IA)
// ---------------------------------------------------------------------------
ipcMain.handle('get-voices-style', () => {
  const localivePython = path.join(PATHS.localiveDir, '.venv', 'Scripts', 'python.exe');
  return {
    voices: FRENCH_VOICES,
    styles: AGENT_STYLES,
    voice: config.voice,
    style: config.style,
    previewSupported: fs.existsSync(localivePython),
    corneliusInstalled: fs.existsSync(path.join(PATHS.corneliusDir, 'data', 'cornelius.sqlite')),
    hermesInstalled: fs.existsSync(PATHS.hermesHome),
    localiveInstalled: fs.existsSync(PATHS.localiveToml),
  };
});

ipcMain.handle('pick-voice-file', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Choisir un fichier de voix Phonon (.safetensors)',
    filters: [{ name: 'Voix Phonon', extensions: ['safetensors'] }],
    properties: ['openFile'],
  });
  if (res.canceled || !res.filePaths || !res.filePaths[0]) return { ok: false, canceled: true };
  return { ok: true, filePath: res.filePaths[0] };
});

ipcMain.handle('apply-voice-style', async (_e, payload) => {
  config.voice = { ...config.voice, ...(payload.voice || {}) };
  config.style = { ...config.style, ...(payload.style || {}) };
  saveConfig(userDataDir(), config);

  const synced = [];
  const warnings = [];

  // 1. Update Localive localive.toml
  if (fs.existsSync(PATHS.localiveToml)) {
    const r = updateLocaliveTomlBrain(
      getEngineEndpoint(config),
      config.activeModel || 'qwen4-35b-a3b-custom-qwen4-35b-a3b-abliterated',
      config.adaptive.asrDevice,
      config.adaptive.disableLocaliveRouter
    );
    if (r.ok) synced.push('Localive (redémarrer Localive pour charger une nouvelle voix)');
    else warnings.push(`Localive : ${r.error}`);
  }

  // 2. Update Hermes SOUL.md
  if (fs.existsSync(PATHS.hermesHome)) {
    try {
      const soulPath = path.join(PATHS.hermesHome, 'SOUL.md');
      backupFile(userDataDir(), soulPath);
      const soulText = `Tu es Hermes Agent, créé par Nous Research.\n${buildSystemPrompt(config.style)}\n`;
      fs.writeFileSync(soulPath, soulText, 'utf8');
      synced.push('Hermes Telegram (SOUL.md)');
    } catch (err) {
      warnings.push(`Hermes : ${err.message}`);
    }
  }

  // 3. Update Cornelius household_personality in SQLite
  const corneliusDb = path.join(PATHS.corneliusDir, 'data', 'cornelius.sqlite');
  if (fs.existsSync(corneliusDb)) {
    backupFile(userDataDir(), corneliusDb);
    const personality = buildCorneliusPersonality(config.style);
    const pyScript = [
      'import sqlite3, sys',
      'db, txt = sys.argv[1], sys.argv[2]',
      'c = sqlite3.connect(db)',
      'cur = c.execute("UPDATE household_personality SET instructions = ? WHERE id = 1", (txt,))',
      'if cur.rowcount == 0:',
      '    c.execute("INSERT INTO household_personality (id, instructions) VALUES (1, ?)", (txt,))',
      'c.commit()',
    ].join('\n');
    const r = await execFilePromise('python', ['-c', pyScript, corneliusDb, personality], { timeout: 6000 });
    if (r.ok) synced.push('Cornelius (personnalité)');
    else {
      // Fallback column discovery in case schema name differs
      const pyFallback = [
        'import sqlite3, sys',
        'db, txt = sys.argv[1], sys.argv[2]',
        'c = sqlite3.connect(db)',
        'cols = [r[1] for r in c.execute("PRAGMA table_info(household_personality)").fetchall()]',
        'tcol = next((x for x in cols if x.lower() != "id"), None)',
        'if not tcol: raise RuntimeError("Colonne texte introuvable")',
        'cur = c.execute(f"UPDATE household_personality SET [{tcol}] = ? WHERE id = 1", (txt,))',
        'if cur.rowcount == 0:',
        '    c.execute(f"INSERT INTO household_personality (id, [{tcol}]) VALUES (1, ?)", (txt,))',
        'c.commit()',
      ].join('\n');
      const r2 = await execFilePromise('python', ['-c', pyFallback, corneliusDb, personality], { timeout: 6000 });
      if (r2.ok) synced.push('Cornelius (personnalité)');
      else warnings.push('Cornelius : schéma SQLite non reconnu');
    }
  }

  synced.push('Chat IA (immédiat)');
  return { ok: true, config, synced, warnings };
});

ipcMain.handle('preview-voice', async (_e, voiceName, sampleText) => {
  const localivePython = path.join(PATHS.localiveDir, '.venv', 'Scripts', 'python.exe');
  if (!fs.existsSync(localivePython)) {
    return { ok: false, error: 'Environnement Localive (Phonon) introuvable.' };
  }
  const text = String(sampleText || 'Bonjour ! Je suis ton assistant IA local, prêt à t’aider.').slice(0, 180);
  const voice = String(voiceName || 'Ninon');
  const hfHome = path.join(PATHS.localiveDir, 'models', 'hf');
  const pyCode = [
    'import base64, io, os, sys, wave',
    'import numpy as np',
    'os.environ["RAYON_NUM_THREADS"] = "4"',
    'os.environ["HF_HOME"] = sys.argv[1]',
    'os.environ["HF_HUB_OFFLINE"] = "1"',
    'import ptts',
    'voice, text = sys.argv[2], sys.argv[3]',
    'try:',
    '    tts = ptts.TTS("hf://gradium/phonon-40m-fr", device="cpu", quant="q8", voice="Ninon" if not voice.endswith(".safetensors") else voice, lang="fr")',
    '    if voice.endswith(".safetensors"):',
    '        stem = os.path.splitext(os.path.basename(voice))[0]',
    '        tts.add_voice(stem, voice)',
    '        v_arg = stem',
    '    else:',
    '        v_arg = voice',
    '    chunks = [np.asarray(c, dtype=np.float32) for c in tts.stream(text, voice=v_arg)]',
    '    if not chunks: raise RuntimeError("Aucun audio produit")',
    '    audio = np.concatenate(chunks)',
    '    audio = np.clip(audio, -1.0, 1.0)',
    '    pcm = (audio * 32767.0).astype(np.int16)',
    '    sr = int(getattr(tts, "sample_rate", 24000) or 24000)',
    '    buf = io.BytesIO()',
    '    with wave.open(buf, "wb") as wf:',
    '        wf.setnchannels(1); wf.setsampwidth(2); wf.setframerate(sr); wf.writeframes(pcm.tobytes())',
    '    sys.stdout.write("WAV_B64:" + base64.b64encode(buf.getvalue()).decode("ascii"))',
    'except Exception as e:',
    '    sys.stderr.write(str(e)); sys.exit(2)',
  ].join('\n');

  const res = await execFilePromise(localivePython, ['-c', pyCode, hfHome, voice, text], {
    timeout: 35000,
    maxBuffer: 12 * 1024 * 1024,
  });
  if (!res.ok || !res.stdout.includes('WAV_B64:')) {
    const errTxt = (res.stderr || '').trim();
    if (/not found|offline|cache|gated|401|403/i.test(errTxt)) {
      return {
        ok: false,
        error: `La voix « ${voice} » n’est pas encore téléchargée en cache local (seules Ninon et Lucien sont en cache hors-ligne par défaut). Renseignez un jeton HF dans l’admin Localive (127.0.0.1:8787) pour la télécharger une seule fois.`,
      };
    }
    return { ok: false, error: errTxt || 'Erreur de synthèse vocale.' };
  }
  const b64 = res.stdout.split('WAV_B64:')[1].trim();
  return { ok: true, dataUrl: `data:audio/wav;base64,${b64}` };
});

// Persistent chats
ipcMain.handle('list-chats', () => loadChats(userDataDir()));
ipcMain.handle('save-chat', (_e, chat) => upsertChat(userDataDir(), chat));
ipcMain.handle('delete-chat', (_e, id) => deleteChat(userDataDir(), id));

// Streaming SSE chat (works with Strata, Ollama, LM Studio, or any OpenAI-compatible API)
ipcMain.handle('chat-stream-abort', () => {
  if (activeChatAbort) {
    activeChatAbort.abort();
    activeChatAbort = null;
  }
  return { ok: true };
});

ipcMain.handle('chat-stream-start', async (_e, payload) => {
  if (activeChatAbort) activeChatAbort.abort();
  const controller = new AbortController();
  activeChatAbort = controller;

  const baseUrl = getEngineEndpoint(config);
  const send = (ch, data) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(ch, data);
  };

  let modelId = config.activeModel;
  const modelsRes = await fetchJson(`${baseUrl}/models`, 3000);
  if (modelsRes.ok && modelsRes.data && Array.isArray(modelsRes.data.data) && modelsRes.data.data[0]) {
    if (!modelId || !modelsRes.data.data.some((m) => m.id === modelId)) {
      modelId = modelsRes.data.data[0].id;
    }
  }
  if (!modelId) {
    activeChatAbort = null;
    return { ok: false, error: `Aucun serveur LLM actif sur ${baseUrl}.` };
  }

  const sysPrompt = buildSystemPrompt(config.style);
  const userMessages = (payload.messages || []).filter((m) => m && m.role !== 'system');
  const effort = payload.effort || 'off';
  const body = {
    model: modelId,
    messages: [{ role: 'system', content: sysPrompt }, ...userMessages],
    temperature: 0.3,
    max_tokens: 2048,
    stream: true,
    stream_options: { include_usage: true },
  };
  if (effort !== 'auto') body.reasoning_effort = effort === 'off' ? 'none' : effort;

  const startMs = Date.now();
  let fullText = '';
  let tokenCount = 0;

  const headers = { 'Content-Type': 'application/json' };
  const apiKey = readVaultSecret(userDataDir(), safeStorage, 'customApiKey');
  if (apiKey && config.engine === 'custom') headers.Authorization = `Bearer ${apiKey}`;

  try {
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok || !res.body) {
      activeChatAbort = null;
      return { ok: false, error: `Erreur HTTP ${res.status} (${baseUrl})` };
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder('utf-8');
    let buffer = '';

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const raw of lines) {
        const line = raw.trim();
        if (!line.startsWith('data:')) continue;
        const dataStr = line.slice(5).trim();
        if (!dataStr || dataStr === '[DONE]') continue;
        try {
          const parsed = JSON.parse(dataStr);
          if (parsed.usage && parsed.usage.completion_tokens) {
            tokenCount = parsed.usage.completion_tokens;
          }
          const delta = parsed.choices && parsed.choices[0] && parsed.choices[0].delta;
          if (delta && typeof delta.content === 'string' && delta.content.length > 0) {
            fullText += delta.content;
            if (!parsed.usage) tokenCount += 1;
            const elapsed = Math.max((Date.now() - startMs) / 1000, 0.05);
            send('chat-chunk', {
              delta: delta.content,
              tokPerSec: Number((tokenCount / elapsed).toFixed(1)),
              tokens: tokenCount,
            });
          }
        } catch {
          // ignore partial JSON chunks
        }
      }
    }

    const elapsedSec = Number(Math.max((Date.now() - startMs) / 1000, 0.01).toFixed(2));
    activeChatAbort = null;
    return {
      ok: true,
      reply: fullText,
      model: modelId,
      tokens: tokenCount,
      elapsedSec,
      tokPerSec: tokenCount ? Number((tokenCount / elapsedSec).toFixed(1)) : null,
    };
  } catch (err) {
    activeChatAbort = null;
    if (err.name === 'AbortError') {
      return { ok: true, aborted: true, reply: fullText, model: modelId, tokens: tokenCount };
    }
    return { ok: false, error: err.message };
  }
});

function migrateLegacyUserData() {
  try {
    const newDir = userDataDir();
    const newCfg = path.join(newDir, 'config.json');
    if (fs.existsSync(newCfg)) return;
    const appDataRoot = app.getPath('appData');
    const candidates = ['mon-ia-locale', 'Mon IA Locale', 'orvion', 'Orvion'];
    for (const name of candidates) {
      const oldDir = path.join(appDataRoot, name);
      if (oldDir === newDir || !fs.existsSync(oldDir)) continue;
      if (!fs.existsSync(path.join(oldDir, 'config.json'))) continue;
      fs.mkdirSync(newDir, { recursive: true });
      for (const item of ['config.json', 'chats.json', 'vault.json', 'backups']) {
        const src = path.join(oldDir, item);
        const dst = path.join(newDir, item);
        if (fs.existsSync(src) && !fs.existsSync(dst)) {
          fs.cpSync(src, dst, { recursive: true, force: false });
        }
      }
      break;
    }
  } catch {
    // Non-bloquant : un nouveau profil propre sera cree si la migration echoue
  }
}

app.whenReady().then(() => {
  migrateLegacyUserData();
  config = loadConfig(userDataDir(), PATHS);
  createTray();
  createWindow();
  startWatchdogLoop();
});

app.on('before-quit', () => {
  isQuitting = true;
});

app.on('window-all-closed', () => {
  if (isQuitting && process.platform !== 'darwin') app.quit();
});
