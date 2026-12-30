'use strict';

const assert = require('assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

const { detectHardware, classifyHardwareTier } = require('../src/core/hardware');
const { getRecommendations } = require('../src/core/catalog');
const { redactSecrets, getDefaultPaths, loadConfig, saveConfig, patchSenseConfigToml, generateStartOrvionScript, compareSemver } = require('../src/core/config');
const { PIPER_VOICES, resolvePiperVoice, buildSenseSystemPrompt } = require('../src/core/voices');
const { loadMemory, addMemoryItem, deleteMemoryItem, clearMemory, setMemoryEnabled, formatMemoryContext, syncMemoryToHermesSoul } = require('../src/core/memory');
const { indexFiles, searchRagIndex, removeDocument, clearRagIndex, formatRagContext } = require('../src/core/rag');
const zlib = require('zlib');

function buildTinyStoredZip(entryName, contentBuf) {
  const nameBuf = Buffer.from(entryName, 'utf8');
  const crc = 0; // non vérifié par notre extracteur minimal
  const lfh = Buffer.alloc(30);
  lfh.writeUInt32LE(0x04034b50, 0);
  lfh.writeUInt16LE(20, 4);
  lfh.writeUInt32LE(crc, 14);
  lfh.writeUInt32LE(contentBuf.length, 18);
  lfh.writeUInt32LE(contentBuf.length, 22);
  lfh.writeUInt16LE(nameBuf.length, 26);

  const cdOffset = lfh.length + nameBuf.length + contentBuf.length;
  const cd = Buffer.alloc(46);
  cd.writeUInt32LE(0x02014b50, 0);
  cd.writeUInt16LE(20, 4);
  cd.writeUInt16LE(20, 6);
  cd.writeUInt32LE(crc, 16);
  cd.writeUInt32LE(contentBuf.length, 20);
  cd.writeUInt32LE(contentBuf.length, 24);
  cd.writeUInt16LE(nameBuf.length, 28);
  cd.writeUInt32LE(0, 42);

  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(cd.length + nameBuf.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([lfh, nameBuf, contentBuf, cd, nameBuf, eocd]);
}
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

    // 6. Orvion Sense voices (100% libre), TOML patcher & autostart generator
    assert.strictEqual(PIPER_VOICES.length, 5);
    for (const v of PIPER_VOICES) {
      assert.ok(!/noncommercial|\bnc\b/i.test(v.license), `Licence non commerciale interdite : ${v.license}`);
    }
    assert.strictEqual(resolvePiperVoice('Ninon').id, 'fr_FR-siwis-medium');
    assert.strictEqual(resolvePiperVoice('Lucien').id, 'fr_FR-tom-medium');
    assert.strictEqual(resolvePiperVoice('fr_FR-gilles-low').id, 'fr_FR-gilles-low');
    assert.ok(buildSenseSystemPrompt({ presetId: 'warm', language: 'fr', addressForm: 'tu' }).includes('lecture vocale'));

    const tomlPath = path.join(tmp, 'sense', 'config.toml');
    patchSenseConfigToml(tomlPath, {
      tts_voice: 'fr_FR-siwis-medium',
      tts_speaker_id: 0,
      offline_strict: true,
      system_prompt: 'Ligne 1\nLigne "2"',
    });
    patchSenseConfigToml(tomlPath, {
      tts_speaker_id: null,
      tts_voice: 'fr_FR-tom-medium',
    });
    const tomlTxt = fs.readFileSync(tomlPath, 'utf8');
    assert.ok(tomlTxt.includes('tts_voice = "fr_FR-tom-medium"'), 'TOML voice updated');
    assert.ok(!tomlTxt.includes('tts_speaker_id'), 'TOML null key removed');
    assert.ok(tomlTxt.includes('offline_strict = true'), 'TOML bool preserved');
    assert.ok(tomlTxt.includes('system_prompt = "Ligne 1\\nLigne \\"2\\""'), 'TOML string escaped');

    const psScript = generateStartOrvionScript(cfg, getDefaultPaths(), 'C:\\Orvion\\sense\\.venv\\Scripts\\python.exe');
    assert.ok(psScript.includes('orvion_sense'), 'Autostart launches orvion_sense');
    assert.ok(!/localive|cornelius/i.test(psScript), 'Autostart must not mention Localive or Cornelius');

    // 7. SemVer comparison
    assert.strictEqual(compareSemver('v2.4.0', '2.3.0'), 1);
    assert.strictEqual(compareSemver('2.3.0', '2.4.0'), -1);
    assert.strictEqual(compareSemver('2.3.0', 'v2.3.0'), 0);

    // 8. Long-term shared memory CRUD + SOUL.md sync
    const memFile = path.join(tmp, 'memory.json');
    const addedMem = addMemoryItem(memFile, { category: 'preference', text: 'Réponds toujours de manière concise.' });
    assert.strictEqual(addedMem.ok, true);
    assert.strictEqual(loadMemory(memFile).items.length, 1);
    assert.ok(formatMemoryContext(loadMemory(memFile)).includes('<user_memory>'));
    const soulFile = path.join(tmp, 'SOUL.md');
    syncMemoryToHermesSoul(soulFile, loadMemory(memFile), 'Tu es Hermes.');
    const soulTxt = fs.readFileSync(soulFile, 'utf8');
    assert.ok(soulTxt.includes('ORVION_MEMORY_START') && soulTxt.includes('concise'));
    setMemoryEnabled(memFile, false);
    assert.strictEqual(formatMemoryContext(loadMemory(memFile)), '');
    setMemoryEnabled(memFile, true);
    deleteMemoryItem(memFile, addedMem.item.id);
    assert.strictEqual(loadMemory(memFile).items.length, 0);
    clearMemory(memFile);

    // 9. Local offline RAG (MD + minimal DOCX ZIP + BM25)
    const ragIndex = path.join(tmp, 'rag_index.json');
    const mdFile = path.join(tmp, 'guide_orvion.md');
    fs.writeFileSync(mdFile, '# Guide\nOrvion Sense écoute sur le port 8790 avec Piper et Whisper CPU.', 'utf8');
    const docxFile = path.join(tmp, 'contrat.docx');
    const docxXml = Buffer.from('<w:document><w:body><w:p><w:r><w:t>Renouvellement garanti 24 mois sans frais.</w:t></w:r></w:p></w:body></w:document>', 'utf8');
    fs.writeFileSync(docxFile, buildTinyStoredZip('word/document.xml', docxXml));

    const idxRes = await indexFiles(ragIndex, [mdFile, docxFile]);
    assert.strictEqual(idxRes.added, 2);
    const hitsMd = searchRagIndex(ragIndex, 'quel port utilise orvion sense', 3);
    assert.ok(hitsMd.length >= 1 && hitsMd[0].docName === 'guide_orvion.md');
    assert.ok(formatRagContext(hitsMd).includes('<local_documents>'));
    const hitsDocx = searchRagIndex(ragIndex, 'renouvellement 24 mois', 3);
    assert.ok(hitsDocx.length >= 1 && hitsDocx[0].docName === 'contrat.docx');
    removeDocument(ragIndex, hitsDocx[0].docId);
    assert.strictEqual(searchRagIndex(ragIndex, 'renouvellement 24 mois', 3).length, 0);
    clearRagIndex(ragIndex);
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
