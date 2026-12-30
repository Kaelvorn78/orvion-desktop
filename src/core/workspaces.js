'use strict';

const fs = require('fs');
const path = require('path');

/**
 * Espaces / Profils isolés (Perso, Travail, Code, personnalisés).
 * Chaque espace possède sa propre mémoire longue et son propre index RAG local.
 * L'espace par défaut "perso" conserve directement les chemins historiques
 * %LOCALAPPDATA%\Orvion\memory.json et rag_index.json (zéro perte de données).
 */

const DEFAULT_WORKSPACES = [
  { id: 'perso', name: 'Perso', icon: '🏠', builtIn: true },
  { id: 'travail', name: 'Travail', icon: '💼', builtIn: true },
  { id: 'code', name: 'Code', icon: '💻', builtIn: true },
];

function sanitizeWorkspaceId(raw) {
  const clean = String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return clean || 'perso';
}

function listWorkspaces(config) {
  const custom = Array.isArray(config && config.workspaces) ? config.workspaces : [];
  const byId = new Map();
  for (const ws of DEFAULT_WORKSPACES) {
    byId.set(ws.id, { ...ws });
  }
  for (const item of custom) {
    if (!item || !item.id || !item.name) continue;
    const id = sanitizeWorkspaceId(item.id);
    if (!byId.has(id)) {
      byId.set(id, {
        id,
        name: String(item.name).trim().slice(0, 40),
        icon: String(item.icon || '📁').slice(0, 4),
        builtIn: false,
      });
    }
  }
  return [...byId.values()];
}

function getActiveWorkspace(config) {
  const list = listWorkspaces(config);
  const activeId = sanitizeWorkspaceId(config && config.activeWorkspaceId);
  return list.find((w) => w.id === activeId) || list[0];
}

function getWorkspacePaths(orvionDataDir, workspaceId) {
  const id = sanitizeWorkspaceId(workspaceId || 'perso');
  if (id === 'perso') {
    return {
      id: 'perso',
      dir: orvionDataDir,
      memoryFile: path.join(orvionDataDir, 'memory.json'),
      ragIndexFile: path.join(orvionDataDir, 'rag_index.json'),
      promptsFile: path.join(orvionDataDir, 'prompts.json'),
    };
  }
  const wsDir = path.join(orvionDataDir, 'workspaces', id);
  return {
    id,
    dir: wsDir,
    memoryFile: path.join(wsDir, 'memory.json'),
    ragIndexFile: path.join(wsDir, 'rag_index.json'),
    promptsFile: path.join(wsDir, 'prompts.json'),
  };
}

function createWorkspace(config, name, icon = '📁') {
  const cleanName = String(name || '').trim().slice(0, 40);
  if (!cleanName) return { ok: false, error: 'Nom d’espace vide.' };
  const id = sanitizeWorkspaceId(cleanName);
  const existing = listWorkspaces(config);
  if (existing.some((w) => w.id === id)) {
    return { ok: false, error: `L’espace « ${cleanName} » existe déjà.` };
  }
  const workspace = {
    id,
    name: cleanName,
    icon: String(icon || '📁').slice(0, 4),
    builtIn: false,
  };
  const custom = Array.isArray(config && config.workspaces) ? [...config.workspaces] : [];
  custom.push(workspace);
  return {
    ok: true,
    workspace,
    workspaces: custom,
    all: listWorkspaces({ ...(config || {}), workspaces: custom }),
  };
}

function deleteWorkspace(config, workspaceId) {
  const id = sanitizeWorkspaceId(workspaceId);
  if (id === 'perso' || DEFAULT_WORKSPACES.some((w) => w.id === id)) {
    return { ok: false, error: 'Les espaces par défaut ne peuvent pas être supprimés.' };
  }
  const custom = (Array.isArray(config && config.workspaces) ? config.workspaces : []).filter(
    (w) => sanitizeWorkspaceId(w && w.id) !== id
  );
  const nextActive = sanitizeWorkspaceId(config && config.activeWorkspaceId) === id
    ? 'perso'
    : sanitizeWorkspaceId(config && config.activeWorkspaceId);
  return {
    ok: true,
    workspaces: custom,
    activeWorkspaceId: nextActive,
    all: listWorkspaces({ ...(config || {}), workspaces: custom }),
  };
}

function writeActiveWorkspacePointer(orvionDataDir, ws, wsPaths) {
  const ptrPath = path.join(orvionDataDir, 'active_workspace.json');
  fs.mkdirSync(orvionDataDir, { recursive: true });
  const payload = {
    id: ws.id,
    name: ws.name,
    icon: ws.icon || '📁',
    memoryPath: wsPaths.memoryFile,
    ragPath: wsPaths.ragIndexFile,
    updatedAt: new Date().toISOString(),
  };
  fs.writeFileSync(ptrPath, JSON.stringify(payload, null, 2), 'utf8');
  return ptrPath;
}

module.exports = {
  DEFAULT_WORKSPACES,
  sanitizeWorkspaceId,
  listWorkspaces,
  getActiveWorkspace,
  getWorkspacePaths,
  createWorkspace,
  deleteWorkspace,
  writeActiveWorkspacePointer,
};
