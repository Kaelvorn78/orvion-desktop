'use strict';

const http = require('node:http');
const https = require('node:https');
const { performance } = require('node:perf_hooks');

const ENGINES = new Set(['ollama', 'mlx', 'strata', 'openai-local', 'lmstudio']);
const MAX_NODES = 8;
const MAX_MODELS = 100;
const MAX_BODY_BYTES = 2 * 1024 * 1024;
const MAX_INPUT_BYTES = 128 * 1024;
const MAX_REPLY_BYTES = 128 * 1024;

function validModel(name) {
  // Names are opaque JSON fields, never substituted into request paths.
  // Reject Ollama's named cloud variants as well as unsafe/pathological data.
  return typeof name === 'string' &&
    /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,191}$/.test(name) &&
    !/(?:^|[-:/.])cloud(?:$|[-:/.])/i.test(name);
}

function normalizeEndpoint(raw) {
  // Parse canonical literal addresses before WHATWG URL can normalize octal,
  // shortened or mixed-base IPv4 representations. Never resolve hostnames.
  if (typeof raw !== 'string' || raw.length > 128) throw new Error('Adresse littérale requise.');
  const match = /^(https?):\/\/(\d{1,3}(?:\.\d{1,3}){3}|\[::1\])(?::([1-9]\d{0,4}))?(?:\/v1\/?|\/)?$/.exec(raw.trim());
  if (!match) throw new Error('Utilisez une adresse IPv4 littérale ou [::1], sans identifiants, chemin ni paramètres.');
  const [, protocol, host, portString] = match;
  const port = portString ? Number(portString) : protocol === 'https' ? 443 : 80;
  if (port > 65535) throw new Error('Port invalide.');
  let local = host === '[::1]';
  let tailnet = false;
  if (!local) {
    const words = host.split('.');
    const parts = words.map(Number);
    if (parts.some((n, i) => n > 255 || String(n) !== words[i])) throw new Error('Adresse IPv4 non canonique.');
    local = host === '127.0.0.1';
    tailnet = parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
  }
  if (!local && !tailnet) throw new Error('Seules les adresses de boucle locale et la plage Tailscale 100.64.0.0/10 sont autorisées.');
  const origin = `${protocol}://${host}:${port}`;
  return { origin, baseUrl: origin + '/v1', host, port, protocol, remote: !local };
}

function normalizeNodes(raw) {
  if (!Array.isArray(raw)) return { ok: false, nodes: [], errors: ['La liste des nœuds est invalide.'] };
  const errors = [];
  const nodes = [];
  const seenIds = new Set();
  const seenEndpoints = new Set();
  if (raw.length > MAX_NODES) errors.push(`Maximum ${MAX_NODES} nœuds.`);
  raw.slice(0, MAX_NODES).forEach((input, index) => {
    try {
      if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('Nœud invalide.');
      const engine = input.engine;
      if (!ENGINES.has(engine)) throw new Error('Moteur local non pris en charge.');
      const endpoint = normalizeEndpoint(input.baseUrl);
      const id = input.id === undefined ? `node-${index + 1}` : input.id;
      if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,48}$/.test(id)) throw new Error('ID de nœud invalide.');
      const label = typeof input.label === 'string' && input.label.trim()
        ? input.label.replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, 64) : id;
      if (seenIds.has(id)) throw new Error('ID de nœud en double.');
      if (seenEndpoints.has(endpoint.baseUrl)) throw new Error('Point de terminaison en double.');
      seenIds.add(id);
      seenEndpoints.add(endpoint.baseUrl);
      nodes.push({
        id, label, engine, baseUrl: endpoint.baseUrl,
        enabled: input.enabled === true || (!endpoint.remote && input.enabled !== false),
        remote: endpoint.remote,
        ...(endpoint.remote && endpoint.protocol === 'http'
          ? { warning: 'HTTP : utilisez uniquement votre réseau Tailscale privé et ses ACL.' } : {}),
      });
    } catch (error) {
      errors.push(`Nœud ${index + 1} : ${error.message}`);
    }
  });
  return { ok: errors.length === 0, nodes, errors };
}

function checkAbort(signal) {
  if (signal && signal.aborted) {
    const error = new Error('Opération annulée.');
    error.name = 'AbortError';
    throw error;
  }
}

function clampTimeout(value, fallback, upper) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.max(50, Math.min(upper, Math.trunc(value))) : fallback;
}

/**
 * Literal-IP direct HTTP(S), without redirects, DNS, a shared proxy agent,
 * automatic retries, cookies, or credentials. TLS certificate validation
 * stays enabled. A single absolute deadline covers headers and body.
 */
