'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { macDataRoot, venvPython, appleMemoryBudget } = require('../src/core/platform');
const { getDefaultPaths, loadConfig } = require('../src/core/config');
const { classifyHardwareTier } = require('../src/core/hardware');
const { getRecommendations } = require('../src/core/catalog');
const fs = require('node:fs');
const os = require('node:os');

test('macOS data, venv and Ollama default stay separate from Windows', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'orvion-platform-'));
  try {
    assert.equal(macDataRoot('/Users/test', {}), '/Users/test/Library/Application Support/Orvion');
    assert.equal(venvPython('/tmp/test', 'darwin'), path.join('/tmp/test','bin','python'));
    assert.equal(venvPython('/tmp/test', 'win32'), path.join('/tmp/test','Scripts','python.exe'));
    const paths = getDefaultPaths('darwin');
    assert.ok(paths.orvionDataDir.includes('Application Support') || process.env.ORVION_DATA_DIR);
    const cfg = loadConfig(temp, paths);
    assert.equal(cfg.engine, 'ollama');
    assert.equal(cfg.endpointUrl, 'http://127.0.0.1:11434/v1');
    assert.equal(cfg.adaptive.context, '8k');
    assert.equal(cfg.rag.ocrEnabled, false);
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
});

test('M3 Max 36 GiB is classified as unified memory, not 36 GiB of VRAM', () => {
  const hw = {platform:'darwin',arch:'arm64',totalRamGB:36,disk:{freeGB:100},gpu:null};
  hw.tier = classifyHardwareTier(hw);
  assert.equal(hw.tier.vramGB,0);
  assert.equal(appleMemoryBudget(36),27);
  const recs = getRecommendations(hw,{ollamaModels:['qwen-mac:latest']});
  assert.ok(recs.some(m=>m.pullTag==='qwen-mac:latest' && m.isInstalled));
  assert.ok(recs.filter(m=>m.engine==='strata').every(m=>m.fit==='incompatible'));
  assert.ok(recs.every(m=>m.recommendedParams.context==='8k'));
});
