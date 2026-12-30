'use strict';

/**
 * Génère 6 captures d'écran propres (zéro donnée personnelle) dans docs/screenshots/
 * via Playwright + Electron sur un profil temporaire isolé.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { _electron: electron } = require('@playwright/test');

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

  fs.writeFileSync(
    path.join(userDataDir, 'config.json'),
    JSON.stringify({
      schemaVersion: 3,
      onboardingDone: true,
      language: 'fr',
      ports: { orvionSense: 18790 },
      rag: { watchEnabled: false, watchFolder: 'C:\\demo\\Orvion-RAG', ocrEnabled: true },
      ui: { offlineStrict: true, checkUpdates: false, minimizeToTray: false },
    }),
    'utf8'
  );

  // Données de démonstration génériques (zéro PII)
  fs.writeFileSync(
    path.join(orvionDataDir, 'memory.json'),
    JSON.stringify({
      enabled: true,
      items: [
        { id: 'demo-1', category: 'preference', text: 'Réponds de façon concise avec des exemples de code.', createdAt: '2026-12-30T10:00:00Z' },
        { id: 'demo-2', category: 'project', text: 'Orvion tourne 100 % en local sous licence GNU GPLv3.', createdAt: '2026-12-30T10:01:00Z' },
      ],
    }),
    'utf8'
  );
  fs.writeFileSync(
    path.join(orvionDataDir, 'rag_index.json'),
    JSON.stringify({
      version: 1,
      docs: [
        { id: 'doc-1', name: 'architecture-orvion.md', path: 'C:\\demo\\architecture-orvion.md', ext: '.md', size: 4200, chunkCount: 4, updatedAt: '2026-12-30T10:02:00Z' },
        { id: 'doc-2', name: 'guide-deploiement.pdf', path: 'C:\\demo\\guide-deploiement.pdf', ext: '.pdf', size: 325000, chunkCount: 12, updatedAt: '2026-12-30T10:03:00Z' },
      ],
      chunks: [
        { id: 'doc-1:0', docId: 'doc-1', docName: 'architecture-orvion.md', index: 0, text: 'Orvion Sense écoute exclusivement sur 127.0.0.1:8790 avec Whisper CPU et Piper TTS.', tokens: ['orvion', 'sense', 'ecoute', '127', '8790', 'whisper', 'cpu', 'piper', 'tts'] },
      ],
    }),
    'utf8'
  );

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
    await page.waitForTimeout(4200);

    await page.screenshot({ path: path.join(outDir, '01-dashboard.png') });

    await page.click('.nav-btn[data-tab="models"]');
    await page.waitForTimeout(1400);
    await page.screenshot({ path: path.join(outDir, '02-models.png') });

    await page.click('.nav-btn[data-tab="voice"]');
    await page.waitForTimeout(900);
    await page.screenshot({ path: path.join(outDir, '03-voice-style.png') });

    await page.click('.nav-btn[data-tab="knowledge"]');
    await page.waitForTimeout(800);
    await page.fill('#rag-search-input', 'whisper piper 8790');
    await page.click('#btn-rag-search');
    await page.waitForTimeout(500);
    await page.screenshot({ path: path.join(outDir, '04-knowledge-rag.png') });

    await page.click('.nav-btn[data-tab="chat"]');
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(outDir, '05-chat-ai.png') });

    await page.click('.nav-btn[data-tab="agent"]');
    await page.waitForTimeout(700);
    await page.screenshot({ path: path.join(outDir, '06-agent-web-faces.png') });

    console.log('SCREENSHOTS_OK');
  } finally {
    if (app) await app.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('CAPTURE_FAILED:', err);
  process.exit(1);
});
