'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Bibliothèque de prompts & commandes slash personnalisées par espace
 * (/resume, /mail, /trad, /code-review + prompts personnalisés)
 * + export Markdown et HTML imprimable (PDF) des discussions.
 */

const BUILTIN_PROMPTS = Object.freeze([
  {
    slug: 'resume',
    title: 'Résumé structuré',
    template: 'Résume clairement le texte suivant en 5 points clés en français :\n\n{{input}}',
    builtin: true,
  },
  {
    slug: 'mail',
    title: 'Email professionnel',
    template: 'Rédige un email professionnel clair, poli et concis en français sur le sujet suivant (objet inclus) :\n\n{{input}}',
    builtin: true,
  },
  {
    slug: 'trad',
    title: 'Traduction FR ↔ EN',
    template: 'Si ce texte est en anglais traduis-le en français naturel ; sinon traduis-le en anglais naturel :\n\n{{input}}',
    builtin: true,
  },
  {
    slug: 'code-review',
    title: 'Revue de code',
    template: 'Effectue une revue de code concise (bugs potentiels, sécurité, lisibilité, optimisations) sur :\n\n{{input}}',
    builtin: true,
  },
]);

const RESERVED_SLUGS = new Set(['agent', 'web']);

function sanitizeSlug(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^\/+/, '')
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
}

function loadCustomPrompts(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return [];
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((p) => p && p.slug && p.template)
      .map((p) => ({
        slug: sanitizeSlug(p.slug),
        title: String(p.title || p.slug).trim().slice(0, 60),
        template: String(p.template).trim().slice(0, 4000),
        builtin: false,
      }))
      .filter((p) => p.slug && !RESERVED_SLUGS.has(p.slug));
  } catch {
    return [];
  }
}

function loadPrompts(filePath) {
  const map = new Map();
  for (const bp of BUILTIN_PROMPTS) {
    map.set(bp.slug, { ...bp });
  }
  for (const cp of loadCustomPrompts(filePath)) {
    map.set(cp.slug, cp);
  }
  return [...map.values()];
}

function savePrompt(filePath, raw = {}) {
  const slug = sanitizeSlug(raw.slug || raw.title);
  if (!slug) return { ok: false, error: 'Identifiant slash invalide (ex. resume, mon-prompt).' };
  if (RESERVED_SLUGS.has(slug)) {
    return { ok: false, error: `La commande /${slug} est réservée par le système.` };
  }
  const template = String(raw.template || '').trim().slice(0, 4000);
  if (!template) return { ok: false, error: 'Le modèle de prompt est vide.' };
  const title = String(raw.title || `/${slug}`).trim().slice(0, 60);

  const list = loadCustomPrompts(filePath).filter((p) => p.slug !== slug);
  const entry = { slug, title, template, builtin: false };
  list.push(entry);

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(list, null, 2), 'utf8');
  return { ok: true, prompt: entry, prompts: loadPrompts(filePath) };
}

function deletePrompt(filePath, slug) {
  const clean = sanitizeSlug(slug);
  const list = loadCustomPrompts(filePath);
  const next = list.filter((p) => p.slug !== clean);
  if (next.length === list.length) {
    return { ok: false, error: 'Ce prompt intégré ne peut pas être supprimé (vous pouvez le remplacer).' };
  }
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(next, null, 2), 'utf8');
  return { ok: true, prompts: loadPrompts(filePath) };
}

function expandSlashPrompt(rawText, prompts = BUILTIN_PROMPTS) {
  const text = String(rawText || '').trim();
  const m = text.match(/^\/([a-z0-9-]+)(?:\s+([\s\S]*))?$/i);
  if (!m) return { expanded: false, text };
  const slug = sanitizeSlug(m[1]);
  if (RESERVED_SLUGS.has(slug)) return { expanded: false, text };
  const found = (prompts || []).find((p) => p && sanitizeSlug(p.slug) === slug);
  if (!found) return { expanded: false, text };
  const arg = String(m[2] || '').trim();
  const out = found.template.includes('{{input}}')
    ? found.template.replace(/\{\{input\}\}/g, arg || '(texte à préciser)')
    : (arg ? `${found.template}\n\n${arg}` : found.template);
  return { expanded: true, slug, title: found.title, text: out };
}

function messageTextOf(msg) {
  if (!msg) return '';
  if (typeof msg.content === 'string') return msg.content;
  if (Array.isArray(msg.content)) {
    return msg.content
      .map((p) => (p && p.type === 'text' ? p.text : (p && p.type === 'image_url' ? '[Image jointe]' : '')))
      .filter(Boolean)
      .join('\n');
  }
  return String(msg.content || '');
}

function formatChatAsMarkdown(chat = {}) {
  const title = String(chat.title || 'Discussion Orvion').trim();
  const dateStr = new Date().toLocaleString('fr-FR');
  const lines = [
    `# ${title}`,
    '',
    `- **Exporté depuis** : Orvion v3.0.0`,
    `- **Date** : ${dateStr}`,
    '',
    '---',
    '',
  ];
  for (const m of chat.messages || []) {
    const roleLabel = m.role === 'user' ? '### 👤 Vous' : (m.role === 'assistant' ? '### 🤖 Orvion' : `### ${m.role}`);
    lines.push(roleLabel, '', messageTextOf(m).trim(), '');
  }
  return lines.join('\n');
}

function escapeHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatChatAsPrintableHtml(chat = {}) {
  const title = escapeHtml(chat.title || 'Discussion Orvion');
  const dateStr = escapeHtml(new Date().toLocaleString('fr-FR'));
  const blocks = (chat.messages || []).map((m) => {
    const cls = m.role === 'user' ? 'user' : 'assistant';
    const label = m.role === 'user' ? 'Vous' : (m.role === 'assistant' ? 'Orvion' : escapeHtml(m.role));
    const body = escapeHtml(messageTextOf(m).trim()).replace(/\r?\n/g, '<br/>');
    return `<div class="msg ${cls}"><div class="role">${label}</div><div class="body">${body}</div></div>`;
  }).join('\n');

  return `<!DOCTYPE html>
<html lang="fr"><head><meta charset="UTF-8"><title>${title}</title>
<style>
  @page { size: A4; margin: 16mm; }
  body { font-family: 'Segoe UI', system-ui, sans-serif; color: #0f172a; line-height: 1.5; font-size: 10.5pt; }
  h1 { margin: 0 0 4px; font-size: 18pt; color: #0369a1; }
  .meta { font-size: 9pt; color: #475569; margin-bottom: 16px; border-bottom: 1px solid #cbd5e1; padding-bottom: 8px; }
  .msg { margin-bottom: 12px; padding: 10px 13px; border-radius: 10px; page-break-inside: avoid; }
  .msg.user { background: #e0f2fe; border: 1px solid #7dd3fc; }
  .msg.assistant { background: #f8fafc; border: 1px solid #cbd5e1; }
  .role { font-size: 8.8pt; font-weight: 700; color: #0369a1; margin-bottom: 4px; text-transform: uppercase; letter-spacing: 0.04em; }
  .body { word-break: break-word; }
</style></head><body>
<h1>${title}</h1>
<div class="meta">Exporté depuis Orvion v3.0.0 · ${dateStr}</div>
${blocks || '<p>Aucun message dans cette discussion.</p>'}
</body></html>`;
}

module.exports = {
  BUILTIN_PROMPTS,
  RESERVED_SLUGS,
  sanitizeSlug,
  loadPrompts,
  savePrompt,
  deletePrompt,
  expandSlashPrompt,
  formatChatAsMarkdown,
  formatChatAsPrintableHtml,
};
