'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/**
 * Actions locales encadrées (100 % locales, validation explicite avant écriture sensible) :
 * - Rappels / minuteurs locaux (reminders.json)
 * - Lecteur de calendriers RFC 5545 (.ics / webcal:// sans jamais exposer d'URL secrète)
 * - Résumé sécurisé en lecture seule d'un dossier local
 * - Préparation de brouillon Markdown avec confirmation obligatoire
 */

function loadReminders(remindersFile) {
  try {
    if (!remindersFile || !fs.existsSync(remindersFile)) return [];
    const data = JSON.parse(fs.readFileSync(remindersFile, 'utf8'));
    return Array.isArray(data) ? data : (Array.isArray(data.items) ? data.items : []);
  } catch {
    return [];
  }
}

function saveReminders(remindersFile, items) {
  fs.mkdirSync(path.dirname(remindersFile), { recursive: true });
  const clean = Array.isArray(items) ? items.slice(0, 100) : [];
  fs.writeFileSync(remindersFile, JSON.stringify({ items: clean }, null, 2), 'utf8');
  return clean;
}

function addReminder(remindersFile, { text = '', delayMinutes = null, dueAt = null } = {}) {
  const cleanText = String(text || '').trim().slice(0, 200);
  if (!cleanText) return { ok: false, error: 'Le libellé du rappel est vide.' };

  let targetMs = NaN;
  if (dueAt) {
    targetMs = new Date(dueAt).getTime();
  } else if (delayMinutes !== null && delayMinutes !== undefined && Number.isFinite(Number(delayMinutes))) {
    targetMs = Date.now() + Math.max(0.1, Number(delayMinutes)) * 60_000;
  } else {
    targetMs = Date.now() + 10 * 60_000;
  }
  if (!Number.isFinite(targetMs)) {
    return { ok: false, error: 'Échéance de rappel invalide.' };
  }

  const items = loadReminders(remindersFile);
  const item = {
    id: crypto.randomUUID(),
    text: cleanText,
    dueAt: new Date(targetMs).toISOString(),
    createdAt: new Date().toISOString(),
    done: false,
  };
  items.push(item);
  items.sort((a, b) => new Date(a.dueAt).getTime() - new Date(b.dueAt).getTime());
  saveReminders(remindersFile, items);
  return { ok: true, item, items };
}

function cancelReminder(remindersFile, id) {
  const items = loadReminders(remindersFile);
  const next = items.filter((r) => r.id !== id);
  saveReminders(remindersFile, next);
  return { ok: next.length < items.length, items: next };
}

function popDueReminders(remindersFile, nowMs = Date.now()) {
  const items = loadReminders(remindersFile);
  const due = [];
  const remaining = [];
  for (const r of items) {
    const t = new Date(r.dueAt).getTime();
    if (!r.done && Number.isFinite(t) && t <= nowMs) {
      due.push({ ...r, done: true });
    } else {
      remaining.push(r);
    }
  }
  if (due.length) {
    saveReminders(remindersFile, remaining);
  }
  return { due, remaining };
}

function parseReminderIntent(text) {
  const raw = String(text || '').trim();
  if (!raw) return null;
  const mFr = raw.match(/(?:rappelle[-\s]?moi|rappel|minuteur|timer)\s+(?:dans|de|pour)?\s*(\d+)\s*(s|sec|secondes?|min|minutes?|h|heures?)(?:\s+(?:de|d'|pour)\s+(.+))?/i);
  if (mFr) {
    const amount = Number(mFr[1]);
    const unit = mFr[2].toLowerCase();
    let delayMinutes = amount;
    if (unit.startsWith('s')) delayMinutes = amount / 60;
    else if (unit.startsWith('h')) delayMinutes = amount * 60;
    const label = (mFr[3] || `Minuteur ${amount} ${unit}`).trim().replace(/[.!?]+$/, '');
    return { text: label, delayMinutes };
  }
  const mEn = raw.match(/remind me in\s+(\d+)\s*(s|sec|seconds?|min|minutes?|h|hours?)(?:\s+to\s+(.+))?/i);
  if (mEn) {
    const amount = Number(mEn[1]);
    const unit = mEn[2].toLowerCase();
    let delayMinutes = amount;
    if (unit.startsWith('s')) delayMinutes = amount / 60;
    else if (unit.startsWith('h')) delayMinutes = amount * 60;
    const label = (mEn[3] || `Timer ${amount} ${unit}`).trim().replace(/[.!?]+$/, '');
    return { text: label, delayMinutes };
  }
  return null;
}

function parseIcsDate(rawVal) {
  const clean = String(rawVal || '').trim();
  if (/^\d{8}$/.test(clean)) {
    const y = Number(clean.slice(0, 4));
    const m = Number(clean.slice(4, 6)) - 1;
    const d = Number(clean.slice(6, 8));
    return { date: new Date(y, m, d, 0, 0, 0), allDay: true };
  }
  const dtMatch = clean.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/);
  if (dtMatch) {
    const [, y, mo, d, h, mi, s, z] = dtMatch;
    if (z === 'Z') {
      return { date: new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)), allDay: false };
    }
    return { date: new Date(+y, +mo - 1, +d, +h, +mi, +s), allDay: false };
  }
  return null;
}

function unescapeIcsText(val) {
  return String(val || '')
    .replace(/\\n/gi, ' ')
    .replace(/\\,/g, ',')
    .replace(/\\;/g, ';')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseIcsEvents(icsText, { startDate = null, endDate = null, calendarName = 'Calendrier' } = {}) {
  const unfolded = String(icsText || '')
    .replace(/\r\n[ \t]/g, '')
    .replace(/\n[ \t]/g, '');
  const lines = unfolded.split(/\r?\n/);
  const events = [];
  let cur = null;

  const startMs = startDate ? new Date(startDate).getTime() : -Infinity;
  const endMs = endDate ? new Date(endDate).getTime() : Infinity;

  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') {
      cur = { summary: '', dtstart: null, dtend: null, location: '', allDay: false };
      continue;
    }
    if (line === 'END:VEVENT') {
      if (cur && cur.dtstart && cur.summary) {
        const ms = cur.dtstart.getTime();
        if (ms >= startMs && ms <= endMs) {
          events.push({
            calendar: calendarName,
            summary: cur.summary,
            start: cur.dtstart.toISOString(),
            end: cur.dtend ? cur.dtend.toISOString() : null,
            allDay: cur.allDay,
            location: cur.location || '',
          });
        }
      }
      cur = null;
      continue;
    }
    if (!cur) continue;
    const colonIdx = line.indexOf(':');
    if (colonIdx < 0) continue;
    const keyPart = line.slice(0, colonIdx).toUpperCase();
    const valPart = line.slice(colonIdx + 1);
    const propName = keyPart.split(';')[0];

    if (propName === 'SUMMARY') cur.summary = unescapeIcsText(valPart);
    else if (propName === 'LOCATION') cur.location = unescapeIcsText(valPart);
    else if (propName === 'DTSTART') {
      const parsed = parseIcsDate(valPart);
      if (parsed) {
        cur.dtstart = parsed.date;
        cur.allDay = parsed.allDay;
      }
    } else if (propName === 'DTEND') {
      const parsed = parseIcsDate(valPart);
      if (parsed) cur.dtend = parsed.date;
    }
  }

  return events.sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
}

