'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { test, expect, _electron: electron } = require('@playwright/test');

test('macOS ARM64 preview: existing Ollama, model catalogue and local chat', async () => {
  test.skip(process.platform !== 'darwin', 'macOS-only startup smoke test');
  expect(process.arch).toBe('arm64');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orvion-mac-smoke-'));
  const userData = path.join(root, 'profile');
  const data = path.join(root, 'data');
  fs.mkdirSync(userData, { recursive: true });
  const server = http.createServer((req, res) => {
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models:[{name:'qwen-test:latest'}] }));
    if (req.url === '/v1/models') return res.end(JSON.stringify({data:[{id:'qwen-test:latest'}]}));
    if (req.url === '/v1/chat/completions' && req.method === 'POST') {
      res.writeHead(200, {'Content-Type':'text/event-stream'});
      res.end('data: {"choices":[{"delta":{"content":"Bonjour Mac"}}]}\n\ndata: [DONE]\n\n');
      return;
    }
    res.writeHead(404); res.end();
  });
  let app;
  try {
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const port = server.address().port;
    fs.writeFileSync(path.join(userData, 'config.json'), JSON.stringify({
      onboardingDone:true, engine:'ollama', endpointUrl:`http://127.0.0.1:${port}/v1`,
      activeModel:'qwen-test:latest', ports:{ollama:port},
      ui:{offlineStrict:true, checkUpdates:false, minimizeToTray:false, watchdogEnabled:false}
    }));
    app = await electron.launch({
      args:[path.resolve(__dirname,'..','..')],
      env:{...process.env,ORVION_USER_DATA_DIR:userData,ORVION_DATA_DIR:data}
    });
    const page = await app.firstWindow();
    await expect(page).toHaveTitle(/Orvion v3\.0\.1/);
    await expect(page.locator('#wizard-modal')).toBeHidden();
    const status = await page.evaluate(() => window.iaLocale.getStatus(true));
    expect(status.platform).toBe('darwin');
    expect(status.hwSpec.unifiedMemory).toBe(true);
    expect(status.ollama.up).toBe(true);
    expect(status.strata.up).toBe(false);
    const cat = await page.evaluate(() => window.iaLocale.getHardwareCatalog(true));
    expect(cat.ollamaModels).toContain('qwen-test:latest');
    expect(cat.recommendations.find(x=>x.pullTag==='qwen-test:latest').isInstalled).toBe(true);
    const chat = await page.evaluate(() => window.iaLocale.chatStreamStart({
      messages:[{role:'user',content:'Bonjour'}],useRag:false
    }));
    expect(chat.ok).toBe(true);
    expect(chat.reply).toBe('Bonjour Mac');
    // Real diagnostic must bypass the LLM, even with agent mode requested.
    const route = await page.evaluate(() => window.iaLocale.chatParseDirective("Donne-moi l’état de mon Mac", true));
    expect(route.localDiagnostic).toBe(true);
    expect(route.directive).toBeNull();
    const diagnostic = await page.evaluate(() => window.iaLocale.chatStreamStart({
      messages:[{role:'user',content:"Donne-moi l’état de mon Mac"}], useRag:false
    }));
    expect(diagnostic.ok).toBe(true);
    expect(diagnostic.model).toBe('Orvion · diagnostic local');
    expect(diagnostic.reply).toContain('Mémoire unifiée');
    expect(diagnostic.reply).toContain('Mesures locales effectuées');
    expect(diagnostic.reply).not.toContain('Bonjour Mac');

  } finally {
    if (app) {
      await app.evaluate(({ app: a }) => a.exit(0)).catch(() => {});
      await app.close().catch(() => {});
    }
    if (server.listening) await new Promise(resolve=>server.close(resolve));
    fs.rmSync(root,{recursive:true,force:true});
  }
});
