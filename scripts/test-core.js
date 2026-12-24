'use strict';

const assert = require('assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

const { detectHardware, classifyHardwareTier } = require('../src/core/hardware');
const { getRecommendations } = require('../src/core/catalog');
const { redactSecrets, getDefaultPaths, loadConfig, saveConfig } = require('../src/core/config');
const { getEnvStatus, updateEnvKeys } = require('../src/core/env_store');
const { upsertChat, loadChats, deleteChat } = require('../src/core/chats');

async function main() {
  // 1. Hardware tiers across diverse PCs
  const cpuOnly = classifyHardwareTier({ gpu: null, totalRamGB: 16 });
  assert.strictEqual(cpuOnly.id, 'cpu-light');

  const mid8 = classifyHardwareTier({ gpu: { vendor: 'nvidia', totalMiB: 8192 }, totalRamGB: 16 });
  assert.strictEqual(mid8.id, 'mid');

  const high16 = classifyHardwareTier({ gpu: { vendor: 'nvidia', totalMiB: 16376 }, totalRamGB: 32 });
  assert.strictEqual(high16.id, 'high');

  const ultra24 = classifyHardwareTier({ gpu: { vendor: 'nvidia', totalMiB: 24576 }, totalRamGB: 64 });
  assert.strictEqual(ultra24.id, 'ultra');

  // 2. Recommendations adapt automatically per machine
  const recCpu = getRecommendations({ gpu: null, totalRamGB: 8, disk: { freeGB: 50 }, tier: cpuOnly });
  assert.strictEqual(recCpu.find((m) => m.id === 'strata-qwen4-35b-a3b-ultra-abl').fit, 'incompatible');
  assert.strictEqual(recCpu.find((m) => m.id === 'ollama-gemma4-e2b-abl').fit, 'optimal');

  const rec4080 = getRecommendations(
    { gpu: { vendor: 'nvidia', totalMiB: 16376 }, totalRamGB: 32, disk: { freeGB: 300 }, tier: high16 },
    { strataPackInstalled: true, ollamaModels: [] }
  );
  assert.strictEqual(rec4080[0].id, 'strata-qwen4-35b-a3b-compact-abl');
  assert.strictEqual(rec4080[0].recommendedParams.context, '64k');
  assert.strictEqual(rec4080[0].recommendedParams.asrDevice, 'cpu');

  const rec4090 = getRecommendations({ gpu: { vendor: 'nvidia', totalMiB: 24576 }, totalRamGB: 64, disk: { freeGB: 300 }, tier: ultra24 });
  assert.strictEqual(rec4090.find((m) => m.id === 'strata-qwen4-35b-a3b-balanced-v3-abl').fit, 'optimal');
  assert.strictEqual(rec4090.find((m) => m.id === 'strata-qwen4-35b-a3b-balanced-v3-abl').recommendedParams.context, '128k');

  // 3. Real hardware probe on current machine
  const realHw = await detectHardware(getDefaultPaths().strataModelsDir);
  assert.ok(realHw.totalRamGB > 0, 'RAM must be > 0');
  assert.ok(realHw.cpuModel.length > 0, 'CPU model detected');

  // 4. Secret redaction
  const redacted = redactSecrets(
    'token=123456789:ABCDEFGHijklmnopQRSTUVwxyz0123456789 CALENDAR_ICS_GOOGLE=https://calendar.google.com/secret/abc.ics telegram:111222333 C:\\Users\\Alice\\foo'
  );
  assert.ok(!redacted.includes('ABCDEFGHijklmnop'), 'telegram token must be redacted');
  assert.ok(!redacted.includes('calendar.google.com'), 'calendar url must be redacted');
  assert.ok(!redacted.includes('111222333'), 'telegram id must be redacted');

  // 5. Temp dir config + env + chats roundtrip
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'mon-ia-test-'));
  try {
    const cfg = loadConfig(tmp);
    cfg.onboardingDone = true;
    saveConfig(tmp, cfg);
    assert.strictEqual(loadConfig(tmp).onboardingDone, true);

    const envFile = path.join(tmp, '.env');
    updateEnvKeys(envFile, { TELEGRAM_BOT_TOKEN: '123456789:ABCDEFGHijklmnopQRSTUVwxyz0123456789', TELEGRAM_ALLOWED_USERS: '12345678' });
    const st = getEnvStatus(envFile);
    assert.strictEqual(st.TELEGRAM_BOT_TOKEN.valid, true);
    assert.strictEqual(st.TELEGRAM_ALLOWED_USERS.valid, true);

    const saved = upsertChat(tmp, { title: 'Test', messages: [{ role: 'user', content: 'Salut' }] });
    assert.strictEqual(loadChats(tmp).length, 1);
    deleteChat(tmp, saved.id);
    assert.strictEqual(loadChats(tmp).length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }

  console.log('ALL CORE TESTS PASSED');
  console.log('Real machine detected:', realHw.tier.label, '| GPU:', realHw.gpu ? realHw.gpu.name : 'none', '| RAM:', realHw.totalRamGB, 'GB | Disk free:', realHw.disk ? realHw.disk.freeGB : '?', 'GB');
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
