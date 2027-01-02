'use strict';

(function initIntelligence() {
  const $ = id=>document.getElementById(id);
  const t=(key,fallback)=>window.orvionI18n?.t('intel.'+key,fallback)||fallback;
  const dialog=$('intelligence-dialog');
  if(!dialog)return;
  const mode=$('chat-intelligence-mode'),remote=$('chat-intelligence-remote'),trace=$('intelligence-trace');
  const status=$('intelligence-status'),error=$('intelligence-settings-error'),benchStatus=$('intelligence-benchmark-status');
  let nodes=[],targets=[],nodeReports=[],busy=false,benchmarking=false,benchmarkCanceled=false,offlineStrict=false;
  const progress=new Map();
  try{const saved=localStorage.getItem('orvion-intelligence-mode');if(['manual','autopilot','swarm','team'].includes(saved))mode.value=saved;}catch{}

  function labelStatus(s){
    return {online:t('online','En ligne'),offline:t('offline','Indisponible'),blocked:t('blocked','Bloqué'),pending:t('pending','En attente'),running:t('running','En cours'),complete:t('complete','Terminé'),failed:t('failed','Échec'),cancelled:t('cancelled','Annulé')}[s]||s;
  }
  function textEl(tag,text,cls){
    const el=document.createElement(tag);el.textContent=String(text||'');if(cls)el.className=cls;return el;
  }
  function makeButton(text,fn){
    const b=textEl('button',text,'btn btn-ghost btn-sm');b.type='button';b.disabled=busy;b.addEventListener('click',fn);return b;
  }
  function renderNodes(){
    const area=$('intelligence-nodes'),frag=document.createDocumentFragment();
    for(const n of nodes){
      const report=nodeReports.find(r=>r.id===n.id);
      const row=document.createElement('div');row.className='intelligence-entry';
      const desc=document.createElement('div');
      desc.append(textEl('div',n.label,'intelligence-entry-label'),textEl('small',n.engine+' · '+n.baseUrl+(report?' · '+labelStatus(report.status):''),'muted'));
      if(n.warning)desc.append(textEl('small',n.warning,'muted'));
      const actions=document.createElement('div');actions.className='intelligence-entry-actions';
      const toggle=document.createElement('label');toggle.className='switch-inline small';
      const check=document.createElement('input');check.type='checkbox';check.checked=n.enabled;check.disabled=busy;
      check.addEventListener('change',()=>saveNodes(nodes.map(x=>x.id===n.id?{...x,enabled:check.checked}:x)));
      toggle.append(check,textEl('span',t('enabled','Actif')));actions.append(toggle,makeButton(t('remove','Retirer'),()=>saveNodes(nodes.filter(x=>x.id!==n.id))));
      row.append(desc,actions);frag.append(row);
    }
    if(!frag.childElementCount)frag.append(textEl('p',t('emptyNodes','Aucun nœud personnalisé.'),'muted small'));
    area.replaceChildren(frag);
  }
  function metricLine(m){
    if(!m)return t('notMeasured','Non mesuré');
    const throughput=Number.isFinite(m.tokPerSec)?m.tokPerSec.toFixed(1)+' tok/s':'— tok/s';
    const quality=Number.isFinite(m.quality)?Math.round(m.quality*100)+' %':'—';
    return quality+' · '+Math.round(m.latencyMs||0)+' ms · '+throughput;
  }
  function renderTargets(){
    const area=$('intelligence-model-list'),frag=document.createDocumentFragment();
    if(!targets.length){area.replaceChildren(textEl('p',t('emptyTargets','Actualisez pour détecter les modèles disponibles.'),'muted small'));return;}
    for(const target of targets){
      const row=document.createElement('div');row.className='intelligence-entry';
      const desc=document.createElement('div');
      desc.append(textEl('div',target.label,'intelligence-entry-label'));
      const tags=[target.remote?'Mesh':'Local',target.loaded?t('loaded','Chargé'):'',target.sizeBytes?((target.sizeBytes/1073741824).toFixed(1)+' Gio'):'',target.eligible?('Score '+target.score):t('ineligible','Non éligible')].filter(Boolean).join(' · ');
      desc.append(textEl('small',tags,'muted'),textEl('small',metricLine(target.benchmark),'muted'));
      if(target.reasons?.length)desc.append(textEl('small',target.reasons.slice(0,3).join(' '),'muted'));
      const btn=makeButton(t('bench','Mesurer'),()=>runBenchmark(target));
      btn.disabled=busy||!target.eligible;row.append(desc,btn);frag.append(row);
    }
    area.replaceChildren(frag);
  }
  function sync(){
    renderNodes();renderTargets();
    $('intelligence-add-node').querySelectorAll('input,select,button').forEach(el=>el.disabled=busy);
    $('intelligence-discover-local').disabled=busy;
    $('intelligence-discover-all').disabled=busy||offlineStrict;
    $('intelligence-benchmark-cancel').classList.toggle('hidden',!benchmarking);
    $('intelligence-benchmark-auto').disabled=busy||!targets.some(t=>t.eligible&&!t.remote);
    remote.disabled=mode.value==='manual'||offlineStrict;
    window.orvionWorkspace?.syncModes();
    if(remote.disabled)remote.checked=false;
  }
  async function saveNodes(next){
    if(busy)return;busy=true;error.textContent='';sync();
    try{
      const r=await window.iaLocale.intelligenceSaveNodes(next);
      if(!r?.ok)throw new Error(r?.error||t('saveError','Enregistrement impossible.'));
      nodes=r.nodes||[];offlineStrict=!!r.offlineStrict;targets=[];nodeReports=[];
    }catch(e){error.textContent=e.message;}finally{busy=false;sync();}
  }
  async function discover(includeRemote){
    if(busy)return;busy=true;error.textContent='';status.textContent=t('discovering','Recherche des modèles…');sync();
    try{
      const r=await window.iaLocale.intelligenceDiscover(includeRemote);
      if(!r?.ok)throw new Error(r?.error||t('discoverError','Découverte impossible.'));
      targets=Array.isArray(r.targets)?r.targets:[];nodeReports=Array.isArray(r.nodes)?r.nodes:[];
      status.textContent=nodeReports.map(n=>n.label+' : '+labelStatus(n.status)+' ('+(n.modelCount||0)+')').join('\n');
      if(r.errors?.length)error.textContent=r.errors.join(' ; ');
    }catch(e){status.textContent='';error.textContent=e.message;}finally{busy=false;sync();}
  }
  async function runBenchmark(target){return runBenchmarks([target],false);}
  async function runBenchmarks(items,batch){
    if(busy||!items.length)return;
    busy=true;benchmarking=true;benchmarkCanceled=false;benchStatus.textContent=t('runningBenchmark','Mesures en cours (trois tests, 90 s maximum par modèle)…');sync();
    const lines=[];
    try{
      for(const target of items.slice(0,3)){
        if(benchmarkCanceled)break;
        benchStatus.textContent=[...lines,target.label+' · '+t('running','En cours')].join('\n');
        try{
          const r=await window.iaLocale.intelligenceBenchmark(target.id);
          if(!r?.ok)throw new Error(r?.error||t('benchmarkError','Mesure impossible.'));
          target.benchmark=r;lines.push(target.label+' : '+metricLine(r));renderTargets();
        }catch(e){lines.push(target.label+' : '+e.message);if(!batch)break;}
      }
      benchStatus.textContent=lines.join('\n')||(benchmarkCanceled?t('cancelled','Annulé'):'');
    }finally{busy=false;benchmarking=false;sync();}
    // Re-rank from persisted measurements. A local batch never contacts remote nodes.
    if(batch&&!benchmarkCanceled)await discover(false);
  }
  let backdropDown=false;
  dialog.addEventListener('pointerdown',e=>{backdropDown=e.target===dialog;});
  dialog.addEventListener('click',e=>{if(backdropDown&&e.target===dialog&&!busy&&!benchmarking)dialog.close();backdropDown=false;});
  $('btn-intelligence-settings').addEventListener('click',async()=>{
    if(dialog.open)return;
    error.textContent='';dialog.showModal();
    if(busy){sync();return;}
    try{
      const r=await window.iaLocale.intelligenceSettings();
      if(!r?.ok)throw new Error(r?.error||t('saveError','Configuration indisponible.'));
      if(!busy){nodes=Array.isArray(r.nodes)?r.nodes:[];offlineStrict=!!r.offlineStrict;sync();}
    }catch(e){error.textContent=e.message;}
  });
  $('intelligence-close').addEventListener('click',()=>dialog.close());
  $('intelligence-add-node').addEventListener('submit',async e=>{
    e.preventDefault();const label=$('intelligence-node-label'),url=$('intelligence-node-url');
    await saveNodes([...nodes,{label:label.value,engine:$('intelligence-node-engine').value,baseUrl:url.value,enabled:true}]);
    if(!error.textContent){label.value='';url.value='';}
  });
  $('intelligence-discover-local').addEventListener('click',()=>discover(false));
  $('intelligence-discover-all').addEventListener('click',()=>discover(true));
  $('intelligence-benchmark-cancel').addEventListener('click',()=>{benchmarkCanceled=true;window.iaLocale.intelligenceBenchmarkAbort();});
  $('intelligence-benchmark-auto').addEventListener('click',()=>runBenchmarks(targets.filter(x=>x.eligible&&!x.remote).sort((a,b)=>(b.score||0)-(a.score||0)).slice(0,3),true));
  mode.addEventListener('change',()=>{try{localStorage.setItem('orvion-intelligence-mode',mode.value);}catch{}sync();});
  $('toggle-offline-strict')?.addEventListener('change',e=>{offlineStrict=Boolean(e.target.checked);sync();});
  document.addEventListener('orvion:lang-change',sync);
  window.orvionIntelligenceStart=()=>{progress.clear();trace.replaceChildren();trace.classList.add('hidden');};
  window.orvionIntelligenceRequest=()=>{
    const result={intelligenceMode:mode.value,intelligenceRemote:mode.value!=='manual'&&remote.checked};
    remote.checked=false;window.orvionWorkspace?.syncModes();window.orvionIntelligenceStart();return result;
  };
  window.orvionIntelligenceFinish=(info)=>{
    if(!info)return;
    if(info.selection?.label){
      const label=textEl('span',info.selection.label,'badge info');
      label.title=(info.selection.reasons||[]).join('\n');trace.append(label);trace.classList.remove('hidden');
    }
    if(info.compacted){trace.append(textEl('span',t('compact','Contexte réduit selon la mémoire'),'badge info'));trace.classList.remove('hidden');}
    if(info.partial){trace.append(textEl('span',t('partial','Résultat partiel'),'badge warn'));trace.classList.remove('hidden');}
  };
  window.iaLocale.onIntelligenceProgress(d=>{
    if(!d)return;
    progress.set(d.id||'autopilot',d);
    const frag=document.createDocumentFragment();
    for(const s of progress.values()){
      const caption=[s.agent?.toUpperCase(),s.targetLabel,labelStatus(s.status)].filter(Boolean).join(' · ');
      frag.append(textEl('span',caption,'badge '+(s.status==='failed'?'warn':'info')));
    }
    trace.replaceChildren(frag);
    trace.classList.remove('hidden');
    const last=[d.agent?.toUpperCase(),d.targetLabel,labelStatus(d.status)].filter(Boolean).join(' · ');
    $('chat-meta').textContent=last;
  });
  sync();
  window.iaLocale.intelligenceSettings?.().then(r=>{
    if(r?.ok&&!busy&&!nodes.length){
      nodes=Array.isArray(r.nodes)?r.nodes:[];
      offlineStrict=!!r.offlineStrict;
      sync();
    }
  }).catch(()=>{});
})();
