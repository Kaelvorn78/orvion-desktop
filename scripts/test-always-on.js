'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const crypto=require('node:crypto');const http=require('node:http');
const {AlwaysOn,validateInput,nextOccurrence}=require('../src/core/always_on');
const {Guardian}=require('../src/core/guardian');
const mesh=require('../src/core/mesh');
const day=86400000;
async function main(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'orvi-scheduled-'));
  let now=Date.now(),zone=Intl.DateTimeFormat().resolvedOptions().timeZone,answers=true,notices=[],calls=0,busy=false;
  const key=crypto.randomBytes(32),safeStorage={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'kwallet6',
    encryptString(text){const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',key,iv);const buf=Buffer.concat([c.update(text,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),buf]);},
    decryptString(buf){const c=crypto.createDecipheriv('aes-256-gcm',key,buf.subarray(0,12));c.setAuthTag(buf.subarray(12,28));return Buffer.concat([c.update(buf.subarray(28)),c.final()]).toString('utf8');}};
  const guardPath=path.join(dir,'guardian.json'),schedPath=path.join(dir,'tasks.json');
  const g=new Guardian(guardPath,{confirm:async()=>answers,now:()=>now});
  const config={safeStorage,guardian:g,now:()=>now,zone:()=>zone,workspaceExists:w=>['perso','code'].includes(w),canRun:()=>!busy,notify:t=>notices.push(t),
    generate:async({prompt})=>{calls++;return {ok:true,text:'PRIVATE-REPLY '+prompt,model:'fake-local'};}};
  try{
    let s=new AlwaysOn(schedPath,config);
    assert.equal(s.snapshot('perso').enabled,false);
    const input={kind:'local_text',repeat:'once',title:'Private title',prompt:'PRIVATE-PROMPT',at:now+1000};
    const check=validateInput(input,'perso',now,zone);assert.equal(check.ok,true);
    assert.equal(validateInput({...input,kind:'shell'},'perso',now,zone).ok,false);
    assert.equal(validateInput({...input,at:now-1},'perso',now,zone).ok,false);
    assert.equal(validateInput({...input,prompt:'x'.repeat(1801)},'perso',now,zone).ok,false);
    assert.equal(validateInput(input,'../perso',now,zone).ok,false);
    assert.equal(validateInput(input,null,now,zone).ok,false);
    // Native approval precedes storing the exact validated schedule.
    answers=false;let r=await g.run('alwayson.create',{detail:check.task},()=>s.add(check.task));assert.equal(r.ok,false);assert.equal(s.snapshot('perso').tasks.length,0);
    answers=true;r=await g.run('alwayson.create',{detail:check.task},()=>s.add(check.task));assert.equal(r.ok,true);
    now+=2000;await s.tick();assert.equal(calls,0,'disabled by default');
    assert.equal(s.snapshot('code').tasks.length,0);
    r=await g.run('alwayson.enable',{},()=>s.setEnabled(true));assert.equal(r.ok,true);
    busy=true;await s.tick();assert.equal(calls,0,'foreground busy');busy=false;
    await s.tick();assert.equal(calls,1);assert.equal(s.snapshot('perso').tasks[0].status,'completed');
    assert.match(s.snapshot('perso').tasks[0].last.text,/PRIVATE-REPLY/);assert.equal(notices.length,1);
    assert.ok(!notices[0].includes('PRIVATE'));assert.ok(!fs.readFileSync(schedPath,'utf8').includes('PRIVATE'));
    assert.ok(!fs.readFileSync(guardPath,'utf8').includes('PRIVATE'));
    s=new AlwaysOn(schedPath,config);await s.tick();assert.equal(calls,1,'no repeat after restart');
    assert.equal(s.remove(check.task.id,'code').ok,false);
    assert.equal(s.remove(check.task.id,'perso').ok,true);
    // A real loopback request through the existing restricted model adapter.
    const wire=[];
    const server=http.createServer((req,res)=>{let data='';req.on('data',x=>data+=x);req.on('end',()=>{wire.push({path:req.url,data:JSON.parse(data||'{}')});res.setHeader('content-type','application/json');res.end(JSON.stringify({message:{content:'réponse locale vérifiée'},eval_count:3}));});});
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try{
      const base='http://127.0.0.1:'+server.address().port+'/v1';
      s.generate=async({prompt,signal})=>{const out=await mesh.generate({engine:'ollama',baseUrl:base,model:'test:local',remote:false},{messages:[{role:'user',content:prompt}],signal,allowRemote:false,offlineStrict:true,maxTokens:20,contextTokens:512,keepAlive:0});return {ok:true,text:out.text,model:'test:local'};};
      const l=validateInput({...input,at:now+1000},'code',now,zone).task;s.add(l);now+=2000;await s.tick();
      assert.equal(wire.length,1);assert.equal(wire[0].path,'/api/chat');assert.ok(!wire[0].data.tools);
      assert.equal(s.snapshot('code').tasks[0].last.text,'réponse locale vérifiée');assert.equal(s.snapshot('perso').tasks.length,0);
      assert.equal(s.removeWorkspace('code').ok,true);assert.equal(s.snapshot('code').tasks.length,0);
    }finally{await new Promise(r=>server.close(r));}
    const daily=validateInput({...input,kind:'reminder',repeat:'daily',at:now+1000},'perso',now,zone).task;s.add(daily);
    now+=2000;await s.tick();let rec=s.snapshot('perso').tasks[0];assert.equal(rec.status,'scheduled');assert.equal(rec.last.status,'completed');assert.ok(rec.nextAt>now);
    assert.ok(nextOccurrence({...daily,nextAt:now},now-60000)>now,'never replay same occurrence after clock moves');
    now=rec.nextAt+3*day;await s.tick();rec=s.snapshot('perso').tasks[0];assert.equal(rec.last.status,'expired');assert.ok(rec.nextAt>now);
    zone='Different/Zone';await s.tick();assert.equal(s.snapshot('perso').tasks[0].status,'needs_review');zone=daily.zone;
    assert.equal(s.cancel(daily.id,'perso').ok,true);assert.equal(s.remove(daily.id,'perso').ok,true);
    // Simulate process death while a job is running by reopening its persisted running state.
    let release,started;
    s.generate=async({signal})=>new Promise(resolve=>{started=true;release=resolve;signal.addEventListener('abort',()=>resolve({ok:false}),{once:true});});
    const pending=validateInput({...input,at:now+1000},'perso',now,zone).task;s.add(pending);now+=2000;
    const run=s.tick();await new Promise(r=>setImmediate(r));assert.equal(started,true);assert.equal(s.snapshot('perso').tasks[0].status,'running');
    const recoverFile=path.join(dir,'recover.json');fs.copyFileSync(schedPath,recoverFile);
    const recovered=new AlwaysOn(recoverFile,config);assert.equal(recovered.snapshot('perso').tasks[0].status,'interrupted');await recovered.tick();
    g.pause();await run;assert.equal(s.snapshot('perso').tasks[0].status,'interrupted');assert.equal(s.snapshot('perso').enabled,false);
    assert.equal(s.setEnabled(true).ok,false);await g.resume();assert.equal(new AlwaysOn(schedPath,config).snapshot('perso').enabled,false);
    assert.equal(s.remove(pending.id,'perso').ok,true);s.setEnabled(true);
    // Cancel in-flight and make sure late model output never overwrites cancellation.
    s.generate=async()=>new Promise(resolve=>release=resolve);
    const cancel=validateInput({...input,at:now+1000},'perso',now,zone).task;s.add(cancel);now+=2000;const race=s.tick();await new Promise(r=>setImmediate(r));
    assert.equal(s.cancel(cancel.id,'perso').ok,true);release({ok:true,text:'STALE OUTPUT'});await race;
    assert.equal(s.snapshot('perso').tasks[0].status,'cancelled');assert.ok(!s.snapshot('perso').tasks[0].last.text.includes('STALE'));
    assert.equal(s.remove(cancel.id,'perso').ok,true);
    // Reject a corrupted or insecure scheduler instead of overwriting.
    const bad=path.join(dir,'bad.json');fs.writeFileSync(bad,'corrupt');
    const invalid=new AlwaysOn(bad,config);assert.equal(invalid.available(),false);assert.equal(invalid.setEnabled(true).ok,false);assert.equal(fs.readFileSync(bad,'utf8'),'corrupt');
    assert.equal(invalid.removeWorkspace('perso').ok,false);
    const insecure=new AlwaysOn(path.join(dir,'insecure.json'),{...config,safeStorage:{...safeStorage,getSelectedStorageBackend:()=> 'basic_text'}});
    assert.equal(insecure.available(),false);assert.equal(insecure.add(check.task).ok,false);
    for(let i=0;i<20;i++)assert.equal(s.add(validateInput({...input,at:now+1000+i},'perso',now,zone).task).ok,true);
    assert.equal(s.add(validateInput({...input,at:now+2000},'perso',now,zone).task).ok,false);
    s.shutdown();
    console.log('ALWAYS-ON TESTS PASSED: opt-in / Guardian, due tasks, workspace scoping, encryption, loopback generation, recurrence, time zone, restart, pause, cancellation, capacity and fail-closed storage.');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
