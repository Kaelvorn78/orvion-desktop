'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { macExecutable, macDataRoot } = require('./platform');

function resolveOrvionSenseDir() {
  const devDir = path.join(__dirname, '..', '..', 'modules', 'orvion-sense');
  if (!devDir.includes('app.asar') && fs.existsSync(devDir)) return devDir;
  if (process.resourcesPath) {
    const resDir = path.join(process.resourcesPath, 'orvion-sense');
    if (fs.existsSync(resDir)) return resDir;
  }
  return devDir;
}

function getDefaultPaths(platform = process.platform) {
  if (platform === 'darwin') {
    const home = os.homedir();
    const appData = path.join(home, 'Library', 'Application Support');
    const data = macDataRoot(home);
    const sense = path.join(data, 'sense');
    // Runtime packages are distinct from managed app data; never write into the app bundle.
    const senseRuntime = process.env.ORVION_SENSE_RUNTIME_DIR || path.join(home, '.local', 'share', 'orvion', 'sense');
    const hermesHome = path.join(home, '.hermes');
    const unsupported = path.join(data, 'unsupported-windows');
    const dir = resolveOrvionSenseDir();
    return {
      platform, home, appData, localAppData: path.dirname(data),
      strataCmd: path.join(unsupported, 'strata.cmd'),
      strataDesktop: path.join(unsupported, 'Strata.exe'),
      strataDataDir: path.join(unsupported, 'Strata'),
      strataModelsDir: path.join(home, '.ollama', 'models'),
      strataLog: path.join(unsupported, 'strata.log'),
      ollamaCmd: macExecutable('ollama'), hermesHome,
      hermesCmd: macExecutable('hermes'),
      hermesEnv: path.join(hermesHome, '.env'),
      hermesConfig: path.join(hermesHome, 'config.yaml'),
      hermesBriefingScript: path.join(hermesHome, 'scripts', 'briefing_data.py'),
      hermesJobsJson: path.join(hermesHome, 'cron', 'jobs.json'),
      hermesGatewayLog: path.join(hermesHome, 'logs', 'gateway.log'),
      orvionDataDir: data, orvionStartScript: path.join(data, 'start-orvion.sh'),
      orvionMemoryFile: path.join(data, 'memory.json'),
      orvionRagIndexFile: path.join(data, 'rag_index.json'),
      orvionRemindersFile: path.join(data, 'reminders.json'),
      orvionDraftsDir: path.join(data, 'drafts'),
      orvionMeetingsDir: path.join(data, 'meetings'),
      orvionActiveWorkspaceFile: path.join(data, 'active_workspace.json'),
      orvionSenseDir: dir,
      orvionSenseStart: path.join(dir, 'scripts', 'setup.sh'),
      orvionSenseStop: path.join(dir, 'scripts', 'stop.ps1'),
      orvionSenseDataDir: sense, orvionSenseVenvDir: path.join(senseRuntime, '.venv'),
      orvionSenseConfig: path.join(sense, 'config.toml'),
      orvionSenseModelsDir: path.join(sense, 'models'),
      orvionSenseLog: path.join(sense, 'logs', 'orvion-sense.log'),
      openworkExe: path.join(unsupported, 'OpenWork.exe'),
      startupLink: path.join(unsupported, 'startup.lnk'),
      legacyStartupLink: path.join(unsupported, 'legacy.lnk'),
    };
  }
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  const home = process.env.USERPROFILE || os.homedir();

  return {
    localAppData,
    appData,
    home,
    strataCmd: path.join(localAppData, 'Strata', 'terminal', 'current', 'bin', 'strata.cmd'),
    strataDesktop: path.join(localAppData, 'Programs', 'Strata', 'strata-desktop.exe'),
    strataDataDir: path.join(localAppData, 'Strata'),
    strataModelsDir: path.join(localAppData, 'Strata', 'models'),
    strataLog: path.join(localAppData, 'Strata', 'launch', 'qwen4-noncensure.engine.log'),
    ollamaCmd: path.join(localAppData, 'Programs', 'Ollama', 'ollama.exe'),
    hermesHome: path.join(localAppData, 'hermes'),
    hermesCmd: path.join(localAppData, 'hermes', 'bin', 'hermes.exe'),
    hermesEnv: path.join(localAppData, 'hermes', '.env'),
    hermesConfig: path.join(localAppData, 'hermes', 'config.yaml'),
    hermesBriefingScript: path.join(localAppData, 'hermes', 'scripts', 'briefing_data.py'),
    hermesJobsJson: path.join(localAppData, 'hermes', 'cron', 'jobs.json'),
    hermesGatewayLog: path.join(localAppData, 'hermes', 'logs', 'gateway.log'),
    orvionDataDir: path.join(localAppData, 'Orvion'),
    orvionStartScript: path.join(localAppData, 'Orvion', 'start-orvion.ps1'),
    orvionMemoryFile: path.join(localAppData, 'Orvion', 'memory.json'),
    orvionRagIndexFile: path.join(localAppData, 'Orvion', 'rag_index.json'),
    orvionRemindersFile: path.join(localAppData, 'Orvion', 'reminders.json'),
    orvionDraftsDir: path.join(localAppData, 'Orvion', 'drafts'),
    orvionMeetingsDir: path.join(localAppData, 'Orvion', 'meetings'),
    orvionActiveWorkspaceFile: path.join(localAppData, 'Orvion', 'active_workspace.json'),
    orvionSenseDir: resolveOrvionSenseDir(),
    orvionSenseStart: path.join(resolveOrvionSenseDir(), 'scripts', 'start.ps1'),
    orvionSenseStop: path.join(resolveOrvionSenseDir(), 'scripts', 'stop.ps1'),
    orvionSenseDataDir: path.join(localAppData, 'Orvion', 'sense'),
    orvionSenseVenvDir: path.join(localAppData, 'Orvion', 'sense', '.venv'),
    orvionSenseConfig: path.join(localAppData, 'Orvion', 'sense', 'config.toml'),
    orvionSenseModelsDir: path.join(localAppData, 'Orvion', 'sense', 'models'),
    orvionSenseLog: path.join(localAppData, 'Orvion', 'sense', 'logs', 'orvion-sense.log'),
    openworkExe: path.join(localAppData, 'Programs', '@openworkdesktop', 'OpenWork Cloud.exe'),
    startupLink: path.join(
      appData,
      'Microsoft',
      'Windows',
      'Start Menu',
      'Programs',
      'Startup',
      'Orvion.lnk'
    ),
    legacyStartupLink: path.join(
      appData,
      'Microsoft',
      'Windows',
      'Start Menu',
      'Programs',
      'Startup',
      'IA-Locale-Strata-Telegram.lnk'
    ),
  };
}

