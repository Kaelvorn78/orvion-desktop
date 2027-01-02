'use strict';

const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const http=require('node:http');
const mesh=require('../src/core/mesh');
const I=require('../src/core/intelligence');

async function main(){
  const received=[];
  const server=http.createServer((req,res)=>{
    res.setHeader('content-type','application/json');
    const reply=obj=>res.end(JSON.stringify(obj));
    if(req.url==='/api/tags')return reply({models:[{name:'qwen-test:4b',size:3*1024**3,digest:'a'.repeat(64)}]});
    if(req.url==='/api/ps')return reply({models:[{name:'qwen-test:4b'}]});
    if(req.url!=='/api/chat'){res.statusCode=404;return reply({});}
    let body='';req.on('data',x=>body+=x);
    req.on('end',()=>{
      const b=JSON.parse(body);received.push(b);
      const system=b.messages.find(m=>m.role==='system')?.content||'';
      const text=b.format?JSON.stringify({steps:[{agent:'dev',task:'Proposer le code'},{agent:'analyst',task:'Évaluer les données'}],critique:true}):
        system.includes('Produis la réponse finale')?'Synthèse vérifiée du test':
        system.includes('Relis les rapports')?'Relecture des rapports de test':
        system.includes('Concentre-toi uniquement')?'Rapport spécialiste de test':'Réponse directe de test';
      reply({message:{content:text},eval_count:10,eval_duration:500000000,prompt_eval_count:20,load_duration:1000000});
    });
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'orvion-intelligence-'));
  try{
    const port=server.address().port;
    const node={id:'fixture',label:'Serveur test',engine:'ollama',baseUrl:`http://127.0.0.1:${port}/v1`,enabled:true};
    const config={engine:'ollama',activeModel:'qwen-test:4b',ports:{ollama:port},ui:{offlineStrict:true}};
    const state={nodes:[],metrics:{}};
    const actual=await I.discoverIntelligence(config,state,{discover:()=>mesh.discoverNodes([node],{offlineStrict:true})});
    assert.equal(actual.targets.length,1);assert.equal(actual.targets[0].loaded,true);
    assert.equal(actual.targets[0].nodeId,'local-machine');
    const hardware={platform:'darwin',arch:'arm64',totalRamGB:36,freeRamGB:28};
    const memory={enabled:true,items:[{id:'m1',category:'project',text:'Projet Orvion secret interne local.'}]};
    const history=[{role:'user',content:'historique confidentiel'},{role:'assistant',content:'ancien résultat'},{role:'user',content:'Explique le projet Orvion.'}];
    const opts={messages:history,config,state,hardware,targets:actual.targets,localMemory:memory,localDocuments:'DOCUMENT PRIVÉ',systemPrompt:'CUSTOM-SYSTEM',ragSources:['Test.doc']};
    const auto=await I.runIntelligence({...opts,mode:'autopilot'});
    assert.equal(auto.ok,true);assert.equal(auto.reply,'Réponse directe de test');assert.equal(auto.tokens,10);
    assert.equal(received[0].options.num_ctx,4096);assert.match(received[0].messages[1].content,/secret interne local/);
    const beforeTeam=received.length;
    const progress=[];
    const team=await I.runIntelligence({...opts,mode:'team',onProgress:s=>progress.push(s)});
    assert.equal(team.ok,true,JSON.stringify(team));
    assert.match(team.reply,/Synthèse vérifiée/);assert.equal(team.intelligence.mode,'team');
    assert.equal(received.length-beforeTeam,5); // planner + two specialists + critic + synthesis
    assert.ok(progress.some(s=>s.agent==='dev'&&s.status==='complete'));
    assert.equal(team.tokens,50);
    assert.ok(received.some(b=>b.format&&typeof b.format==='object'));
    const autoSwarm=await I.runIntelligence({...opts,messages:[{role:'user',content:'Bonjour'}],mode:'swarm'});
    assert.equal(autoSwarm.intelligence.mode,'direct');assert.equal(autoSwarm.tokens,10);
    const remote={...actual.targets[0],id:'mac:remote',label:'Mac Mesh',baseUrl:'http://100.64.10.20:11434/v1',remote:true,nodeId:'100.64.10.20'};
    await assert.rejects(I.runIntelligence({...opts,mode:'autopilot',targets:[remote]}),/Aucun modèle/);
    await assert.rejects(I.runIntelligence({...opts,mode:'autopilot',targets:[remote],allowRemote:true}),/hors ligne/);
    const forwarded=[];
    const meshed=await I.runIntelligence({...opts,config:{...config,ui:{offlineStrict:false}},mode:'team',
      targets:[remote],allowRemote:true,generate:async(t,r)=>{
        forwarded.push(JSON.stringify(r.messages));assert.equal(t.id,remote.id);assert.equal(r.allowRemote,true);
        return {text:r.format?JSON.stringify({steps:[{agent:'dev',task:'Test'}],critique:false}):'Réponse simulée distante'};
      }});
    assert.equal(meshed.ok,true);assert.equal(meshed.tokens,null);assert.deepEqual(meshed.ragSources,[]);
    const remoteText=forwarded.join('\n');
    for(const hidden of ['secret interne local','DOCUMENT PRIVÉ','historique confidentiel','ancien résultat','CUSTOM-SYSTEM'])assert.ok(!remoteText.includes(hidden),hidden);
    assert.match(remoteText,/Explique le projet Orvion/);
    const f=path.join(folder,'settings.json');
    const remoteNode={id:'private-mac',label:'Mac Mesh',engine:'ollama',baseUrl:'http://100.64.10.20:11434/v1',enabled:true};
    assert.equal(I.validateCustomNodes([remoteNode]).ok,true);
    assert.equal(I.validateCustomNodes([{...remoteNode,baseUrl:'https://public.example/v1'}]).ok,false);
    assert.equal(I.validateCustomNodes([{...remoteNode,id:'builtin-evil'}]).ok,false);
    const bench={ok:true,targetId:'private-mac:qwen',version:1,measuredAt:new Date().toISOString(),quality:0.66,latencyMs:200,tokPerSec:10,cases:[{private:'never store this'}]};
    I.writeIntelligenceState(f,{nodes:[remoteNode],metrics:{[bench.targetId]:bench}});
    const persisted=I.readIntelligenceState(f);
    assert.equal(persisted.nodes[0].remote,true);assert.equal(persisted.metrics[bench.targetId].tokPerSec,10);
    assert.ok(!fs.readFileSync(f,'utf8').includes('never store this'));
    await assert.rejects(I.runIntelligence({...opts,mode:'autopilot',messages:[{role:'user',content:[{type:'image_url'}]}]}),/texte/);
    console.log('INTELLIGENCE INTEGRATION PASSED: actual HTTP loopback discovery and synthetic inference, direct, team, critic, memory, remote privacy and persistence.');
  }finally{await new Promise(resolve=>server.close(resolve));fs.rmSync(folder,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
