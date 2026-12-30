'use strict';

const { validatePublicUrl } = require('./web_reader');
const { parseAudioControlCommand, parseReminderIntent } = require('./actions');

/**
 * Agent supervisé Web & Windows : liste blanche stricte d'outils + validation humaine obligatoire.
 * Aucune exécution shell arbitraire : chaque étape est validée avant exécution.
 */

const AGENT_TOOLS = {
  web_search: { label: 'Recherche web locale (ddgs)', risk: 'web' },
  web_fetch: { label: 'Lire & extraire une page web', risk: 'web' },
  web_open_browser: { label: 'Ouvrir l’URL dans votre navigateur', risk: 'web' },
  search_local_docs: { label: 'Chercher dans vos documents RAG', risk: 'read' },
  windows_action: { label: 'Action Windows sécurisée', risk: 'windows' },
  create_reminder: { label: 'Créer un rappel local', risk: 'local' },
  prepare_draft: { label: 'Écrire un brouillon Markdown', risk: 'write' },
  speak_text: { label: 'Lire un message à voix haute', risk: 'audio' },
};

const ALLOWED_WINDOWS_ACTIONS = new Set([
  'volume_up', 'volume_down', 'volume_mute',
  'media_play_pause', 'media_next', 'media_prev',
  'window_switch', 'task_view', 'snap_left', 'snap_right',
  'window_maximize', 'window_minimize', 'desktop_next', 'desktop_prev',
  'zoom_in', 'zoom_out', 'show_desktop', 'open_app', 'standby_on', 'standby_off',
]);

const ALLOWED_AGENT_APPS = new Set(['explorer', 'notepad', 'calc', 'settings', 'browser', 'terminal', 'taskmgr']);

function validateAgentStep(step) {
  if (!step || typeof step !== 'object') return { ok: false, error: 'Étape invalide.' };
  const tool = String(step.tool || '').trim();
  if (!AGENT_TOOLS[tool]) return { ok: false, error: `Outil non autorisé : ${tool}` };
  const args = (step.args && typeof step.args === 'object') ? step.args : {};
  const desc = String(step.description || AGENT_TOOLS[tool].label).trim().slice(0, 180);

  if (tool === 'web_fetch' || tool === 'web_open_browser') {
    const check = validatePublicUrl(args.url);
    if (!check.ok) return { ok: false, error: `${tool} : ${check.error}` };
    return { ok: true, step: { tool, description: desc, risk: AGENT_TOOLS[tool].risk, args: { url: check.url } } };
  }
  if (tool === 'web_search' || tool === 'search_local_docs') {
    const q = String(args.query || '').trim().slice(0, 200);
    if (!q) return { ok: false, error: `${tool} : requête vide.` };
    return { ok: true, step: { tool, description: desc, risk: AGENT_TOOLS[tool].risk, args: { query: q } } };
  }
  if (tool === 'windows_action') {
    const act = String(args.action || '').trim();
    if (!ALLOWED_WINDOWS_ACTIONS.has(act)) return { ok: false, error: `Action Windows non autorisée : ${act}` };
    const arg = String(args.arg || '').trim().toLowerCase();
    if (act === 'open_app' && !ALLOWED_AGENT_APPS.has(arg)) {
      return { ok: false, error: `Application non autorisée : ${arg}` };
    }
    return { ok: true, step: { tool, description: desc, risk: AGENT_TOOLS[tool].risk, args: { action: act, arg } } };
  }
  if (tool === 'create_reminder') {
    const text = String(args.text || '').trim().slice(0, 180);
    if (!text) return { ok: false, error: 'create_reminder : libellé vide.' };
    const delayMinutes = Math.max(0.5, Math.min(10080, Number(args.delayMinutes || 10)));
    return { ok: true, step: { tool, description: desc, risk: AGENT_TOOLS[tool].risk, args: { text, delayMinutes } } };
  }
  if (tool === 'prepare_draft') {
    const title = String(args.title || 'Brouillon agent').trim().slice(0, 100);
    const content = String(args.content || '').trim().slice(0, 20000);
    if (!content) return { ok: false, error: 'prepare_draft : contenu vide.' };
    return { ok: true, step: { tool, description: desc, risk: AGENT_TOOLS[tool].risk, args: { title, content } } };
  }
  // speak_text
  const text = String(args.text || '').trim().slice(0, 600);
  if (!text) return { ok: false, error: 'speak_text : texte vide.' };
  return { ok: true, step: { tool, description: desc, risk: AGENT_TOOLS[tool].risk, args: { text } } };
}

