'use strict';
(()=>{
  const $=id=>document.getElementById(id),dlg=$('alwayson-dialog');
  if(!dlg||!window.iaLocale?.alwaysOnSummary)return;
  const tr=(fr,en)=>document.documentElement.lang==='en'?en:fr;
  const label=(id,fr,en)=>{$(id).textContent=tr(fr,en);};
  const form=$('alwayson-form'),err=$('alwayson-error'),list=$('alwayson-tasks'),btn=$('alwayson-toggle');
  let seq=0,working=false,state={available:false,enabled:false,paused:true,tasks:[]};
  const addNode=(tag,txt,cls)=>{const n=document.createElement(tag);n.textContent=String(txt||'');if(cls)n.className=cls;return n;};
  const status=(s)=>({scheduled:tr('Planifiée','Scheduled'),running:tr('En cours','Running'),completed:tr('Terminée','Completed'),failed:tr('Échec','Failed'),interrupted:tr('Interrompue','Interrupted'),cancelled:tr('Annulée','Cancelled'),expired:tr('Échue','Expired'),needs_review:tr('À revoir','Needs review')})[s]||s;
  function localize(){
    label('alwayson-help','Orvion doit tourner et la machine rester éveillée. Les tâches sont chiffrées, locales et explicitement approuvées. Aucun outil, aucun Mesh ; Guardian peut tout interrompre.','Orvion must be running and your computer awake. Jobs are encrypted, local and explicitly approved. No tools, no Mesh; Guardian can interrupt them.');
    label('alwayson-new-title','Nouvelle tâche','New task');label('alwayson-type-label','Type','Type');label('alwayson-repeat-label','Répétition','Repeat');label('alwayson-name-label','Titre','Title');label('alwayson-time-label','Date et heure locales','Local date and time');label('alwayson-prompt-label','Texte du rappel ou demande IA','Reminder or AI prompt');label('alwayson-add','Planifier avec Guardian','Schedule with Guardian');
    label('alwayson-tasks-title','Tâches et résultats · espace actif','Tasks and results · active workspace');
    label('alwayson-limits','20 tâches maximum tous espaces confondus. Un seul traitement IA de fond à la fois. Les retards de plus de 24 h sont ignorés.','20 jobs across workspaces. One background AI generation at a time. Jobs over 24 hours late are skipped.');
    const k=$('alwayson-kind').options;k[0].textContent=tr('Rappel','Reminder');k[1].textContent=tr('Réponse IA locale','Local AI response');
    const r=$('alwayson-repeat').options;r[0].textContent=tr('Une fois','Once');r[1].textContent=tr('Chaque jour','Daily');r[2].textContent=tr('Chaque semaine','Weekly');
  }
  function indicator(){
    const t=state.paused?tr('Pause','Paused'):!state.available?tr('Indisp.','Unavailable'):state.busy?tr('Actif','Working'):state.enabled?tr('Activé','Enabled'):tr('Inactif','Off');
    $('alwayson-indicator').textContent=t;$('btn-alwayson').parentElement.dataset.enabled=String(Boolean(state.enabled&&!state.paused));
    if(!dlg.open)return;
    $('alwayson-state').textContent=t;
    $('alwayson-workspace').textContent=state.workspace?tr('Espace : ','Workspace: ')+state.workspace:'';
    btn.textContent=state.enabled?tr('Désactiver','Disable'):tr('Activer le planning','Enable scheduling');
    btn.disabled=working||!state.available||state.paused&&!state.enabled;
    form.querySelectorAll('input,select,textarea,button').forEach(el=>el.disabled=working||!state.available||state.paused);
  }
  function render(){
    indicator();if(!dlg.open)return;
    const previouslyOpen=new Set([...list.querySelectorAll('details[open]')].map(e=>e.dataset.id));
    list.replaceChildren();
    for(const task of state.tasks||[]){
      const row=addNode('article','','alwayson-task'),top=addNode('div','','alwayson-task-top');
      top.append(addNode('strong',task.title),addNode('span',status(task.status),'badge info'));
      row.append(top,addNode('p',(task.kind==='reminder'?tr('Rappel','Reminder'):tr('IA locale','Local AI'))+' · '+({once:tr('Une fois','Once'),daily:tr('Quotidien','Daily'),weekly:tr('Hebdomadaire','Weekly')})[task.repeat]+(task.nextAt?' · '+new Date(task.nextAt).toLocaleString():''),'muted small'));
      const detail=addNode('details','');detail.dataset.id=task.id;if(previouslyOpen.has(task.id))detail.open=true;
      detail.append(addNode('summary',tr('Consigne et dernier résultat','Prompt and latest result')),addNode('pre',task.prompt));
      if(task.last)detail.append(addNode('p',status(task.last.status)+' · '+new Date(task.last.at).toLocaleString()+(task.last.model?' · '+task.last.model:''),'muted small'),addNode('pre',task.last.text));
      row.append(detail);
      const cancellable=['scheduled','running','needs_review'].includes(task.status);
      const action=addNode('button',cancellable?tr('Annuler la tâche','Cancel job'):tr('Supprimer l’historique','Delete history'),'btn btn-ghost btn-sm');
      action.type='button';action.disabled=working||(!cancellable&&state.paused);
      action.addEventListener('click',()=>mutate(()=>cancellable?window.iaLocale.alwaysOnCancel(task.id):window.iaLocale.alwaysOnDelete(task.id)));row.append(action);list.append(row);
    }
    if(!list.children.length)list.append(addNode('p',tr('Aucune tâche dans cet espace.','No jobs in this workspace.'),'muted small'));
    if(state.error)err.textContent=state.error;
  }
  async function refresh(){
    const call=++seq;const open=dlg.open;
    if(open){list.replaceChildren();state.tasks=[];}
    try{
      const data=await (open?window.iaLocale.alwaysOnStatus():window.iaLocale.alwaysOnSummary());
      if(call!==seq||!data?.ok||open!==dlg.open)return;
      state={...state,...data,tasks:open?data.tasks||[]:[]};if(open)render();else indicator();
    }catch{if(call===seq&&dlg.open)err.textContent=tr('Planning indisponible.','Scheduling unavailable.');}
  }
  async function mutate(fn){
    if(working)return;working=true;indicator();err.textContent='';
    try{const r=await fn();if(!r?.ok)throw new Error(r?.error||tr('Opération refusée.','Operation denied.'));return true;}
    catch(e){err.textContent=e.message;return false;}finally{working=false;await refresh();}
  }
  function open(){
    if(dlg.open)return;
    err.textContent='';localize();
    const d=new Date(Date.now()+5*60000),local=new Date(d.getTime()-d.getTimezoneOffset()*60000);
    $('alwayson-time').value=local.toISOString().slice(0,16);
    dlg.showModal();indicator();refresh();
  }
  $('btn-alwayson').addEventListener('click',open);
  $('alwayson-close').addEventListener('click',()=>dlg.close());
  dlg.addEventListener('close',()=>{seq++;state.tasks=[];list.replaceChildren();form.reset();refresh();});
  btn.addEventListener('click',()=>mutate(()=>window.iaLocale.alwaysOnEnable(!state.enabled)));
  form.addEventListener('submit',async e=>{
    e.preventDefault();const when=new Date($('alwayson-time').value).getTime();
    const input={kind:$('alwayson-kind').value,repeat:$('alwayson-repeat').value,title:$('alwayson-name').value,prompt:$('alwayson-prompt').value,at:when};
    if(await mutate(()=>window.iaLocale.alwaysOnCreate(input))){$('alwayson-name').value='';$('alwayson-prompt').value='';}
  });
  window.iaLocale.onAlwaysOnChanged?.(refresh);
  window.iaLocale.onAlwaysOnOpen?.(open);
  window.iaLocale.onGuardianState?.(()=>refresh());
  $('btn-lang-toggle')?.addEventListener('click',()=>{queueMicrotask(()=>{localize();indicator();});});
  refresh();
})();
