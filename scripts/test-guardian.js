'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {Guardian,controlSpec,confirmationDetail,senseTicket,secureStorageAvailable,readProtectedNotes,addProtectedNote,removeProtectedNote}=require('../src/core/guardian');

async function main(){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'guardian-test-'));
  try{
    const file=path.join(dir,'guardian.json');
    let choices=[],calls=0,answer=false;
    const g=new Guardian(file,{confirm:async d=>{choices.push(d);return answer;}});
    let result=await g.run('agent.step',{detail:{args:{text:'PRIVATE-DO-NOT-LOG'}}},()=>{calls++;return {ok:true};});
    assert.equal(result.ok,false);assert.equal(calls,0);
    answer=true;
    result=await g.run('agent.step',{detail:{args:{text:'PRIVATE-DO-NOT-LOG'}}},()=>{calls++;return {ok:true};});
    assert.equal(result.ok,true);assert.equal(calls,1);assert.match(choices[1].detail,/PRIVATE-DO-NOT-LOG/);
    assert.ok(!fs.readFileSync(file,'utf8').includes('PRIVATE-DO-NOT-LOG'));
    assert.equal((await g.run('shell_exec',{},()=>{calls++;})).ok,false);
    assert.equal(controlSpec('shell_exec'),null);assert.equal(controlSpec('open_app','unknown.exe'),null);
    assert.equal(controlSpec('type_text','x').untargeted,true);assert.equal(controlSpec('edge_search','x').confirmation,true);
    assert.equal(controlSpec('volume_up').confirmation,false);assert.equal(controlSpec('open_app','outlook').confirmation,false);
    assert.ok(confirmationDetail({x:'\u202e'}).includes('\\u202e'));
    await assert.rejects(async()=>confirmationDetail({x:'a'.repeat(20000)}));
    let resolveNative;
    const race=new Guardian(path.join(dir,'race.json'),{confirm:()=>new Promise(resolve=>resolveNative=resolve)});
    const pending=race.run('mcp.call',{detail:{tool:'test'}},()=>{calls++;return {ok:true};});
    await new Promise(resolve=>setImmediate(resolve));race.pause();resolveNative(true);
    assert.equal((await pending).ok,false);assert.equal(calls,1);
    assert.equal(new Guardian(path.join(dir,'race.json')).paused,true);
    let resolveResume;race.confirm=()=>new Promise(r=>resolveResume=r);
    const resume=race.resume();await new Promise(r=>setImmediate(r));resolveResume(true);assert.equal((await resume).ok,true);
    const started=race.run('control.direct',{requiresConfirmation:false},signal=>new Promise(resolve=>signal.addEventListener('abort',()=>resolve({ok:false}),{once:true})));
    await new Promise(r=>setImmediate(r));race.pause();assert.equal((await started).interrupted,true);
    assert.equal((await race.run('control.direct',{requiresConfirmation:false},()=>{calls++;})).ok,false);
    fs.writeFileSync(path.join(dir,'bad.json'),'corrupt');assert.equal(new Guardian(path.join(dir,'bad.json')).paused,true);
    const invalidKey=path.join(dir,'bridge.key');const stamp=Date.now();
    const ticket=senseTicket(invalidKey,'lock_screen','',stamp);assert.match(ticket,/^\d+\.[0-9a-f]{32}\.[0-9a-f]{64}$/);assert.equal(fs.statSync(invalidKey).size,32);
    assert.notEqual(senseTicket(invalidKey,'lock_screen','',stamp),ticket);
    // AES-GCM test adapter exercises the exact persistence path; real OS DPAPI/Keychain is not simulated as production security.
    const key=crypto.randomBytes(32);
    const safe={isEncryptionAvailable:()=>true,getSelectedStorageBackend:()=> 'kwallet6',
      encryptString(text){const iv=crypto.randomBytes(12);const c=crypto.createCipheriv('aes-256-gcm',key,iv);const data=Buffer.concat([c.update(text,'utf8'),c.final()]);return Buffer.concat([iv,c.getAuthTag(),data]);},
      decryptString(buf){const d=crypto.createDecipheriv('aes-256-gcm',key,buf.subarray(0,12));d.setAuthTag(buf.subarray(12,28));return Buffer.concat([d.update(buf.subarray(28)),d.final()]).toString('utf8');}};
    const insecure={...safe,getSelectedStorageBackend:()=> 'basic_text'};
    assert.equal(secureStorageAvailable(insecure),false);
    const p=path.join(dir,'private.json'),other=path.join(dir,'work.json');
    assert.equal(addProtectedNote(p,insecure,{text:'private'}).ok,false);assert.equal(fs.existsSync(p),false);
    result=addProtectedNote(p,safe,{category:'project',text:'PRIVATE-MEMORY-123'});assert.equal(result.ok,true);assert.equal(result.items.length,1);
    assert.ok(!fs.readFileSync(p,'utf8').includes('PRIVATE-MEMORY-123'));
    assert.deepEqual(readProtectedNotes(other,safe).items,[]);
    const id=result.items[0].id;assert.equal(readProtectedNotes(p,safe).items[0].text,'PRIVATE-MEMORY-123');
    assert.equal(removeProtectedNote(p,safe,id).items.length,0);
    const broken=path.join(dir,'broken.json');fs.writeFileSync(broken,'corrupt');
    assert.equal(addProtectedNote(broken,safe,{text:'no override'}).ok,false);assert.equal(fs.readFileSync(broken,'utf8'),'corrupt');
    const web=require('../src/core/web_reader');
    let contacted=0;
    const transport=async(url,ip,signal,cap)=>{contacted++;assert.equal(ip,'93.184.216.34');assert.equal(cap,2*1024*1024);return {contentType:'text/plain',raw:'Test public'};};
    const denied=await web.fetchWebPage('https://example.com',{lookup:async()=>[{address:'127.0.0.1',family:4}],transport});
    assert.equal(denied.ok,false);assert.equal(contacted,0);
    assert.equal(web.validatePublicUrl('http://100.64.10.20/v1').ok,false);
    assert.equal(web.validatePublicUrl('http://user:pass@example.com/').ok,false);
    const allowed=await web.fetchWebPage('https://example.com',{lookup:async()=>[{address:'93.184.216.34',family:4}],transport});
    assert.equal(allowed.ok,true);assert.equal(contacted,1);
    const aborted=new AbortController();aborted.abort();
    assert.equal((await web.fetchWebPage('https://example.com',{signal:aborted.signal,lookup:async()=>{throw Error('must not resolve');},transport})).ok,false);
    const http=require('node:http');
    let redirected=0;
    const server=http.createServer((req,res)=>{
      if(req.url==='/redirect'){res.statusCode=302;res.setHeader('location','/other');return res.end();}
      if(req.url==='/other')redirected++;
      res.setHeader('content-type','text/plain');res.end('x'.repeat(2048));
    });
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    try{
      const base='http://127.0.0.1:'+server.address().port;
      await assert.rejects(web.readPinned(base+'/redirect','127.0.0.1',AbortSignal.timeout(1000),4096),/Redirection refusée/);
      assert.equal(redirected,0);
      await assert.rejects(web.readPinned(base+'/other','127.0.0.1',AbortSignal.timeout(1000),1024),/volumineux/);
    }finally{await new Promise(resolve=>server.close(resolve));}
    console.log('GUARDIAN TESTS PASSED: native approval abstraction, no arbitrary capability, pause/restart/race, redacted log, encrypted vault/no insecure fallback, scoped bridge ticket.');
  }finally{fs.rmSync(dir,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
