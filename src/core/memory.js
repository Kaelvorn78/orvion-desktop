'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

/**
 * Mémoire longue locale transparente & éditable (100 % hors-ligne).
 * Partagée entre Chat IA, Orvion Sense et Hermes Telegram (SOUL.md).
 */

const VALID_CATEGORIES = new Set(['preference', 'fact', 'project', 'note']);
const MAX_ITEMS = 100;
const MAX_TEXT_LEN = 400;
const MEMORY_START_TAG = '<!-- ORVION_MEMORY_START -->';
const MEMORY_END_TAG = '<!-- ORVION_MEMORY_END -->';

function loadMemory(filePath, nowMs = Date.now()) {
  try {
    if (!filePath || !fs.existsSync(filePath)) {
      return { enabled: true, items: [] };
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const rawItems = Array.isArray(parsed.items) ? parsed.items : [];
    const items = [];
    let pruned = false;
    for (const x of rawItems) {
      if (!x || typeof x.text !== 'string' || !x.text.trim()) continue;
      const exp = x.expiresAt ? String(x.expiresAt) : null;
      if (exp) {
        const expMs = new Date(exp).getTime();
        if (Number.isFinite(expMs) && expMs <= nowMs) {
          pruned = true;
          continue;
        }
      }
      items.push({
        id: String(x.id || crypto.randomUUID()),
        category: VALID_CATEGORIES.has(x.category) ? x.category : 'note',
        text: x.text.trim().slice(0, MAX_TEXT_LEN),
        createdAt: x.createdAt || new Date().toISOString(),
        updatedAt: x.updatedAt || x.createdAt || new Date().toISOString(),
        expiresAt: exp,
      });
    }
    const result = { enabled: parsed.enabled !== false, items: items.slice(0, MAX_ITEMS) };
    if (pruned) {
      try { saveMemory(filePath, result); } catch { /* ignore */ }
    }
    return result;
  } catch {
    return { enabled: true, items: [] };
  }
}

function saveMemory(filePath, data) {
  const clean = {
    enabled: data && data.enabled !== false,
    items: Array.isArray(data && data.items) ? data.items.slice(0, MAX_ITEMS) : [],
  };
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(clean, null, 2), 'utf8');
  return clean;
}

function addMemoryItem(filePath, { category = 'fact', text = '', expiresInDays = null } = {}) {
  const cleanText = String(text || '').trim().replace(/\s+/g, ' ').slice(0, MAX_TEXT_LEN);
  if (!cleanText) return { ok: false, error: 'Le texte de mémoire est vide.' };
  const cleanCat = VALID_CATEGORIES.has(category) ? category : 'note';
  const ttlNum = expiresInDays !== null && expiresInDays !== undefined && expiresInDays !== '' ? Number(expiresInDays) : 0;
  const expiresAt = Number.isFinite(ttlNum) && ttlNum > 0
    ? new Date(Date.now() + Math.min(365, ttlNum) * 24 * 60 * 60 * 1000).toISOString()
    : null;
  const mem = loadMemory(filePath);
  const now = new Date().toISOString();
  const item = {
    id: crypto.randomUUID(),
    category: cleanCat,
    text: cleanText,
    createdAt: now,
    updatedAt: now,
    expiresAt,
  };
  mem.items.unshift(item);
  const saved = saveMemory(filePath, mem);
  return { ok: true, item, memory: saved };
}

