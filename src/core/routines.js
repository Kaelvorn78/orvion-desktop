'use strict';

const fs = require('fs');
const path = require('path');

const ALLOWED_STEP_TYPES = new Set([
  'switch_workspace',
  'apply_mode',
  'calendar_today',
  'pc_status',
  'windows_action',
  'reminder',
  'save_daily_note',
  'speak_summary',
]);

const ALLOWED_MODES = new Set(['ia-max', 'game', 'desk', 'off']);
const ALLOWED_WIN_ACTIONS = new Set([
  'edge_open',
  'open_app',
  'volume_mute',
  'volume_up',
  'volume_down',
  'media_play_pause',
  'show_desktop',
  'minority_on',
  'minority_off',
  'standby_on',
  'standby_off',
]);

const BUILTIN_ROUTINES = Object.freeze([
  {
    id: 'work',
    builtin: true,
    name: 'Mode Travail',
    icon: '💼',
    description: 'Espace Travail, IA Max, agenda du jour, ouverture Edge et synthèse vocale.',
    voiceTriggers: ['mode travail', 'routine travail', 'lance travail', 'demarre travail', 'je commence a travailler'],
    steps: [
      { type: 'switch_workspace', workspaceId: 'travail' },
      { type: 'apply_mode', mode: 'ia-max' },
      { type: 'calendar_today' },
      { type: 'windows_action', action: 'edge_open' },
      { type: 'speak_summary', text: 'Mode travail activé. Bon courage !' },
    ],
  },
  {
    id: 'evening-game',
    builtin: true,
    name: 'Mode Soirée / Jeu',
    icon: '🎮',
    description: 'Libère immédiatement la VRAM GPU et enregistre une note de fin de journée.',
    voiceTriggers: ['mode soiree', 'mode jeu', 'routine soiree', 'routine jeu', 'fin de journee'],
    steps: [
      { type: 'apply_mode', mode: 'game' },
      { type: 'save_daily_note', text: 'Session terminée — VRAM libérée automatiquement via la routine Mode Soirée / Jeu.' },
      { type: 'speak_summary', text: 'Mode soirée et jeu activé. La VRAM est libérée.' },
    ],
  },
  {
    id: 'morning-brief',
    builtin: true,
    name: 'Briefing Matinal',
    icon: '☀',
    description: 'Lit l’état du PC, l’agenda du jour (.ics) et annonce la synthèse à voix haute.',
    voiceTriggers: ['briefing matinal', 'routine matin', 'mon briefing', 'bonjour orvion briefing'],
    steps: [
      { type: 'pc_status' },
      { type: 'calendar_today' },
      { type: 'speak_summary', text: 'Briefing terminé. Je reste prêt à t’écouter.' },
    ],
  },
  {
    id: 'focus-deep',
    builtin: true,
    name: 'Deep Focus',
    icon: '🎯',
    description: 'Espace Code, Mode Bureau discret (micro/cam coupés) et rappel de pause dans 50 min.',
    voiceTriggers: ['deep focus', 'mode focus', 'routine focus', 'mode concentration'],
    steps: [
      { type: 'switch_workspace', workspaceId: 'code' },
      { type: 'apply_mode', mode: 'desk' },
      { type: 'reminder', text: 'Pause de 5 minutes après la session Deep Focus', delayMinutes: 50 },
      { type: 'speak_summary', text: 'Session Deep Focus démarrée. Rappel de pause programmé dans 50 minutes.' },
    ],
  },
]);