function requestJson(endpoint, suffix, { body, signal, timeoutMs = 3000 } = {}) {
  const validPaths = new Set(['/api/tags', '/api/ps', '/v1/models', '/api/chat', '/v1/chat/completions']);
  if (!validPaths.has(suffix)) return Promise.reject(new Error('Route non autorisée.'));
  checkAbort(signal);
  const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
  if (payload && payload.length > MAX_INPUT_BYTES) return Promise.reject(new Error('Entrée trop volumineuse.'));
  return new Promise((resolve, reject) => {
    let settled = false;
    let req;
    let timer;
    function cleanup() {
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
    }
    function finish(err, value) {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) {
        if (req) req.destroy();
        reject(err);
      } else resolve(value);
    }
    function onAbort() {
      const error = new Error('Opération annulée.');
      error.name = 'AbortError';
      finish(error);
    }
    const client = endpoint.protocol === 'https' ? https : http;
    try {
      req = client.request({
        hostname: endpoint.host === '[::1]' ? '::1' : endpoint.host,
        port: endpoint.port, path: suffix,
        method: payload ? 'POST' : 'GET',
        agent: false, // no proxy or shared/global connection agent
        ...(endpoint.protocol === 'https' ? { rejectUnauthorized: true } : {}),
        headers: {
          Accept: 'application/json',
          'Accept-Encoding': 'identity',
          ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': payload.length } : {}),
        },
      }, (res) => {
        if (settled) { res.destroy(); return; }
        if (res.statusCode < 200 || res.statusCode >= 300) {
          res.destroy();
          finish(new Error(`Réponse HTTP ${res.statusCode || 'invalide'} (aucune redirection suivie).`));
          return;
        }
        if (Number(res.headers['content-length'] || 0) > MAX_BODY_BYTES ||
            (res.headers['content-encoding'] && res.headers['content-encoding'] !== 'identity')) {
          res.destroy();
          finish(new Error('Réponse trop volumineuse ou encodage inattendu.'));
          return;
        }
        let length = 0;
        const chunks = [];
        res.on('data', chunk => {
          length += chunk.length;
          if (length > MAX_BODY_BYTES) {
            finish(new Error('Réponse trop volumineuse.'));
            res.destroy();
          } else chunks.push(chunk);
        });
        res.on('error', () => finish(new Error('Réponse du nœud interrompue.')));
        res.on('aborted', () => finish(new Error('Réponse du nœud interrompue.')));
        res.on('end', () => {
          if (settled) return;
          try { finish(null, JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
          catch { finish(new Error('Réponse JSON invalide.')); }
        });
      });
      // Do not leak backend response bodies nor URLs/credentials into logs.
      req.on('error', () => finish(new Error('Nœud inaccessible ou connexion refusée (vérifiez également le certificat TLS).')));
      timer = setTimeout(() => finish(new Error('Délai du nœud dépassé.')), timeoutMs);
      if (signal) {
        signal.addEventListener('abort', onAbort, { once: true });
        if (signal.aborted) { onAbort(); return; }
      }
      req.end(payload || undefined);
    } catch {
      finish(new Error('Impossible de contacter le nœud.'));
    }
  });
}

function allowedRemote(endpoint, options) {
  return !endpoint.remote || (options.allowRemote === true && options.offlineStrict !== true);
}

function cloudMetadata(m) {
  return Boolean(m.remote_host || m.remote_model || m.remoteHost || m.remoteModel ||
    m.cloud === true || m.source === 'cloud' || m.details?.format === 'cloud');
}

function safeSize(value) {
  return Number.isSafeInteger(value) && value > 0 && value <= 16 * 1024 ** 4 ? value : undefined;
}

function safeContext(value) {
  return Number.isSafeInteger(value) && value >= 256 && value <= 2097152 ? value : undefined;
}

function sanitizeNames(rows, ollama) {
  if (!Array.isArray(rows)) throw new Error('Catalogue de modèles invalide.');
  const seen = new Set();
  const models = [];
  for (const row of rows.slice(0, MAX_MODELS * 2)) {
    if (!row || typeof row !== 'object' || cloudMetadata(row)) continue;
    const name = ollama ? row.name || row.model : row.id;
    if (!validModel(name) || seen.has(name)) continue;
    // Ollama cloud catalog entries have no local model bytes; only accept
    // models with verified positive footprint in the local tags response.
    const sizeBytes = safeSize(ollama ? row.size : row.sizeBytes);
    if (ollama && !sizeBytes) continue;
    seen.add(name);
    const digest = typeof row.digest === 'string' && /^(?:sha256:)?[a-f0-9]{64}$/i.test(row.digest)
      ? row.digest.replace(/^sha256:/i, '').toLowerCase() : undefined;
    const isLoaded = !ollama && (row.status?.value === 'loaded' || row.loaded === true);
    const contextLength = !ollama ? safeContext(row.context_length ?? row.max_model_len) : undefined;
    models.push({
      name,
      ...(sizeBytes ? { sizeBytes } : {}),
      ...(digest ? { digest } : {}),
      ...(isLoaded ? { loaded: true } : {}),
      ...(contextLength ? { contextLength } : {}),
    });
    if (models.length >= MAX_MODELS) break;
  }
  return models;
}

async function discoverNodes(rawNodes, options = {}) {
  checkAbort(options.signal);
  const { nodes, errors } = normalizeNodes(rawNodes);
  const transport = options.requestJson || requestJson; // dependency injection for tests; main never accepts a renderer transport.
  const timeoutMs = clampTimeout(options.timeoutMs, 3000, 8000);
  const reports = new Array(nodes.length);
  const byIndex = new Array(nodes.length);
  let next = 0;
  async function worker() {
    while (next < nodes.length) {
      checkAbort(options.signal);
      const index = next++;
      const node = nodes[index];
      byIndex[index] = [];
      const endpoint = normalizeEndpoint(node.baseUrl);
      if (!node.enabled || !allowedRemote(endpoint, options)) {
        reports[index] = { ...node, status: 'blocked', modelCount: 0 };
        continue;
      }
      try {
        const ollama = node.engine === 'ollama';
        const data = await transport(endpoint, ollama ? '/api/tags' : '/v1/models', { signal: options.signal, timeoutMs });
        const models = sanitizeNames(ollama ? data?.models : data?.data, ollama);
        let loaded;
        if (ollama && models.length) {
          try {
            const ps = await transport(endpoint, '/api/ps', { signal: options.signal, timeoutMs });
            if (Array.isArray(ps?.models)) {
              loaded = new Set(ps.models.slice(0, MAX_MODELS * 2).filter(m => m && !cloudMetadata(m))
                .map(m => m.name || m.model).filter(validModel));
            }
          } catch (error) { checkAbort(options.signal); }
        }
        checkAbort(options.signal);
        byIndex[index] = models.map(m => ({
          id: `${node.id}:${m.name}`, label: `${node.label} · ${m.name}`,
          engine: node.engine, baseUrl: node.baseUrl, model: m.name,
          remote: endpoint.remote, configuredNodeId: node.id,
          // All adapters on a host compete for the same machine's resources.
          nodeId: endpoint.remote ? endpoint.host : 'local',
          resourceId: endpoint.remote ? endpoint.host : 'local',
          ...(m.sizeBytes ? { sizeBytes: m.sizeBytes } : {}),
          ...(m.digest ? { digest: m.digest } : {}),
          ...(loaded ? { loaded: loaded.has(m.name) } : m.loaded ? { loaded: true } : {}),
          ...(m.contextLength ? { contextLength: m.contextLength } : {}),
        }));
        reports[index] = { ...node, status: 'online', modelCount: models.length };
      } catch (error) {
        checkAbort(options.signal);
        reports[index] = { ...node, status: 'offline', modelCount: 0, error: String(error.message || 'Nœud indisponible.').slice(0, 180) };
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(3, nodes.length) }, worker));
  checkAbort(options.signal);
  return { targets: byIndex.flat(), nodes: reports, errors };
}

function formatMessages(raw) {
  if (!Array.isArray(raw) || !raw.length || raw.length > 64) throw new Error('Historique invalide ou trop long.');
  const allowedRoles = new Set(['system', 'user', 'assistant']);
  let bytes = 0;
  const messages = raw.map(m => {
    if (!m || !allowedRoles.has(m.role) || typeof m.content !== 'string') throw new Error('Message texte invalide.');
    bytes += Buffer.byteLength(m.content, 'utf8');
    if (bytes > MAX_INPUT_BYTES - 8192) throw new Error('Historique trop volumineux.');
    return { role: m.role, content: m.content };
  });
  return messages;
}

function requestedFormat(format) {
  if (format === undefined || format === null || format === '' || format === 'text') return undefined;
  if (format === 'json' || format === 'json_object') return 'json';
  if (!format || typeof format !== 'object' || Array.isArray(format)) throw new Error('Format de sortie invalide.');
  // Model output validation remains the caller's responsibility. Limit schema size.
  const serialized = JSON.stringify(format);
  if (!serialized || Buffer.byteLength(serialized, 'utf8') > 8192) throw new Error('Schéma JSON trop volumineux.');
  return JSON.parse(serialized);
}

function finiteNonNegative(n) { return Number.isFinite(n) && n >= 0 ? n : undefined; }

async function generate(target, options = {}) {
  checkAbort(options.signal);
  if (!target || !ENGINES.has(target.engine) || !validModel(target.model)) throw new Error('Cible locale invalide.');
  const endpoint = normalizeEndpoint(target.baseUrl);
  if (target.remote !== undefined && target.remote !== endpoint.remote) throw new Error('Cible incohérente.');
  if (!allowedRemote(endpoint, options)) throw new Error('Partage vers le nœud distant non autorisé (ou mode hors ligne strict).');
  const messages = formatMessages(options.messages);
  const maxTokens = typeof options.maxTokens === 'number' && Number.isFinite(options.maxTokens)
    ? Math.max(1, Math.min(4096, Math.floor(options.maxTokens))) : 512;
  const format = requestedFormat(options.format);
  const contextTokens = typeof options.contextTokens === 'number' && Number.isFinite(options.contextTokens)
    ? Math.max(512, Math.min(32768, Math.floor(options.contextTokens))) : 8192;
  const keepAlive = typeof options.keepAlive === 'number' && Number.isFinite(options.keepAlive)
    ? Math.max(0, Math.min(900, Math.floor(options.keepAlive))) : '5m';
  const temperature = typeof options.temperature === 'number' && Number.isFinite(options.temperature)
    ? Math.max(0, Math.min(2, options.temperature)) : undefined;
  const ollama = target.engine === 'ollama';
  const transport = options.requestJson || requestJson;
  const timeoutMs = clampTimeout(options.timeoutMs, 90000, 120000);
  const start = performance.now();
  // Native Ollama provides accurate token counts and model-residency controls.
  // No tool calls, remote options, shell commands, or autonomous execution.
  const body = ollama ? {
    model: target.model, messages, stream: false, keep_alive: keepAlive,
    options: {
      num_predict: maxTokens, num_ctx: contextTokens,
      ...(temperature === undefined ? {} : { temperature }),
    },
    ...(options.think === false ? { think: false } : {}),
    ...(format ? { format } : {}),
  } : {
    model: target.model, messages, stream: false, max_tokens: maxTokens,
    ...(temperature === undefined ? {} : { temperature }),
    ...(options.think === false && target.engine === 'strata' ? { chat_template_kwargs: { enable_thinking: false } } : {}),
    ...(format ? { response_format: { type: 'json_object' } } : {}),
  };
  const data = await transport(endpoint, ollama ? '/api/chat' : '/v1/chat/completions', { body, signal: options.signal, timeoutMs });
  checkAbort(options.signal);
  const text = ollama ? data?.message?.content : data?.choices?.[0]?.message?.content;
  if (typeof text !== 'string' || !text.trim()) throw new Error('Le modèle n’a produit aucun texte exploitable.');
  if (Buffer.byteLength(text, 'utf8') > MAX_REPLY_BYTES) throw new Error('Réponse du modèle trop volumineuse.');
  const durationMs = Math.max(0, performance.now() - start);
  const outputTokens = finiteNonNegative(ollama ? data.eval_count : data.usage?.completion_tokens);
  const inputTokens = finiteNonNegative(ollama ? data.prompt_eval_count : data.usage?.prompt_tokens);
  const evalDurationNs = ollama ? finiteNonNegative(data.eval_duration) : undefined;
  const metrics = {
    durationMs,
    ...(inputTokens === undefined ? {} : { inputTokens }),
    ...(outputTokens === undefined ? {} : { outputTokens, completionTokens: outputTokens }),
    ...(evalDurationNs === undefined ? {} : { evalDurationNs }),
    ...(outputTokens !== undefined && evalDurationNs > 0 ? { tokensPerSecond: outputTokens / (evalDurationNs / 1e9) } : {}),
    ...(ollama && finiteNonNegative(data.load_duration) !== undefined ? { loadDurationMs: data.load_duration / 1e6 } : {}),
  };
  return { text, metrics, ...(outputTokens === undefined ? {} : { completionTokens: outputTokens }), ...(evalDurationNs === undefined ? {} : { evalDurationNs }) };
}

module.exports = { normalizeEndpoint, normalizeNodes, discoverNodes, generate };