function normForDedup(s) {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractMemorySuggestions(userText, existingItems = []) {
  const raw = String(userText || '').trim();
  if (raw.length < 8 || raw.endsWith('?')) return [];
  const norm = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const isTemp = /\b(?:cette semaine|demain|temporairement|ce mois|pour ce sprint|provisoire|jusqu a vendredi|this week|tomorrow|temporarily)\b/.test(norm);

  const rules = [
    { category: 'preference', re: /\b(?:je prefere|j'prefere|reponds toujours|utilise toujours|tutoie-moi|vouvoie-moi|parle-moi en|j'aime bien|i prefer|always reply)\b/i },
    { category: 'project', re: /\b(?:je travaille sur|mon projet(?:\s+actuel)?|nous construisons|on developpe|i am working on|my project)\b/i },
    { category: 'fact', re: /\b(?:je m'appelle|j'habite|je suis\s+(?:developpeur|ingenieur|designer|etudiant|freelance|admin|directeur|architecte)|mon equipe|my name is|i live in)\b/i },
  ];

  const existingNorms = (existingItems || []).map((i) => normForDedup(i.text)).filter(Boolean);
  const suggestions = [];
  const sentences = raw.split(/(?<=[.!])\s+|\n+/).map((s) => s.trim()).filter((s) => s.length >= 8 && s.length <= 220);

  for (const s of sentences) {
    const sNorm = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const rule of rules) {
      if (!rule.re.test(sNorm)) continue;
      const dedupKey = normForDedup(s);
      const isDup = existingNorms.some((ex) => ex && (ex === dedupKey || ex.includes(dedupKey) || dedupKey.includes(ex)));
      if (isDup) break;
      if (suggestions.some((sg) => normForDedup(sg.text) === dedupKey)) break;
      suggestions.push({
        category: isTemp ? 'note' : rule.category,
        text: s.slice(0, MAX_TEXT_LEN),
        suggestedTtlDays: isTemp ? 7 : null,
      });
      break;
    }
    if (suggestions.length >= 2) break;
  }
  return suggestions;
}

function deleteMemoryItem(filePath, id) {
  const mem = loadMemory(filePath);
  const before = mem.items.length;
  mem.items = mem.items.filter((x) => x.id !== id);
  const saved = saveMemory(filePath, mem);
  return { ok: mem.items.length < before, memory: saved };
}

function clearMemory(filePath) {
  const mem = loadMemory(filePath);
  mem.items = [];
  const saved = saveMemory(filePath, mem);
  return { ok: true, memory: saved };
}

function setMemoryEnabled(filePath, enabled) {
  const mem = loadMemory(filePath);
  mem.enabled = Boolean(enabled);
  const saved = saveMemory(filePath, mem);
  return { ok: true, memory: saved };
}

function formatMemoryContext(memoryData, maxItems = 25, maxChars = 1800) {
  if (!memoryData || memoryData.enabled === false || !Array.isArray(memoryData.items) || !memoryData.items.length) {
    return '';
  }
  const catLabels = {
    preference: 'Préférence',
    fact: 'Fait',
    project: 'Projet',
    note: 'Note',
  };
  const lines = [];
  let total = 0;
  for (const item of memoryData.items.slice(0, maxItems)) {
    const safeText = String(item.text || '').replace(/<\/?user_memory>/gi, '').trim();
    if (!safeText) continue;
    const line = `- [${catLabels[item.category] || 'Note'}] ${safeText}`;
    if (total + line.length + 1 > maxChars) break;
    lines.push(line);
    total += line.length + 1;
  }
  if (!lines.length) return '';
  return `<user_memory>\nInformations locales enregistrées volontairement par l'utilisateur :\n${lines.join('\n')}\n</user_memory>`;
}

function syncMemoryToHermesSoul(soulPath, memoryData, baseStyleText = null) {
  if (!soulPath || !fs.existsSync(path.dirname(soulPath))) return false;
  let existing = '';
  if (baseStyleText !== null) {
    existing = String(baseStyleText);
  } else if (fs.existsSync(soulPath)) {
    existing = fs.readFileSync(soulPath, 'utf8');
  } else {
    return false;
  }

  const blockRe = new RegExp(
    `\\s*${MEMORY_START_TAG}[\\s\\S]*?${MEMORY_END_TAG}\\s*`,
    'g'
  );
  const stripped = existing.replace(blockRe, '\n').trimEnd();
  const memCtx = formatMemoryContext(memoryData);
  const updated = memCtx
    ? `${stripped}\n\n${MEMORY_START_TAG}\n${memCtx}\n${MEMORY_END_TAG}\n`
    : `${stripped}\n`;
  fs.writeFileSync(soulPath, updated, 'utf8');
  return true;
}

module.exports = {
  VALID_CATEGORIES,
  MEMORY_START_TAG,
  MEMORY_END_TAG,
  loadMemory,
  saveMemory,
  addMemoryItem,
  deleteMemoryItem,
  clearMemory,
  setMemoryEnabled,
  formatMemoryContext,
  syncMemoryToHermesSoul,
  extractMemorySuggestions,
};
