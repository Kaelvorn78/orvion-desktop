'use strict';

// Rank existing, reachable model targets. No downloads, network, environment
// mutations or model execution are initiated by the selector itself.
const { performance } = require('node:perf_hooks');
const GIB = 1024 ** 3;
const BENCHMARK_VERSION = 1;
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const MAX_RECORDS = 100;
const MAX_TARGETS = 200;
const BENCHMARK_CASES = Object.freeze([
  Object.freeze({ prompt: 'Écris les nombres entiers de 1 à 16 dans l’ordre, séparés par un espace, sans ponctuation ni commentaire.', expected: '1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16' }),
  Object.freeze({ prompt: 'Un panier contient 12 pommes. On en retire 5, puis on en ajoute 3. Donne uniquement le nombre final en chiffres.', expected: '10' }),
  Object.freeze({ prompt: 'Quelle est la valeur finale de x après les instructions Python suivantes ? x = 4; x = x * 3; x = x - 2. Réponds uniquement par le nombre.', expected: '10' }),
]);

const positive = (v) => typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
const nonNegative = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const round = (v) => Math.round(v * 100) / 100;

function classifyTask(task) {
  const s = String(task || '').slice(0, 1000).normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
  if (/^(critic|analyst|research|reasoning|complex|analysis|long|document|review)$/.test(s) || /\b(analyse[rz]?|raisonnement|compar[ez]|verifi[ez]|document[s]?|recherche|synthese|complexe)\b/.test(s)) return 'reasoning';
  if (/^(dev|code|coding|programming)$/.test(s) || /\b(code|programm[ea]\w*|javascript|python|typescript|debug|fonction)\b/.test(s)) return 'code';
  if (/^(fast|simple|sense|voice|router|classification)$/.test(s) || /^(bonjour|salut|merci|ouvre|heure|meteo)\b/.test(s)) return 'fast';
  if (/^(vision|image)$/.test(s)) return 'vision';
  return 'chat';
}

function useableGiB(hw = {}) {
  if (!hw || typeof hw !== 'object') hw = {};
  const total = positive(hw.totalRamGB);
  let free = nonNegative(hw.freeRamGB);
  if (total !== null && free !== null) free = Math.min(free, total);
  // Leave memory for the OS, other apps and model-runtime bookkeeping.
  const system = free === null ? null : Math.max(0, free - Math.max(1.5, (total || 0) * 0.1));
  const unified = hw.platform === 'darwin' && hw.arch === 'arm64' || hw.unifiedMemory === true;
  let discrete = null;
  // Never count WMI's capped estimate / integrated GPU as exact VRAM.
  if (!unified && hw.gpu && hw.gpu.exact === true && ['nvidia', 'amd', 'intel'].includes(hw.gpu.vendor)) {
    const totalMiB = positive(hw.gpu.totalMiB);
    const freeMiB = nonNegative(hw.gpu.freeMiB) ?? (totalMiB !== null && nonNegative(hw.gpu.usedMiB) !== null ? Math.max(0, totalMiB - hw.gpu.usedMiB) : null);
    const available = totalMiB !== null && freeMiB !== null ? Math.min(freeMiB, totalMiB) : null;
    if (available !== null) discrete = Math.max(0, available / 1024 - 0.75);
  }
  // A conservative independent fit; no adding unrelated RAM + VRAM amounts.
  const candidates = [system, discrete].filter((v) => v !== null);
  return { system, discrete, budget: candidates.length ? Math.max(...candidates) : null, unified };
}

function classifyEndpoint(baseUrl) {
  try {
    const url = new URL(baseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) return null;
    return { loopback: ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname) };
  } catch { return null; }
}

function metricFor(metrics, target, nowMs) {
  const m = metrics && Object.hasOwn(metrics, target.id) ? metrics[target.id] : null;
  if (!m || m.ok !== true || m.version !== BENCHMARK_VERSION) return null;
  if ((m.model && m.model !== target.model) || (m.engine && m.engine !== target.engine) || (m.digest && target.digest && m.digest !== target.digest)) return null;
  const ts = Date.parse(m.measuredAt);
  return Number.isFinite(ts) && ts <= nowMs && nowMs - ts <= MAX_AGE_MS ? m : null;
}

