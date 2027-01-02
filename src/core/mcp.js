'use strict';

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

/**
 * Client MCP (Model Context Protocol) local & supervisé — pur Node.js JSON-RPC 2.0 stdio.
 * Protocole cible : 2024-11-05 · Zéro dépendance externe · Validation humaine obligatoire sur tools/call.
 */

const MCP_PROTOCOL_VERSION = '2024-11-05';
const MAX_TOOL_OUTPUT_CHARS = 12000;

const MCP_PRESETS = Object.freeze([
  {
    id: 'filesystem',
    label: 'Fichiers locaux (MCP Filesystem)',
    command: 'npx',
    args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\Users'],
    description: 'Lecture/écriture encadrée sur un dossier local choisi.',
  },
  {
    id: 'sqlite',
    label: 'Base SQLite locale',
    command: 'npx',
    args: ['-y', 'mcp-server-sqlite', '--db-path', 'C:\\chemin\\base.db'],
    description: 'Requêtes SQL locales supervisées sur un fichier .db.',
  },
  {
    id: 'git',
    label: 'Dépôt Git local',
    command: 'uvx',
    args: ['mcp-server-git', '--repository', 'C:\\chemin\\repo'],
    description: 'Inspection de commits, diff et branches Git locales.',
  },
  {
    id: 'obsidian',
    label: 'Coffre Obsidian',
    command: 'npx',
    args: ['-y', 'mcp-obsidian', 'C:\\chemin\\vault'],
    description: 'Recherche et lecture de notes Markdown dans un coffre Obsidian.',
  },
  {
    id: 'home-assistant',
    label: 'Home Assistant (Local)',
    command: 'npx',
    args: ['-y', '@jango-blockchained/homeassistant-mcp'],
    description: 'Pilotage domotique local supervisé (définir URL/token en env).',
  },
  {
    id: 'custom',
    label: 'Serveur MCP personnalisé (stdio)',
    command: 'node',
    args: ['serveur-mcp.js'],
    description: 'N’importe quel serveur MCP open-source compatible stdio JSON-RPC.',
  },
]);

function mcpFile(userDataDir) {
  return path.join(userDataDir, 'mcp_servers.json');
}