async function getUpcomingCalendarEvents({ getSecret, offlineStrict = false, daysAhead = 2 } = {}) {
  const sources = [
    { key: 'CALENDAR_ICS_GOOGLE', label: 'Google' },
    { key: 'CALENDAR_ICS_ICLOUD', label: 'iCloud' },
    { key: 'CALENDAR_ICS_OUTLOOK', label: 'Outlook' },
    { key: 'CALENDAR_ICS_AUTRE', label: 'Autre' },
  ];

  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0);
  const endWindow = new Date(startOfDay.getTime() + Math.max(1, daysAhead) * 24 * 60 * 60 * 1000);
  const events = [];
  const warnings = [];
  let configuredCount = 0;

  for (const src of sources) {
    const rawVal = typeof getSecret === 'function' ? String(getSecret(src.key) || '').trim() : '';
    if (!rawVal) continue;
    configuredCount += 1;

    try {
      let icsContent = '';
      if (/^(https?|webcal):\/\//i.test(rawVal)) {
        if (offlineStrict) {
          warnings.push(`${src.label} ignoré (mode hors-ligne strict)`);
          continue;
        }
        const url = rawVal.replace(/^webcal:\/\//i, 'https://');
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        try {
          const resp = await fetch(url, { signal: controller.signal });
          if (!resp.ok) {
            warnings.push(`${src.label} inaccessible (HTTP ${resp.status})`);
            continue;
          }
          icsContent = await resp.text();
        } finally {
          clearTimeout(timer);
        }
      } else if (fs.existsSync(rawVal)) {
        icsContent = fs.readFileSync(rawVal, 'utf8');
      } else {
        warnings.push(`${src.label} : fichier introuvable`);
        continue;
      }

      const parsed = parseIcsEvents(icsContent, {
        startDate: startOfDay,
        endDate: endWindow,
        calendarName: src.label,
      });
      events.push(...parsed);
    } catch {
      warnings.push(`${src.label} : lecture impossible`);
    }
  }

  events.sort((a, b) => new Date(a.start).getTime() - new Date(b.start).getTime());
  return {
    ok: true,
    configuredCount,
    events: events.slice(0, 20),
    warnings,
  };
}

