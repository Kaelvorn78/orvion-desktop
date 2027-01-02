'use strict';
const { performance } = require('node:perf_hooks');

// Same workload, one engine at a time; don't infer token count from SSE chunks.
const PROMPT = 'En français, propose une liste numérotée de 30 conseils concrets pour organiser les fichiers d’un ordinateur. Une phrase par conseil.';
async function measureInference(baseUrl,model) {
  const started=performance.now();
  let first=null,tokens=null,text='';
  const body={model,messages:[{role:'user',content:PROMPT}],temperature:0,max_tokens:128,stream:true,stream_options:{include_usage:true}};
  const r=await fetch(baseUrl+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(240000)});
  if(!r.ok||!r.body) throw new Error('Benchmark HTTP '+r.status);
  const dec=new TextDecoder();
  let buffer='';
  const consume=line=>{
    if(!line.startsWith('data:'))return;
    const raw=line.slice(5).trim();
    if(!raw||raw==='[DONE]')return;
    const evt=JSON.parse(raw);
    if(Number.isFinite(evt.usage?.completion_tokens))tokens=evt.usage.completion_tokens;
    const part=evt.choices?.[0]?.delta?.content;
    if(typeof part==='string'&&part.length){if(first===null)first=performance.now();text+=part;}
  };
  for await(const chunk of r.body){
    buffer+=dec.decode(chunk,{stream:true});
    const lines=buffer.split(/\r?\n/);buffer=lines.pop();
    for(const line of lines)consume(line);
  }
  buffer+=dec.decode();
  if(buffer)consume(buffer);
  const ended=performance.now();
  if(first===null||!text.trim())throw new Error('Aucun texte reçu pendant le benchmark.');
  return {ttftMs:Math.round(first-started),elapsedMs:Math.round(ended-started),tokens,
    tokensPerSecond:tokens===null?null:Number((tokens/Math.max(0.001,(ended-started)/1000)).toFixed(1))};
}
module.exports={measureInference};