function buildAgentPlanPrompt(goal) {
  return (
    'Tu es un planificateur d’agent Windows/Web sécurisé. Décompose l’objectif utilisateur en 1 à 5 étapes atomiques en JSON STRICT.\n' +
    'Outils autorisés UNIQUEMENT :\n' +
    '- web_search: { "query": "..." }\n' +
    '- web_fetch: { "url": "https://..." }\n' +
    '- web_open_browser: { "url": "https://..." }\n' +
    '- search_local_docs: { "query": "..." }\n' +
    '- windows_action: { "action": "volume_up|volume_down|volume_mute|media_play_pause|media_next|media_prev|task_view|snap_left|snap_right|window_maximize|window_minimize|show_desktop|open_app", "arg": "calc|notepad|explorer|browser|terminal|settings|taskmgr" }\n' +
    '- create_reminder: { "text": "...", "delayMinutes": 10 }\n' +
    '- prepare_draft: { "title": "...", "content": "..." }\n' +
    '- speak_text: { "text": "..." }\n\n' +
    'Réponds UNIQUEMENT avec un tableau JSON : [{"tool":"...","description":"...","args":{...}}].\n' +
    `Objectif : ${String(goal || '').trim()}`
  );
}

function parseAgentPlanJson(rawText) {
  const src = String(rawText || '').trim();
  if (!src) return [];
  const fenced = src.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : src;
  const start = candidate.indexOf('[');
  const end = candidate.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  let parsed;
  try {
    parsed = JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(parsed)) return [];
  const out = [];
  for (const item of parsed.slice(0, 6)) {
    const v = validateAgentStep(item);
    if (v.ok) out.push(v.step);
  }
  return out;
}

function buildFallbackAgentPlan(goal) {
  const raw = String(goal || '').trim();
  if (!raw) return [];
  const steps = [];

  const urlMatch = raw.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlMatch) {
    const v = validateAgentStep({
      tool: 'web_fetch',
      description: `Lire la page ${urlMatch[0]}`,
      args: { url: urlMatch[0] },
    });
    if (v.ok) steps.push(v.step);
  }

  const rem = parseReminderIntent(raw);
  if (rem) {
    steps.push({
      tool: 'create_reminder',
      description: `Créer un rappel : ${rem.text} (${Math.round(rem.delayMinutes * 10) / 10} min)`,
      risk: 'local',
      args: { text: rem.text, delayMinutes: rem.delayMinutes },
    });
  }

  const winCmd = parseAudioControlCommand(raw);
  if (winCmd && ALLOWED_WINDOWS_ACTIONS.has(winCmd.action)) {
    steps.push({
      tool: 'windows_action',
      description: `Exécuter ${winCmd.action}${winCmd.arg ? ` (${winCmd.arg})` : ''}`,
      risk: 'windows',
      args: { action: winCmd.action, arg: winCmd.arg || '' },
    });
  }

  if (!steps.length) {
    if (/\b(doc|fichier|pdf|rag|note|dossier)\b/i.test(raw)) {
      steps.push({
        tool: 'search_local_docs',
        description: `Rechercher dans vos documents locaux : « ${raw.slice(0, 60)} »`,
        risk: 'read',
        args: { query: raw },
      });
    } else {
      steps.push({
        tool: 'web_search',
        description: `Rechercher sur Internet : « ${raw.slice(0, 60)} »`,
        risk: 'web',
        args: { query: raw },
      });
    }
  }
  return steps;
}

module.exports = {
  AGENT_TOOLS,
  ALLOWED_WINDOWS_ACTIONS,
  ALLOWED_AGENT_APPS,
  validateAgentStep,
  buildAgentPlanPrompt,
  parseAgentPlanJson,
  buildFallbackAgentPlan,
};