function sanitizeId(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function sanitizeArgs(rawArgs) {
  if (Array.isArray(rawArgs)) {
    return rawArgs.map((a) => String(a)).filter((a) => a.length > 0).slice(0, 32);
  }
  const str = String(rawArgs || '').trim();
  if (!str) return [];
  const matches = str.match(/"[^"]*"|'[^']*'|\S+/g) || [];
  return matches.map((m) => m.replace(/^['"]|['"]$/g, '')).filter(Boolean).slice(0, 32);
}

function sanitizeEnv(rawEnv) {
  if (!rawEnv || typeof rawEnv !== 'object' || Array.isArray(rawEnv)) return {};
  const out = {};
  for (const [k, v] of Object.entries(rawEnv)) {
    const key = String(k || '').trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    out[key] = String(v ?? '');
  }
  return out;
}

function loadMcpServers(userDataDir) {
  try {
    const file = mcpFile(userDataDir);
    if (!file || !fs.existsSync(file)) return [];
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s) => s && s.id && s.name && s.command)
      .map((s) => ({
        id: sanitizeId(s.id),
        name: String(s.name).trim().slice(0, 64),
        command: String(s.command).trim().slice(0, 260),
        args: sanitizeArgs(s.args),
        env: sanitizeEnv(s.env),
        enabled: s.enabled !== false,
      }));
  } catch {
    return [];
  }
}

function saveMcpServer(userDataDir, raw = {}) {
  const name = String(raw.name || '').trim().slice(0, 64);
  const command = String(raw.command || '').trim().slice(0, 260);
  if (!name) return { ok: false, error: 'Nom du serveur MCP requis.' };
  if (!command) return { ok: false, error: 'Commande exécutable requise.' };

  const id = sanitizeId(raw.id || name) || `mcp-${Date.now().toString(36)}`;
  const server = {
    id,
    name,
    command,
    args: sanitizeArgs(raw.args),
    env: sanitizeEnv(raw.env),
    enabled: raw.enabled !== false,
  };

  const list = loadMcpServers(userDataDir);
  const idx = list.findIndex((s) => s.id === id);
  if (idx >= 0) list[idx] = server;
  else list.push(server);

  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(mcpFile(userDataDir), JSON.stringify(list, null, 2), 'utf8');
  return { ok: true, server, servers: list };
}

function deleteMcpServer(userDataDir, id) {
  const target = sanitizeId(id);
  const list = loadMcpServers(userDataDir);
  const next = list.filter((s) => s.id !== target);
  if (next.length === list.length) return { ok: false, error: 'Serveur MCP introuvable.' };
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.writeFileSync(mcpFile(userDataDir), JSON.stringify(next, null, 2), 'utf8');
  return { ok: true, servers: next };
}

function isRegularFile(filePath) {
  try {
    return Boolean(filePath) && fs.existsSync(filePath) && fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function resolveMcpCommand(rawCommand, rawArgs, env = process.env, platform = process.platform) {
  const cmd = String(rawCommand || '').trim();
  const args = sanitizeArgs(rawArgs);
  if (!cmd) return { ok: false, error: 'Configuration MCP invalide.' };
  if (platform !== 'win32') return { ok: true, command: cmd, args };

  const pathVal = String((env && (env.PATH || env.Path)) || process.env.PATH || process.env.Path || '');
  const appData = String((env && env.APPDATA) || process.env.APPDATA || '');
  const progFiles = String((env && env.ProgramFiles) || process.env.ProgramFiles || 'C:\\Program Files');
  const searchDirs = [...new Set([
    ...pathVal.split(path.delimiter),
    appData ? path.join(appData, 'npm') : '',
    path.join(progFiles, 'nodejs'),
  ].map((d) => String(d || '').trim().replace(/^"|"$/g, '')).filter(Boolean))];

  const findInDirs = (names) => {
    for (const dir of searchDirs) {
      for (const name of names) {
        const candidate = path.join(dir, name);
        if (isRegularFile(candidate)) return candidate;
      }
    }
    return null;
  };
  const findNodeExe = (preferDir) => {
    if (preferDir) {
      const localNode = path.join(preferDir, 'node.exe');
      if (isRegularFile(localNode)) return localNode;
    }
    return findInDirs(['node.exe']);
  };

  const ext = path.extname(cmd).toLowerCase();
  const hasSep = cmd.includes('\\') || cmd.includes('/');
  const baseNoExt = ext ? path.basename(cmd, ext) : cmd;
  const batchErr = 'Les scripts batch (.cmd/.bat) arbitraires sont refusés pour éviter toute injection shell ; ciblez directement l’exécutable (.exe) ou le script Node/Python.';

  // 1. Built-in Node runners (npx / npm / corepack) -> invoke JS entry via node.exe (shell: false)
  const runnerRel = {
    npx: path.join('node_modules', 'npm', 'bin', 'npx-cli.js'),
    npm: path.join('node_modules', 'npm', 'bin', 'npm-cli.js'),
    corepack: path.join('node_modules', 'corepack', 'dist', 'corepack.js'),
  }[baseNoExt.toLowerCase()];
  if (runnerRel) {
    const nodeExe = findNodeExe(hasSep ? path.dirname(cmd) : null);
    const cliCandidates = [
      appData ? path.join(appData, 'npm', runnerRel) : '',
      nodeExe ? path.join(path.dirname(nodeExe), runnerRel) : '',
    ].filter(Boolean);
    const cliJs = cliCandidates.find(isRegularFile);
    if (nodeExe && cliJs) return { ok: true, command: nodeExe, args: [cliJs, ...args] };
  }

  // 2. Direct JS script path
  if (['.js', '.mjs', '.cjs'].includes(ext)) {
    const nodeExe = findNodeExe(null);
    if (nodeExe) return { ok: true, command: nodeExe, args: [cmd, ...args] };
  }

  // 3. Native .exe / .com binaries
  if (hasSep) {
    if (ext === '.exe' || ext === '.com') return { ok: true, command: cmd, args };
    if (!ext && isRegularFile(cmd + '.exe')) return { ok: true, command: cmd + '.exe', args };
    if (!ext && isRegularFile(cmd)) return { ok: true, command: cmd, args };
  } else {
    if (ext === '.exe' || ext === '.com') return { ok: true, command: findInDirs([cmd]) || cmd, args };
    if (!ext) {
      const exeFound = findInDirs([cmd + '.exe', cmd + '.com']);
      if (exeFound) return { ok: true, command: exeFound, args };
    }
  }

  // 4. Global npm/pnpm/yarn .cmd shim -> resolve JS entry strictly inside shim directory
  let cmdFile = null;
  if (hasSep) {
    if ((ext === '.cmd' || ext === '.bat') && isRegularFile(cmd)) cmdFile = cmd;
    else if (!ext && isRegularFile(cmd + '.cmd')) cmdFile = cmd + '.cmd';
  } else {
    if (ext === '.cmd' || ext === '.bat') cmdFile = findInDirs([cmd]);
    else if (!ext) cmdFile = findInDirs([cmd + '.cmd']);
  }

  if (cmdFile) {
    try {
      const lstat = fs.lstatSync(cmdFile);
      if (!lstat.isSymbolicLink() && lstat.isFile() && lstat.size <= 16384) {
        const content = fs.readFileSync(cmdFile, 'utf8');
        const match = content.match(/["']%(?:~?dp0%?)\\([^"'\r\n]+?\.(?:m|c)?js)["']/i);
        if (match) {
          const cmdDir = path.dirname(cmdFile);
          const jsTarget = path.resolve(cmdDir, match[1]);
          const rel = path.relative(cmdDir, jsTarget);
          const nodeExe = findNodeExe(cmdDir);
          if (nodeExe && rel && !rel.startsWith('..') && !path.isAbsolute(rel) && isRegularFile(jsTarget)) {
            return { ok: true, command: nodeExe, args: [jsTarget, ...args] };
          }
        }
      }
    } catch { /* fall through to fail-closed error */ }
    return { ok: false, error: batchErr };
  }

  if (ext === '.cmd' || ext === '.bat') return { ok: false, error: batchErr };
  return { ok: true, command: cmd, args };
}

function callMcpStdio(serverCfg, method, params = {}, timeoutMs = 15000, signal) {
  if(signal?.aborted)return Promise.resolve({ok:false,error:'Opération MCP annulée.'});
  if (!serverCfg || !serverCfg.command) {
    return Promise.resolve({ ok: false, error: 'Configuration MCP invalide.' });
  }
  return new Promise((resolve) => {
    let settled = false;
    let proc = null;
    let buffer = '';
    let stderrBuf = '';

    const finish = (res) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort',onAbort);
      if (proc && !proc.killed) {
        try { proc.kill(); } catch { /* ignore */ }
      }
      resolve(res);
    };

    const onAbort=()=>finish({ok:false,error:'Opération MCP interrompue.'});
    const timer = setTimeout(() => {
      finish({ ok: false, error: `Délai dépassé (${Math.round(timeoutMs / 1000)} s) pour le serveur MCP « ${serverCfg.name || serverCfg.command} ».` });
    }, timeoutMs);

    signal?.addEventListener('abort',onAbort,{once:true});
    if(signal?.aborted){onAbort();return;}
    try {
      const minimalEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>['PATH','PATHEXT','SYSTEMROOT','WINDIR','COMSPEC','HOME','USERPROFILE','APPDATA','LOCALAPPDATA','TEMP','TMP','TMPDIR','LANG','LC_ALL','XDG_CACHE_HOME','XDG_CONFIG_HOME'].includes(k.toUpperCase())));
      const spawnEnv={ ...minimalEnv, ...sanitizeEnv(serverCfg.env) };
      const resolved=resolveMcpCommand(serverCfg.command, serverCfg.args, spawnEnv);
      if(!resolved.ok){finish({ok:false,error:resolved.error});return;}
      proc = spawn(resolved.command, resolved.args, {
        windowsHide: true,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        env: spawnEnv,
      });
    } catch (err) {
      finish({ ok: false, error: `Impossible de lancer le serveur MCP : ${err.message}` });
      return;
    }

    const sendMsg = (obj) => {
      if (!proc || !proc.stdin || proc.stdin.destroyed) return;
      proc.stdin.write(`${JSON.stringify(obj)}\n`, 'utf8');
    };

    proc.on('error', (err) => {
      finish({ ok: false, error: `Erreur lancement MCP (${serverCfg.command}) : ${err.message}` });
    });

    proc.stderr.on('data', (d) => {
      if (stderrBuf.length < 2000) stderrBuf += d.toString('utf8');
    });

    proc.stdout.on('data', (chunk) => {
      buffer += chunk.toString('utf8');
      if(buffer.length>256*1024){finish({ok:false,error:'Réponse MCP trop volumineuse.'});return;}
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() || '';
      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('{')) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id === 1) {
          if (msg.error) {
            finish({ ok: false, error: msg.error.message || 'Échec initialize MCP.' });
            return;
          }
          sendMsg({ jsonrpc: '2.0', method: 'notifications/initialized', params: {} });
          sendMsg({ jsonrpc: '2.0', id: 2, method, params });
        } else if (msg.id === 2) {
          if (msg.error) {
            finish({ ok: false, error: msg.error.message || `Erreur MCP (${method}).` });
            return;
          }
          finish({ ok: true, result: msg.result || {} });
          return;
        }
      }
    });

    proc.on('close', (code) => {
      if (!settled) {
        const detail = stderrBuf.trim().slice(0, 260);
        finish({ ok: false, error: `Serveur MCP fermé (code ${code})${detail ? ` : ${detail}` : ''}.` });
      }
    });

    sendMsg({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: 'orvion-desktop', version: require('../../package.json').version },
      },
    });
  });
}

