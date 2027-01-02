'use strict';

/**
 * Generates 8 clean zero-PII screenshots of Orvion v3.0.1 (Antigravity UI)
 * in docs/screenshots/ via Playwright + Electron on an isolated temporary profile.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron } = require('@playwright/test');

async function openTab(page, tab) {
  const settingsTabs = new Set(['general', 'voice', 'knowledge', 'models', 'briefing', 'logs']);
  if (settingsTabs.has(tab)) {
    const subnavVisible = await page.locator('#settings-subnav').isVisible().catch(() => false);
    if (!subnavVisible) {
      await page.click('#btn-sidebar-settings');
      await page.waitForTimeout(250);
    }
    await page.click(`#settings-subnav .nav-btn[data-tab="${tab}"]`);
    return;
  }
  if (tab === 'chat') {
    const subnavVisible = await page.locator('#settings-subnav').isVisible().catch(() => false);
    if (subnavVisible) {
      await page.click('#settings-subnav .nav-btn[data-tab="chat"]');
    } else {
      await page.click(`.nav-btn[data-tab="chat"]`);
    }
    return;
  }
  await page.click(`.sidebar .nav-btn[data-tab="${tab}"]`);
}

function seedProfile(userDataDir, orvionDataDir) {
  fs.writeFileSync(
    path.join(userDataDir, 'config.json'),
    JSON.stringify({
      schemaVersion: 3,
      onboardingDone: true,
      language: 'fr',
      engine: 'strata',
      activeModel: 'qwen4-35b-a3b',
      endpointUrl: 'http://127.0.0.1:8080/v1',
      ports: { orvionSense: 18790 },
      rag: { watchEnabled: true, watchFolder: 'C:\\demo\\Orvion-RAG', ocrEnabled: true },
      ui: {
        offlineStrict: true,
        checkUpdates: false,
        minimizeToTray: false,
        dashChartsVisible: true,
        theme: 'dark',
      },
    }, null, 2),
    'utf8'
  );

  fs.writeFileSync(
    path.join(userDataDir, 'chats.json'),
    JSON.stringify([
      {
        id: 'demo-chat-1',
        title: 'Orchestration locale Strata & Ollama',
        model: 'qwen4-35b-a3b',
        updatedAt: '2027-01-02T10:15:00Z',
        messages: [
          {
            role: 'user',
            content: 'Explique brièvement comment Orvion v3.0.1 protège ma VRAM tout en gardant le RAG et la voix actifs.',
          },
          {
            role: 'assistant',
            content:
              'Orvion v3.0.1 sépare strictement le calcul LLM et les services d’assistance sur `127.0.0.1` :\n\n' +
              '- **Moteur LLM unique** : Ollama reste éteint tant que **Strata** tourne (et s’active automatiquement en secours ou dans l’**Arena**).\n' +
              '- **Orvion Sense (0 Mo VRAM)** : Whisper CPU, Piper/Kokoro et MediaPipe tournent hors GPU.\n' +
              '- **Guardian** : toute action sensible (coffre, suppression, MCP, réseau) exige une confirmation native.\n\n' +
              '```json\n{\n  "bind": "127.0.0.1",\n  "offlineStrict": true,\n  "guardian": "active",\n  "mode": "autopilot"\n}\n```',
          },
        ],
      },
      {
        id: 'demo-chat-2',
        title: 'Audit RAG & Watch Folder',
        model: 'qwen4-35b-a3b',
        updatedAt: '2027-01-02T09:40:00Z',
        messages: [],
      },
      {
        id: 'demo-chat-3',
        title: 'Plan Swarm architecture locale',
        model: 'qwen4-35b-a3b',
        updatedAt: '2027-01-01T18:20:00Z',
        messages: [],
      },
    ], null, 2),
    'utf8'
  );

  fs.writeFileSync(
    path.join(orvionDataDir, 'memory.json'),
    JSON.stringify({
      enabled: true,
      items: [
        { id: 'demo-1', category: 'preference', text: 'Réponds de façon concise avec des exemples de code.', createdAt: '2027-01-02T09:00:00Z' },
        { id: 'demo-2', category: 'project', text: 'Orvion v3.0.1 tourne 100 % en local sous licence GNU GPLv3.', createdAt: '2027-01-02T09:05:00Z' },
      ],
    }, null, 2),
    'utf8'
  );

  fs.writeFileSync(
    path.join(orvionDataDir, 'rag_index.json'),
    JSON.stringify({
      version: 1,
      docs: [
        { id: 'doc-1', name: 'architecture-orvion.md', path: 'C:\\demo\\Orvion-RAG\\architecture-orvion.md', ext: '.md', size: 4820, chunkCount: 4, updatedAt: '2027-01-02T09:10:00Z' },
        { id: 'doc-2', name: 'guide-deploiement.pdf', path: 'C:\\demo\\Orvion-RAG\\guide-deploiement.pdf', ext: '.pdf', size: 325000, chunkCount: 12, updatedAt: '2027-01-02T09:12:00Z' },
      ],
      chunks: [
        { id: 'doc-1:0', docId: 'doc-1', docName: 'architecture-orvion.md', index: 0, text: 'Orvion Sense écoute exclusivement sur 127.0.0.1:8790 avec Whisper CPU, Piper TTS et un pont signé HMAC.', tokens: ['orvion', 'sense', 'ecoute', '127', '8790', 'whisper', 'cpu', 'piper', 'tts', 'hmac'] },
      ],
    }, null, 2),
    'utf8'
  );

  fs.writeFileSync(
    path.join(userDataDir, 'mcp_servers.json'),
    JSON.stringify([
      {
        id: 'filesystem',
        name: 'Local Filesystem (MCP)',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\demo\\workspace'],
        env: {},
        enabled: true,
      },
      {
        id: 'git',
        name: 'Local Git (MCP)',
        command: 'npx',
        args: ['-y', 'mcp-server-git', '--repository', 'C:\\demo\\workspace'],
        env: {},
        enabled: true,
      },
    ], null, 2),
    'utf8'
  );
}

async function main() {
  const repoRoot = path.resolve(__dirname, '..');
  const outDir = path.join(repoRoot, 'docs', 'screenshots');
  fs.mkdirSync(outDir, { recursive: true });

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'orvion-shot-'));
  const tmpAppData = path.join(tmpRoot, 'AppData', 'Roaming');
  const tmpLocalAppData = path.join(tmpRoot, 'AppData', 'Local');
  const userDataDir = path.join(tmpAppData, 'orvion-desktop');
  const orvionDataDir = path.join(tmpLocalAppData, 'Orvion');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(orvionDataDir, { recursive: true });

  seedProfile(userDataDir, orvionDataDir);

  let app;
  try {
    app = await electron.launch({
      args: [repoRoot],
      env: {
        ...process.env,
        APPDATA: tmpAppData,
        LOCALAPPDATA: tmpLocalAppData,
        ORVION_USER_DATA_DIR: userDataDir,
      },
    });
    const page = await app.firstWindow();
    await page.setViewportSize({ width: 1280, height: 820 });
    await page.waitForLoadState('domcontentloaded');
    await page.waitForTimeout(2600);

    // 05: Chat IA Antigravity main workspace (with seeded demo chat)
    const firstChat = page.locator('.chat-item').first();
    if (await firstChat.count()) {
      await firstChat.click().catch(() => {});
      await page.waitForTimeout(500);
    }
    await page.screenshot({ path: path.join(outDir, '05-chat-ai.png') });

    // 01: Live Dashboard & real-time PC telemetry charts
    await openTab(page, 'dashboard');
    await page.waitForTimeout(3800);
    await page.screenshot({ path: path.join(outDir, '01-dashboard.png') });

    // 06: Agent supervisé & MCP
    await openTab(page, 'agent');
    await page.waitForTimeout(800);
    await page.evaluate(() => {
      document.querySelector('#mcp-card')?.scrollIntoView({ behavior: 'instant', block: 'center' });
    });
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(outDir, '06-agent-web-faces.png') });

    // 07: Antigravity Settings -> General (scrolled to top so header is visible)
    await openTab(page, 'general');
    await page.evaluate(() => {
      document.querySelector('.main')?.scrollTo(0, 0);
      document.querySelector('#tab-general')?.scrollTo(0, 0);
      window.scrollTo(0, 0);
    });
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(outDir, '07-settings-antigravity.png') });

    // 08: Guardian & System Vault modal
    await page.click('[data-open-dialog="btn-guardian"]');
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(outDir, '08-guardian-alwayson.png') });
    await page.click('#guardian-close').catch(() => page.keyboard.press('Escape'));
    await page.waitForTimeout(250);

    // 02: Models & Hardware Auto-Tuning
    await openTab(page, 'models');
    await page.waitForTimeout(1200);
    await page.screenshot({ path: path.join(outDir, '02-models.png') });

    // 03: Voice & Style
    await openTab(page, 'voice');
    await page.waitForTimeout(800);
    await page.screenshot({ path: path.join(outDir, '03-voice-style.png') });

    // 04: Memory & Local RAG
    await openTab(page, 'knowledge');
    await page.waitForTimeout(800);
    await page.fill('#rag-search-input', 'whisper piper 8790');
    await page.click('#btn-rag-search');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(outDir, '04-knowledge-rag.png') });

    console.log('SCREENSHOTS_OK');
  } finally {
    if (app) {
      await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {});
      await app.close().catch(() => {});
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('CAPTURE_FAILED:', err);
  process.exit(1);
});