async function scanFolderSummary(
  folderPath,
  { collectSupportedFiles, extractTextFromFile, maxFiles = 30, maxPreviewChars = 12000 } = {}
) {
  if (!folderPath || !fs.existsSync(folderPath)) {
    return { ok: false, error: 'Dossier introuvable.' };
  }
  const files = collectSupportedFiles(folderPath, maxFiles);
  if (!files.length) {
    return { ok: false, error: 'Aucun fichier texte/PDF/DOCX pris en charge dans ce dossier.' };
  }

  const excerpts = [];
  let totalChars = 0;
  for (const file of files) {
    if (totalChars >= maxPreviewChars) break;
    try {
      const txt = await extractTextFromFile(file);
      const piece = String(txt || '').slice(0, Math.min(1800, maxPreviewChars - totalChars)).trim();
      if (!piece) continue;
      excerpts.push(`### ${path.basename(file)}\n${piece}`);
      totalChars += piece.length;
    } catch {
      // ignorer les fichiers illisibles
    }
  }

  return {
    ok: true,
    folderName: path.basename(folderPath),
    fileCount: files.length,
    sampleCount: excerpts.length,
    previewText: excerpts.join('\n\n'),
  };
}

function prepareDraft(draftsDir, { title = '', content = '', confirmed = false } = {}) {
  const cleanTitle = String(title || '').trim().slice(0, 100);
  const cleanContent = String(content || '').trim().slice(0, 40_000);
  if (!cleanTitle || !cleanContent) {
    return { ok: false, error: 'Titre et contenu requis pour le brouillon.' };
  }

  const slug = cleanTitle
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'brouillon';
  const filename = `${slug}.md`;
  const targetPath = path.join(draftsDir, filename);

  if (!confirmed) {
    return {
      ok: false,
      needsConfirmation: true,
      filename,
      targetPath,
      preview: cleanContent.slice(0, 320),
    };
  }

  fs.mkdirSync(draftsDir, { recursive: true });
  const md = `# ${cleanTitle}\n\n${cleanContent}\n`;
  fs.writeFileSync(targetPath, md, 'utf8');
  return { ok: true, filename, path: targetPath };
}