async function discoverMcpTools(serverCfg, timeoutMs = 30000, signal) {
  const res = await callMcpStdio(serverCfg, 'tools/list', {}, timeoutMs,signal);
  if (!res.ok) return res;
  const rawTools = Array.isArray(res.result && res.result.tools) ? res.result.tools : [];
  const tools = rawTools.map((t) => ({
    serverId: serverCfg.id,
    serverName: serverCfg.name,
    name: String(t.name || '').trim(),
    description: String(t.description || '').trim().slice(0, 240),
    inputSchema: t.inputSchema || { type: 'object', properties: {} },
  })).filter((t) => t.name);
  return { ok: true, serverId: serverCfg.id, serverName: serverCfg.name, tools };
}

function flattenMcpContent(result) {
  const content = Array.isArray(result && result.content) ? result.content : [];
  if (content.length) {
    return content
      .map((c) => {
        if (!c) return '';
        if (c.type === 'text' && typeof c.text === 'string') return c.text;
        return JSON.stringify(c);
      })
      .filter(Boolean)
      .join('\n')
      .slice(0, MAX_TOOL_OUTPUT_CHARS);
  }
  return JSON.stringify(result || {}).slice(0, MAX_TOOL_OUTPUT_CHARS);
}

async function invokeMcpTool(serverCfg, toolName, argsObj = {}, approved = false, timeoutMs = 20000,signal) {
  if (approved !== true) {
    return { ok: false, error: 'Validation humaine obligatoire avant exécution d’un outil MCP.' };
  }
  const cleanTool = String(toolName || '').trim();
  if (!cleanTool) return { ok: false, error: 'Nom d’outil MCP manquant.' };
  const safeArgs = argsObj && typeof argsObj === 'object' && !Array.isArray(argsObj) ? argsObj : {};
  const res = await callMcpStdio(serverCfg, 'tools/call', { name: cleanTool, arguments: safeArgs }, timeoutMs,signal);
  if (!res.ok) return res;
  return {
    ok: !Boolean(res.result && res.result.isError),
    toolName: cleanTool,
    serverId: serverCfg.id,
    output: flattenMcpContent(res.result),
    raw: res.result,
  };
}

module.exports = {
  MCP_PROTOCOL_VERSION,
  MCP_PRESETS,
  loadMcpServers,
  saveMcpServer,
  deleteMcpServer,
  callMcpStdio,
  resolveMcpCommand,
  discoverMcpTools,
  invokeMcpTool,
  flattenMcpContent,
};
