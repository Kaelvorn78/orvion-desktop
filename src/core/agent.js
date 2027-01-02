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
  mcp_tool: { label: 'Outil MCP local supervisé', risk: 'mcp' },
};

const ALLOWED_WINDOWS_ACTIONS = new Set([
  'volume_up', 'volume_down', 'volume_mute',
  'media_play_pause', 'media_next', 'media_prev',
  'window_switch', 'task_view', 'snap_left', 'snap_right',
  'window_maximize', 'window_minimize', 'desktop_next', 'desktop_prev',
  'zoom_in', 'zoom_out', 'show_desktop', 'open_app', 'standby_on', 'standby_off',
  'edge_open', 'edge_search', 'edge_open_url',
  'browser_new_tab', 'browser_close_tab', 'browser_reopen_tab',
  'browser_next_tab', 'browser_prev_tab', 'browser_back', 'browser_forward',
  'browser_refresh', 'browser_scroll_down', 'browser_scroll_up',
  'browser_top', 'browser_bottom', 'browser_zoom_reset', 'browser_fullscreen',
  'browser_read_aloud', 'browser_find',
  'pc_status', 'windows_search', 'quick_settings', 'notifications',
  'screenshot_tool', 'clipboard_history', 'new_desktop',
  'copy', 'paste', 'undo', 'redo', 'select_all', 'save_file', 'type_text',
  'minority_on', 'minority_off',
]);

const ALLOWED_AGENT_APPS = new Set([
  'explorer', 'notepad', 'calc', 'paint', 'snipping',
  'downloads', 'documents', 'desktop_dir',
  'settings', 'sound_settings', 'display_settings', 'bluetooth_settings', 'wifi_settings',
  'store', 'browser', 'edge', 'terminal', 'taskmgr',
  'outlook', 'word', 'excel', 'powerpoint', 'chrome', 'firefox',
]);

function validateAgentStep(step) {
  if (!step || typeof step !== 'object') return { ok: false, error: 'Étape invalide.' };
  const tool = String(step.tool || '').trim();
  if (!Object.hasOwn(AGENT_TOOLS,tool)) return { ok: false, error: `Outil non autorisé : ${tool}` };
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
    const rawArg = String(args.arg || '').trim();
    if (act === 'open_app') {
      const appArg = rawArg.toLowerCase();
      if (!ALLOWED_AGENT_APPS.has(appArg)) {
        return { ok: false, error: `Application non autorisée : ${appArg}` };
      }
      return { ok: true, step: { tool, description: desc, risk: AGENT_TOOLS[tool].risk, args: { action: act, arg: appArg } } };
    }
    if (act === 'edge_open_url') {
      const check = validatePublicUrl(rawArg);
      if (!check.ok) return { ok: false, error: `edge_open_url : ${check.error}` };
      return { ok: true, step: { tool, description: desc, risk: 'web', args: { action: act, arg: check.url } } };
    }
    if (act === 'edge_search') {
      const q = rawArg.slice(0, 200);
      if (!q) return { ok: false, error: 'edge_search : requête vide.' };
      return { ok: true, step: { tool, description: desc, risk: 'web', args: { action: act, arg: q } } };
    }
    if (act === 'type_text') {
      const txt = rawArg.slice(0, 200);
      if (!txt) return { ok: false, error: 'type_text : texte vide.' };
      return { ok: true, step: { tool, description: desc, risk: 'windows', args: { action: act, arg: txt } } };
    }
    return { ok: true, step: { tool, description: desc, risk: AGENT_TOOLS[tool].risk, args: { action: act, arg: rawArg.toLowerCase() } } };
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
  if (tool === 'mcp_tool') {
    const serverId = String(args.serverId || '').trim().toLowerCase();
    const toolName = String(args.toolName || '').trim();
    if (!/^[a-z0-9_-]{1,40}$/.test(serverId)) {
      return { ok: false, error: 'mcp_tool : serverId invalide.' };
    }
    if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(toolName)) {
      return { ok: false, error: 'mcp_tool : toolName invalide.' };
    }
    const callArgs = args.arguments && typeof args.arguments === 'object' && !Array.isArray(args.arguments) ? args.arguments : {};
    return {
      ok: true,
      step: {
        tool,
        description: desc || `MCP ${serverId}/${toolName}`,
        risk: 'mcp',
        args: { serverId, toolName, arguments: callArgs },
      },
    };
  }
  // speak_text
  const text = String(args.text || '').trim().slice(0, 600);
  if (!text) return { ok: false, error: 'speak_text : texte vide.' };
  return { ok: true, step: { tool, description: desc, risk: AGENT_TOOLS[tool].risk, args: { text } } };
}