function getDefaultConfig(customPaths = null) {
  const p = customPaths || getDefaultPaths();
  return {
    schemaVersion: 3,
    onboardingDone: false,
    profile: 'full', // 'chat' | 'telegram' | 'full'
    language: 'fr',
    engine: p.platform === 'darwin' ? 'ollama' : 'strata', // 'strata' | 'ollama' | 'mlx' | 'lmstudio' | 'custom'
    strataPreset: 'Qwen4-NonCensure',
    endpointUrl: p.platform === 'darwin' ? 'http://127.0.0.1:11434/v1' : 'http://127.0.0.1:8080/v1',
    activeModel: '',
    mlxProfileId: '',
    mlxGoal: 'balanced',
    customApiKeyRef: '',
    adaptive: {
      context: p.platform === 'darwin' ? '8k' : '64k',
      kv: 'q4_0',
      vision: 'cpu',
      asrDevice: 'cpu',
      draftVocab: 'fr',
      disableLocaliveRouter: true,
    },
    ports: {
      strata: 8080,
      ollama: 11434,
      lmstudio: 1234,
      orvionSense: 8790,
    },
    briefing: {
      jobName: 'Briefing Matinal Complet',
      weatherPrimary: { name: 'Paris', lat: 48.8566, lon: 2.3522 },
      weatherSecondary: null,
      stationId: '',
      stationName: '',
      lineId: '',
    },
    voice: {
      activeVoice: p.platform === 'darwin' ? 'macos:fr-FR' : 'fr_FR-siwis-medium',
      lengthScale: 1.0,
      wakeWord: 'orvion',
      asrModel: 'small',
      asrBeamSize: 3,
      vadSensitivity: 'normal',
      asrHotwords: '',
      micDeviceId: '',
    },
    style: {
      presetId: 'warm',
      assistantName: 'Orvi',
      language: 'fr',
      addressForm: 'tu', // 'tu' | 'vous'
      customPrompt: '',
    },
    ui: {
      minimizeToTray: true,
      pollIntervalMs: 6000,
      simpleMode: false,
      watchdogEnabled: false,
      offlineStrict: false,
      checkUpdates: false,
      pinHash: '',
      theme: 'dark', // 'dark' | 'light'
      companionPalette: 'blue',
      companionMotion: true,
      quickBarShortcut: 'Alt+Space',
      dashboardLayout: 'standard', // 'standard' | 'monitoring' | 'split' | 'focus'
      dashboardView: 'cards', // 'cards' | 'compact' | 'list'
      dashboardShowCharts: true,
      dashboardChartStyle: 'area', // 'area' | 'bars' | 'gauges'
      dashboardCategoryFilter: 'all',
      dashboardCollapsed: {},
      dashboardOrder: ['modes', 'resources', 'services', 'peripherals', 'actions'],
      dashboardPresets: [],
      targetDisplayId: '',
      dictationShortcut: 'CommandOrControl+Alt+D',
      resourceAlerts: {
        enabled: true,
        vramPct: 95,
        ramPct: 92,
        gpuTempC: 82,
        cpuPct: 95,
        cooldownSec: 180,
      },
    },
    rag: {
      embeddingsEnabled: false,
      embeddingModel: 'nomic-embed-text',
      watchEnabled: false,
      watchFolder: path.join(p.home, 'Documents', 'Orvion-RAG'),
      ocrEnabled: p.platform !== 'darwin',
    },
    web: {
      requireApproval: true,
      allowedDomains: [],
    },
    activeWorkspaceId: 'perso',
    workspaces: [],
    paths: {
      strataModelsDir: p.strataModelsDir,
      hermesHome: p.hermesHome,
      orvionSenseDir: p.orvionSenseDir,
    },
  };
}

