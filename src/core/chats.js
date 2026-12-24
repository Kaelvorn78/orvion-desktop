'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function chatsFile(userDataDir) {
  return path.join(userDataDir, 'chats.json');
}

function loadChats(userDataDir) {
  const file = chatsFile(userDataDir);
  try {
    if (!fs.existsSync(file)) return [];
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

function saveChats(userDataDir, chats) {
  fs.mkdirSync(userDataDir, { recursive: true });
  // Cap total stored chats cleanly to avoid unbounded growth
  const trimmed = chats.slice(0, 60);
  fs.writeFileSync(chatsFile(userDataDir), JSON.stringify(trimmed, null, 2), 'utf8');
  return trimmed;
}

function upsertChat(userDataDir, chat) {
  const chats = loadChats(userDataDir);
  const id = chat.id || crypto.randomUUID();
  const title = String(chat.title || 'Nouvelle discussion').slice(0, 80);
  const messages = Array.isArray(chat.messages) ? chat.messages.slice(-100) : [];
  const entry = {
    id,
    title,
    model: String(chat.model || ''),
    updatedAt: new Date().toISOString(),
    messages,
  };
  const idx = chats.findIndex((c) => c.id === id);
  if (idx >= 0) chats.splice(idx, 1);
  chats.unshift(entry);
  saveChats(userDataDir, chats);
  return entry;
}

function deleteChat(userDataDir, id) {
  const chats = loadChats(userDataDir).filter((c) => c.id !== id);
  return saveChats(userDataDir, chats);
}

module.exports = {
  loadChats,
  saveChats,
  upsertChat,
  deleteChat,
};
