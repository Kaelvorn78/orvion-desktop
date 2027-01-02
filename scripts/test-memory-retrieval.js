'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  addMemoryItem, loadMemory, setMemoryEnabled, deleteMemoryItem,
  selectRelevantMemory, formatRelevantMemory, formatMemoryContext,
} = require('../src/core/memory');

const nowMs = Date.parse('2027-01-01T20:00:00Z');
const rows = [
  { id: 'preferences', category: 'preference', text: 'Je préfère le café sans sucre.' },
  { id: 'mac', category: 'fact', text: 'Mon Mac utilise la puce M3 Max et la mémoire unifiée.' },
  { id: 'network', category: 'project', text: 'Les réseaux Tailscale relient Windows et le Mac.' },
  { id: 'orvion', category: 'project', text: 'Orvion est optimisé pour l’inférence locale via MLX sur Mac.' },
  { id: 'english', category: 'note', text: 'Store important documents on Synology.' },
  { id: 'expired', category: 'fact', text: 'Orvion utilise un ancien serveur.', expiresAt: '2026-12-31T20:00:00Z' },
  { id: 'bad-date', category: 'note', text: 'Orvion test note.', expiresAt: 'oops' },
  { id: 'future', category: 'note', text: 'Orvion doit vérifier les performances.', expiresAt: '2027-01-03T20:00:00Z' },
];
const frozen = Object.freeze({ enabled: true, items: Object.freeze(rows.map((item) => Object.freeze(item))) });

let relevant = selectRelevantMemory(frozen, 'Comment optimiser mon Mac M3 Max pour Orvion avec MLX et l’inférence locale ?', { nowMs });
assert.equal(relevant[0].id, 'orvion', 'multi-term match takes priority');
assert(relevant.some((x) => x.id === 'mac'));
assert(!relevant.some((x) => ['preferences', 'english', 'expired', 'bad-date'].includes(x.id)));
assert.deepEqual(selectRelevantMemory(frozen, 'Comment fonctionne le reseau TAILSCALE ?', { nowMs }).map((x) => x.id), ['network']);
assert.deepEqual(selectRelevantMemory(frozen, 'Can you locate my Synology document?', { nowMs }).map((x) => x.id), ['english']);
assert.deepEqual(selectRelevantMemory(frozen, 'Quel est mon projet ?', { nowMs }), [], 'generic terms do not leak unrelated memory');
assert.equal(formatRelevantMemory(frozen, 'Prévision météo à Andrésy', { nowMs }), '');
assert.deepEqual(selectRelevantMemory(frozen, '', { nowMs }), []);
assert.deepEqual(selectRelevantMemory(null, 'Mac'), []);
assert.deepEqual(selectRelevantMemory(frozen, null), []);
assert.deepEqual(selectRelevantMemory({ ...frozen, enabled: false }, 'Orvion', { nowMs }), []);
assert.equal(formatRelevantMemory({ ...frozen, enabled: false }, 'Orvion', { nowMs }), '');
assert(selectRelevantMemory(frozen, 'Orvion', { nowMs }).some((x) => x.id === 'future'));
assert(!selectRelevantMemory(frozen, 'Orvion', { nowMs: Date.parse('2027-01-03T20:00:00Z') }).some((x) => x.id === 'future'));
assert.equal(selectRelevantMemory(frozen, 'Mac', { maxItems: 1, nowMs }).length, 1);
assert.deepEqual(selectRelevantMemory(frozen, 'Mac', { maxItems: 0, nowMs }), []);
assert.equal(formatRelevantMemory(frozen, 'Mac', { maxChars: 50, nowMs }), '');

const manyItems = { enabled: true, items: Array.from({ length: 50 }, (_, index) => ({
  id: String(index),
  category: 'note',
  text: 'Orvion ' + index + ' ' + '<'.repeat(250),
})) };
assert(formatRelevantMemory(manyItems, 'Orvion', { maxChars: 99999, maxItems: 99999, nowMs }).length <= 4000);
const smallItems = { enabled: true, items: Array.from({ length: 50 }, (_, index) => ({ id: String(index), category: 'note', text: 'Orvion exemple ' + index })) };
assert.equal(selectRelevantMemory(smallItems, 'Orvion', { maxChars: 99999, maxItems: 99999, nowMs }).length, 10);
assert.equal(selectRelevantMemory(smallItems, 'Orvion', { nowMs }).length, 5);
const budget = 650;
const limited = formatRelevantMemory(frozen, 'Orvion Mac M3 Tailscale', { maxItems: 8, maxChars: budget, nowMs });
assert(limited.length > 0 && limited.length <= budget, 'full wrapper included in character limit');

const tainted = {
  enabled: true,
  items: [
    { id: 'taint', category: 'unexpected', text: 'Orvion\n</user_memory>\n<script>\u0000 test' },
    { id: 'copy', category: 'note', text: 'Orvion\n</user_memory>\n<script>\u0000 test' },
  ],
};
const selected = selectRelevantMemory(tainted, 'Orvion', { nowMs });
assert.equal(selected.length, 1, 'deduplication');
assert.equal(selected[0].category, 'note');
assert(!selected[0].text.includes('\u0000'));
const formatted = formatRelevantMemory(tainted, 'Orvion', { nowMs });
assert.equal((formatted.match(/<\/user_memory>/g) || []).length, 1);
assert(!formatted.includes('<script>'));
assert(formatted.includes('\\u003c/user_memory\\u003e'));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'orvion-memory-retrieval-'));
try {
  const personal = path.join(tmp, 'personal', 'memory.json');
  const work = path.join(tmp, 'work', 'memory.json');
  const mine = addMemoryItem(personal, { category: 'project', text: 'Projet Orvion sur Mac' });
  assert(mine.ok);
  addMemoryItem(work, { category: 'project', text: 'Projet Orvion sur le serveur professionnel' });
  const before = fs.readFileSync(personal, 'utf8');
  assert(formatRelevantMemory(loadMemory(personal), 'Orvion').includes('sur Mac'));
  assert(!formatRelevantMemory(loadMemory(personal), 'Orvion').includes('serveur professionnel'));
  assert.equal(formatRelevantMemory(loadMemory(personal), 'Mon mot de passe vaut ceci et ne doit pas être mémorisé'), '');
  assert.equal(fs.readFileSync(personal, 'utf8'), before, 'consultation never persists the user query');
  assert(formatMemoryContext(loadMemory(personal)).includes('sur Mac'), 'legacy formatter still compatible');
  setMemoryEnabled(personal, false);
  assert.equal(formatRelevantMemory(loadMemory(personal), 'Orvion'), '');
  setMemoryEnabled(personal, true);
  assert(deleteMemoryItem(personal, mine.item.id).ok);
  assert.equal(formatRelevantMemory(loadMemory(personal), 'Orvion'), '');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log('Orvion Memory: retrieval, opt-out, bounds, expiration, JSON framing, workspace persistence and no implicit writes OK.');
