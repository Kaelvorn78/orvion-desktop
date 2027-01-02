'use strict';

const assert = require('node:assert/strict');
const { rankTargets, benchmarkTarget, recordBenchmark, classifyTask, BENCHMARK_VERSION } = require('../src/core/autopilot');
const GiB = 1024 ** 3;
const mac = { platform: 'darwin', arch: 'arm64', totalRamGB: 36, freeRamGB: 32 };
const win = { platform: 'win32', arch: 'x64', totalRamGB: 32, freeRamGB: 6, gpu: { exact: true, vendor: 'nvidia', freeMiB: 12 * 1024, totalMiB: 16 * 1024 } };
const local = (id, size, extra = {}) => ({ id, label: id, model: id, engine: 'ollama', baseUrl: 'http://127.0.0.1:11434/v1', sizeBytes: size * GiB, ...extra });
const small = local('small', 4);
const big = local('big', 16);
const remote = local('remote', 5, { remote: true, baseUrl: 'http://100.64.1.2:11434/v1' });
const hiddenRemote = local('hiddenRemote', 1, { baseUrl: 'https://example.test/v1' });
const nowMs = Date.parse('2027-01-01T10:00:00Z');
const metric = (id, extra = {}) => ({ ok: true, version: BENCHMARK_VERSION, targetId: id, engine: 'ollama', model: id, measuredAt: new Date(nowMs - 1000).toISOString(), quality: 1, latencyMs: 200, tokPerSec: 20, ...extra });

assert.equal(classifyTask('Dev'), 'code');
assert.equal(classifyTask('analyse des documents'), 'reasoning');
assert.equal(classifyTask('Bonjour Orvi !'), 'fast');
assert.equal(rankTargets([big, small, remote, hiddenRemote], { hardware: mac, task: 'fast' })[0].id, small.id);
assert.equal(rankTargets([small, remote, hiddenRemote], { hardware: mac }).length, 1);
assert.equal(rankTargets([small, remote, hiddenRemote], { hardware: mac, allowRemote: true }).length, 2);
assert.equal(rankTargets([{ ...small, baseUrl: 'ftp://localhost' }], { hardware: mac }).length, 0);
assert.equal(rankTargets([{ ...small, baseUrl: 'http://user:pass@localhost:11434' }], { hardware: mac }).length, 0);
assert.equal(rankTargets([{ ...remote, trusted: false }], { allowRemote: true }).length, 0);
assert.equal(rankTargets([local('foo:cloud', 1)], { hardware: mac }).length, 0);
assert.equal(rankTargets([small, local('oversized', 30)], { hardware: mac }).length, 1);
assert.equal(rankTargets([local('huge-loaded', 25, { loaded:true })], { hardware: mac }).length, 1);
assert.equal(rankTargets([local('oversized', 12)], { hardware: win }).length, 0); // RAM + VRAM are not added.
assert.equal(rankTargets([small], { hardware: win }).length, 1);
assert.equal(rankTargets([local('strata', 11, {engine:'strata'})], { hardware: { ...win, totalRamGB: 64, freeRamGB: 55 } }).length, 0); // GPU-specific engine cannot silently count RAM.
const tightGpu = { platform: 'win32', arch: 'x64', totalRamGB: 32, freeRamGB: 2.5, gpu: { exact: true, vendor: 'nvidia', freeMiB: 400, totalMiB: 16384 } };
assert.equal(rankTargets([local('strata-unloaded', undefined, { engine: 'strata', sizeBytes: undefined })], { hardware: tightGpu }).length, 0);
assert.equal(rankTargets([local('strata-loaded', undefined, { engine: 'strata', loaded: true, sizeBytes: undefined })], { hardware: tightGpu }).length, 1);
assert.equal(rankTargets([local('mlx', 4, { engine: 'mlx' })], { hardware: win }).length, 0);
assert.equal(rankTargets([local('mlx', 4, { engine: 'mlx' })], { hardware: mac }).length, 1);
assert.equal(rankTargets([small, { ...big, loaded: true }], { task:'chat', hardware: mac })[0].id, big.id);
assert.equal(rankTargets([small, big], { task:'code', hardware:mac, metrics:{ small: metric('small', {quality: 0}), big: metric('big') }, nowMs })[0].id, big.id);
assert.equal(rankTargets([small], { hardware:mac, metrics:{small:metric('small', {measuredAt:'2026-10-01T00:00:00Z'})}, nowMs })[0].benchmark, null);
assert.equal(rankTargets([small], { task:'vision', hardware:mac }).length, 0);
assert.equal(rankTargets([{...small, capabilities:['multimodal']}], { task:'vision', hardware:mac }).length, 1);
assert.equal(rankTargets([{...small, contextLength: 1024}], {hardware:mac, task:'reasoning'})[0].profile.contextTokens, 1024);
assert.equal(rankTargets([{...small, sizeBytes: undefined}], {hardware:mac})[0].reasons.some((r) => /non mesurée/.test(r)), true);
assert.equal(rankTargets([{...remote, hardware: { totalRamGB: 2, freeRamGB: 1 }}], {hardware:mac, allowRemote:true}).length, 0);
assert.equal(rankTargets([small, {...small, loaded: true}], {hardware:mac}).length, 1);