function buildAgentPlanPrompt(goal, mcpTools = []) {
  const mcpBlock = Array.isArray(mcpTools) && mcpTools.length
    ? `\n- mcp_tool: { "serverId": "...", "toolName": "...", "arguments": {...} }\nOutils MCP découverts :\n` +
      mcpTools.slice(0, 20).map((t) => `  • serverId="${t.serverId}" toolName="${t.name}" — ${(t.description || '').slice(0, 100)}`).join('\n')
    : '';
  return (
    'Tu es un planificateur d’agent Windows/Web sécurisé. Décompose l’objectif utilisateur en 1 à 5 étapes atomiques en JSON STRICT.\n' +
    'Outils autorisés UNIQUEMENT :\n' +
    '- web_search: { "query": "..." }\n' +
    '- web_fetch: { "url": "https://..." }\n' +
    '- web_open_browser: { "url": "https://..." }\n' +
    '- search_local_docs: { "query": "..." }\n' +
    '- windows_action: { "action": "volume_up|volume_down|volume_mute|media_play_pause|media_next|media_prev|task_view|snap_left|snap_right|window_maximize|window_minimize|show_desktop|edge_open|edge_search|edge_open_url|browser_new_tab|browser_close_tab|browser_reopen_tab|browser_next_tab|browser_prev_tab|browser_back|browser_forward|browser_refresh|browser_scroll_down|browser_scroll_up|browser_top|browser_bottom|browser_zoom_reset|browser_fullscreen|browser_read_aloud|browser_find|open_app", "arg": "calc|notepad|explorer|browser|edge|terminal|settings|taskmgr|outlook|word|excel|powerpoint|chrome|firefox|url|query" }\n' +
    '- create_reminder: { "text": "...", "delayMinutes": 10 }\n' +
    '- prepare_draft: { "title": "...", "content": "..." }\n' +
    '- speak_text: { "text": "..." }' + mcpBlock + '\n\n' +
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

function parseChatAgentDirective(text, agentModeEnabled = false) {
  const raw = String(text || '').trim();
  if (!raw) return null;

  const agentCmd = raw.match(/^(?:\/agent|@agent)\s+([\s\S]+)$/i);
  if (agentCmd) {
    const goal = agentCmd[1].trim();
    return goal ? { mode: 'agent', goal } : null;
  }

  const webCmd = raw.match(/^\/web\s+(\S+)(?:\s+([\s\S]*))?$/i);
  if (webCmd) {
    const check = validatePublicUrl(webCmd[1]);
    if (!check.ok) return { mode: 'web_error', error: check.error };
    return { mode: 'web', url: check.url, prompt: (webCmd[2] || '').trim() };
  }

  const norm = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const urlMatch = raw.match(/https?:\/\/[^\s"'<>]+/i);
  const hasWebIntent = /\b(resum\w*|lis|lire|consult\w*|analys\w*|synthetis\w*|summarize|read|fetch)\b/i.test(norm);
  if (urlMatch && (agentModeEnabled === true || hasWebIntent)) {
    const cleanUrl = urlMatch[0].replace(/[),.;!?]+$/, '');
    const check = validatePublicUrl(cleanUrl);
    if (!check.ok) return { mode: 'web_error', error: check.error };
    if (!agentModeEnabled) {
      return { mode: 'web', url: check.url, prompt: raw };
    }
  }

  if (agentModeEnabled === true) {
    return { mode: 'agent', goal: raw };
  }
  return null;
}

function isFaceIdentifyIntent(text) {
  const norm = String(text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();
  if (!norm) return false;
  return /\b(qui suis[\s-]?je|tu me reconnais|me reconnais[\s-]?tu|reconnais[\s-]?moi|reconnais mon visage|identifie[\s-]?moi|identifie mon visage|qui est devant la camera|who am i|recognize me|identify my face)\b/i.test(norm);
}

const CONFIRM_APPROVE_SET = new Set([
  "d'accord", 'd accord', 'daccord', 'ok', 'okay', 'okey', 'oui', 'ouais',
  'yes', 'yep', 'valide', 'valider', 'confirme', 'confirmer', 'vas-y', 'vas y',
  'go', 'execute', 'executer', 'fais-le', 'fais le', 'accepte', 'accepter',
  'autorise', 'autoriser', "c'est bon", 'c est bon', 'parfait', 'je valide',
  "j'accepte", 'j accepte', "j'autorise", 'j autorise', 'oui ok', "oui d'accord",
  'oui vas-y', 'oui vas y', 'ok vas-y', 'ok vas y', "d'accord vas-y", 'd accord vas y',
]);

const CONFIRM_REJECT_SET = new Set([
  'non', 'nan', 'no', 'annule', 'annuler', 'refuse', 'refuser', 'ignore',
  'ignorer', 'passe', 'passer', 'skip', 'non merci', 'stop', 'arrete',
  'cancel', 'pas maintenant', 'je refuse',
]);

const CONFIRM_SYNTH_SET = new Set([
  'synthetise', 'synthetiser', 'resume', 'resumer', 'bilan', 'termine', 'terminer',
]);

function parseConfirmationReply(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const cleaned = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[.,!?;:…"'«»]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned) return null;
  if (CONFIRM_APPROVE_SET.has(cleaned)) return 'approve';
  if (CONFIRM_REJECT_SET.has(cleaned)) return 'reject';
  if (CONFIRM_SYNTH_SET.has(cleaned)) return 'synthesize';
  const noHyphen = cleaned.replace(/-/g, ' ');
  if (CONFIRM_APPROVE_SET.has(noHyphen)) return 'approve';
  if (CONFIRM_REJECT_SET.has(noHyphen)) return 'reject';
  return null;
}

module.exports = {
  AGENT_TOOLS,
  ALLOWED_WINDOWS_ACTIONS,
  ALLOWED_AGENT_APPS,
  validateAgentStep,
  buildAgentPlanPrompt,
  parseAgentPlanJson,
  buildFallbackAgentPlan,
  parseChatAgentDirective,
  isFaceIdentifyIntent,
  parseConfirmationReply,
};
