'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Lecture / ecriture ciblee et securisee de hermes\.env (ne renvoie jamais les secrets au renderer).
 */

const SECRET_KEYS = [
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_ALLOWED_USERS',
  'CALENDAR_ICS_GOOGLE',
  'CALENDAR_ICS_ICLOUD',
  'CALENDAR_ICS_OUTLOOK',
  'CALENDAR_ICS_AUTRE',
  'CALENDAR_ICS_EXTRA',
  'OPENAI_API_KEY',
];

function parseEnvFile(envPath) {
  const values = {};
  if (!fs.existsSync(envPath)) return values;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const raw of lines) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || !line.includes('=')) continue;
    const idx = line.indexOf('=');
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    values[key] = val;
  }
  return values;
}

function getEnvStatus(envPath) {
  const vals = parseEnvFile(envPath);
  const status = {};
  for (const key of SECRET_KEYS) {
    const v = vals[key] || '';
    let valid = v.length > 0;
    if (key === 'TELEGRAM_BOT_TOKEN' && v) {
      valid = /^\d{6,15}:[A-Za-z0-9_-]{30,}$/.test(v);
    } else if (key === 'TELEGRAM_ALLOWED_USERS' && v) {
      valid = /^\d+(\s*,\s*\d+)*$/.test(v);
    } else if (key.startsWith('CALENDAR_ICS_') && key !== 'CALENDAR_ICS_EXTRA' && v) {
      valid = /^(https?:\/\/|webcal:\/\/|[A-Za-z]:\\)/i.test(v);
    }
    status[key] = { configured: v.length > 0, valid };
  }
  return status;
}

function updateEnvKeys(envPath, updates) {
  fs.mkdirSync(path.dirname(envPath), { recursive: true });
  let lines = [];
  if (fs.existsSync(envPath)) {
    lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  }
  const remaining = new Map();
  for (const [k, v] of Object.entries(updates)) {
    if (!SECRET_KEYS.includes(k)) continue;
    if (typeof v !== 'string') continue;
    // Empty string skips unless explicit clear requested via null? Here keep trim clean
    remaining.set(k, v.trim());
  }

  const next = lines.map((raw) => {
    const trimmed = raw.trim();
    if (!trimmed || trimmed.startsWith('#') || !trimmed.includes('=')) return raw;
    const idx = raw.indexOf('=');
    const k = raw.slice(0, idx).trim();
    if (remaining.has(k)) {
      const val = remaining.get(k);
      remaining.delete(k);
      return `${k}=${val}`;
    }
    return raw;
  });

  if (remaining.size > 0) {
    if (next.length && next[next.length - 1] !== '') next.push('');
    for (const [k, val] of remaining.entries()) {
      next.push(`${k}=${val}`);
    }
  }
  fs.writeFileSync(envPath, next.join('\r\n') + '\r\n', 'utf8');
  return getEnvStatus(envPath);
}

function getEnvSecret(envPath, key) {
  const vals = parseEnvFile(envPath);
  return vals[key] || '';
}

module.exports = {
  SECRET_KEYS,
  parseEnvFile,
  getEnvStatus,
  updateEnvKeys,
  getEnvSecret,
};
