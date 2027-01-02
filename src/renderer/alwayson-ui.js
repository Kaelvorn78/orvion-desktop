'use strict';
(()=>{
  const $=id=>document.getElementById(id),dlg=$('alwayson-dialog');
  if(!dlg||!window.iaLocale?.alwaysOnSummary)return;
  const t=(key,fr,en)=>window.orvionI18n?window.orvionI18n.t('alwayson.'+key,fr):(document.documentElement.lang==='en'?en:fr);
  const label=(id,key,fr,en)=>{const el=$(id);if(el)el.textContent=t(key,fr,en);};
  const form=$('alwayson-form'),err=$('alwayson-error'),list=$('alwayson-tasks'),btn=$('alwayson-toggle');
  let seq=0,working=false,state={available:false,enabled:false,paused:true,tasks:[]};
  const addNode=(tag,txt,cls)=>{const n=document.createElement(tag);n.textContent=String(txt||'');if(cls)n.className=cls;return n;};
  const STATUS_FALLBACK={scheduled:['Planifiée','Scheduled'],running:['En cours','Running'],completed:['Terminée','Completed'],failed:['Échec','Failed'],interrupted:['Interrompue','Interrupted'],cancelled:['Annulée','Cancelled'],expired:['Échue','Expired'],needs_review:['À revoir','Needs review']};
  const status=s=>{const fb=STATUS_FALLBACK[s];return fb?t('status.'+s,fb[0],fb[1]):s;};
  const statusBadge=s=>({completed:'badge ok',failed:'badge err',expired:'badge err',interrupted:'badge warn',cancelled:'badge warn',needs_review:'badge warn'}[s]||'badge info');
  function localize(){
    label('alwayson-help','help','Orvion doit tourner et la machine rester éveillée. Les tâches sont chiffrées, locales et explicitement approuvées. Aucun outil, aucun Mesh ; Guardian peut tout interrompre.','Orvion must be running and your computer awake. Jobs are encrypted, local and explicitly approved. No tools, no Mesh; Guardian can interrupt them.');
    label('alwayson-new-title','newTitle','Nouvelle tâche','New task');
    label('alwayson-type-label','typeLabel','Type','Type');
    label('alwayson-repeat-label','repeatLabel','Répétition','Repeat');
    label('alwayson-name-label','nameLabel','Titre','Title');
    label('alwayson-time-label','timeLabel','Date et heure locales','Local date and time');
    label('alwayson-prompt-label','promptLabel','Texte du rappel ou demande IA','Reminder or AI prompt');
    label('alwayson-add','add','Planifier avec Guardian','Schedule with Guardian');
    label('alwayson-tasks-title','tasksTitle','Tâches et résultats · espace actif','Tasks and results · active workspace');
    label('alwayson-limits','limits','20 tâches maximum tous espaces confondus. Un seul traitement IA de fond à la fois. Les retards de plus de 24 h sont ignorés.','20 jobs across workspaces. One background AI generation at a time. Jobs over 24 hours late are skipped.');
    const k=$('alwayson-kind').options;k[0].textContent=t('kindReminder','Rappel','Reminder');k[1].textContent=t('kindLocalAi','Réponse IA locale','Local AI response');
    const r=$('alwayson-repeat').options;r[0].textContent=t('repeatOnce','Une fois','Once');r[1].textContent=t('repeatDaily','Chaque jour','Daily');r[2].textContent=t('repeatWeekly','Chaque semaine','Weekly');
  }
  function indicator(){
    const txt=state.paused?t('statePaused','Pause','Paused'):!state.available?t('stateUnavailable','Indisp.','Unavailable'):state.busy?t('stateWorking','Actif','Working'):state.enabled?t('stateEnabled','Activé','Enabled'):t('stateOff','Inactif','Off');
    $('alwayson-indicator').textContent=txt;$('btn-alwayson').parentElement.dataset.enabled=String(Boolean(state.enabled&&!state.paused));
    if(!dlg.open)return;
    const badge=$('alwayson-state');
    badge.textContent=txt;
    badge.className='badge '+(state.paused||!state.available?'warn':state.enabled?'ok':'info');
    $('alwayson-workspace').textContent=state.workspace?t('workspacePrefix','Espace : ','Workspace: ')+state.workspace:'';
    btn.textContent=state.enabled?t('disable','Désactiver','Disable'):t('enable','Activer le planning','Enable scheduling');
    btn.disabled=working||!state.available||state.paused&&!state.enabled;
    form.querySelectorAll('input,select,textarea,button').forEach(el=>el.disabled=working||!state.available||state.paused);
  }
  function render(){
    indicator();if(!dlg.open)return;
    const previouslyOpen=new Set([...list.querySelectorAll('details[open]')].map(e=>e.dataset.id));
    const frag=document.createDocumentFragment();
    for(const task of state.tasks||[]){
      const row=addNode('article','','alwayson-task'),top=addNode('div','','alwayson-task-top');
      top.append(addNode('strong',task.title),addNode('span',status(task.status),statusBadge(task.status)));
      const kindTxt=task.kind==='reminder'?t('kindReminder','Rappel','Reminder'):t('kindLocalAiShort','IA locale','Local AI');
      const repeatTxt=({once:t('repeatOnce','Une fois','Once'),daily:t('repeatDailyShort','Quotidien','Daily'),weekly:t('repeatWeeklyShort','Hebdomadaire','Weekly')})[task.repeat]||task.repeat;
      row.append(top,addNode('p',kindTxt+' · '+repeatTxt+(task.nextAt?' · '+new Date(task.nextAt).toLocaleString():''),'muted small'));
      const detail=addNode('details','');detail.dataset.id=task.id;if(previouslyOpen.has(task.id))detail.open=true;
      detail.append(addNode('summary',t('summary','Consigne et dernier résultat','Prompt and latest result')),addNode('pre',task.prompt));
      if(task.last)detail.append(addNode('p',status(task.last.status)+' · '+new Date(task.last.at).toLocaleString()+(task.last.model?' · '+task.last.model:''),'muted small'),addNode('pre',task.last.text));
      row.append(detail);
      const cancellable=['scheduled','running','needs_review'].includes(task.status);
      const action=addNode('button',cancellable?t('cancelJob','Annuler la tâche','Cancel job'):t('deleteHistory','Supprimer l’historique','Delete history'),'btn btn-ghost btn-sm');
      action.type='button';action.disabled=working||(!cancellable&&state.paused);
      action.addEventListener('click',()=>mutate(()=>cancellable?window.iaLocale.alwaysOnCancel(task.id):window.iaLocale.alwaysOnDelete(task.id)));row.append(action);frag.append(row);
    }
    if(!frag.childElementCount)frag.append(addNode('p',t('empty','Aucune tâche dans cet espace.','No jobs in this workspace.'),'muted small'));
    list.replaceChildren(frag);
    if(state.error)err.textContent=state.error;
  }
  async function refresh(){
    const call=++seq;const open=dlg.open;
    if(open){list.replaceChildren();state.tasks=[];}
    try{
      const data=await (open?window.iaLocale.alwaysOnStatus():window.iaLocale.alwaysOnSummary());
      if(call!==seq||!data?.ok||open!==dlg.open)return;
      state={...state,...data,tasks:open?data.tasks||[]:[]};if(open)render();else indicator();
    }catch{if(call===seq&&dlg.open)err.textContent=t('unavailableError','Planning indisponible.','Scheduling unavailable.');}
  }
  async function mutate(fn){
    if(working)return;working=true;indicator();err.textContent='';
    try{const r=await fn();if(!r?.ok)throw new Error(r?.error||t('deniedError','Opération refusée.','Operation denied.'));return true;}
    catch(e){err.textContent=e.message;return false;}finally{working=false;await refresh();}
  }
  function open(){
    if(dlg.open)return;
    err.textContent='';localize();
    const d=new Date(Date.now()+5*60000),local=new Date(d.getTime()-d.getTimezoneOffset()*60000);
    $('alwayson-time').value=local.toISOString().slice(0,16);
    dlg.showModal();indicator();refresh();
  }
  let backdropDown=false;
  dlg.addEventListener('pointerdown',e=>{backdropDown=e.target===dlg;});
  dlg.addEventListener('click',e=>{if(backdropDown&&e.target===dlg&&!working)dlg.close();backdropDown=false;});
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
  document.addEventListener('orvion:lang-change',()=>{localize();if(dlg.open)render();else indicator();});
  refresh();
})();