function buildProfile(task, target, headroom) {
  // The byte estimate is deliberately generous and merely a ceiling hint,
  // not a claim about a particular architecture's KV cache allocation.
  let contextTokens = task === 'fast' ? 2048 : task === 'reasoning' || task === 'code' ? 8192 : 4096;
  const maxTokens = task === 'fast' ? 256 : task === 'reasoning' || task === 'code' ? 1536 : 768;
  if (headroom === null) contextTokens = Math.min(contextTokens, 4096);
  else if (headroom < 1) contextTokens = Math.min(contextTokens, 2048);
  else if (headroom < 3) contextTokens = Math.min(contextTokens, 4096);
  const reportedLimit = positive(target.contextLength) ?? positive(target.contextTokens);
  if (reportedLimit !== null) contextTokens = Math.max(1, Math.min(Math.floor(reportedLimit), contextTokens));
  return { contextTokens, maxTokens: Math.min(maxTokens, Math.max(1, Math.floor(contextTokens / 2))), keepAlive: target.engine === 'ollama' ? '5m' : null };
}

/**
 * Return only eligible targets, ordered by explicit, explainable scores.
 * `hardware` is the current host snapshot; remote candidates use only their own
 * snapshot (if available). Targets are expected to be discovered and authorized
 * already by the calling application. An unmarked non-loopback target cannot
 * bypass the remote opt-in.
 */