function detectExistingMachineDefaults(baseConfig, p) {
  const cfg = structuredClone(baseConfig);
  // Pre-fill seamlessly when installed on a machine that already has local configs
  const hasStrata = fs.existsSync(p.strataCmd);
  const hasOllama = fs.existsSync(p.ollamaCmd);
  const hasHermes = fs.existsSync(p.hermesCmd);
  const hasSense = fs.existsSync(p.orvionSenseStart);

  if (hasStrata) {
    cfg.engine = 'strata';
    cfg.endpointUrl = `http://127.0.0.1:${cfg.ports.strata}/v1`;
  } else if (hasOllama) {
    cfg.engine = 'ollama';
    cfg.endpointUrl = `http://127.0.0.1:${cfg.ports.ollama}/v1`;
  }

  if ((hasStrata || hasOllama) && hasSense) {
    cfg.profile = 'full';
  } else if (hasHermes) {
    cfg.profile = 'telegram';
  } else {
    cfg.profile = 'chat';
  }

  // Extract briefing location from existing cron jobs.json dynamically (no hardcoded personal IDs)
  try {
    if (fs.existsSync(p.hermesBriefingScript)) {
      const src = fs.readFileSync(p.hermesBriefingScript, 'utf8');
      const stationMatch = src.match(/station=([a-z0-9_-]+)&line=([A-Za-z0-9]+)/i);
      if (stationMatch) {
        cfg.briefing.stationId = stationMatch[1];
        cfg.briefing.lineId = stationMatch[2].toUpperCase();
        cfg.briefing.stationName = stationMatch[1].charAt(0).toUpperCase() + stationMatch[1].slice(1);
      }
      const wMatches = [...src.matchAll(/weather_for\("([^"]+)",\s*([\d.-]+),\s*([\d.-]+)/g)];
      if (wMatches[0]) {
        cfg.briefing.weatherPrimary = {
          name: wMatches[0][1],
          lat: Number(wMatches[0][2]),
          lon: Number(wMatches[0][3]),
        };
      }
      if (wMatches[1]) {
        cfg.briefing.weatherSecondary = {
          name: wMatches[1][1],
          lat: Number(wMatches[1][2]),
          lon: Number(wMatches[1][3]),
        };
      }
    }
  } catch {
    // non-fatal
  }

  return cfg;
}

function deepMerge(target, source) {
  if (!source || typeof source !== 'object' || Array.isArray(source)) return target;
  const out = Array.isArray(target) ? [...target] : { ...target };
  for (const [k, v] of Object.entries(source)) {
    if (v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {
      out[k] = deepMerge(out[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

function loadConfig(userDataDir, defaultPaths = null) {
  const p = defaultPaths || getDefaultPaths();
  const file = path.join(userDataDir, 'config.json');
  const defaults = detectExistingMachineDefaults(getDefaultConfig(p), p);
  try {
    if (fs.existsSync(file)) {
      const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
      return deepMerge(defaults, parsed);
    }
  } catch {
    // fallback to defaults
  }
  return defaults;
}

function saveConfig(userDataDir, config) {
  fs.mkdirSync(userDataDir, { recursive: true });
  const file = path.join(userDataDir, 'config.json');
  fs.writeFileSync(file, JSON.stringify(config, null, 2), 'utf8');
  return file;
}

function resolveCronJobId(hermesJobsJson, preferredName) {
  try {
    if (!fs.existsSync(hermesJobsJson)) return null;
    const data = JSON.parse(fs.readFileSync(hermesJobsJson, 'utf8'));
    const jobs = Array.isArray(data.jobs) ? data.jobs : [];
    if (!jobs.length) return null;
    const byName = jobs.find((j) => preferredName && String(j.name || '').toLowerCase() === preferredName.toLowerCase());
    if (byName) return byName.id;
    const briefing = jobs.find((j) => /briefing|matin/i.test(String(j.name || '')));
    if (briefing) return briefing.id;
    const active = jobs.find((j) => j.enabled !== false);
    return (active || jobs[0]).id || null;
  } catch {
    return null;
  }
}

function redactSecrets(text) {
  const home = process.env.USERPROFILE || os.homedir();
  const userEsc = path.basename(home);
  let out = String(text || '');
  out = out.replace(/\b\d{6,15}:[A-Za-z0-9_-]{30,}\b/g, '<TELEGRAM_TOKEN_MASQUÉ>');
  out = out.replace(/(Bearer\s+)[A-Za-z0-9._-]+/gi, '$1<MASQUÉ>');
  out = out.replace(/(CALENDAR_ICS_[A-Z0-9_]*\s*=\s*)(\S+)/gi, '$1<URL_MASQUÉE>');
  out = out.replace(/(https?:\/\/[^\s"'<>]*(?:secret|private|ical|basic\.ics)[^\s"'<>]*)/gi, '<URL_SECRÈTE_MASQUÉE>');
  out = out.replace(/telegram:\d{6,15}/gi, 'telegram:<ID_MASQUÉ>');
  if (userEsc && userEsc.length >= 3) {
    out = out.replace(new RegExp(`([A-Za-z]:\\\\Users\\\\)${userEsc.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'gi'), '$1<USER>');
  }
  return out;
}

function formatTomlValue(v) {
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  const escaped = String(v)
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r?\n/g, '\\n');
  return `"${escaped}"`;
}

function patchSenseConfigToml(cfgPath, updates = {}) {
  const existingLines = fs.existsSync(cfgPath)
    ? fs.readFileSync(cfgPath, 'utf8').split(/\r?\n/)
    : ['# Configuration Orvion Sense (générée automatiquement)', ''];

  const pending = new Map();
  for (const [k, v] of Object.entries(updates || {})) {
    if (v === undefined) continue;
    if (!/^[a-zA-Z0-9_]+$/.test(k)) continue;
    pending.set(k, v);
  }

  const outLines = [];
  for (const line of existingLines) {
    const m = line.match(/^\s*([a-zA-Z0-9_]+)\s*=/);
    if (m && pending.has(m[1])) {
      const val = pending.get(m[1]);
      pending.delete(m[1]);
      if (val !== null) {
        outLines.push(`${m[1]} = ${formatTomlValue(val)}`);
      }
      continue;
    }
    outLines.push(line);
  }

  // Supprimer les lignes vides multiples en fin de fichier avant d'ajouter
  while (outLines.length > 1 && outLines[outLines.length - 1] === '' && outLines[outLines.length - 2] === '') {
    outLines.pop();
  }
  for (const [k, v] of pending.entries()) {
    if (v === null) continue;
    outLines.push(`${k} = ${formatTomlValue(v)}`);
  }
  if (outLines[outLines.length - 1] !== '') outLines.push('');

  fs.mkdirSync(path.dirname(cfgPath), { recursive: true });
  fs.writeFileSync(cfgPath, outLines.join('\n'), 'utf8');
  return cfgPath;
}

function readOfflineOllamaManifests(homeDir) {
  const root = path.join(String(homeDir || ''), '.ollama', 'models', 'manifests');
  const found = new Set();
  if (!homeDir || !fs.existsSync(root)) return [];
  let visited = 0;
  const walk = (dir, relParts, depth) => {
    if (depth > 6 || visited >= 100) return;
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (visited >= 100) break;
      const full = path.join(dir, entry.name);
      try {
        if (fs.lstatSync(full).isSymbolicLink()) continue;
      } catch { continue; }
      if (entry.isDirectory()) {
        walk(full, [...relParts, entry.name], depth + 1);
      } else if (entry.isFile()) {
        visited += 1;
        // Layout: manifests/<host>/<ns>/<model>/<tag>
        if (relParts.length >= 3) {
          const nsAndModel = relParts.slice(1);
          const tag = entry.name;
          const model = nsAndModel[0] === 'library' && nsAndModel.length === 2
            ? nsAndModel[1]
            : nsAndModel.join('/');
          found.add(tag ? `${model}:${tag}` : model);
        }
      }
    }
  };
  walk(root, [], 0);
  return [...found].sort();
}

function generateStartOrvionScript(cfg, paths, senseVenvPy = '') {
  const psQuote = (s) => `'${String(s || '').replace(/'/g, "''")}'`;
  const ports = (cfg && cfg.ports) || {};
  const strataPort = Number(ports.strata || 8080);
  const ollamaPort = Number(ports.ollama || 11434);
  const sensePort = Number(ports.orvionSense || 8790);
  const preset = (cfg && cfg.strataPreset) || 'Qwen4-NonCensure';
  const engine = (cfg && cfg.engine) || 'strata';
  const senseDir = (cfg && cfg.paths && cfg.paths.orvionSenseDir) || paths.orvionSenseDir;
  const strataRoot = path.resolve(path.dirname(paths.strataCmd), '..');
  const strataPy = path.join(strataRoot, 'python', 'python.exe');
  const strataScript = path.join(strataRoot, 'strata.py');

  const lines = [
    '# Script de démarrage automatique Orvion (100 % GPLv3 — LLM + Telegram + Orvion Sense)',
    '# Généré automatiquement par Orvion. Ne pas versionner.',
    "$ErrorActionPreference = 'Continue'",
    '',
    'function Test-HttpOk([string]$Url) {',
    '    try {',
    '        Invoke-RestMethod -Uri $Url -TimeoutSec 2 | Out-Null',
    '        return $true',
    '    } catch {',
    '        return $false',
    '    }',
    '}',
    '',
  ];

  if (engine === 'ollama') {
    lines.push(
      `# 1. Ollama (port ${ollamaPort})`,
      `$ollamaCmd = ${psQuote(paths.ollamaCmd)}`,
      `if (-not (Test-HttpOk "http://127.0.0.1:${ollamaPort}/api/tags") -and (Test-Path $ollamaCmd)) {`,
      `    Start-Process -FilePath $ollamaCmd -ArgumentList 'serve' -WindowStyle Hidden`,
      '    for ($i = 0; $i -lt 15; $i++) {',
      '        Start-Sleep -Seconds 1',
      `        if (Test-HttpOk "http://127.0.0.1:${ollamaPort}/api/tags") { break }`,
      '    }',
      '}',
      ''
    );
  } else {
    lines.push(
      `# 1. Strata (port ${strataPort})`,
      `$strataPy = ${psQuote(strataPy)}`,
      `$strataScript = ${psQuote(strataScript)}`,
      `$strataRoot = ${psQuote(strataRoot)}`,
      `$strataCmd = ${psQuote(paths.strataCmd)}`,
      `if (-not (Test-HttpOk "http://127.0.0.1:${strataPort}/v1/models")) {`,
      '    if ((Test-Path $strataPy) -and (Test-Path $strataScript)) {',
      `        Start-Process -FilePath $strataPy -ArgumentList $strataScript,'launch','--preset',${psQuote(preset)},'--no-tui','--yes' -WorkingDirectory $strataRoot -WindowStyle Hidden`,
      '    } elseif (Test-Path $strataCmd) {',
      `        Start-Process -FilePath 'cmd.exe' -ArgumentList '/d','/s','/c',('"' + $strataCmd + '" launch --preset ' + ${psQuote(preset)} + ' --no-tui --yes') -WindowStyle Hidden`,
      '    }',
      '    for ($i = 0; $i -lt 30; $i++) {',
      '        Start-Sleep -Seconds 3',
      `        if (Test-HttpOk "http://127.0.0.1:${strataPort}/v1/models") { break }`,
      '    }',
      '}',
      `# Secours automatique : si Strata est désactivé ou indisponible, lancer Ollama (port ${ollamaPort})`,
      `$ollamaCmd = ${psQuote(paths.ollamaCmd)}`,
      `if (-not (Test-HttpOk "http://127.0.0.1:${strataPort}/v1/models") -and -not (Test-HttpOk "http://127.0.0.1:${ollamaPort}/api/tags") -and (Test-Path $ollamaCmd)) {`,
      "    Start-Process -FilePath $ollamaCmd -ArgumentList 'serve' -WindowStyle Hidden",
      '}',
      ''
    );
  }

  lines.push(
    '# 2. Hermes Telegram Gateway (si installé)',
    `$hermesCmd = ${psQuote(paths.hermesCmd)}`,
    'if (Test-Path $hermesCmd) {',
    '    $st = (& $hermesCmd gateway status 2>&1) | Out-String',
    '    if ($st -notmatch "Gateway is running" -or $st -match "not running|stopped") {',
    "        Start-Process -FilePath $hermesCmd -ArgumentList 'gateway','run' -WindowStyle Hidden",
    '    }',
    '}',
    '',
    `# 3. Orvion Sense (voix Piper, Whisper & miroir WebRTC · port ${sensePort})`,
    `$senseDir = ${psQuote(senseDir)}`,
    `$sensePy = ${psQuote(senseVenvPy || path.join(paths.orvionSenseVenvDir, 'Scripts', 'python.exe'))}`,
    `$senseLog = ${psQuote(paths.orvionSenseLog)}`,
    `if (-not (Test-HttpOk "http://127.0.0.1:${sensePort}/health") -and (Test-Path $sensePy) -and (Test-Path $senseDir)) {`,
    '    $senseLogDir = Split-Path -Parent $senseLog',
    '    New-Item -ItemType Directory -Force -Path $senseLogDir | Out-Null',
    '    $env:PYTHONPATH = $senseDir',
    "    $env:ORVION_SENSE_HOST = '127.0.0.1'",
    `    $env:ORVION_SENSE_PORT = '${sensePort}'`,
    "    $env:HF_HUB_DISABLE_SYMLINKS_WARNING = '1'",
    "    $env:PYTHONUTF8 = '1'",
    '    Start-Process -FilePath $sensePy -ArgumentList \'-m\',\'orvion_sense\' -WorkingDirectory $senseDir -WindowStyle Hidden -RedirectStandardOutput $senseLog -RedirectStandardError ($senseLog + \'.err\')',
    '}',
    ''
  );

  return lines.join('\r\n');
}

function compareSemver(a, b) {
  const parse = (v) => String(v || '')
    .trim()
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  for (let i = 0; i < 3; i += 1) {
    const da = pa[i] || 0;
    const db = pb[i] || 0;
    if (da > db) return 1;
    if (da < db) return -1;
  }
  return 0;
}

module.exports = {
  getDefaultPaths,
  getDefaultConfig,
  loadConfig,
  saveConfig,
  resolveCronJobId,
  redactSecrets,
  deepMerge,
  patchSenseConfigToml,
  readOfflineOllamaManifests,
  generateStartOrvionScript,
  compareSemver,
};