async function run() {
  const answers = ['1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16', '10', '10'];
  const requests = [];
  const result = await benchmarkTarget(small, { generate: async (target, req) => {
    assert.equal(target, small);
    assert.equal(req.temperature, 0);
    assert.equal(req.maxTokens, 48);
    assert.equal(req.signal.aborted, false);
    assert.equal(req.messages.length, 1);
    requests.push(req);
    return {text:answers[requests.length-1], completionTokens: 2, ttftMs: 0.1};
  }});
  assert.equal(requests.length, 3);
  assert.equal(result.ok, true);
  assert.equal(result.quality, 1);
  assert.equal(result.completionTokens, 6);
  assert.ok(result.tokPerSec > 0);
  assert.equal(result.throughputKind, 'end-to-end');
  assert.equal(result.cases.length, 3);
  assert.equal(JSON.stringify(result).includes(answers[0]), false); // no prompt/response retention.
  const records = recordBenchmark({}, result);
  assert.equal(records[small.id], result);
  assert.equal(recordBenchmark(records, {ok:false, targetId:small.id})[small.id], result);
  const missingUsage = await benchmarkTarget(small, {generate: async () => ({text:'réponse inattendue'})});
  assert.equal(missingUsage.quality, 0);
  assert.equal(missingUsage.tokPerSec, null);
  assert.equal(missingUsage.ttftMs, null);
  assert.equal((await benchmarkTarget(small, {generate: async () => ({text:''})})).ok, false);
  const cancel = new AbortController(); cancel.abort();
  assert.equal((await benchmarkTarget(small, {signal:cancel.signal, generate: async () => { throw Error('must not be called'); }})).aborted, true);
  const cancelInFlight = new AbortController();
  setTimeout(() => cancelInFlight.abort(), 20);
  assert.equal((await benchmarkTarget(small, {signal:cancelInFlight.signal, generate: () => new Promise(()=>{})})).aborted, true);
  const keepAlive = setInterval(()=>{}, 1000); // Node's AbortSignal.timeout alone is unref'ed.
  try {
    const expired = await benchmarkTarget(small, {timeoutMs: 50, generate: () => new Promise(()=>{})});
    assert.equal(expired.ok, false);
    assert.equal(expired.aborted, false);
    assert.match(expired.error, /temps/);
  } finally { clearInterval(keepAlive); }
  console.log('Autopilot: sélection, budgets indépendants, cache, mesures et annulation validés.');
}
run().catch((err) => { console.error(err); process.exitCode = 1; });