function rankTargets(targets, { task, hardware = {}, metrics = {}, preferredId, allowRemote = false, nowMs = Date.now() } = {}) {
  const kind = classifyTask(task);
  const results = [];
  const seen = new Set();
  for (const target of (Array.isArray(targets) ? targets.slice(0, MAX_TARGETS) : [])) {
    if (!target || typeof target.id !== 'string' || !target.id || typeof target.model !== 'string' || !target.model || typeof target.baseUrl !== 'string') continue;
    if (seen.has(target.id) || target.available === false || target.installed === false || target.cloud === true) continue;
    // Ollama cloud model names cannot become a "local" optimization target.
    if (target.engine === 'ollama' && /(?:[-:]cloud)(?:$|[-:])/i.test(target.model)) continue;
    const endpoint = classifyEndpoint(target.baseUrl);
    if (!endpoint) continue;
    const remote = target.remote === true || !endpoint.loopback;
    // Mesh discovery must explicitly designate remote entries. A generic custom
    // endpoint must never become eligible just because Mesh has been enabled.
    if (remote && (allowRemote !== true || target.remote !== true || target.trusted === false)) continue;
    const hw = remote ? (target.hardware || {}) : hardware;
    const mem = useableGiB(hw);
    const size = positive(target.sizeBytes);
    const sizeGB = size === null ? null : size / GIB;
    const requiredGB = sizeGB === null ? null : sizeGB * 1.25;
    const isLoaded = target.loaded === true;
    // A loaded model does not need its weights to fit into *additional* free
    // memory, but still needs headroom for prompts. This avoids double-counting.
    // If accelerated memory is concretely too small, CPU fallback is allowed
    // only when the engine can actually do it (e.g. Ollama/llama.cpp).
    let budget = mem.budget;
    const device = String(target.device || '').toLowerCase();
    if (device === 'cpu') budget = mem.system;
    else if (device === 'gpu' || device === 'cuda' || target.engine === 'strata') budget = mem.unified ? mem.system : mem.discrete;
    else if (target.engine === 'mlx') budget = mem.system;
    if (target.engine === 'mlx' && hw.platform && (hw.platform !== 'darwin' || (hw.arch && hw.arch !== 'arm64'))) continue;
    const headroom = budget === null ? null : budget - (isLoaded ? 0 : (requiredGB || 0));
    if (!isLoaded && budget !== null && (budget < 0.5 || (requiredGB !== null && headroom < 0.5))) continue;
    const capabilities = Array.isArray(target.capabilities) ? target.capabilities.map((v) => String(v).toLowerCase()) : [];
    if (kind === 'vision' && !capabilities.some((v) => /vision|image|multimodal/.test(v))) continue;
    seen.add(target.id);
    let score = 45;
    const reasons = [];
    if (remote) { score -= 8; reasons.push('Nœud distant explicitement autorisé ; coût réseau possible.'); }
    else { score += 12; reasons.push('Traitement sur cette machine.'); }
    if (target.id === preferredId) { score += 7; reasons.push('Modèle actuellement préféré.'); }
    if (isLoaded) {
      score += 12;
      reasons.push('Modèle déjà chargé (évite un rechargement).');
      if (budget !== null && budget < 0.5) reasons.push('Mémoire déjà occupée par le serveur actif ; aucun rechargement requis.');
    }
    if (target.engine === 'mlx' && mem.unified && !remote) { score += 6; reasons.push('Moteur MLX natif Apple Silicon (préférence, pas mesure de vitesse).'); }
    if (sizeGB !== null && budget !== null && !isLoaded) {
      score += Math.min(7, Math.max(0, headroom / 2));
      reasons.push(`Marge mémoire estimée ${round(headroom)} Gio après les poids ; allocation réelle non garantie.`);
    } else if (sizeGB === null || budget === null) {
      score -= 5; reasons.push('Taille ou mémoire disponible non mesurée ; compatibilité non garantie.');
    }
    if (kind === 'fast' && sizeGB !== null) { score += clamp(12 - sizeGB, -8, 10); reasons.push('Favorise les poids légers pour les réponses simples.'); }
    if (kind === 'code' && capabilities.some((v) => /code|coding|programm/.test(v))) { score += 8; reasons.push('Capacité code déclarée.'); }
    if (kind === 'reasoning' && capabilities.some((v) => /reasoning|raisonnement|analyse/.test(v))) { score += 8; reasons.push('Capacité raisonnement déclarée.'); }
    const m = metricFor(metrics, target, nowMs);
    if (m) {
      if (nonNegative(m.quality) !== null) {
        score += (clamp(m.quality, 0, 1) - 0.5) * (kind === 'fast' ? 55 : 75);
        reasons.push(`Test de réponse simple : ${Math.round(clamp(m.quality, 0, 1) * 100)} % (pas un classement général de qualité).`);
      }
      if (positive(m.latencyMs) !== null) {
        score += clamp(12 - Math.log2(Math.max(0.25, m.latencyMs / 1000)) * 4, -15, 20);
        reasons.push(`Latence moyenne mesurée : ${Math.round(m.latencyMs)} ms.`);
      }
      if (positive(m.tokPerSec) !== null && m.throughputKind === 'end-to-end') {
        score += clamp(Math.log2(m.tokPerSec / 10) * 4, -10, 12);
        reasons.push(`Débit de bout en bout mesuré : ${round(m.tokPerSec)} jetons/s.`);
      }
    } else reasons.push('Aucun benchmark récent comparable ; vitesse et qualité inconnues.');
    if (hw.gpu && positive(hw.gpu.tempC) !== null && hw.gpu.tempC >= 85) { score -= 20; reasons.push('GPU déjà chaud (≥ 85 °C).'); }
    results.push({ ...target, remote, score: round(score), reasons, profile: buildProfile(kind, target, headroom), benchmark: m || null });
  }
  return results.sort((a, b) => b.score - a.score || a.id.localeCompare(b.id));
}

function fail(target, error, aborted = false) {
  return { ok: false, targetId: target?.id || '', version: BENCHMARK_VERSION, error, aborted };
}

function boundedGenerate(generate, target, request, signal) {
  // The adapter must honor the signal to actually release work on its engine.
  // Promise racing also ensures a defective adapter cannot hang this caller.
  if (signal.aborted) return Promise.reject(signal.reason || new Error('AbortError'));
  let onAbort;
  const cancellation = new Promise((_, reject) => {
    onAbort = () => reject(signal.reason || new Error('AbortError'));
    signal.addEventListener('abort', onAbort, { once: true });
  });
  return Promise.race([Promise.resolve().then(() => generate(target, request)), cancellation]).finally(() => signal.removeEventListener('abort', onAbort));
}

