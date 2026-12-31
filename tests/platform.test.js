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

const { MLX_PROFILES,chooseMlxProfile,getMlxProfile } = require('../src/core/mlx_catalog');
const { supportsMlx,mlxServerArgs,MLX_VERSION,getMlxPaths,isMlxReady,SERVER_GUARD }=require('../src/core/mlx');
const { measureInference }=require('../src/core/benchmark');
const http=require('node:http');
const machine=(ram,free=100)=>({platform:'darwin',arch:'arm64',totalRamGB:ram,disk:{freeGB:free},gpu:null});

test('native MLX recommendations vary with memory, disk, objective and existing models',()=>{
  assert.equal(chooseMlxProfile(machine(8)).id,'mlx-qwen3-1.7b');
  assert.equal(chooseMlxProfile(machine(16)).id,'mlx-qwen35-9b');
  assert.equal(chooseMlxProfile(machine(36)).id,'mlx-qwen36-35b');
  assert.equal(chooseMlxProfile(machine(36),[],'speed').id,'mlx-qwen3-1.7b');
  assert.equal(chooseMlxProfile(machine(128),[],'quality').id,'mlx-qwen35-122b');
  assert.notEqual(chooseMlxProfile(machine(36,8)).id,'mlx-qwen36-35b');
  assert.equal(chooseMlxProfile(machine(36,2),['mlx-qwen36-35b']).id,'mlx-qwen36-35b');
  assert.equal(chooseMlxProfile({...machine(36),arch:'x64'}),null);
  const recs=getRecommendations(machine(36), {mlxGoal:'balanced',ollamaModels:['qwen-mac:latest'],ollamaDetails:{'qwen-mac:latest':{sizeGB:21.5,format:'mlx'}}});
  assert.equal(recs[0].id,'mlx-qwen36-35b');
  assert.equal(recs.find(m=>m.pullTag==='qwen-mac:latest').fit,'good');
  assert.ok(recs.some(m=>m.id==='mlx-qwen35-122b'&&m.fit==='incompatible'));
  assert.ok(!getRecommendations({platform:'win32',arch:'x64',totalRamGB:36,disk:{freeGB:100},gpu:null}).some(m=>m.engine==='mlx'));
  assert.equal(MLX_PROFILES.length,new Set(MLX_PROFILES.map(p=>p.id)).size);
  assert.ok(MLX_PROFILES.every(p=>/^[a-f0-9]{40}$/.test(p.revision)));
});

test('MLX environment is isolated, model readiness requires pinned marker and all shards',()=>{
  assert.equal(supportsMlx('darwin','arm64',8),true);
  assert.equal(supportsMlx('linux','arm64',128),false);
  assert.equal(supportsMlx('darwin','x64',128),false);
  const temp=fs.mkdtempSync(path.join(os.tmpdir(),'orvion-mlx-'));
  try {
    const model=getMlxProfile('mlx-qwen36-35b');
    const p=getMlxPaths(temp,model.id);
    assert.notEqual(p.model,getMlxPaths(temp,'mlx-qwen35-4b').model);
    fs.mkdirSync(path.dirname(p.python),{recursive:true});fs.writeFileSync(p.python,'test',{mode:0o700});
    fs.mkdirSync(p.model,{recursive:true});
    const marker={model:model.repo,revision:model.revision,version:MLX_VERSION};
    fs.writeFileSync(p.marker,JSON.stringify(marker));
    for (const f of ['config.json','tokenizer.json','tokenizer_config.json'])fs.writeFileSync(path.join(p.model,f),'{}');
    fs.writeFileSync(path.join(p.model,'model.safetensors.index.json'),JSON.stringify({weight_map:{x:'model-1.safetensors',y:'model-2.safetensors'}}));
    fs.writeFileSync(path.join(p.model,'model-1.safetensors'),'data');
    assert.equal(isMlxReady(p,model),false);
    fs.writeFileSync(path.join(p.model,'model-2.safetensors'),'data');
    assert.equal(isMlxReady(p,model),true);
    fs.writeFileSync(p.marker,JSON.stringify({...marker,revision:'wrong'}));
    assert.equal(isMlxReady(p,model),false);
    const args=mlxServerArgs(p.model);
    assert.equal(args[args.indexOf('--host')+1],'127.0.0.1');
    assert.equal(args[args.indexOf('--port')+1],'11435');
    assert.equal(args[args.indexOf('--decode-concurrency')+1],'1');
    assert.equal(args.includes('--trust-remote-code'),false);
    assert.equal(args[1],SERVER_GUARD);
  } finally { fs.rmSync(temp,{recursive:true,force:true}); }
});

