'use strict';

const assert = require('assert');
const os = require('os');
const path = require('path');
const fs = require('fs');

const { detectHardware, classifyHardwareTier, sampleCpuUsagePct, collectLiveMetrics } = require('../src/core/hardware');
const { normalizeAlertSettings, evaluateResourceAlerts } = require('../src/core/alerts');
const { BUILTIN_ROUTINES, validateRoutineStep, loadRoutines, saveCustomRoutine, deleteCustomRoutine, matchRoutineByVoice } = require('../src/core/routines');
const { buildMeetingSummaryPrompt, buildFallbackMeetingSummary, saveMeetingReport, listMeetings, deleteMeeting } = require('../src/core/meetings');
const { getRecommendations } = require('../src/core/catalog');
const { redactSecrets, getDefaultPaths, loadConfig, saveConfig, patchSenseConfigToml, readOfflineOllamaManifests, generateStartOrvionScript, compareSemver } = require('../src/core/config');
const { PIPER_VOICES, KOKORO_VOICES, ALL_VOICES, resolvePiperVoice, buildSystemPrompt, buildSenseSystemPrompt, normalizeAssistantName } = require('../src/core/voices');
const { loadMemory, addMemoryItem, deleteMemoryItem, clearMemory, setMemoryEnabled, formatMemoryContext, syncMemoryToHermesSoul, extractMemorySuggestions } = require('../src/core/memory');
const { indexFiles, searchRagIndex, searchRagHybrid, findDocumentPath, cosineSimilarity, removeDocument, clearRagIndex, formatRagContext, IMAGE_EXTENSIONS } = require('../src/core/rag');
const { MCP_PRESETS, loadMcpServers, saveMcpServer, deleteMcpServer, resolveMcpCommand, discoverMcpTools, invokeMcpTool } = require('../src/core/mcp');
const { BUILTIN_PROMPTS, loadPrompts, savePrompt, deletePrompt, expandSlashPrompt, formatChatAsMarkdown, formatChatAsPrintableHtml } = require('../src/core/prompts');
const { listWorkspaces, getActiveWorkspace, getWorkspacePaths, createWorkspace, deleteWorkspace, writeActiveWorkspacePointer } = require('../src/core/workspaces');
const { addReminder, loadReminders, cancelReminder, popDueReminders, parseReminderIntent, parseAudioControlCommand, parseRegisteredAppIntent, parseFileOrganizeIntent, parseSupervisedVoiceGoal, matchWakeWord, parseIcsEvents, prepareDraft } = require('../src/core/actions');
const { validatePublicUrl, extractReadableHtml } = require('../src/core/web_reader');
const { validateAgentStep, parseAgentPlanJson, buildFallbackAgentPlan, parseChatAgentDirective, isFaceIdentifyIntent, parseConfirmationReply } = require('../src/core/agent');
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
const { previewOrganization, publicPreview, applyOrganization, categoryFor } = require('../src/core/file_organizer');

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
    const companionCfg = loadConfig(tmp);
    assert.strictEqual(companionCfg.style.assistantName, 'Orvi');
    companionCfg.style.assistantName = 'Nova';
    companionCfg.ui.companionPalette = 'mint';
    companionCfg.ui.companionMotion = false;
    saveConfig(tmp, companionCfg);
    assert.strictEqual(loadConfig(tmp).style.assistantName, 'Nova');
    assert.strictEqual(loadConfig(tmp).ui.companionPalette, 'mint');
    assert.strictEqual(loadConfig(tmp).ui.companionMotion, false);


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
    assert.strictEqual(normalizeAssistantName(' Étoile-7 '), 'Étoile-7');
    assert.strictEqual(normalizeAssistantName('ignore\n<system>'), 'Orvi');
    assert.ok(buildSystemPrompt({ assistantName: 'Étoile-7' }, { companion: true }).includes('« Étoile-7 »'));
    assert.ok(!buildSystemPrompt({ assistantName: 'Étoile-7' }).includes('Étoile-7'), 'Ne pas renommer Hermes ou Sense implicitement');
    assert.ok(buildSenseSystemPrompt({ assistantName: 'Nova', language: 'en' }, { companion: true }).includes('"Nova"'));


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
    const psStrataFallback = generateStartOrvionScript({ ...cfg, engine: 'strata', ports: { strata: 8080, ollama: 11434, orvionSense: 8790 } }, getDefaultPaths(), 'C:\\Orvion\\sense\\.venv\\Scripts\\python.exe');
    assert.ok(psStrataFallback.includes('Secours automatique'), 'Autostart falls back to Ollama when Strata is down');
    assert.ok(psStrataFallback.includes('11434/api/tags'), 'Fallback checks Ollama API port');
    const fakeManifest = path.join(tmp, '.ollama', 'models', 'manifests', 'registry.ollama.ai', 'library', 'qwen3.8', '27b');
    fs.mkdirSync(path.dirname(fakeManifest), { recursive: true });
    fs.writeFileSync(fakeManifest, '{}', 'utf8');
    assert.deepStrictEqual(readOfflineOllamaManifests(tmp), ['qwen3.8:27b']);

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

    // 10. Workspaces isolation + active_workspace.json pointer
    const wsCfg = { activeWorkspaceId: 'perso', workspaces: [] };
    assert.strictEqual(listWorkspaces(wsCfg).length, 3);
    const createdWs = createWorkspace(wsCfg, 'Client Alpha', '🏢');
    assert.strictEqual(createdWs.ok, true);
    wsCfg.workspaces = createdWs.workspaces;
    wsCfg.activeWorkspaceId = createdWs.workspace.id;
    assert.strictEqual(getActiveWorkspace(wsCfg).name, 'Client Alpha');
    const pPerso = getWorkspacePaths(tmp, 'perso');
    const pWork = getWorkspacePaths(tmp, 'travail');
    assert.notStrictEqual(pPerso.memoryFile, pWork.memoryFile);
    const ptrPath = writeActiveWorkspacePointer(tmp, getActiveWorkspace(wsCfg), getWorkspacePaths(tmp, createdWs.workspace.id));
    assert.ok(fs.existsSync(ptrPath));
    const delWs = deleteWorkspace(wsCfg, createdWs.workspace.id);
    assert.strictEqual(delWs.ok, true);
    assert.strictEqual(delWs.activeWorkspaceId, 'perso');

    // 11. Kokoro voices catalog + hybrid RAG cosine fusion + findDocumentPath
    assert.strictEqual(KOKORO_VOICES.length, 3);
    assert.strictEqual(ALL_VOICES.length, process.platform === 'darwin' ? 9 : 8);
    assert.strictEqual(resolvePiperVoice('kokoro:ff_siwis').engine, 'kokoro');
    for (const v of KOKORO_VOICES) assert.strictEqual(v.license, 'Apache-2.0');
    assert.ok(cosineSimilarity([1, 0], [1, 0]) > 0.99);
    const hRagFile = path.join(tmp, 'hybrid_rag.json');
    fs.writeFileSync(hRagFile, JSON.stringify({
      version: 1,
      docs: [{ id: 'hd1', name: 'secu.md', path: mdFile }],
      chunks: [
        { id: 'hd1:0', docId: 'hd1', docName: 'secu.md', index: 0, text: 'Protection des clés privées DPAPI', tokens: ['protection', 'cles', 'privees', 'dpapi'], embedding: [0.9, 0.1] },
        { id: 'hd1:1', docId: 'hd1', docName: 'secu.md', index: 1, text: 'Recette de tarte aux pommes', tokens: ['recette', 'tarte', 'pommes'], embedding: [0.0, 1.0] },
      ],
    }), 'utf8');
    assert.strictEqual(findDocumentPath(hRagFile, 'secu.md'), mdFile);
    const hyb = await searchRagHybrid(hRagFile, 'coffre secret', { topK: 2, useEmbeddings: true, queryEmbedding: [1.0, 0.0] });
    assert.strictEqual(hyb.mode, 'hybrid');
    assert.strictEqual(hyb.hits[0].excerpt.includes('DPAPI'), true);

    // 12. Local Actions: reminders, RFC 5545 .ics parser & draft confirmation guard
    const remFile = path.join(tmp, 'reminders.json');
    const rAdd = addReminder(remFile, { text: 'Pause café', delayMinutes: 15 });
    assert.strictEqual(rAdd.ok, true);
    assert.strictEqual(loadReminders(remFile).length, 1);
    assert.strictEqual(parseReminderIntent('Rappelle-moi dans 5 minutes de sortir le plat').delayMinutes, 5);
    addReminder(remFile, { text: 'Expiré', dueAt: new Date(Date.now() - 10000).toISOString() });
    const popped = popDueReminders(remFile);
    assert.strictEqual(popped.due.length, 1);
    cancelReminder(remFile, rAdd.item.id);
    assert.strictEqual(loadReminders(remFile).length, 0);

    const sampleIcs = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT',
      'SUMMARY:Réunion Orvion',
      'DTSTART:20261230T090000Z',
      'LOCATION:Visio',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
    const evts = parseIcsEvents(sampleIcs, { calendarName: 'Test' });
    assert.strictEqual(evts.length, 1);
    assert.strictEqual(evts[0].summary, 'Réunion Orvion');

    const draftsDir = path.join(tmp, 'drafts');
    const unconfirmed = prepareDraft(draftsDir, { title: 'Note test', content: 'Bonjour', confirmed: false });
    assert.strictEqual(unconfirmed.ok, false);
    assert.strictEqual(unconfirmed.needsConfirmation, true);
    const confirmed = prepareDraft(draftsDir, { title: 'Note test', content: 'Bonjour', confirmed: true });
    assert.strictEqual(confirmed.ok, true);
    assert.ok(fs.existsSync(confirmed.path));

    // 13. Chat IA voice/audio control command parser
    assert.strictEqual(parseAudioControlCommand('Monte le son').action, 'volume_up');
    assert.strictEqual(parseAudioControlCommand('Baisse le volume').action, 'volume_down');
    assert.strictEqual(parseAudioControlCommand('Coupe le son').action, 'volume_mute');
    assert.strictEqual(parseAudioControlCommand('Pause').action, 'media_play_pause');
    assert.strictEqual(parseAudioControlCommand('Piste suivante').action, 'media_next');
    assert.strictEqual(parseAudioControlCommand('Piste précédente').action, 'media_prev');
    assert.strictEqual(parseAudioControlCommand('Ouvre la calculatrice').arg, 'calc');
    assert.deepStrictEqual(parseAudioControlCommand('Orvi, ouvre Outlook'),{action:'open_app',arg:'outlook'});
    assert.deepStrictEqual(parseAudioControlCommand('Orvi, ouvre mes fichiers'),{action:'open_app',arg:'explorer'});
    assert.deepStrictEqual(parseAudioControlCommand('Orvi, ouvre Edge'),{action:'edge_open'});
    assert.strictEqual(parseSupervisedVoiceGoal('Orvi, prépare un plan pour ouvrir Word et créer un document'),'ouvrir Word et créer un document');
    assert.strictEqual(parseSupervisedVoiceGoal('Ne prépare un plan pour supprimer les fichiers'),null);

    assert.deepStrictEqual(parseAudioControlCommand('Lance Word'),{action:'open_app',arg:'word'});
    assert.deepStrictEqual(parseAudioControlCommand('Ouvre Excel'),{action:'open_app',arg:'excel'});
    assert.deepStrictEqual(parseAudioControlCommand('Ouvre PowerPoint'),{action:'open_app',arg:'powerpoint'});
    assert.deepStrictEqual(parseAudioControlCommand('Ouvre Google Chrome'),{action:'open_app',arg:'chrome'});
    assert.deepStrictEqual(parseAudioControlCommand('Ouvre Firefox'),{action:'open_app',arg:'firefox'});
    assert.strictEqual(parseRegisteredAppIntent('Ouvre Excel et supprime des fichiers'),null);
    assert.strictEqual(parseRegisteredAppIntent('Ouvre constructor'),null);
    assert.strictEqual(parseRegisteredAppIntent('Ouvre Outlook.exe /danger'),null);
    assert.strictEqual(parseAudioControlCommand('Ne redémarre pas mon PC'),null);
    assert.strictEqual(parseAudioControlCommand('Comment éteins le PC'),null);
    assert.strictEqual(parseAudioControlCommand('Va sur Outlook').action,'edge_open_url');
    assert.strictEqual(parseFileOrganizeIntent('Orvi, classe mes fichiers.'),true);
    assert.strictEqual(parseFileOrganizeIntent('Trie les téléchargements'),true);
    assert.strictEqual(parseFileOrganizeIntent('Comment classer mes fichiers ?'),false);
    assert.strictEqual(parseFileOrganizeIntent('Ne classe pas mes fichiers'),false);
    assert.strictEqual(parseFileOrganizeIntent('Classe C:/Windows'),false);
    assert.strictEqual(parseFileOrganizeIntent('Organise mes fichiers puis supprime les originaux'),false);
    assert.strictEqual(validateAgentStep({tool:'windows_action',args:{action:'open_app',arg:'outlook'}}).ok,true);
    assert.strictEqual(validateAgentStep({tool:'windows_action',args:{action:'open_app',arg:'outlook.exe /a'}}).ok,false);

    // Non-destructive file organizer: exact preview, bounded allowlist, source unchanged.
    const sortDir=path.join(tmp,'sort-fixtures');
    fs.mkdirSync(sortDir);
    fs.writeFileSync(path.join(sortDir,'note.txt'),'note originale');
    fs.writeFileSync(path.join(sortDir,'photo.jpg'),Buffer.from([1,2,3]));
    fs.writeFileSync(path.join(sortDir,'inconnu.exe'),'pas une application');
    fs.mkdirSync(path.join(sortDir,'sous-dossier'));
    fs.writeFileSync(path.join(sortDir,'sous-dossier','ne-pas-copier.txt'),'interne');
    try{fs.symlinkSync(path.join(sortDir,'note.txt'),path.join(sortDir,'lien.txt'));}catch{/* Windows can require special privileges */}
    assert.strictEqual(categoryFor('../secret.txt'),null);
    assert.strictEqual(categoryFor('.secret.txt'),null);
    const plan=await previewOrganization(sortDir);
    assert.deepStrictEqual(publicPreview(plan).files.map(x=>x.name).sort(),['note.txt','photo.jpg']);
    assert.ok(!fs.readdirSync(sortDir).some(x=>x.startsWith('Orvion-Classement-')),'Preview must not write');
    fs.writeFileSync(path.join(sortDir,'photo.jpg'),Buffer.from([4,5,6,7]));
    const sorted=await applyOrganization(plan);
    assert.deepStrictEqual(sorted.copied,['note.txt']);
    assert.equal(sorted.failures.length,1);
    assert.equal(fs.readFileSync(path.join(sorted.output,'Documents','note.txt'),'utf8'),'note originale');
    assert.equal(fs.readFileSync(path.join(sortDir,'note.txt'),'utf8'),'note originale');
    assert.deepStrictEqual(fs.readFileSync(path.join(sortDir,'photo.jpg')),Buffer.from([4,5,6,7]));
    assert.ok(!fs.existsSync(path.join(sorted.output,'Images','photo.jpg')));
    const sorted2=await applyOrganization(await previewOrganization(sortDir));
    assert.notEqual(sorted2.output,sorted.output);
    assert.deepStrictEqual(sorted2.copied.sort(),['note.txt','photo.jpg']);
    assert.deepStrictEqual(fs.readFileSync(path.join(sorted2.output,'Images','photo.jpg')),Buffer.from([4,5,6,7]));

    assert.strictEqual(parseAudioControlCommand('Verrouille mon PC').action, 'lock_screen');
    assert.strictEqual(parseAudioControlCommand('Active le mode veille').action, 'standby_on');
    assert.strictEqual(parseAudioControlCommand('Regarde mon écran').action, 'screen_vision');
    assert.strictEqual(parseAudioControlCommand('Rappelle-moi dans 10 minutes de boire').action, 'reminder');
    assert.strictEqual(parseAudioControlCommand('Quel est mon agenda du jour ?').action, 'calendar_today');
    assert.strictEqual(parseAudioControlCommand('Explique-moi les promesses JavaScript'), null);

    // 14. Wake-word matcher with phonetic & fuzzy variants
    assert.deepStrictEqual(matchWakeWord('Orvion.'), { triggered: true, command: '' });
    assert.deepStrictEqual(matchWakeWord('Salut Orion, monte le son'), { triggered: true, command: 'monte le son' });
    assert.deepStrictEqual(matchWakeWord('Aurion !'), { triggered: true, command: '' });
    assert.strictEqual(matchWakeWord('Orvione, quelle heure est-il ?').triggered, true);
    assert.strictEqual(matchWakeWord('Horion pause').triggered, true);
    assert.strictEqual(matchWakeWord('Au rayon météo').triggered, true);
    assert.deepStrictEqual(matchWakeWord('Jarviss ouvre la calculatrice', 'jarvis'), { triggered: true, command: 'ouvre la calculatrice' });
    assert.deepStrictEqual(matchWakeWord('Bonjour tout le monde'), { triggered: false, command: '' });

    // 15. Anti-SSRF web reader + HTML extraction
    assert.strictEqual(validatePublicUrl('https://fr.wikipedia.org/wiki/Orvion').ok, true);
    assert.strictEqual(validatePublicUrl('http://127.0.0.1:8790/health').ok, false);
    assert.strictEqual(validatePublicUrl('http://192.168.1.10/admin').ok, false);
    assert.strictEqual(validatePublicUrl('file:///C:/Windows/win.ini').ok, false);
    const parsedHtml = extractReadableHtml('<html><head><title>Test &amp; Demo</title></head><body><script>evil()</script><article><h1>Bonjour</h1><p>Contenu lisible.</p></article></body></html>');
    assert.strictEqual(parsedHtml.title, 'Test & Demo');
    assert.ok(parsedHtml.text.includes('Contenu lisible') && !parsedHtml.text.includes('evil'));

    // 16. Supervised Agent step validator & planner
    assert.strictEqual(validateAgentStep({ tool: 'rm_shell', args: {} }).ok, false);
    assert.strictEqual(validateAgentStep({ tool: 'web_fetch', args: { url: 'http://localhost:8080' } }).ok, false);
    assert.strictEqual(validateAgentStep({ tool: 'windows_action', args: { action: 'open_app', arg: 'evil.exe' } }).ok, false);
    assert.strictEqual(validateAgentStep({ tool: 'windows_action', args: { action: 'open_app', arg: 'calc' } }).ok, true);
    const parsedPlan = parseAgentPlanJson('```json\n[{"tool":"web_search","description":"Chercher","args":{"query":"Python 3.13"}},{"tool":"bad_tool","args":{}}]\n```');
    assert.strictEqual(parsedPlan.length, 1);
    assert.strictEqual(parsedPlan[0].tool, 'web_search');
    assert.ok(buildFallbackAgentPlan('Ouvre la calculatrice').some((s) => s.tool === 'windows_action'));

    // 17. Chat IA inline Agent/Web directives & face recognition intent
    assert.deepStrictEqual(parseChatAgentDirective('/agent Ouvre la calculatrice', false), { mode: 'agent', goal: 'Ouvre la calculatrice' });
    assert.deepStrictEqual(parseChatAgentDirective('/web https://fr.wikipedia.org/wiki/Orvion', false), { mode: 'web', url: 'https://fr.wikipedia.org/wiki/Orvion', prompt: '' });
    assert.strictEqual(parseChatAgentDirective('/web http://127.0.0.1:8790/health', false).mode, 'web_error');
    assert.deepStrictEqual(parseChatAgentDirective('Résume https://example.com/article', false), { mode: 'web', url: 'https://example.com/article', prompt: 'Résume https://example.com/article' });
    assert.strictEqual(parseChatAgentDirective('Cherche Python 3.13', true).mode, 'agent');
    assert.strictEqual(parseChatAgentDirective('Explique-moi les promesses JS', false), null);
    assert.strictEqual(isFaceIdentifyIntent('Qui suis-je ?'), true);
    assert.strictEqual(isFaceIdentifyIntent('Tu me reconnais ?'), true);
    assert.strictEqual(isFaceIdentifyIntent('Quelle heure est-il ?'), false);

    // 18. Voice / text confirmation reply parser ("d'accord", "ok", "non", "synthétise")
    assert.strictEqual(parseConfirmationReply("d'accord"), 'approve');
    assert.strictEqual(parseConfirmationReply('OK !'), 'approve');
    assert.strictEqual(parseConfirmationReply('Oui, vas-y.'), 'approve');
    assert.strictEqual(parseConfirmationReply('je valide'), 'approve');
    assert.strictEqual(parseConfirmationReply('Non merci'), 'reject');
    assert.strictEqual(parseConfirmationReply('Ignore'), 'reject');
    assert.strictEqual(parseConfirmationReply('Annule'), 'reject');
    assert.strictEqual(parseConfirmationReply('Synthétise'), 'synthesize');
    assert.strictEqual(parseConfirmationReply('Résume'), 'synthesize');
    assert.strictEqual(parseConfirmationReply('Quel temps fait-il demain à Paris ?'), null);

    // 19. Microsoft Edge voice commands & supervised Agent validation
    assert.strictEqual(parseAudioControlCommand('Ouvre Edge').action, 'edge_open');
    assert.strictEqual(parseAudioControlCommand('Cherche sur Edge Orvion GitHub').action, 'edge_search');
    assert.strictEqual(parseAudioControlCommand('Va sur wikipedia').action, 'edge_open_url');
    assert.strictEqual(parseAudioControlCommand('Nouvel onglet').action, 'browser_new_tab');
    assert.strictEqual(parseAudioControlCommand("Ferme l'onglet").action, 'browser_close_tab');
    assert.strictEqual(parseAudioControlCommand('Onglet suivant').action, 'browser_next_tab');
    assert.strictEqual(parseAudioControlCommand('Page précédente').action, 'browser_back');
    assert.strictEqual(parseAudioControlCommand('Actualise la page').action, 'browser_refresh');
    assert.strictEqual(parseAudioControlCommand('Descends la page').action, 'browser_scroll_down');
    assert.strictEqual(parseAudioControlCommand('Lis la page dans Edge').action, 'browser_read_aloud');
    assert.strictEqual(validateAgentStep({ tool: 'windows_action', args: { action: 'edge_open' } }).ok, true);
    assert.strictEqual(validateAgentStep({ tool: 'windows_action', args: { action: 'browser_new_tab' } }).ok, true);
    assert.strictEqual(validateAgentStep({ tool: 'windows_action', args: { action: 'edge_open_url', arg: 'https://fr.wikipedia.org' } }).ok, true);
    assert.strictEqual(validateAgentStep({ tool: 'windows_action', args: { action: 'edge_open_url', arg: 'http://127.0.0.1:8790' } }).ok, false);

    // 20. Full PC / Windows voice control parity & power guards
    assert.strictEqual(parseAudioControlCommand('Mets le PC en veille').action, 'sleep_pc');
    assert.strictEqual(parseAudioControlCommand('Active le mode veille').action, 'standby_on');
    assert.strictEqual(parseAudioControlCommand("Redémarre l'ordinateur").action, 'restart_pc');
    assert.strictEqual(parseAudioControlCommand('Éteins le PC').action, 'shutdown_pc');
    assert.strictEqual(parseAudioControlCommand('Ferme la fenêtre').action, 'window_close');
    assert.strictEqual(parseAudioControlCommand('État du PC').action, 'pc_status');
    assert.strictEqual(parseAudioControlCommand('Recherche Windows').action, 'windows_search');
    assert.strictEqual(parseAudioControlCommand('Paramètres rapides').action, 'quick_settings');
    assert.strictEqual(parseAudioControlCommand("Capture d'écran").action, 'screenshot_tool');
    assert.strictEqual(parseAudioControlCommand('Historique presse-papiers').action, 'clipboard_history');
    assert.strictEqual(parseAudioControlCommand('Nouveau bureau virtuel').action, 'new_desktop');
    assert.strictEqual(parseAudioControlCommand('Ferme le bureau virtuel').action, 'close_desktop');
    assert.strictEqual(parseAudioControlCommand('Active Minority Report').action, 'minority_on');
    assert.strictEqual(parseAudioControlCommand('Copie').action, 'copy');
    assert.strictEqual(parseAudioControlCommand('Colle').action, 'paste');
    assert.strictEqual(parseAudioControlCommand('Sauvegarde').action, 'save_file');
    assert.deepStrictEqual(parseAudioControlCommand('Tape au clavier Bonjour'), { action: 'type_text', arg: 'Bonjour' });
    assert.deepStrictEqual(parseAudioControlCommand('Ouvre Téléchargements'), { action: 'open_app', arg: 'downloads' });
    assert.strictEqual(parseAudioControlCommand('Écris-moi un poème'), null);
    assert.strictEqual(validateAgentStep({ tool: 'windows_action', args: { action: 'pc_status' } }).ok, true);
    assert.strictEqual(validateAgentStep({ tool: 'windows_action', args: { action: 'type_text', arg: 'Bonjour' } }).ok, true);
    assert.strictEqual(validateAgentStep({ tool: 'windows_action', args: { action: 'open_app', arg: 'downloads' } }).ok, true);

    // 21. v2.10.0 live PC metrics & dashboard layout/view/charts defaults
    const cpu1 = sampleCpuUsagePct();
    assert.ok(typeof cpu1 === 'number' && cpu1 >= 0 && cpu1 <= 100);
    const live = await collectLiveMetrics(tmp, { freeGB: 100, totalGB: 500 });
    assert.ok(typeof live.cpuPct === 'number' && live.cpuPct >= 0 && live.cpuPct <= 100);
    assert.ok(typeof live.ramPct === 'number' && live.ramPct >= 0 && live.ramPct <= 100);
    assert.ok(live.disk && live.disk.usedPct === 80);
    const defCfg = loadConfig(path.join(tmp, 'dash-cfg'), getDefaultPaths());
    assert.strictEqual(defCfg.ui.dashboardLayout, 'standard');
    assert.strictEqual(defCfg.ui.dashboardView, 'cards');
    assert.strictEqual(defCfg.ui.dashboardShowCharts, true);
    assert.strictEqual(defCfg.ui.dashboardChartStyle, 'area');

    // 22. v3.0.0 resource alerts, routines & local meetings
    const normAlerts = normalizeAlertSettings({ vramPct: 120, gpuTempC: 30, cooldownSec: 5 });
    assert.strictEqual(normAlerts.vramPct, 100);
    assert.strictEqual(normAlerts.gpuTempC, 55);
    assert.strictEqual(normAlerts.cooldownSec, 30);
    const cooldowns = {};
    const eval1 = evaluateResourceAlerts(
      { cpuPct: 96, ramPct: 94, gpu: { totalMiB: 16384, vramPct: 97, tempC: 85 } },
      { enabled: true, vramPct: 95, ramPct: 92, gpuTempC: 82, cpuPct: 95, cooldownSec: 180 },
      cooldowns,
      1000
    );
    assert.strictEqual(eval1.active.length, 4);
    assert.strictEqual(eval1.newlyFired.length, 4);
    const eval2 = evaluateResourceAlerts(
      { cpuPct: 96, ramPct: 94, gpu: { totalMiB: 16384, vramPct: 97, tempC: 85 } },
      { enabled: true, vramPct: 95, ramPct: 92, gpuTempC: 82, cpuPct: 95, cooldownSec: 180 },
      cooldowns,
      5000
    );
    assert.strictEqual(eval2.active.length, 4);
    assert.strictEqual(eval2.newlyFired.length, 0);

    assert.strictEqual(BUILTIN_ROUTINES.length, 4);
    assert.strictEqual(validateRoutineStep({ type: 'apply_mode', mode: 'bad' }).ok, false);
    const rtDir = path.join(tmp, 'rt');
    const savedRt = saveCustomRoutine(rtDir, { name: 'Revue Sprint', steps: [{ type: 'pc_status' }] });
    assert.strictEqual(savedRt.ok, true);
    assert.strictEqual(loadRoutines(rtDir).length, 5);
    assert.strictEqual(matchRoutineByVoice('Lance la routine Mode Travail', loadRoutines(rtDir)).id, 'work');
    assert.strictEqual(matchRoutineByVoice('Lance la routine Revue Sprint', loadRoutines(rtDir)).id, savedRt.routine.id);
    assert.strictEqual(deleteCustomRoutine(rtDir, 'work').ok, false);
    assert.strictEqual(deleteCustomRoutine(rtDir, savedRt.routine.id).ok, true);

    const mDir = path.join(tmp, 'meetings');
    assert.ok(buildMeetingSummaryPrompt('Sync', 'Bonjour').includes('Décisions prises'));
    const savedMt = saveMeetingReport(mDir, {
      title: 'Point Produit',
      durationSec: 125,
      mode: 'both',
      summary: buildFallbackMeetingSummary('Action 1: livrer v3'),
      transcript: 'Action 1: livrer v3',
    });
    assert.strictEqual(savedMt.ok, true);
    assert.strictEqual(listMeetings(mDir).length, 1);
    assert.strictEqual(deleteMeeting(mDir, savedMt.filename).ok, true);
    assert.strictEqual(listMeetings(mDir).length, 0);

    // 23. v3.0.0 Category 2: MCP stdio client, OCR image RAG, memory TTL & suggestions, Arena/agent mcp_tool
    assert.ok(MCP_PRESETS.length >= 5);
    const mcpDir = path.join(tmp, 'mcp');
    const mockServerPath = path.join(tmp, 'mock_mcp.js');
    fs.writeFileSync(
      mockServerPath,
      [
        'const readline = require("readline");',
        'const rl = readline.createInterface({ input: process.stdin });',
        'rl.on("line", (line) => {',
        '  const msg = JSON.parse(line);',
        '  if (msg.method === "initialize") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2024-11-05", capabilities: {} } }) + "\\n");',
        '  else if (msg.method === "tools/list") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { tools: [{ name: "echo_demo", description: "Renvoie le texte" }] } }) + "\\n");',
        '  else if (msg.method === "tools/call") process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: msg.id, result: { content: [{ type: "text", text: "ECHO:" + (msg.params.arguments.msg || "") }] } }) + "\\n");',
        '});',
      ].join('\n'),
      'utf8'
    );
    const savedMcp = saveMcpServer(mcpDir, { name: 'MockMCP', command: process.execPath, args: [mockServerPath] });
    assert.strictEqual(savedMcp.ok, true);
    assert.strictEqual(loadMcpServers(mcpDir).length, 1);
    const disc = await discoverMcpTools(savedMcp.server);
    assert.strictEqual(disc.ok, true);
    assert.strictEqual(disc.tools[0].name, 'echo_demo');
    const denied = await invokeMcpTool(savedMcp.server, 'echo_demo', { msg: 'nope' }, false);
    assert.strictEqual(denied.ok, false);
    const called = await invokeMcpTool(savedMcp.server, 'echo_demo', { msg: 'orvion' }, true);
    assert.strictEqual(called.ok, true);
    assert.strictEqual(called.output, 'ECHO:orvion');
    assert.strictEqual(validateAgentStep({ tool: 'mcp_tool', args: { serverId: savedMcp.server.id, toolName: 'echo_demo', arguments: { msg: 'ok' } } }).ok, true);
    assert.strictEqual(deleteMcpServer(mcpDir, savedMcp.server.id).ok, true);

    // Windows npx / npm .cmd shim resolution (shell: false, fail-closed on arbitrary batch scripts)
    if (process.platform === 'win32') {
      const rNpx = resolveMcpCommand('npx', ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\Users']);
      assert.strictEqual(rNpx.ok, true);
      assert.ok(/node\.exe$/i.test(rNpx.command), `Expected node.exe, got ${rNpx.command}`);
      assert.ok(/npx-cli\.js$/i.test(rNpx.args[0]), `Expected npx-cli.js, got ${rNpx.args[0]}`);
      assert.deepStrictEqual(rNpx.args.slice(1), ['-y', '@modelcontextprotocol/server-filesystem', 'C:\\Users']);
      const rNpxCmd = resolveMcpCommand('npx.cmd', ['-y', 'pkg']);
      assert.strictEqual(rNpxCmd.ok, true);
      assert.ok(/npx-cli\.js$/i.test(rNpxCmd.args[0]));
    }
    const shimJs = path.join(mcpDir, 'node_modules', 'fake-mcp', 'cli.js');
    fs.mkdirSync(path.dirname(shimJs), { recursive: true });
    fs.writeFileSync(shimJs, 'console.log("ok");\n', 'utf8');
    const shimCmd = path.join(mcpDir, 'fake-mcp.cmd');
    fs.writeFileSync(shimCmd, '@ECHO off\r\n"%_prog%"  "%dp0%\\node_modules\\fake-mcp\\cli.js" %*\r\n', 'utf8');
    const rShim = resolveMcpCommand('fake-mcp', ['--port', '9000'], { ...process.env, PATH: mcpDir + path.delimiter + (process.env.PATH || '') }, 'win32');
    if (process.platform === 'win32') {
      assert.strictEqual(rShim.ok, true);
      assert.ok(/node\.exe$/i.test(rShim.command));
      assert.strictEqual(rShim.args[0], path.resolve(shimJs));
      assert.deepStrictEqual(rShim.args.slice(1), ['--port', '9000']);
    }
    const evilCmd = path.join(mcpDir, 'evil.cmd');
    fs.writeFileSync(evilCmd, '@echo off\r\ncalc.exe\r\n', 'utf8');
    const rEvil = resolveMcpCommand(evilCmd, [], process.env, 'win32');
    assert.strictEqual(rEvil.ok, false);

    // OCR image support in RAG index
    assert.ok(IMAGE_EXTENSIONS.has('.png'));
    const imgFile = path.join(tmp, 'capture_test.png');
    fs.writeFileSync(imgFile, Buffer.from('fake-png-bytes'));
    const ocrRagFile = path.join(tmp, 'ocr_rag.json');
    const ocrIdx = await indexFiles(ocrRagFile, [imgFile], { ocrExtractor: async () => 'Facture serveur Orion 2026 validée' });
    assert.strictEqual(ocrIdx.added, 1);
    const ocrHits = searchRagIndex(ocrRagFile, 'facture orion 2026', 2);
    assert.ok(ocrHits.length === 1 && ocrHits[0].docName === 'capture_test.png');

    // Memory TTL pruning & assisted suggestion detection
    const ttlMemFile = path.join(tmp, 'ttl_memory.json');
    fs.writeFileSync(ttlMemFile, JSON.stringify({
      enabled: true,
      items: [
        { id: 'exp', category: 'note', text: 'Expiré', createdAt: '2025-01-01T00:00:00Z', expiresAt: '2025-01-02T00:00:00Z' },
        { id: 'keep', category: 'preference', text: 'Toujours répondre brièvement', createdAt: '2026-01-01T00:00:00Z', expiresAt: null },
      ],
    }), 'utf8');
    const loadedTtl = loadMemory(ttlMemFile, Date.parse('2026-12-30T00:00:00Z'));
    assert.strictEqual(loadedTtl.items.length, 1);
    assert.strictEqual(loadedTtl.items[0].id, 'keep');
    const suggPref = extractMemorySuggestions('Je préfère des exemples en Python.', []);
    assert.strictEqual(suggPref.length, 1);
    assert.strictEqual(suggPref[0].category, 'preference');
    const suggTmp = extractMemorySuggestions('Cette semaine je travaille sur la migration SQL.', []);
    assert.strictEqual(suggTmp.length, 1);
    assert.strictEqual(suggTmp[0].suggestedTtlDays, 7);
    const suggDup = extractMemorySuggestions('Je préfère des exemples en Python.', [{ text: 'Je préfère des exemples en Python.' }]);
    assert.strictEqual(suggDup.length, 0);

    // 24. v3.0.0 Category 3: Per-workspace slash prompts & chat MD/PDF export
    assert.strictEqual(BUILTIN_PROMPTS.length, 4);
    assert.ok(getWorkspacePaths(tmp, 'code').promptsFile.endsWith('prompts.json'));
    const pFile = path.join(tmp, 'prompts.json');
    const savedPr = savePrompt(pFile, { slug: 'client', title: 'Synthèse client', template: 'Synthétise pour un client :\n{{input}}' });
    assert.strictEqual(savedPr.ok, true);
    assert.strictEqual(loadPrompts(pFile).length, 5);
    assert.strictEqual(expandSlashPrompt('/agent ouvre calc', loadPrompts(pFile)).expanded, false);
    assert.strictEqual(expandSlashPrompt('/web https://example.com', loadPrompts(pFile)).expanded, false);
    const expRes = expandSlashPrompt('/client Nouveau module prêt', loadPrompts(pFile));
    assert.strictEqual(expRes.expanded, true);
    assert.ok(expRes.text.includes('Nouveau module prêt'));
    const expResDef = expandSlashPrompt('/resume Texte court', loadPrompts(pFile));
    assert.strictEqual(expResDef.expanded, true);
    assert.ok(expResDef.text.includes('Texte court'));
    assert.strictEqual(deletePrompt(pFile, 'client').ok, true);

    const sampleChat = { title: 'Test <Export>', messages: [{ role: 'user', content: 'Salut' }, { role: 'assistant', content: 'Bonjour !' }] };
    assert.ok(formatChatAsMarkdown(sampleChat).includes('### 🤖 Orvion'));
    const pHtml = formatChatAsPrintableHtml(sampleChat);
    assert.ok(pHtml.includes('&lt;Export&gt;') && pHtml.includes('Bonjour !'));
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
