'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, expect, _electron: electron } = require('@playwright/test');

test('Orvion desktop core flows (tabs, FR/EN toggle, Ctrl+K, memory CRUD)', async () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'orvion-e2e-'));
  const tmpAppData = path.join(tmpRoot, 'AppData', 'Roaming');
  const tmpLocalAppData = path.join(tmpRoot, 'AppData', 'Local');
  const userDataDir = path.join(tmpAppData, 'orvion-desktop');
  fs.mkdirSync(userDataDir, { recursive: true });
  fs.mkdirSync(tmpLocalAppData, { recursive: true });
  fs.writeFileSync(
    path.join(userDataDir, 'config.json'),
    JSON.stringify({
      schemaVersion: 3,
      onboardingDone: true,
      language: 'fr',
      ui: { offlineStrict: true, checkUpdates: false, minimizeToTray: false },
    }),
    'utf8'
  );

  let app;
  try {
    app = await electron.launch({
      args: [path.resolve(__dirname, '..', '..')],
      env: {
        ...process.env,
        APPDATA: tmpAppData,
        LOCALAPPDATA: tmpLocalAppData,
        ORVION_USER_DATA_DIR: userDataDir,
        ...(process.platform === 'darwin' ? { ORVION_DATA_DIR: path.join(tmpRoot, 'Orvion-data') } : {}),
      },
    });
    const page = await app.firstWindow();
    await page.waitForLoadState('domcontentloaded');

    await expect(page).toHaveTitle('Orvion v' + require('../../package.json').version);
    await expect(page.locator('#tab-chat')).toHaveClass(/active/);
    await expect(page.locator('#companion-name')).toHaveText('Orvi');
    await expect(page.locator('#btn-guardian')).toBeVisible();
    await expect(page.locator('#btn-alwayson')).toBeVisible();
    await expect(page.locator('#chat-intelligence-mode')).toBeVisible();
    await expect(page.locator('#btn-organize-files')).toBeVisible();
    await expect(page.locator('#chat-input')).toBeVisible();
    await expect(page.locator('#btn-chat-new')).toBeVisible();
    await expect(page.locator('#chat-search-input')).toBeVisible();
    await expect(page.locator('#global-status-dot')).toBeVisible();
    await expect(page.locator('#global-status')).toContainText('/ 4', { timeout: 15000 });

    await page.click('.nav-btn[data-tab="dashboard"]');
    await expect(page.locator('#tab-dashboard')).toHaveClass(/active/);
    await expect(page.locator('#btn-dictation')).toBeVisible();
    await expect(page.locator('#routines-card')).toBeVisible();
    await expect(page.locator('#btn-alerts-config')).toBeVisible();
    await expect(page.locator('#dash-preset-select')).toBeVisible();
    await expect(page.locator('#btn-dash-preset-save')).toBeVisible();
    await expect(page.locator('#btn-mini-widget')).toBeVisible();
    await expect(page.locator('#dash-display-select')).toBeVisible();
    await expect(page.locator('.dash-drag-handle')).toHaveCount(5);
    await page.click('#btn-alerts-config');
    await expect(page.locator('#dash-alerts-config')).toBeVisible();
    await page.click('#btn-alerts-config');
    await expect(page.locator('#dash-alerts-config')).toBeHidden();
    await expect(page.locator('#global-status-dot')).toBeVisible();
    await expect(page.locator('#dash-sections .dash-category')).toHaveCount(5);
    await expect(page.locator('#dash-charts-panel')).toBeVisible();

    // Dispositions du tableau de bord
    for (const layout of ['monitoring', 'split', 'focus', 'standard']) {
      await page.selectOption('#dash-layout-select', layout);
      await expect(page.locator('#tab-dashboard')).toHaveAttribute('data-dash-layout', layout);
    }

    // Modes d'affichage (Cartes / Compact / Liste)
    for (const view of ['compact', 'list', 'cards']) {
      await page.selectOption('#dash-view-select', view);
      await expect(page.locator('#tab-dashboard')).toHaveAttribute('data-dash-view', view);
    }

    // Filtre de catégorie & pliage/dépliage
    await page.click('.dash-cat-pill[data-cat-filter="services"]');
    await expect(page.locator('.dash-category[data-cat="services"]')).toBeVisible();
    await expect(page.locator('.dash-category[data-cat="modes"]')).toBeHidden();
    await page.click('.dash-cat-pill[data-cat-filter="all"]');
    await expect(page.locator('.dash-category[data-cat="modes"]')).toBeVisible();
    await page.click('.dash-cat-toggle[data-cat-toggle="modes"]');
    await expect(page.locator('.dash-category[data-cat="modes"]')).toHaveClass(/collapsed/);
    await page.click('.dash-cat-toggle[data-cat-toggle="modes"]');
    await expect(page.locator('.dash-category[data-cat="modes"]')).not.toHaveClass(/collapsed/);

    // Graphes PC : styles + masquer/afficher
    for (const st of ['bars', 'gauges', 'area']) {
      await page.selectOption('#dash-chart-style', st);
      await expect(page.locator('#dash-chart-style')).toHaveValue(st);
    }
    await page.click('#btn-dash-charts');
    await expect(page.locator('#dash-charts-panel')).toBeHidden();
    await page.click('#btn-dash-charts');
    await expect(page.locator('#dash-charts-panel')).toBeVisible();
    await expect(page.locator('#btn-quickbar')).toBeVisible();
    await expect(page.locator('#btn-mode-standby')).toBeVisible();
    await expect(page.locator('#btn-mode-minority')).toBeVisible();
    await expect(page.locator('#actions-card')).toBeVisible();
    await expect(page.locator('#workspace-select')).toBeVisible();
    await expect(page.locator('#global-status')).toContainText('/ 4', { timeout: 15000 });

    // Bascule thème sombre -> clair -> sombre
    await page.click('#btn-theme-toggle');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await page.click('#btn-theme-toggle');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Bascule FR -> EN -> FR
    await page.click('#btn-lang-toggle');
    await expect(page.locator('#tab-dashboard h1')).toHaveText('Dashboard');
    await expect(page.locator('#cmd-modal h2')).toHaveText('Command Palette (Ctrl+K)');
    await expect(page.locator('#prompts-modal h2')).toHaveText('Prompt Library & Slash Commands');
    await expect(page.locator('#tab-briefing h1')).toHaveText('Telegram, Calendars & Briefing');
    await expect(page.locator('#tab-logs h1')).toHaveText('Logs & Diagnostics');
    await page.click('#btn-lang-toggle');
    await expect(page.locator('#tab-dashboard h1')).toHaveText('Tableau de bord');

    // Navigation sur tous les onglets principaux (via Paramètres pour les sous-onglets)
    await page.click('#btn-sidebar-settings');
    await expect(page.locator('#settings-subnav')).toBeVisible();
    await expect(page.locator('#settings-search-input')).toBeVisible();
    await expect(page.locator('#tab-general')).toHaveClass(/active/);
    for (const tab of ['general', 'models', 'voice', 'knowledge', 'briefing', 'logs']) {
      await page.click(`#settings-subnav .nav-btn[data-tab="${tab}"]`);
      await expect(page.locator(`#tab-${tab}`)).toHaveClass(/active/);
    }
    await page.click('#settings-subnav .nav-btn[data-tab="chat"]');
    await expect(page.locator('#tab-chat')).toHaveClass(/active/);
    await expect(page.locator('#settings-subnav')).toBeHidden();

    await page.click('#btn-sidebar-settings');
    await page.click('#settings-subnav .nav-btn[data-tab="models"]');
    await expect(page.locator('#arena-card')).toBeVisible();
    await page.click('#settings-subnav .nav-btn[data-tab="voice"]');
    await expect(page.locator('#voice-mic-device')).toBeVisible();
    await expect(page.locator('#voice-asr-beam')).toBeVisible();
    await expect(page.locator('#voice-vad-sensitivity')).toBeVisible();
    await expect(page.locator('#voice-asr-hotwords')).toBeVisible();
    await expect(page.locator('#btn-preload-asr')).toBeVisible();

    // Mémoire longue locale (ajout + affichage + suppression)
    await page.click('#settings-subnav .nav-btn[data-tab="chat"]');
    await expect(page.locator('#btn-chat-wake')).toBeVisible();
    await expect(page.locator('#btn-chat-prompts')).toBeVisible();
    await expect(page.locator('#btn-chat-export-md')).toBeVisible();
    await expect(page.locator('#btn-chat-export-pdf')).toBeVisible();
    await page.click('#btn-chat-prompts');
    await expect(page.locator('#prompts-modal')).toBeVisible();
    await page.click('#prompts-close');
    await expect(page.locator('#prompts-modal')).toBeHidden();
    await expect(page.locator('#chat-search-input')).toBeVisible();
    await page.click('#btn-companion-profile');
    await page.fill('#companion-name-input', 'Nova');
    await page.selectOption('#companion-palette-input', 'mint');
    await page.uncheck('#companion-motion-input');
    await page.click('#companion-save');
    await expect(page.locator('#companion-name')).toHaveText('Nova');
    await expect(page.locator('#companion-avatar')).toHaveAttribute('data-palette', 'mint');
    await expect(page.locator('#companion-avatar')).toHaveAttribute('data-motion', 'off');
    const configWithCompanion = await page.evaluate(() => window.iaLocale.getConfig());
    expect(configWithCompanion.style.assistantName).toBe('Nova');
    expect(configWithCompanion.ui.companionPalette).toBe('mint');
    await expect(page.locator('#btn-chat-live')).toBeVisible();
    await expect(page.locator('#btn-chat-screen')).toBeVisible();
    await expect(page.locator('#btn-chat-mic')).toBeVisible();
    await expect(page.locator('#chat-auto-speak')).toBeVisible();
    await expect(page.locator('#chat-agent-mode')).toBeVisible();
    await expect(page.locator('#chat-voice-ctrl')).toBeVisible();
    await page.click('#btn-chat-av-toggle');
    await expect(page.locator('#chat-av-panel')).toBeVisible();
    await expect(page.locator('#chat-mic-select')).toBeVisible();
    await expect(page.locator('#chat-gesture-target')).toBeVisible();
    await expect(page.locator('#btn-chat-voice-help')).toBeVisible();
    await expect(page.locator('#chat-audio-ctrl')).toBeVisible();
    await expect(page.locator('#btn-chat-cam')).toBeVisible();
    await expect(page.locator('#btn-chat-face-id')).toBeVisible();
    await expect(page.locator('#btn-chat-face-enroll')).toBeVisible();
    await expect(page.locator('#chat-face-auto')).toBeVisible();
    await page.click('#btn-chat-av-toggle');
    await page.click('#btn-sidebar-settings');
    await page.click('#settings-subnav .nav-btn[data-tab="knowledge"]');
    await expect(page.locator('#btn-rag-video')).toBeVisible();
    await expect(page.locator('#meeting-card')).toBeVisible();
    await expect(page.locator('#memory-ttl')).toBeVisible();
    await expect(page.locator('#chk-rag-watch')).toBeVisible();
    await expect(page.locator('#btn-rag-ocr-image')).toBeVisible();
    await expect(page.locator('#chk-rag-embeddings')).toBeVisible();
    await page.click('#settings-subnav [data-goto-tab="agent"]');
    await expect(page.locator('#btn-agent-plan')).toBeVisible();
    await expect(page.locator('#mcp-card')).toBeVisible();
    await expect(page.locator('#btn-web-summarize')).toBeVisible();
    await expect(page.locator('#btn-face-cam')).toBeVisible();
    await page.click('#btn-sidebar-settings');
    await page.click('#settings-subnav .nav-btn[data-tab="knowledge"]');
    await page.fill('#memory-input', 'Test E2E : réponse courte.');
    await page.click('#btn-memory-add');
    await expect(page.locator('#memory-list')).toContainText('Test E2E : réponse courte.');
    // Guardian native confirmation: first cancel (0), then allow once (1)
    await app.evaluate(({ dialog }) => {
      globalThis.__orvionOrigShowMessageBox = dialog.showMessageBox.bind(dialog);
      globalThis.__orvionDialogCalls = [];
      globalThis.__orvionNextDialogResponse = 0;
      dialog.showMessageBox = async (_win, opts) => {
        globalThis.__orvionDialogCalls.push({ title: opts?.title, message: opts?.message });
        return { response: globalThis.__orvionNextDialogResponse };
      };
    });
    try {
      await page.click('#memory-list .knowledge-item button');
      await expect(page.locator('#memory-list')).toContainText('Test E2E : réponse courte.');
      await app.evaluate(() => {
        globalThis.__orvionNextDialogResponse = 1;
      });
      await page.click('#memory-list .knowledge-item button');
      await expect(page.locator('#memory-list')).toContainText('Aucun souvenir');
      const dialogCalls = await app.evaluate(() => globalThis.__orvionDialogCalls);
      expect(dialogCalls.length).toBe(2);
      expect(dialogCalls[0].title).toBe('Orvion Guardian');
      expect(dialogCalls[0].message).toContain('memory.delete');
    } finally {
      await app.evaluate(({ dialog }) => {
        if (globalThis.__orvionOrigShowMessageBox) {
          dialog.showMessageBox = globalThis.__orvionOrigShowMessageBox;
          delete globalThis.__orvionOrigShowMessageBox;
        }
        delete globalThis.__orvionDialogCalls;
        delete globalThis.__orvionNextDialogResponse;
      });
    }

    // Palette Ctrl+K
    await page.keyboard.press('Control+k');
    await expect(page.locator('#cmd-modal')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#cmd-modal')).toBeHidden();
    await expect(page.locator('#confirm-voice-hint')).toBeAttached();

    // Assistant 3/3 : choix Interface Essentielle vs Interface Complète (Expert)
    await page.click('#settings-subnav [data-goto-tab="dashboard"]');
    await page.click('#btn-open-wizard');
    await expect(page.locator('#wizard-modal')).toBeVisible();
    await expect(page.locator('#wizard-title')).toContainText('1/3');
    await page.click('#wizard-next');
    await expect(page.locator('#wizard-title')).toContainText('2/3');
    await page.click('#wizard-next');
    await expect(page.locator('#wizard-title')).toContainText('3/3');
    await expect(page.locator('[data-wizard-ui="essential"]')).toBeVisible();
    await expect(page.locator('[data-wizard-ui="expert"]')).toBeVisible();
    await page.click('[data-wizard-ui="essential"]');
    await page.click('#wizard-next');
    await expect(page.locator('#wizard-modal')).toBeHidden();
    await expect(page.locator('body')).toHaveClass(/simple-mode/);
    await expect(page.locator('#tab-dashboard')).toHaveAttribute('data-dash-layout', 'focus');

    // En disposition Essentiel, la catégorie Outils (où se trouve l'assistant) est masquée jusqu'à filtre
    await page.click('.dash-cat-pill[data-cat-filter="peripherals"]');
    await page.click('#btn-open-wizard');
    await expect(page.locator('#wizard-title')).toContainText('1/3');
    await page.click('#wizard-next');
    await expect(page.locator('#wizard-title')).toContainText('2/3');
    await page.click('#wizard-next');
    await page.click('[data-wizard-ui="expert"]');
    await page.click('#wizard-next');
    await expect(page.locator('#wizard-modal')).toBeHidden();
    await expect(page.locator('body')).not.toHaveClass(/simple-mode/);
    await expect(page.locator('#tab-dashboard')).toHaveAttribute('data-dash-layout', 'standard');
  } finally {
    if (app) await app.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});
