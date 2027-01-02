'use strict';

/**
 * Records a continuous, uncut ~48-second real demo video of Orvion v3.0.1
 * (Antigravity UI, English, zero personal data, isolated temporary profile)
 * using Playwright + Electron + CDP screenshots, then encodes both:
 *   - docs/demo/orvion-v3-demo.mp4  (1280x720 H.264, faststart, for Reddit/HN/X)
 *   - docs/demo/orvion-v3-demo.gif  (optimized < 8.5 MB, for GitHub README)
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { _electron: electron } = require('@playwright/test');

const WIDTH = 1280;
const HEIGHT = 720;

async function smoothScrollTo(page, selector, block = 'center') {
  await page.evaluate(
    ({ sel, blk }) => {
      const el = document.querySelector(sel);
      if (el) el.scrollIntoView({ behavior: 'smooth', block: blk });
    },
    { sel: selector, blk: block }
  );
}

async function moveCursorTo(page, selector, steps = 14) {
  const loc = page.locator(selector).first();
  try {
    const box = await loc.boundingBox({ timeout: 2000 });
    if (!box) return false;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps });
    return true;
  } catch {
    return false;
  }
}

async function clickWithCursor(page, selector) {
  await moveCursorTo(page, selector, 14);
  await page.waitForTimeout(160);
  await page.locator(selector).first().click();
}

async function openSettingsSubnav(page) {
  const visible = await page.locator('#settings-subnav').isVisible().catch(() => false);
  if (!visible) {
    await clickWithCursor(page, '#btn-sidebar-settings');
    await page.waitForTimeout(300);
  }
}

async function closeDialog(page, closeBtnSelector) {
  const btn = page.locator(closeBtnSelector);
  if (await btn.isVisible().catch(() => false)) {
    await clickWithCursor(page, closeBtnSelector);
  } else {
    await page.keyboard.press('Escape');
  }
  await page.waitForTimeout(280);
}

async function injectDemoCursor(page) {
  await page.addStyleTag({
    content: `
      #__orvion_demo_cursor {
        position: fixed;
        top: 0;
        left: 0;
        width: 22px;
        height: 22px;
        margin: -11px 0 0 -11px;
        border-radius: 50%;
        border: 2px solid rgba(56, 189, 248, 0.95);
        background: rgba(56, 189, 248, 0.22);
        box-shadow: 0 0 12px rgba(56, 189, 248, 0.65);
        pointer-events: none;
        z-index: 2147483647;
        transform: translate3d(-100px, -100px, 0);
        transition: width 120ms ease, height 120ms ease, margin 120ms ease, background 120ms ease;
      }
      #__orvion_demo_cursor.clicking {
        width: 34px;
        height: 34px;
        margin: -17px 0 0 -17px;
        background: rgba(56, 189, 248, 0.42);
      }
    `,
  });
  await page.evaluate(() => {
    if (document.getElementById('__orvion_demo_cursor')) return;
    const dot = document.createElement('div');
    dot.id = '__orvion_demo_cursor';
    document.body.appendChild(dot);
    window.addEventListener('mousemove', (e) => {
      dot.style.transform = `translate3d(${e.clientX}px, ${e.clientY}px, 0)`;
    }, { passive: true });
    window.addEventListener('mousedown', () => {
      dot.classList.add('clicking');
      setTimeout(() => dot.classList.remove('clicking'), 210);
    }, { passive: true });
  });
}

function seedIsolatedProfile(userDataDir, orvionDataDir) {
  fs.writeFileSync(
    path.join(userDataDir, 'config.json'),
    JSON.stringify({
      schemaVersion: 3,
      onboardingDone: true,
      language: 'en',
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
        title: 'Local Swarm & VRAM Orchestration',
        model: 'qwen4-35b-a3b',
        updatedAt: '2027-01-02T10:15:00Z',
        messages: [
          {
            role: 'user',
            content: 'How does Orvion v3.0.1 keep local LLMs fast while running voice, RAG, and Guardian security?',
          },
          {
            role: 'assistant',
            content:
              'Orvion v3.0.1 keeps every service strictly on `127.0.0.1` and avoids wasting GPU memory:\n\n' +
              '- **Smart engine orchestration**: Ollama stays off while **Strata** runs, fails over automatically if Strata stops, and wakes alongside Strata only inside **Arena**.\n' +
              '- **Orvion Sense (0 MB VRAM)**: Whisper CPU, Piper/Kokoro voices, and MediaPipe run on CPU.\n' +
              '- **Guardian broker**: native confirmation, DPAPI/Keychain vault, emergency stop, and HMAC-signed Sense bridge.\n\n' +
              '```json\n{\n  "bind": "127.0.0.1",\n  "offlineStrict": true,\n  "guardian": "active",\n  "orchestration": "autopilot"\n}\n```',
          },
        ],
      },
      {
        id: 'demo-chat-2',
        title: 'RAG Watch Folder & OCR',
        model: 'qwen4-35b-a3b',
        updatedAt: '2027-01-02T09:40:00Z',
        messages: [],
      },
      {
        id: 'demo-chat-3',
        title: 'Swarm Architecture Plan',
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
        {
          id: 'demo-1',
          category: 'preference',
          text: 'Give concise technical answers with runnable code examples.',
          createdAt: '2027-01-02T09:00:00Z',
        },
        {
          id: 'demo-2',
          category: 'project',
          text: 'Orvion v3.0.1 runs 100% locally under GNU GPLv3 on 127.0.0.1.',
          createdAt: '2027-01-02T09:05:00Z',
        },
      ],
    }, null, 2),
    'utf8'
  );

  fs.writeFileSync(
    path.join(orvionDataDir, 'rag_index.json'),
    JSON.stringify({
      version: 1,
      docs: [
        {
          id: 'doc-1',
          name: 'architecture-orvion.md',
          path: 'C:\\demo\\Orvion-RAG\\architecture-orvion.md',
          ext: '.md',
          size: 4820,
          chunkCount: 4,
          updatedAt: '2027-01-02T09:10:00Z',
        },
        {
          id: 'doc-2',
          name: 'local-deployment-guide.pdf',
          path: 'C:\\demo\\Orvion-RAG\\local-deployment-guide.pdf',
          ext: '.pdf',
          size: 325000,
          chunkCount: 12,
          updatedAt: '2027-01-02T09:12:00Z',
        },
      ],
      chunks: [
        {
          id: 'doc-1:0',
          docId: 'doc-1',
          docName: 'architecture-orvion.md',
          index: 0,
          text: 'Orvion Sense binds strictly to 127.0.0.1:8790 with faster-whisper CPU ASR, Piper TTS (GPLv3), Kokoro-ONNX voices, and an HMAC-signed Guardian bridge.',
          tokens: ['orvion', 'sense', 'binds', 'strictly', '127', '0', '1', '8790', 'faster', 'whisper', 'cpu', 'asr', 'piper', 'tts', 'gplv3', 'kokoro', 'onnx', 'hmac', 'guardian'],
        },
        {
          id: 'doc-2:0',
          docId: 'doc-2',
          docName: 'local-deployment-guide.pdf',
          index: 0,
          text: 'All local RAG documents and meeting summaries stay offline in BM25 storage with Windows WinRT OCR support.',
          tokens: ['local', 'rag', 'documents', 'meeting', 'summaries', 'offline', 'bm25', 'windows', 'winrt', 'ocr'],
        },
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
  const outDir = path.join(repoRoot, 'docs', 'demo');
  fs.mkdirSync(outDir, { recursive: true });
  const outMp4 = path.join(outDir, 'orvion-v3-demo.mp4');
  const outGif = path.join(outDir, 'orvion-v3-demo.gif');

  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'orvion-demo-'));
  const tmpAppData = path.join(tmpRoot, 'AppData', 'Roaming');
  const tmpLocalAppData = path.join(tmpRoot, 'AppData', 'Local');
  const userDataDir = path.join(tmpAppData, 'orvion-desktop');
  const orvionDataDir = path.join(tmpLocalAppData, 'Orvion');
  const framesDir = path.join(tmpRoot, 'frames');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(orvionDataDir, { recursive: true });
  fs.mkdirSync(framesDir, { recursive: true });

  seedIsolatedProfile(userDataDir, orvionDataDir);

  let app;
  let capturing = false;
  let captureLoop = null;
  const frames = [];
  const chapters = [];

  try {
    console.log('[demo] Launching isolated Orvion v3.0.1 Electron window...');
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
    await page.setViewportSize({ width: WIDTH, height: HEIGHT });
    await page.waitForLoadState('domcontentloaded');

    // Warm up UI and load first seeded chat before recording
    console.log('[demo] Warming up Antigravity UI...');
    await page.waitForTimeout(3000);
    const firstChat = page.locator('.chat-item').first();
    if (await firstChat.count()) {
      await firstChat.click().catch(() => {});
      await page.waitForTimeout(500);
    }
    await injectDemoCursor(page);
    await page.mouse.move(640, 320, { steps: 1 });
    await page.waitForTimeout(250);

    const cdp = await page.context().newCDPSession(page);
    const t0 = Date.now();
    const nowMs = () => Date.now() - t0;

    capturing = true;
    let frameIndex = 0;
    captureLoop = (async () => {
      while (capturing) {
        const started = Date.now();
        try {
          const { data } = await cdp.send('Page.captureScreenshot', {
            format: 'jpeg',
            quality: 92,
            optimizeForSpeed: true,
          });
          frameIndex += 1;
          const filename = `frame_${String(frameIndex).padStart(5, '0')}.jpg`;
          fs.writeFileSync(path.join(framesDir, filename), Buffer.from(data, 'base64'));
          frames.push({ file: filename, t_ms: Date.now() - t0 });
        } catch (err) {
          if (capturing) console.warn('[demo] Frame capture skipped:', err.message);
          break;
        }
        const elapsed = Date.now() - started;
        const wait = Math.max(0, 72 - elapsed); // ~12-14 fps
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      }
    })();

    const markChapter = async (label, fn) => {
      const startMs = nowMs();
      console.log(`[demo] Chapter: ${label} (t=${(startMs / 1000).toFixed(1)}s)`);
      await fn();
      const endMs = nowMs();
      chapters.push({ label, startMs, endMs });
    };

    // 1. Antigravity Chat UI, Orvi Companion & Autopilot/Swarm selector (~8 s)
    await markChapter('01/06 · Antigravity Chat UI, Orvi Companion & Autopilot / Swarm Routing', async () => {
      await page.waitForTimeout(1900);
      if (await page.locator('#chat-intelligence-mode').isVisible().catch(() => false)) {
        await moveCursorTo(page, '#chat-intelligence-mode', 12);
        await page.selectOption('#chat-intelligence-mode', 'swarm');
        await page.waitForTimeout(1400);
        await page.selectOption('#chat-intelligence-mode', 'autopilot');
        await page.waitForTimeout(1400);
      }
      await clickWithCursor(page, '#btn-chat-prompts');
      await page.waitForTimeout(1700);
      await closeDialog(page, '#prompts-close');
    });

    // 2. Antigravity Settings, Guardian Security Broker & System Vault (~8.5 s)
    await markChapter('02/06 · Antigravity Settings, Guardian Security Broker & System Vault', async () => {
      await openSettingsSubnav(page);
      await clickWithCursor(page, '#settings-subnav .nav-btn[data-tab="general"]');
      await page.evaluate(() => {
        document.querySelector('.main')?.scrollTo(0, 0);
        document.querySelector('#tab-general')?.scrollTo(0, 0);
        window.scrollTo(0, 0);
      });
      await page.waitForTimeout(2300);
      await clickWithCursor(page, '[data-open-dialog="btn-guardian"]');
      await page.waitForTimeout(4500);
      await closeDialog(page, '#guardian-close');
    });

    // 3. Local Intelligence (Autopilot · Swarm · Mesh) & Always-On (~8.5 s)
    await markChapter('03/06 · Local Intelligence (Autopilot · Multi-Agent Swarm · Mesh) & Always-On', async () => {
      await clickWithCursor(page, '[data-open-dialog="btn-intelligence-settings"]');
      await page.waitForTimeout(3700);
      await closeDialog(page, '#intelligence-close');
      await clickWithCursor(page, '[data-open-dialog="btn-alwayson"]');
      await page.waitForTimeout(3500);
      await closeDialog(page, '#alwayson-close');
    });

    // 4. Live PC Telemetry Charts & Local Model Arena (~8.5 s)
    await markChapter('04/06 · Live PC Telemetry Charts (CPU · RAM · GPU VRAM) & Local Model Arena', async () => {
      await clickWithCursor(page, '#settings-subnav [data-goto-tab="dashboard"]');
      await page.waitForTimeout(1600);
      await smoothScrollTo(page, '#dash-charts-panel', 'center');
      await page.waitForTimeout(1400);
      if (await page.locator('#dash-chart-style').isVisible().catch(() => false)) {
        await moveCursorTo(page, '#dash-chart-style', 10);
        await page.selectOption('#dash-chart-style', 'bars');
        await page.waitForTimeout(1400);
        await page.selectOption('#dash-chart-style', 'gauges');
        await page.waitForTimeout(1400);
        await page.selectOption('#dash-chart-style', 'area');
      }
      await openSettingsSubnav(page);
      await clickWithCursor(page, '#settings-subnav .nav-btn[data-tab="models"]');
      await page.waitForTimeout(1000);
      await smoothScrollTo(page, '#arena-card', 'center');
      await page.waitForTimeout(1700);
    });

    // 5. Offline BM25/OCR RAG, Local Meeting Notes & Supervised MCP (~8 s)
    await markChapter('05/06 · Offline BM25/OCR RAG, Local WASAPI Meeting Notes & Supervised MCP', async () => {
      await clickWithCursor(page, '#settings-subnav .nav-btn[data-tab="knowledge"]');
      await page.waitForTimeout(800);
      await smoothScrollTo(page, '#rag-search-input', 'center');
      await clickWithCursor(page, '#rag-search-input');
      await page.locator('#rag-search-input').type('whisper piper 8790', { delay: 32 });
      await clickWithCursor(page, '#btn-rag-search');
      await page.waitForTimeout(1700);
      await smoothScrollTo(page, '#meeting-card', 'center');
      await page.waitForTimeout(1600);
      await clickWithCursor(page, '#settings-subnav [data-goto-tab="agent"]');
      await page.waitForTimeout(900);
      await smoothScrollTo(page, '#mcp-card', 'center');
      await page.waitForTimeout(1800);
    });

    // 6. 0 MB VRAM Offline Voice & Ctrl+K Command Palette (~6 s)
    await markChapter('06/06 · 0 MB VRAM Offline Voice (Piper · Kokoro · Whisper) & Ctrl+K Palette', async () => {
      await openSettingsSubnav(page);
      await clickWithCursor(page, '#settings-subnav .nav-btn[data-tab="voice"]');
      await page.waitForTimeout(2600);
      if (await page.locator('#btn-cmd-palette').isVisible().catch(() => false)) {
        await clickWithCursor(page, '#btn-cmd-palette');
      } else {
        await page.keyboard.press('Control+k');
      }
      await page.waitForTimeout(2800);
    });

    const durationMs = nowMs();
    capturing = false;
    await captureLoop;
    console.log(`[demo] Captured ${frames.length} raw frames over ${(durationMs / 1000).toFixed(2)}s`);

    await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {});
    await app.close().catch(() => {});
    app = null;

    const manifestPath = path.join(tmpRoot, 'manifest.json');
    fs.writeFileSync(
      manifestPath,
      JSON.stringify({
        width: WIDTH,
        height: HEIGHT,
        durationMs,
        framesDir,
        chapters,
        frames,
      }, null, 2),
      'utf8'
    );

    const sensePython = path.join(repoRoot, 'modules', 'orvion-sense', '.venv', 'Scripts', 'python.exe');
    const encoderScript = path.join(__dirname, 'encode-demo.py');
    console.log('[demo] Encoding MP4 and README GIF...');
    const res = spawnSync(
      sensePython,
      [encoderScript, '--manifest', manifestPath, '--out-mp4', outMp4, '--out-gif', outGif],
      { stdio: 'inherit' }
    );
    if (res.status !== 0) {
      throw new Error(`encode-demo.py exited with status ${res.status}`);
    }
    console.log('DEMO_RECORDED_OK');
  } finally {
    capturing = false;
    if (captureLoop) {
      try { await captureLoop; } catch {}
    }
    if (app) {
      try { await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => {}); } catch {}
      try { await app.close().catch(() => {}); } catch {}
    }
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error('DEMO_FAILED:', err);
  process.exit(1);
});
