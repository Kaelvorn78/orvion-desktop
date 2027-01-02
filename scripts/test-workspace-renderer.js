'use strict';

// Portable browser-only smoke test of the real renderer with a synthetic IPC bridge.
// It tests layout, navigation and persistence UI; it does not test the OS, model or microphone.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { chromium } = require('@playwright/test');

async function main() {
  const shotDir = process.env.ORVION_UI_SCREENSHOTS;
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });
  const browser = await chromium.launch({
    ...(process.env.ORVION_UI_CHROMIUM ? { executablePath: process.env.ORVION_UI_CHROMIUM } : {}),
    headless: true,
    args: ['--disable-dev-shm-usage'],
  });
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', err => errors.push(err.message));
  await page.addInitScript(() => {
    const defaults = {
      onboardingDone: true, language: 'fr', engine: 'ollama', activeModel: 'qwen-mac:latest',
      endpointUrl: 'http://127.0.0.1:11434/v1',
      ui: { theme:'dark', offlineStrict:true, simpleMode:false, companionPalette:'blue', companionMotion:true },
      style: { assistantName:'Orvi', language:'fr', presetId:'warm' },
      briefing: {}, voice: {}, rag: {}, ports: {}, web: {},
    };
    let config = JSON.parse(localStorage.getItem('orvion-ui-test-config') || 'null') || defaults;
    const seedChats = [
      {id:'sample1',title:'Résumé d’un document',messages:[{role:'user',content:'Résume ce document.'},{role:'assistant',content:'Exemple de réponse locale.'}]},
      {id:'sample2',title:'Idées pour Orvion',messages:[{role:'user',content:'Propose trois idées.'}]},
    ];
    let chats = [...seedChats];
    const callback = {};
    let releaseResponse;
    let copies=0;
    let privateNodes=[];let lastIntelligencePayload=null;let guardianPaused=false;let guardianNotes=[];let alwaysOnEnabled=false;let alwaysOnTasks=[];
    window.getSavedTestChats=()=>chats;
    window.getOrvionIntelligencePayload=()=>lastIntelligencePayload;
    window.getOrvionUiTestCopies=()=>copies;
    const api = {
      getConfig:async () => config,
      saveConfig:async (patch) => {
        config = {...config, ...patch, ui:{...config.ui,...patch.ui}, style:{...config.style,...patch.style}, voice:{...config.voice,...patch.voice}};
        localStorage.setItem('orvion-ui-test-config',JSON.stringify(config));
        return config;
      },
      getStatus:async () => ({
        config, strata:{up:false,installed:false}, ollama:{up:true,installed:true,count:1}, hermes:{up:false,installed:false},
        orvionSense:{up:true,installed:true,ready:true}, timestamp:'21:00', autostart:false,
        hwSpec:{gpu:null,cpuModel:'Machine de test',logicalCores:8,freeRamGB:16,totalRamGB:36,cpuPct:4,disk:{freeGB:104,totalGB:250},tier:{label:'Profil de test'}},
        envStatus:{}, media:null,
      }),
      getHardwareCatalog: async () => ({hw:{gpu:null,cpuModel:'Test',logicalCores:8,totalRamGB:36,tier:{label:'Test'}},installedEngines:{ollama:true},ollamaModels:['qwen-mac:latest'],recommendations:[]}),
      getSystemMetrics:async () => ({}),
      listChats:async () => chats,
      saveChat:async (c) => {const result={...c,id:c.id||'created'}; chats=[result,...chats.filter(x=>x.id!==result.id)]; return result;},
      workspacesList:async () => ({workspaces:[{id:'perso',name:'Personnel',icon:'📁'},{id:'code',name:'Code',icon:'📁'}],active:{id:'perso'}}),
      getVoicesStyle: async () => ({voices:[],styles:[],voice:{},style:config.style}),
      memoryGet:async () => ({enabled:true,items:[]}), ragStatus:async () => ({docCount:0,chunkCount:0,docs:[]}),
      webStatus:async () => ({offlineStrict:true,allowedDomains:[]}), facesStatus:async () => ({ready:false}), facesList:async () => ({faces:[]}),
      vaultStatus:async () => ({available:true,keys:[]}), readLog:async () => ({content:'Journal de démonstration'}),
      arenaListTargets:async () => ({targets:[]}),
      chatParseDirective:async (text,agentMode,voiceControl)=>({directive:voiceControl&&/classe mes fichiers/i.test(text)?{mode:'file_organize'}:null}),
      chatAudioCommand:async (text)=>/ouvre Outlook/i.test(text)?{ok:true,matched:true,action:'open_app',message:'Ouverture de Microsoft Outlook classique demandée.'}:{ok:true,matched:false},
      fileOrganizePreview:async ()=>({ok:true,id:'test-plan',folder:'Dossier de démonstration',files:[{name:'Exemple.pdf',category:'Documents',size:1048576},{name:'Image.png',category:'Images',size:2097152}],totalBytes:3145728,skipped:1,capped:false}),
      fileOrganizeCopy:async () => {copies++;return {ok:true,output:'Dossier de démonstration / Orvion-Classement',copied:['Exemple.pdf','Image.png'],failures:[]};},
      fileOrganizeCancel:async ()=>({ok:true}),
      alwaysOnSummary:async()=>({ok:true,available:true,enabled:alwaysOnEnabled,paused:guardianPaused,busy:false}),
      alwaysOnStatus:async()=>({ok:true,available:true,enabled:alwaysOnEnabled,paused:guardianPaused,busy:false,workspace:'Personnel',tasks:alwaysOnTasks}),
      alwaysOnEnable:async enabled=>{alwaysOnEnabled=enabled;callback.onAlwaysOnChanged?.();return {ok:true};},
      alwaysOnCreate:async input=>{alwaysOnTasks.push({id:'sim-job'+alwaysOnTasks.length,...input,nextAt:input.at,status:'scheduled',last:null});callback.onAlwaysOnChanged?.();return {ok:true};},
      alwaysOnCancel:async id=>{alwaysOnTasks=alwaysOnTasks.map(t=>t.id===id?{...t,status:'cancelled',nextAt:null,last:{text:'Annulée par l’utilisateur',status:'cancelled',at:Date.now(),model:''}}:t);callback.onAlwaysOnChanged?.();return {ok:true};},
      alwaysOnDelete:async id=>{alwaysOnTasks=alwaysOnTasks.filter(t=>t.id!==id);callback.onAlwaysOnChanged?.();return {ok:true};},
      guardianStatus:async()=>({ok:true,paused:guardianPaused,encryptedMemoryAvailable:true,events:[{at:new Date().toISOString(),action:'agent.step',phase:'completed'}]}),
      guardianPause:async()=>{guardianPaused=true;alwaysOnEnabled=false;callback.onAlwaysOnChanged?.();const r={ok:true,paused:true,events:[]};callback.onGuardianState?.(r);return r;},
      guardianResume:async()=>{guardianPaused=false;const r={ok:true,paused:false,events:[]};callback.onGuardianState?.(r);return r;},
      guardianNoteAdd:async(input)=>{guardianNotes.push({...input,id:'12345678-1234-1234-1234-123456789012'});return {ok:true,count:guardianNotes.length};},
      guardianNotes:async()=>({ok:true,items:guardianNotes}),
      guardianNoteDelete:async(id)=>{guardianNotes=guardianNotes.filter(n=>n.id!==id);return {ok:true,count:guardianNotes.length};},
      intelligenceSettings:async()=>({ok:true,nodes:privateNodes,offlineStrict:false}),
      intelligenceSaveNodes:async(nodes)=>({ok:true,nodes:privateNodes=nodes.map((n,i)=>({...n,id:n.id||'test-'+i,remote:!n.baseUrl.includes('127.0.0.1')})),offlineStrict:false}),
      intelligenceDiscover:async(includeRemote)=>({ok:true,nodes:privateNodes.map(n=>({...n,status:includeRemote?'online':'blocked',modelCount:includeRemote?1:0})),targets:[{id:'local:qwen',label:'Ollama local · qwen-mac',engine:'ollama',model:'qwen-mac',remote:false,loaded:true,sizeBytes:23*1073741824,eligible:true,score:75,reasons:['Modèle chargé.']}]}),
      intelligenceBenchmark:async(id)=>({ok:true,targetId:id,quality:1,latencyMs:550,tokPerSec:18.5}),
      chatStreamStart: async (payload) => {
        lastIntelligencePayload=payload;
        if(payload.guardianMemory)return {ok:true,reply:'Réponse privée simulée.',tokens:5,elapsedSec:1,tokPerSec:5,model:'fake'};
        if(payload.intelligenceMode==='team'){
          callback.onIntelligenceProgress?.({id:'plan',agent:'orvi',status:'complete',targetLabel:'Ollama local'});
          callback.onIntelligenceProgress?.({id:'worker-dev',agent:'dev',status:'complete',targetLabel:'Qwen local'});
          return {ok:true,reply:'Synthèse simulée de Swarm.',tokens:40,elapsedSec:2,tokPerSec:20,model:'Qwen local',intelligence:{requestedMode:'team',mode:'team',models:['Qwen local']}};
        }
        return new Promise(resolve => {
          releaseResponse = () => resolve({ok:true,reply:'Réponse **de démonstration**.',tokens:6,elapsedSec:1,tokPerSec:6,model:'fake'});
        });
      },
    };
    window.releaseOrvionUiTestResponse = () => releaseResponse?.();
    window.iaLocale = new Proxy(api,{
      get(target,key) {
        if (key in target) return target[key];
        if (String(key).startsWith('on')) return cb => {callback[key]=cb;};
        if (/List|list|Presets|presets/i.test(String(key))) return async () => [];
        return async () => ({ok:true});
      },
    });
  });
  const location = pathToFileURL(path.resolve(__dirname,'../src/renderer/index.html')).href;
  try {
    await page.goto(location);
    await page.waitForFunction(() => document.getElementById('chat-configured-model')?.textContent === 'qwen-mac:latest');
    await page.waitForFunction(() => document.querySelectorAll('.chat-item-title').length >= 2);
    assert.equal(await page.locator('#tab-chat').evaluate(el=>el.classList.contains('active')),true);
    assert.equal(await page.locator('#companion-name').innerText(),'Orvi');
    assert.equal(await page.locator('#global-status').innerText(),'2 / 4 services actifs');
    if (shotDir) await page.screenshot({path:path.join(shotDir,'Orvion-refonte-sombre.png'),animations:'disabled'});

    await page.click('#btn-companion-profile');
    await page.fill('#companion-name-input','Étoile-7');
    await page.selectOption('#companion-palette-input','mint');
    await page.uncheck('#companion-motion-input');
    await page.click('#companion-save');
    await page.waitForFunction(() => document.getElementById('companion-name').textContent === 'Étoile-7');
    assert.equal(await page.locator('#companion-avatar').getAttribute('data-motion'),'off');

    await page.reload();
    await page.waitForFunction(() => document.getElementById('companion-name').textContent === 'Étoile-7');
    assert.equal(await page.locator('#companion-avatar').getAttribute('data-palette'),'mint');
    await page.click('#btn-chat-models-link');
    assert.equal(await page.locator('#tab-models').evaluate(el=>el.classList.contains('active')),true);
    await page.click('#settings-subnav .nav-btn[data-tab="chat"]');
    await page.locator('.chat-item-title').first().click();
    assert.equal(await page.locator('#tab-chat').evaluate(el=>el.classList.contains('active')),true);
    assert.match(await page.locator('#chat-messages').innerText(),/Exemple de réponse/);

    await page.click('#btn-chat-new');
    await page.fill('#chat-input','Écris une phrase de test.');
    await page.click('#btn-chat-send');
    await page.waitForFunction(() => document.getElementById('companion-avatar').dataset.state === 'working');
    await page.evaluate(() => window.releaseOrvionUiTestResponse());
    await page.waitForFunction(() => document.getElementById('chat-messages').textContent.includes('Réponse de démonstration'));
    await page.waitForFunction(() => document.getElementById('companion-avatar').dataset.state === 'idle');
    await page.click('#btn-chat-new');
    await page.fill('#chat-input','Orvi, ouvre Outlook');
    await page.click('#btn-chat-send');
    await page.waitForFunction(()=>document.getElementById('chat-messages').textContent.includes('Ouverture de Microsoft Outlook classique demandée'));
    await page.click('#btn-chat-new');
    await page.fill('#chat-input','Orvi, classe mes fichiers');
    await page.click('#btn-chat-send');
    await page.waitForFunction(()=>document.querySelector('.file-organize-list')?.children.length===2);
    assert.equal(await page.evaluate(()=>window.getOrvionUiTestCopies()),0,'No copies before user approval');
    if(shotDir) await page.screenshot({path:path.join(shotDir,'Orvion-classement-vocal-apercu.png'),animations:'disabled'});
    await page.locator('[data-file-organize-apply="true"]').click();
    await page.waitForFunction(()=>document.querySelector('.file-organize-card').textContent.includes('2 copie(s) créée(s)'));
    assert.equal(await page.evaluate(()=>window.getOrvionUiTestCopies()),1);


    await page.check('#chat-agent-mode');
    assert.match(await page.locator('#chat-mode-badges').innerText(),/Agent activé/);
    await page.uncheck('#chat-agent-mode');
    await page.click('#btn-intelligence-settings');
    await page.fill('#intelligence-node-label','Mac de test');
    await page.fill('#intelligence-node-url','http://100.64.10.20:11434/v1');
    await page.locator('#intelligence-add-node button[type=submit]').click();
    await page.waitForFunction(()=>document.querySelector('#intelligence-nodes').textContent.includes('Mac de test'));
    await page.click('#intelligence-discover-all');
    await page.waitForFunction(()=>document.querySelector('#intelligence-model-list').textContent.includes('qwen-mac'));
    await page.locator('#intelligence-model-list button').click();
    await page.waitForFunction(()=>document.querySelector('#intelligence-benchmark-status').textContent.includes('18.5 tok/s'));
    if(shotDir) await page.screenshot({path:path.join(shotDir,'Orvion-intelligence-machines.png'),animations:'disabled'});
    await page.click('#intelligence-close');
    await page.selectOption('#chat-intelligence-mode','team');
    await page.check('#chat-intelligence-remote');
    await page.click('#btn-chat-new');
    await page.fill('#chat-input','Analyse et conçois une équipe de test.');
    await page.click('#btn-chat-send');
    await page.waitForFunction(()=>document.querySelector('#chat-messages').textContent.includes('Synthèse simulée de Swarm'));
    assert.equal(await page.evaluate(()=>window.getOrvionIntelligencePayload().intelligenceMode),'team');
    assert.equal(await page.evaluate(()=>window.getOrvionIntelligencePayload().intelligenceRemote),true);
    assert.equal(await page.locator('#chat-intelligence-remote').isChecked(),false,'Mesh request permission must reset');
    assert.match(await page.locator('#intelligence-trace').innerText(),/DEV/);
    if(shotDir) await page.screenshot({path:path.join(shotDir,'Orvion-intelligence-swarm.png'),animations:'disabled'});
    await page.selectOption('#chat-intelligence-mode','manual');
    await page.click('#btn-guardian');
    await page.waitForFunction(()=>document.querySelector('#guardian-state').textContent.includes('Protection active'));
    await page.fill('#guardian-note-input','Note chiffrée de démonstration');
    await page.locator('#guardian-note-form button').click();
    await page.waitForFunction(()=>document.querySelector('#guardian-error').textContent.includes('enregistrée'));
    await page.click('#guardian-vault-open');
    await page.waitForFunction(()=>document.querySelector('#guardian-notes').textContent.includes('Note chiffrée de démonstration'));
    if(shotDir) await page.screenshot({path:path.join(shotDir,'Orvion-Guardian-coffre.png'),animations:'disabled'});
    await page.click('#guardian-stop');
    await page.waitForFunction(()=>document.querySelector('#guardian-state').textContent.includes('En pause'));
    assert.equal(await page.locator('#guardian-notes').textContent(),'');
    await page.click('#guardian-resume');
    await page.waitForFunction(()=>document.querySelector('#guardian-state').textContent.includes('Protection active'));
    await page.click('#guardian-close');
    await page.click('#btn-alwayson');
    await page.waitForFunction(()=>document.querySelector('#alwayson-state').textContent.includes('Inactif'));
    await page.selectOption('#alwayson-kind','local_text');
    await page.selectOption('#alwayson-repeat','daily');
    await page.fill('#alwayson-name','Briefing de travail');
    await page.fill('#alwayson-prompt','Prépare un plan de travail avec trois priorités.');
    await page.click('#alwayson-add');
    await page.waitForFunction(()=>document.querySelector('#alwayson-tasks').textContent.includes('Briefing de travail'));
    await page.click('#alwayson-toggle');
    await page.waitForFunction(()=>document.querySelector('#alwayson-state').textContent.includes('Activé'));
    if(shotDir) await page.screenshot({path:path.join(shotDir,'Orvion-Always-On-apercu.png'),animations:'disabled'});
    await page.locator('#alwayson-tasks details summary').click();
    assert.match(await page.locator('#alwayson-tasks details pre').innerText(),/trois priorités/);
    await page.locator('#alwayson-tasks button').click();
    await page.waitForFunction(()=>document.querySelector('#alwayson-tasks').textContent.includes('Annulée'));
    await page.locator('#alwayson-tasks button').click();
    await page.waitForFunction(()=>document.querySelector('#alwayson-tasks').textContent.includes('Aucune tâche'));
    await page.click('#alwayson-close');
    await page.waitForFunction(()=>document.querySelector('#alwayson-tasks').textContent==='');
    await page.click('#btn-guardian');
    await page.click('#guardian-stop');
    await page.waitForFunction(()=>document.querySelector('#guardian-state').textContent.includes('En pause'));
    await page.click('#guardian-resume');
    await page.waitForFunction(()=>document.querySelector('#guardian-state').textContent.includes('Protection active'));
    await page.click('#guardian-close');
    await page.click('#btn-alwayson');
    await page.waitForFunction(()=>document.querySelector('#alwayson-state').textContent.includes('Inactif'));
    await page.click('#alwayson-close');
    await page.click('#btn-chat-new');
    await page.check('#chat-guardian-memory');
    await page.fill('#chat-input','Question privée de test');
    await page.click('#btn-chat-send');
    await page.waitForFunction(()=>document.querySelector('#chat-messages').textContent.includes('Réponse privée simulée.'));
    assert.equal(await page.locator('#chat-guardian-memory').isChecked(),false);
    assert.ok(!(await page.evaluate(()=>JSON.stringify(window.getSavedTestChats()))).includes('Réponse privée simulée.'));
    assert.ok(!(await page.evaluate(()=>JSON.stringify(window.getSavedTestChats()))).includes('Question privée de test'));
    await page.click('#btn-chat-av-toggle');
    assert.equal(await page.locator('#chat-av-panel').isVisible(),true);
    await page.click('#btn-chat-av-toggle');
    assert.equal(await page.locator('#chat-av-panel').isVisible(),false);

    await page.click('#btn-sidebar-settings');
    for (const name of ['general','models','knowledge','voice','briefing','logs']) {
      await page.click('#settings-subnav .nav-btn[data-tab="' + name + '"]');
      assert.equal(await page.locator('#tab-' + name).evaluate(el=>el.classList.contains('active')),true);
    }
    for (const [trigger, dlgId, closeBtn] of [
      ['btn-guardian', 'guardian-dialog', '#guardian-close'],
      ['btn-intelligence-settings', 'intelligence-dialog', '#intelligence-close'],
      ['btn-alwayson', 'alwayson-dialog', '#alwayson-close'],
      ['btn-companion-profile', 'companion-dialog', '#companion-cancel'],
    ]) {
      await page.click('#settings-subnav [data-open-dialog="' + trigger + '"]');
      assert.equal(await page.locator('#' + dlgId).evaluate(d=>d.open),true,dlgId + ' opens from Settings');
      await page.click(closeBtn);
    }
    await page.click('#settings-subnav [data-goto-tab="dashboard"]');
    assert.equal(await page.locator('#tab-dashboard').evaluate(el=>el.classList.contains('active')),true);
    await page.click('.nav-btn[data-tab="agent"]');
    assert.equal(await page.locator('#tab-agent').evaluate(el=>el.classList.contains('active')),true);
    await page.click('#btn-brand-chat');
    assert.equal(await page.locator('#tab-chat').evaluate(el=>el.classList.contains('active')),true);
    await page.click('#btn-lang-toggle');
    await page.waitForFunction(() => document.documentElement.lang === 'en');
    assert.match(await page.locator('#btn-chat-new').innerText(),/New conversation/);
    assert.equal(await page.locator('#alwayson-indicator').innerText(),'Off');
    assert.equal(await page.locator('#companion-state').innerText(),'Idle');
    assert.match(await page.locator('#chat-mode-badges').innerText(),/Audio control/);
    await page.click('#btn-lang-toggle');
    await page.waitForFunction(() => document.documentElement.lang === 'fr');
    assert.equal(await page.locator('#alwayson-indicator').innerText(),'Inactif');
    assert.equal(await page.locator('#companion-state').innerText(),'Au repos');
    await page.click('#btn-theme-toggle');
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'light');
    await page.click('#btn-chat-new');
    if (shotDir) await page.screenshot({path:path.join(shotDir,'Orvion-refonte-clair.png'),animations:'disabled'});
    await page.setViewportSize({width:960,height:640});
    const bounds = await page.locator('#chat-form').boundingBox();
    assert.ok(bounds && bounds.x>=0 && bounds.y>=0 && bounds.x+bounds.width<=960 && bounds.y+bounds.height<=640,'Composer visible at minimum desktop size');
    const rail = await page.locator('.sidebar').boundingBox();
    const lang = await page.locator('#btn-lang-toggle').boundingBox();
    assert.ok(lang.x + lang.width <= rail.x + rail.width, 'Language control fits in the narrow rail');
    if (shotDir) await page.screenshot({path:path.join(shotDir,'Orvion-refonte-compact.png'),animations:'disabled'});
    assert.deepEqual(errors, [], 'No renderer JavaScript errors');
    console.log('WORKSPACE RENDERER SMOKE PASSED: actual HTML/CSS/JS with mocked IPC; desktop OS and model not tested.');
  } finally {await browser.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