test('benchmark reports API token usage, not number of streaming chunks',async()=>{
  const server=http.createServer((req,res)=>{
    res.writeHead(200,{'Content-Type':'text/event-stream'});
    res.write('data: {"choices":[{"delta":{"content":"Un texte"}}]}\n\n');
    res.end('data: {"choices":[],"usage":{"completion_tokens":17}}\n\ndata: [DONE]\n\n');
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    const b=await measureInference('http://127.0.0.1:'+server.address().port+'/v1','mock');
    assert.equal(b.tokens,17);assert.ok(b.tokensPerSecond>0);assert.ok(b.ttftMs>=0);
  }finally{await new Promise(resolve=>server.close(resolve));}
});

test('Mac installer uses a dedicated 512px icon without replacing Windows assets',()=>{
  const pkg=require('../package.json');
  assert.equal(pkg.build.win.icon,'assets/icon.ico');
  assert.equal(pkg.build.mac.icon,'assets/icon-mac.png');
  const icon=fs.readFileSync(path.join(__dirname,'..',pkg.build.mac.icon));
  assert.equal(icon.readUInt32BE(16),512);
  assert.equal(icon.readUInt32BE(20),512);
});

test('Mac Sense separates Python runtime and user model data',()=>{
  const paths=getDefaultPaths('darwin');
  assert.ok(paths.orvionSenseVenvDir.endsWith(path.join('sense','.venv')));
  assert.notEqual(path.dirname(paths.orvionSenseVenvDir),paths.orvionSenseDataDir);
  const c=require('../src/core/config').getDefaultConfig(paths);
  assert.equal(c.voice.activeVoice,'macos:fr-FR');
});

test('Mac audio control is strictly allowlisted and tested without changing system volume',async()=>{
  const {macosControlAction}=require('../src/core/macos_control');
  const called=[];
  const runner=async (file,args)=>{called.push({file,args});return {stdout:'40\n'};};
  assert.equal((await macosControlAction('volume_up',{platform:'darwin',dryRun:true,runner})).executed,false);
  assert.equal(called.length,0);
  assert.equal((await macosControlAction('shell_exec',{platform:'darwin',runner})).ok,false);
  assert.equal(called.length,0);
  assert.equal((await macosControlAction('volume_up',{platform:'darwin',runner})).spoken_reply,'Volume : 40 %');
  assert.equal(called[0].file,'/usr/bin/osascript');
  assert.equal((await macosControlAction('volume_up',{platform:'win32',runner})).ok,false);
});

test('natural local diagnostic intent is independent of audio mode and excludes remote devices',()=>{
  const {isLocalDiagnosticIntent,formatDiagnostic}=require('../src/core/system_diagnostic');
  for(const q of ["Donne-moi l’état de mon Mac","Donne-moi l'état de mon PC","Quel est l'état de santé de mon ordinateur ?","Combien de RAM libre ?","Affiche la charge CPU","Diagnostic système"]){
    assert.equal(isLocalDiagnosticIntent(q),true,q);
  }
  for(const q of ["Donne-moi l’état de mon Synology","État de mon PC distant","Comment vérifier la RAM de mon PC ?","Explique le fonctionnement du GPU","Écris un script diagnostic de mon ordinateur","Ne donne pas l'état de mon PC"]){
    assert.equal(isLocalDiagnosticIntent(q),false,q);
  }
  const msg=formatDiagnostic({metrics:{logicalCores:14,totalRamGB:36,freeRamGB:7.2,disk:{freeGB:320,totalGB:1000},gpu:null},
    cpuPct:23,cpuModel:'Apple M3 Max',platform:'darwin',arch:'arm64',battery:{pct:80,charging:true},services:{Ollama:true,MLX:false}});
  assert.match(msg,/Apple M3 Max/);
  assert.match(msg,/23 %/);
  assert.match(msg,/36 Gio/);
  assert.match(msg,/320 Gio libres/);
  assert.match(msg,/température et VRAM dédiée non mesurées/);
  assert.match(msg,/Ollama : actif/);
});
