'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

function resolveOrvionSenseDir() {
  const devDir = path.join(__dirname, '..', '..', 'modules', 'orvion-sense');
  if (!devDir.includes('app.asar') && fs.existsSync(devDir)) return devDir;
  if (process.resourcesPath) {
    const resDir = path.join(process.resourcesPath, 'orvion-sense');
    if (fs.existsSync(resDir)) return resDir;
  }
  return devDir;
}

function getDefaultPaths() {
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
    strataStartScript: path.join(localAppData, 'Strata', 'start-ia-locale.ps1'),
    strataStopScript: path.join(localAppData, 'Strata', 'stop-ia-locale.ps1'),
    strataLog: path.join(localAppData, 'Strata', 'launch', 'qwen4-noncensure.engine.log'),
    ollamaCmd: path.join(localAppData, 'Programs', 'Ollama', 'ollama.exe'),
    hermesHome: path.join(localAppData, 'hermes'),
    hermesCmd: path.join(localAppData, 'hermes', 'bin', 'hermes.exe'),
    hermesEnv: path.join(localAppData, 'hermes', '.env'),
    hermesConfig: path.join(localAppData, 'hermes', 'config.yaml'),
    hermesBriefingScript: path.join(localAppData, 'hermes', 'scripts', 'briefing_data.py'),
    hermesJobsJson: path.join(localAppData, 'hermes', 'cron', 'jobs.json'),
    hermesGatewayLog: path.join(localAppData, 'hermes', 'logs', 'gateway.log'),
    localiveDir: path.join(home, 'localive'),
    localiveStart: path.join(home, 'localive', 'scripts', 'start.ps1'),
    localiveToml: path.join(home, 'localive', 'localive.toml'),
    localiveLog: path.join(home, 'localive', '.runtime', 'logs', 'localive.log'),
    corneliusDir: path.join(home, 'Cornelius'),
    corneliusStart: path.join(home, 'Cornelius', 'scripts', 'start.ps1'),
    corneliusStop: path.join(home, 'Cornelius', 'scripts', 'stop.ps1'),
    corneliusLog: path.join(home, 'Cornelius', 'data', 'logs', 'cornelius.log'),
    orvionSenseDir: resolveOrvionSenseDir(),
    orvionSenseStart: path.join(resolveOrvionSenseDir(), 'scripts', 'start.ps1'),
    orvionSenseStop: path.join(resolveOrvionSenseDir(), 'scripts', 'stop.ps1'),
    openworkExe: path.join(localAppData, 'Programs', '@openworkdesktop', 'OpenWork Cloud.exe'),
    startupLink: path.join(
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
    schemaVersion: 2,
    onboardingDone: false,
    profile: 'full', // 'chat' | 'telegram' | 'full'
    language: 'fr',
    engine: 'strata', // 'strata' | 'ollama' | 'lmstudio' | 'custom'
    strataPreset: 'Qwen4-NonCensure',
    endpointUrl: 'http://127.0.0.1:8080/v1',
    activeModel: '',
    customApiKeyRef: '',
    adaptive: {
      context: '64k',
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
      localive: 8787,
      cornelius: 3000,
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
      defaultGender: 'female',
      female: 'Ninon',
      male: 'Lucien',
      waitNotice: true,
      customFile: '',
    },
    style: {
      presetId: 'warm',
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
      pinHash: '',
    },
    paths: {
      strataModelsDir: p.strataModelsDir,
      localiveDir: p.localiveDir,
      corneliusDir: p.corneliusDir,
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
  const hasLocalive = fs.existsSync(p.localiveStart);
  const hasCornelius = fs.existsSync(p.corneliusStart);

  if (hasStrata) {
    cfg.engine = 'strata';
    cfg.endpointUrl = `http://127.0.0.1:${cfg.ports.strata}/v1`;
  } else if (hasOllama) {
    cfg.engine = 'ollama';
    cfg.endpointUrl = `http://127.0.0.1:${cfg.ports.ollama}/v1`;
  }

  if (hasStrata && hasHermes && hasLocalive && hasCornelius) {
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

module.exports = {
  getDefaultPaths,
  getDefaultConfig,
  loadConfig,
  saveConfig,
  resolveCronJobId,
  redactSecrets,
  deepMerge,
};
