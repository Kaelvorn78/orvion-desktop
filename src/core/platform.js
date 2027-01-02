'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

// The Dock launcher does not inherit the user's interactive shell PATH.
function macExecutable(name, env = process.env, home = os.homedir()) {
  const candidates = [
    ...(name === 'ollama' ? ['/Applications/Ollama.app/Contents/Resources/ollama'] : []),
    path.join(home, '.local', 'bin', name),
    path.join(home, '.hermes', 'bin', name),
    '/opt/homebrew/bin/' + name,
    '/usr/local/bin/' + name,
    '/usr/bin/' + name,
    ...(env.PATH || '').split(path.delimiter).filter(Boolean).map(dir => path.join(dir, name)),
  ];
  return candidates.find(file => {
    try { fs.accessSync(file, fs.constants.X_OK); return fs.statSync(file).isFile(); }
    catch { return false; }
  }) || candidates[0];
}

function macDataRoot(home = os.homedir(), env = process.env) {
  return env.ORVION_DATA_DIR || path.posix.join(home, 'Library', 'Application Support', 'Orvion');
}

function venvPython(dir, platform = process.platform) {
  return platform === 'win32' ? path.join(dir, 'Scripts', 'python.exe') : path.join(dir, 'bin', 'python');
}

// Deliberately reserve OS/Sense/KV headroom; not a claim about actual GPU free memory.
function appleMemoryBudget(totalRamGB) {
  const total = Math.max(0, Number(totalRamGB) || 0);
  return Math.max(0, Math.floor(total - Math.max(6, total * 0.25)));
}

module.exports = { macExecutable, macDataRoot, venvPython, appleMemoryBudget };