// Exact, finite application names. Never interpret a spoken filename or shell command as an app.
const VOICE_REGISTERED_APPS = Object.freeze({
  outlook: 'outlook', 'microsoft outlook': 'outlook',
  word: 'word', 'microsoft word': 'word',
  excel: 'excel', 'microsoft excel': 'excel',
  powerpoint: 'powerpoint', 'power point': 'powerpoint', 'microsoft powerpoint': 'powerpoint',
  chrome: 'chrome', 'google chrome': 'chrome',
  firefox: 'firefox', 'mozilla firefox': 'firefox',
  'gestionnaire des taches': 'taskmgr', 'task manager': 'taskmgr',
  edge: 'edge', 'microsoft edge': 'edge',
  explorateur: 'explorer', 'explorateur de fichiers':'explorer','mes fichiers':'explorer', fichiers:'explorer', 'file explorer':'explorer', files:'explorer',
  calculatrice:'calc', calculette:'calc', calculator:'calc',
  'bloc notes':'notepad','bloc-notes':'notepad',notepad:'notepad',
  paint:'paint', 'mes documents':'documents', documents:'documents', telechargements:'downloads', downloads:'downloads',
  'outlook classique':'outlook', 'microsoft outlook classique':'outlook',
});

function parseRegisteredAppIntent(text) {
  if (typeof text !== 'string' || text.length > 220) return null;
  const clean = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/^[\s]*(?:(?:dis|hey|salut)\s+)?(?:orvion|orvi)[\s,:]+/, '')
    .replace(/[.!?]+$/, '').replace(/\s+/g, ' ').trim();
  const match = clean.match(/^(?:ouvre|lance|demarre|open|launch|start)\s+(?:(?:le|la|the)\s+|l['’])?(.+?)(?:\s+s'il te plait|\s+please)?$/);
  const name = match && match[1].trim();
  const key = name && Object.hasOwn(VOICE_REGISTERED_APPS, name) ? VOICE_REGISTERED_APPS[name] : null;
  return key === 'edge' ? { action:'edge_open' } : (key ? { action: 'open_app', arg: key } : null);
}

