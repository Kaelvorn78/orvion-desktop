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

function loadMemory(filePath) {
  try {
    if (!filePath || !fs.existsSync(filePath)) {
      return { enabled: true, items: [] };
    }
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    const items = Array.isArray(parsed.items)
      ? parsed.items
          .filter((x) => x && typeof x.text === 'string' && x.text.trim())
          .map((x) => ({
            id: String(x.id || crypto.randomUUID()),
            category: VALID_CATEGORIES.has(x.category) ? x.category : 'note',
            text: x.text.trim().slice(0, MAX_TEXT_LEN),
            createdAt: x.createdAt || new Date().toISOString(),
            updatedAt: x.updatedAt || x.createdAt || new Date().toISOString(),
          }))
      : [];
    return { enabled: parsed.enabled !== false, items: items.slice(0, MAX_ITEMS) };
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

function addMemoryItem(filePath, { category = 'fact', text = '' } = {}) {
  const cleanText = String(text || '').trim().replace(/\s+/g, ' ').slice(0, MAX_TEXT_LEN);
  if (!cleanText) return { ok: false, error: 'Le texte de mémoire est vide.' };
  const cleanCat = VALID_CATEGORIES.has(category) ? category : 'note';
  const mem = loadMemory(filePath);
  const now = new Date().toISOString();
  const item = {
    id: crypto.randomUUID(),
    category: cleanCat,
    text: cleanText,
    createdAt: now,
    updatedAt: now,
  };
  mem.items.unshift(item);
  const saved = saveMemory(filePath, mem);
  return { ok: true, item, memory: saved };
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
};