/** Run three fixed synthetic prompts sequentially; no user data is sent. */
async function benchmarkTarget(target, { signal, generate, timeoutMs = 90000 } = {}) {
  if (!target || typeof target.id !== 'string' || typeof generate !== 'function') return fail(target, 'Cible ou adaptateur de benchmark invalide.');
  const totalTimeout = Math.floor(clamp(positive(timeoutMs) || 90000, 50, 90000));
  const timeout = AbortSignal.timeout(totalTimeout);
  const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
  if (combined.aborted) return fail(target, 'Benchmark annulé.', true);
  let totalMs = 0;
  let passed = 0;
  let countedTokens = 0;
  let tokenSamples = 0;
  let totalTtft = 0;
  let ttftSamples = 0;
  const cases = [];
  for (const test of BENCHMARK_CASES) {
    const start = performance.now();
    try {
      const output = await boundedGenerate(generate, target, {
        messages: [{ role: 'user', content: test.prompt }],
        temperature: 0, maxTokens: 48, signal: combined,
      }, combined);
      const elapsedMs = Math.max(0.1, performance.now() - start);
      if (combined.aborted) return fail(target, signal?.aborted ? 'Benchmark annulé.' : 'Budget de temps du benchmark dépassé.', Boolean(signal?.aborted));
      const reply = typeof output === 'string' ? output : (output?.text ?? output?.reply ?? output?.content);
      if (output?.ok === false || typeof reply !== 'string' || !reply.trim() || reply.length > 20000) return fail(target, 'Le moteur n’a pas fourni de réponse exploitable.');
      // Strict exact-match after Unicode and surrounding whitespace normalization.
      const success = reply.trim().normalize('NFC') === test.expected;
      if (success) passed += 1;
      totalMs += elapsedMs;
      const n = positive(output?.completionTokens ?? output?.tokens);
      if (n !== null && Number.isInteger(n) && n <= 100000) { countedTokens += n; tokenSamples += 1; }
      const ttft = nonNegative(output?.ttftMs);
      if (ttft !== null && ttft <= elapsedMs + 50) { totalTtft += ttft; ttftSamples += 1; }
      cases.push({ passed: success, latencyMs: round(elapsedMs), completionTokens: n !== null && Number.isInteger(n) && n <= 100000 ? n : null });
    } catch (e) {
      if (combined.aborted) return fail(target, signal?.aborted ? 'Benchmark annulé.' : 'Budget de temps du benchmark dépassé.', Boolean(signal?.aborted));
      // Keep errors bounded and deliberately omit underlying URLs, tokens and prompts.
      return fail(target, 'Le moteur n’a pas terminé le benchmark.');
    }
  }
  return {
    ok: true, targetId: target.id, engine: String(target.engine || ''), model: String(target.model || ''), digest: typeof target.digest === 'string' ? target.digest.slice(0, 200) : null,
    version: BENCHMARK_VERSION, measuredAt: new Date().toISOString(), quality: round(passed / BENCHMARK_CASES.length),
    latencyMs: round(totalMs / BENCHMARK_CASES.length), elapsedMs: round(totalMs),
    // Real token counts only; chunk count / character approximation is not a measurement.
    tokPerSec: tokenSamples === BENCHMARK_CASES.length ? round(countedTokens / (totalMs / 1000)) : null,
    throughputKind: tokenSamples === BENCHMARK_CASES.length ? 'end-to-end' : null,
    completionTokens: tokenSamples === BENCHMARK_CASES.length ? countedTokens : null,
    ttftMs: ttftSamples === BENCHMARK_CASES.length ? round(totalTtft / ttftSamples) : null,
    cases,
  };
}

function recordBenchmark(metrics, result) {
  const entries = Object.entries(metrics && typeof metrics === 'object' && !Array.isArray(metrics) ? metrics : {}).filter(([key, m]) => key !== '__proto__' && key !== 'constructor' && key !== 'prototype' && m?.ok === true && m.version === BENCHMARK_VERSION && Number.isFinite(Date.parse(m.measuredAt)));
  const records = new Map(entries);
  if (result?.ok === true && result.version === BENCHMARK_VERSION && typeof result.targetId === 'string' && result.targetId.length <= 300 && !/^(?:__proto__|constructor|prototype)$/.test(result.targetId) && Number.isFinite(Date.parse(result.measuredAt))) {
    records.set(result.targetId, result);
  }
  return Object.fromEntries([...records.entries()].sort((a, b) => Date.parse(b[1].measuredAt) - Date.parse(a[1].measuredAt)).slice(0, MAX_RECORDS));
}

module.exports = { rankTargets, benchmarkTarget, recordBenchmark, classifyTask, BENCHMARK_VERSION };