function parseFileOrganizeIntent(text) {
  if (typeof text !== 'string' || text.length > 220) return false;
  const clean = String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/^[\s]*(?:(?:dis|hey|salut)\s+)?(?:orvion|orvi)[\s,:]+/, '')
    .replace(/[.!?]+$/, '').replace(/\s+/g, ' ').trim();
  // Only a direct request opens a local folder chooser. No model or voice-provided path is accepted.
  return /^(?:classe|trie|range|organise|organize|sort)\s+(?:(?:mes|les|my|the)\s+)?(?:fichiers|files|telechargements|downloads|documents)(?:\s+(?:s'il te plait|please))?$/.test(clean);
}

function parseSupervisedVoiceGoal(text) {
  if (typeof text !== 'string' || text.length > 500) return null;
  const clean=text.trim().replace(/^(?:(?:dis|hey|salut)\s+)?(?:orvion|orvi)[\s,:]+/i,'');
  const match=clean.match(/^(?:pr[eé]pare un plan pour|planifie une action pour|planifie la t[aâ]che|plan a task to|prepare a plan to)\s*[:]?\s+(.+)$/i);
  if (!match || match[1].trim().length<3) return null;
  return match[1].trim();
}

function parseAudioControlCommand(text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 220) return null;
  const registeredApp = parseRegisteredAppIntent(raw);
  if (registeredApp) return registeredApp;
  const t = raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[!?.,;:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (/^(?:ne\b|n['’]|non\b|don't\b|do not\b|comment\b|pourquoi\b|explique\b|how\b|why\b|explain\b)/.test(t)) return null;

  // --- Alimentation PC (avant standby_on pour éviter toute confusion) ---
  if (/(?:mets|passe)\s+(?:le\s+pc|l'ordinateur|windows|mon\s+pc)\s+en\s+veille|\bveille\s+windows\b|\bsleep\s+(?:pc|computer|windows)\b/.test(t)) return { action: 'sleep_pc' };
  if (/\b(?:redemarre|reboot|restart)\s+(?:le\s+pc|l'ordinateur|mon\s+pc|windows|pc|computer)\b/.test(t)) return { action: 'restart_pc' };
  if (/\b(?:eteins|shut\s*down|arrete)\s+(?:le\s+pc|l'ordinateur|mon\s+pc|pc|computer)\b/.test(t)) return { action: 'shutdown_pc' };

  // --- Frappe clavier explicite (ne capture JAMAIS "écris-moi un poème") ---
  const mTypeFr = raw.match(/^(?:tape|saisis|ecris|écris)\s+au\s+clavier\s+(.+)$/i);
  const mTypeEn = raw.match(/^type\s+text\s+(.+)$/i);
  const mType = mTypeFr || mTypeEn;
  if (mType && mType[1].trim()) return { action: 'type_text', arg: mType[1].trim().slice(0, 200) };

  // --- Commandes Microsoft Edge spécifiques (avant les commandes génériques) ---
  const POPULAR_SITES = {
    youtube: 'https://www.youtube.com',
    wikipedia: 'https://fr.wikipedia.org',
    github: 'https://github.com',
    google: 'https://www.google.fr',
    duckduckgo: 'https://duckduckgo.com',
    gmail: 'https://mail.google.com',
    outlook: 'https://outlook.live.com',
    reddit: 'https://www.reddit.com',
    amazon: 'https://www.amazon.fr',
    leboncoin: 'https://www.leboncoin.fr',
    meteofrance: 'https://meteofrance.com',
    sncf: 'https://www.sncf-connect.com',
    linkedin: 'https://www.linkedin.com',
  };

  const mEdgeSearch = t.match(/(?:cherche|recherche|search)\s+(?:sur|dans|avec|on|in)\s+(?:microsoft\s+)?edge\s+(.+)/);
  if (mEdgeSearch && mEdgeSearch[1].trim()) {
    return { action: 'edge_search', arg: mEdgeSearch[1].trim().slice(0, 200) };
  }

  const mRawUrl = raw.match(/(https?:\/\/[^\s"'<>]+)/i);
  if (mRawUrl && /\b(edge|va sur|ouvre|open|go to)\b/.test(t)) {
    return { action: 'edge_open_url', arg: mRawUrl[1].replace(/[),.;!?]+$/, '') };
  }

  const mSite = t.match(/(?:va sur|ouvre|open|go to)\s+(?:le site\s+)?([a-z0-9.-]+)(?:\s+(?:dans|sur|in)\s+(?:microsoft\s+)?edge)?$/);
  if (mSite) {
    const key = mSite[1].replace(/[\s-]/g, '').toLowerCase();
    if (POPULAR_SITES[key]) return { action: 'edge_open_url', arg: POPULAR_SITES[key] };
    if (/^[a-z0-9-]+\.[a-z]{2,}$/.test(key)) return { action: 'edge_open_url', arg: `https://${key}` };
  }

  if (/(?:rouvre|restaure|reopen)\s+(?:le\s+|l')?(?:dernier\s+)?(?:onglet|tab)/.test(t)) return { action: 'browser_reopen_tab' };
  if (/(?:ferme|close)\s+(?:cet\s+|le\s+|l')?(?:onglet|tab)/.test(t)) return { action: 'browser_close_tab' };
  if (/(?:nouvel|nouveau|ouvre un|new)\s+(?:onglet|tab)/.test(t)) return { action: 'browser_new_tab' };
  if (/(?:onglet\s+suivant|next\s+tab)/.test(t)) return { action: 'browser_next_tab' };
  if (/(?:onglet\s+precedent|previous\s+tab|prev\s+tab)/.test(t)) return { action: 'browser_prev_tab' };
  if (/(?:page\s+precedente|reviens\s+en\s+arriere|retour\s+arriere|go\s+back|previous\s+page)/.test(t)) return { action: 'browser_back' };
  if (/(?:page\s+suivante|avance|go\s+forward|next\s+page)/.test(t)) return { action: 'browser_forward' };
  if (/(?:actualise|recharge|rafraichis|refresh|reload)(?:\s+la\s+page|\s+edge|\s+page)?/.test(t)) return { action: 'browser_refresh' };
  if (/(?:haut\s+de\s+(?:la\s+)?page|debut\s+de\s+(?:la\s+)?page|scroll\s+(?:to\s+)?top)/.test(t)) return { action: 'browser_top' };
  if (/(?:bas\s+de\s+(?:la\s+)?page|fin\s+de\s+(?:la\s+)?page|scroll\s+(?:to\s+)?bottom)/.test(t)) return { action: 'browser_bottom' };
  if (/(?:descends|defile\s+vers\s+le\s+bas|scroll\s+down)/.test(t)) return { action: 'browser_scroll_down' };
  if (/(?:remonte|monte|defile\s+vers\s+le\s+haut|scroll\s+up)/.test(t) && !/\b(son|volume|audio)\b/.test(t)) return { action: 'browser_scroll_up' };
  if (/(?:zoom\s+normal|reinitialise\s+le\s+zoom|reset\s+zoom)/.test(t)) return { action: 'browser_zoom_reset' };
  if (/(?:zoom\s+avant|zoome|zoom\s+in)/.test(t)) return { action: 'zoom_in' };
  if (/(?:zoom\s+arriere|dezoome|zoom\s+out)/.test(t)) return { action: 'zoom_out' };
  if (/(?:plein\s+ecran|fullscreen)(?:\s+edge)?/.test(t)) return { action: 'browser_fullscreen' };
  if (/(?:lis|lecture\s+a?\s*voix\s+haute|read\s+aloud).*(?:page|edge|article)/.test(t)) return { action: 'browser_read_aloud' };
  if (/(?:recherche|trouve)\s+dans\s+la\s+page|find\s+in\s+page/.test(t)) return { action: 'browser_find' };
  if (/^(?:ouvre|lance|demarre|active|open|launch|focus)\s+(?:microsoft\s+)?edge$/.test(t)) return { action: 'edge_open' };

  // --- État du PC & raccourcis Windows ---
  if (/(?:etat\s+du\s+pc|ressources\s+du\s+pc|quelle\s+heure|heure\s+est[\s-]?il|niveau\s+de\s+batterie|\bbatterie\b|pc\s+status|battery\s+level)/.test(t)) return { action: 'pc_status' };
  if (/(?:recherche\s+windows|windows\s+search|ouvre\s+la\s+recherche)/.test(t)) return { action: 'windows_search' };
  if (/(?:parametres\s+rapides|reglages\s+rapides|quick\s+settings)/.test(t)) return { action: 'quick_settings' };
  if (/(?:notifications\s+windows|centre\s+de\s+notifications|ouvre\s+les\s+notifications|show\s+notifications)/.test(t)) return { action: 'notifications' };
  if (/(?:capture\s+d'ecran|capture\s+d\s+ecran|outil\s+capture|screenshot|snipping)/.test(t)) return { action: 'screenshot_tool' };
  if (/(?:historique\s+(?:du\s+)?presse[\s-]?papiers|clipboard\s+history)/.test(t)) return { action: 'clipboard_history' };
  if (/(?:panneau\s+(?:d')?emojis|emoji\s+panel|ouvre\s+les\s+emojis)/.test(t)) return { action: 'emoji_panel' };
  if (/(?:nouveau\s+bureau(?:\s+virtuel)?|new\s+desktop)/.test(t)) return { action: 'new_desktop' };
  if (/(?:ferme\s+(?:le\s+|ce\s+)?bureau(?:\s+virtuel)?|close\s+desktop)/.test(t)) return { action: 'close_desktop' };

  // --- Mode gestuel Minority Report / AirControl ---
  if (/(?:quitte|ferme|desactive|arrete|close|stop)\s+(?:le\s+mode\s+)?(?:minority\s+report|aircontrol)/.test(t)) return { action: 'minority_off' };
  if (/(?:active|lance|ouvre|demarre|open|start)\s+(?:le\s+mode\s+)?(?:minority\s+report|aircontrol)/.test(t)) return { action: 'minority_on' };

  // --- Édition & clavier actif ---
  if (/^(?:copie|copier|copy)(?:\s+ca|\s+le\s+texte)?$/.test(t)) return { action: 'copy' };
  if (/^(?:colle|coller|paste)(?:\s+ca|\s+le\s+texte)?$/.test(t)) return { action: 'paste' };
  if (/^(?:coupe\s+le\s+texte|couper|cut\s+text|cut)$/.test(t)) return { action: 'cut' };
  if (/^(?:annule\s+la\s+derniere\s+action|ctrl\s*z|undo)$/.test(t)) return { action: 'undo' };
  if (/^(?:retablis|retablir|ctrl\s*y|redo)$/.test(t)) return { action: 'redo' };
  if (/^(?:selectionne\s+tout|tout\s+selectionner|select\s+all)$/.test(t)) return { action: 'select_all' };
  if (/^(?:enregistre\s+le\s+fichier|enregistre|sauvegarde|save\s+file|save)$/.test(t)) return { action: 'save_file' };
  if (/^(?:appuie\s+sur\s+entree|press\s+enter|touche\s+entree)$/.test(t)) return { action: 'press_enter' };
  if (/^(?:appuie\s+sur\s+echap|press\s+escape|touche\s+echap)$/.test(t)) return { action: 'press_escape' };

  // --- Fenêtre active (après browser_close_tab) ---
  if (/(?:ferme|close)\s+(?:la\s+|cette\s+|l')?(?:fenetre|application|app|window)/.test(t)) return { action: 'window_close' };

  // Rappels / minuteurs locaux
  const rem = parseReminderIntent(raw);
  if (rem) return { action: 'reminder', ...rem };

  // Agenda .ics du jour
  if (/\b(mon agenda|agenda du jour|mes rendez vous|my calendar|my schedule)\b/.test(t)) {
    return { action: 'calendar_today' };
  }

  // Vision d'écran
  if (/\b(regarde|analyse|decris|vois|capture)\b.*\b(ecran|screen)\b/.test(t) || /\blook at (my )?screen\b/.test(t)) {
    return { action: 'screen_vision' };
  }

  // Mode Veille plein écran
  if (/\b(active|lance|ouvre|passe en)\b.*\b(mode )?veille\b/.test(t) || /\bstandby mode\b/.test(t)) {
    return { action: 'standby_on' };
  }
  if (/\b(quitte|ferme|arrete|desactive)\b.*\b(mode )?veille\b/.test(t) || /\bexit standby\b/.test(t)) {
    return { action: 'standby_off' };
  }

  // Volume audio Windows
  if (/\b(coupe|desactive|muet|silence)\b.*\b(son|audio|volume)\b/.test(t) || /^(muet|mute|unmute|son coupe)$/.test(t)) {
    return { action: 'volume_mute' };
  }
  if (/\b(monte|augmente|plus fort|turn up|raise)\b.*\b(son|volume|audio)?\b/.test(t) && /\b(son|volume|audio|fort|up)\b/.test(t)) {
    return { action: 'volume_up' };
  }
  if (/\b(baisse|diminue|reduis|moins fort|turn down|lower)\b.*\b(son|volume|audio)?\b/.test(t) && /\b(son|volume|audio|fort|down)\b/.test(t)) {
    return { action: 'volume_down' };
  }

  // Contrôles médias
  if (/\b(piste|chanson|musique|morceau|track|song)\s+(suivante?|next)\b/.test(t) || /^(suivant|next|next track)$/.test(t)) {
    return { action: 'media_next' };
  }
  if (/\b(piste|chanson|musique|morceau|track|song)\s+(precedente?|previous|prev)\b/.test(t) || /^(precedent|prev|previous|previous track)$/.test(t)) {
    return { action: 'media_prev' };
  }
  if (/^(pause|lecture|play|reprends|stop musique|play pause)$/.test(t) || /\b(mets en pause|reprends la musique|lecture pause)\b/.test(t)) {
    return { action: 'media_play_pause' };
  }

  // Fenêtres & bureau
  if (/\b(change de fenetre|fenetre suivante|alt tab|switch window)\b/.test(t)) {
    return { action: 'window_switch' };
  }
  if (/\b(affiche le bureau|montre le bureau|retour bureau|show desktop)\b/.test(t)) {
    return { action: 'show_desktop' };
  }
  if (/\b(verrouille|lock)\b.*\b(pc|ecran|ordinateur|windows|screen|computer)\b/.test(t)) {
    return { action: 'lock_screen' };
  }

  // Applications autorisées (liste blanche stricte)
  const openMatch = t.match(/\b(?:ouvre|lance|open|start)\s+(?:le |la |l'|les |the )?(.+)/);
  if (openMatch) {
    const target = openMatch[1].trim();
    const appMap = [
      { re: /^(edge|microsoft edge)$/, arg: 'edge' },
      { re: /^(paint)$/, arg: 'paint' },
      { re: /^(outil capture|snipping)$/, arg: 'snipping' },
      { re: /^(telechargements|downloads)$/, arg: 'downloads' },
      { re: /^(documents|mes documents|dossier documents)$/, arg: 'documents' },
      { re: /^(dossier bureau|desktop folder)$/, arg: 'desktop_dir' },
      { re: /^(parametres son|reglages son|sound settings)$/, arg: 'sound_settings' },
      { re: /^(parametres affichage|reglages affichage|display settings)$/, arg: 'display_settings' },
      { re: /^(parametres bluetooth|reglages bluetooth|bluetooth)$/, arg: 'bluetooth_settings' },
      { re: /^(parametres wi fi|parametres wifi|reglages wifi|wi fi|wifi)$/, arg: 'wifi_settings' },
      { re: /^(microsoft store|store)$/, arg: 'store' },
      { re: /^(calculatrice|calc|calculator)$/, arg: 'calc' },
      { re: /^(bloc notes|bloc-notes|notepad)$/, arg: 'notepad' },
      { re: /^(explorateur|fichiers|explorer|files)$/, arg: 'explorer' },
      { re: /^(terminal|powershell|console|invite)$/, arg: 'terminal' },
      { re: /^(navigateur|browser|chrome|web)$/, arg: 'browser' },
      { re: /^(parametres|reglages|settings)$/, arg: 'settings' },
    ];
    for (const item of appMap) {
      if (item.re.test(target)) return { action: 'open_app', arg: item.arg };
    }
  }

  return null;
}

const WAKE_WORD_ALIASES = {
  orvion: [
    'orvion', 'orion', 'orbion', 'orvian', 'orvillon',
    'horvion', 'orvions', 'aurion', 'orvyon', 'orviyon',
    'orvione', 'orvignon', 'horion', 'orbiyon', 'au rayon',
    'orvianne',
  ],
};

function levenshteinDist(a, b) {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_v, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const curr = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr.push(Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost));
    }
    prev = curr;
  }
  return prev[b.length];
}

function matchWakeWord(transcript, wakeWord = 'orvion') {
  const raw = String(transcript || '').trim();
  if (!raw) return { triggered: false, command: '' };
  const target = String(wakeWord || 'orvion')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim() || 'orvion';
  const variants = [...(WAKE_WORD_ALIASES[target] || [target])];
  if (!variants.includes(target)) variants.unshift(target);
  const norm = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const escaped = variants.map((v) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  const re = new RegExp(`\\b(?:${escaped.join('|')})\\b[\\s,.:;!?-]*`, 'i');
  const m = norm.match(re);
  if (m) {
    const command = raw.slice(m.index + m[0].length).replace(/^[ ,.:;!?\t\n-]+/, '').trim();
    return { triggered: true, command };
  }
  if (target.length >= 5) {
    const maxDist = target.length === 5 ? 1 : 2;
    const tokRe = /[A-Za-z0-9]+/g;
    let tokMatch;
    let idx = 0;
    while ((tokMatch = tokRe.exec(norm)) !== null && idx < 4) {
      idx += 1;
      const token = tokMatch[0].toLowerCase();
      if (token.length <= 3 || Math.abs(token.length - target.length) > maxDist) continue;
      if (levenshteinDist(token, target) <= maxDist) {
        const endPos = tokMatch.index + tokMatch[0].length;
        const command = raw.slice(endPos).replace(/^[ ,.:;!?\t\n-]+/, '').trim();
        return { triggered: true, command };
      }
    }
  }
  return { triggered: false, command: '' };
}

module.exports = {
  loadReminders,
  saveReminders,
  addReminder,
  cancelReminder,
  popDueReminders,
  parseReminderIntent,
  parseAudioControlCommand,
  parseRegisteredAppIntent,
  parseFileOrganizeIntent,
  parseSupervisedVoiceGoal,
  matchWakeWord,
  parseIcsEvents,
  getUpcomingCalendarEvents,
  scanFolderSummary,
  prepareDraft,
};