function normalizeText(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function validateRoutineStep(raw) {
  if (!raw || typeof raw !== 'object') return { ok: false, error: 'Étape invalide.' };
  const type = String(raw.type || '').trim();
  if (!ALLOWED_STEP_TYPES.has(type)) {
    return { ok: false, error: `Type d’étape non autorisé : ${type}` };
  }
  if (type === 'switch_workspace') {
    const workspaceId = String(raw.workspaceId || 'perso').trim().toLowerCase().replace(/[^a-z0-9_-]/g, '');
    if (!workspaceId) return { ok: false, error: 'Identifiant d’espace manquant.' };
    return { ok: true, step: { type, workspaceId } };
  }
  if (type === 'apply_mode') {
    const mode = String(raw.mode || 'ia-max').trim();
    if (!ALLOWED_MODES.has(mode)) return { ok: false, error: `Mode inconnu : ${mode}` };
    return { ok: true, step: { type, mode } };
  }
  if (type === 'windows_action') {
    const action = String(raw.action || '').trim();
    if (!ALLOWED_WIN_ACTIONS.has(action)) return { ok: false, error: `Action Windows non autorisée : ${action}` };
    const arg = String(raw.arg || '').trim().slice(0, 120);
    return { ok: true, step: { type, action, ...(arg ? { arg } : {}) } };
  }
  if (type === 'reminder') {
    const text = String(raw.text || 'Rappel routine').trim().slice(0, 180);
    const delayMinutes = Math.min(1440, Math.max(1, Number(raw.delayMinutes) || 15));
    return { ok: true, step: { type, text, delayMinutes } };
  }
  if (type === 'save_daily_note' || type === 'speak_summary') {
    const text = String(raw.text || '').trim().slice(0, 400);
    return { ok: true, step: { type, text } };
  }
  return { ok: true, step: { type } };
}

function routinesFile(userDataDir) {
  return path.join(userDataDir, 'routines.json');
}

function loadCustomRoutines(userDataDir) {
  try {
    const file = routinesFile(userDataDir);
    if (!fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((r) => r && r.id && r.name && Array.isArray(r.steps));
  } catch {
    return [];
  }
}

function loadRoutines(userDataDir) {
  const custom = loadCustomRoutines(userDataDir).map((r) => ({ ...r, builtin: false }));
  return [...BUILTIN_ROUTINES.map((r) => ({ ...r, steps: r.steps.map((s) => ({ ...s })) })), ...custom];
}

function saveCustomRoutine(userDataDir, raw) {
  const name = String((raw && raw.name) || '').trim().slice(0, 60);
  if (!name) return { ok: false, error: 'Nom de routine requis.' };
  const icon = String((raw && raw.icon) || '⚡').trim().slice(0, 4) || '⚡';
  const description = String((raw && raw.description) || '').trim().slice(0, 160);
  const rawSteps = Array.isArray(raw && raw.steps) ? raw.steps : [];
  if (!rawSteps.length) return { ok: false, error: 'Au moins une étape est requise.' };

  const steps = [];
  for (const rs of rawSteps.slice(0, 10)) {
    const chk = validateRoutineStep(rs);
    if (!chk.ok) return chk;
    steps.push(chk.step);
  }

  const slug = normalizeText(name).replace(/\s+/g, '-').slice(0, 32) || 'routine';
  const id = `custom-${slug}-${Date.now().toString(36).slice(-4)}`;
  const voiceTriggers = Array.isArray(raw && raw.voiceTriggers) && raw.voiceTriggers.length
    ? raw.voiceTriggers.map((t) => normalizeText(t)).filter(Boolean).slice(0, 6)
    : [normalizeText(name), `routine ${normalizeText(name)}`].filter(Boolean);

  const entry = { id, builtin: false, name, icon, description, voiceTriggers, steps };
  const list = loadCustomRoutines(userDataDir);
  list.push(entry);
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(routinesFile(userDataDir), JSON.stringify(list, null, 2), 'utf8');
  return { ok: true, routine: entry, routines: loadRoutines(userDataDir) };
}

function deleteCustomRoutine(userDataDir, id) {
  const target = String(id || '').trim();
  if (!target) return { ok: false, error: 'ID manquant.' };
  if (BUILTIN_ROUTINES.some((r) => r.id === target)) {
    return { ok: false, error: 'Les routines intégrées ne peuvent pas être supprimées.' };
  }
  const list = loadCustomRoutines(userDataDir);
  const next = list.filter((r) => r.id !== target);
  if (next.length === list.length) return { ok: false, error: 'Routine introuvable.' };
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(routinesFile(userDataDir), JSON.stringify(next, null, 2), 'utf8');
  return { ok: true, routines: loadRoutines(userDataDir) };
}

function matchRoutineByVoice(text, routines = BUILTIN_ROUTINES) {
  const norm = normalizeText(text);
  if (!norm) return null;
  const triggerPrefix = /(?:^|\b)(?:lance|execute|demarre|active|run|start)\s+(?:la\s+|le\s+|l\s+)?(?:routine|scenario|mode)\s+/.test(norm);
  for (const r of routines || []) {
    const triggers = [...(r.voiceTriggers || []), normalizeText(r.name)].filter(Boolean);
    for (const trig of triggers) {
      const nt = normalizeText(trig);
      if (!nt) continue;
      if (norm === nt || norm === `lance ${nt}` || norm === `active ${nt}` || norm === `demarre ${nt}` || norm === `execute ${nt}`) {
        return r;
      }
      if (triggerPrefix && norm.includes(nt)) {
        return r;
      }
    }
  }
  return null;
}

module.exports = {
  ALLOWED_STEP_TYPES,
  BUILTIN_ROUTINES,
  validateRoutineStep,
  loadRoutines,
  saveCustomRoutine,
  deleteCustomRoutine,
  matchRoutineByVoice,
};
