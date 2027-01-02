'use strict';
(()=>{
  const $=id=>document.getElementById(id);
  const dlg=$('guardian-dialog');if(!dlg)return;
  const t=(key,fallback)=>window.orvionI18n?.t('guardian.'+key,fallback)||fallback;
  const error=$('guardian-error'),checkbox=$('chat-guardian-memory');
  const PHASE_FALLBACK={requested:'Demandé',denied:'Refusé',started:'Lancé',completed:'Terminé',failed:'Échec',interrupted:'Interrompu',paused:'Pause',resumed:'Reprise'};
  const phase=s=>t('phase.'+s,PHASE_FALLBACK[s]||s);
  const phaseBadge=s=>({denied:'badge err',failed:'badge err',paused:'badge warn',interrupted:'badge warn',completed:'badge ok',resumed:'badge ok'}[s]||'badge info');
  let state={paused:true,encryptedMemoryAvailable:false,events:[]},busy=false,unlocked=false,unlockedItems=null;
  function node(tag,text,cls){const n=document.createElement(tag);n.textContent=String(text||'');if(cls)n.className=cls;return n;}
  function setFeedback(msg,ok=false){error.textContent=msg||'';error.dataset.tone=ok?'ok':'error';}
  function hideNotes(){unlocked=false;unlockedItems=null;$('guardian-notes').replaceChildren();$('guardian-vault-hide').classList.add('hidden');$('guardian-vault-open').classList.remove('hidden');}
  function render(){
    const paused=state.paused===true;
    $('guardian-indicator').closest('.guardian-rail').dataset.paused=String(paused);
    $('btn-guardian-pause').disabled=paused||busy;
    $('guardian-stop').classList.toggle('hidden',paused);
    $('guardian-resume').classList.toggle('hidden',!paused);
    $('guardian-stop').disabled=$('guardian-resume').disabled=busy;
    $('guardian-state').textContent=paused?t('paused','En pause'):t('active','Protection active');
    $('guardian-state').className='badge '+(paused?'warn':'info');
    $('guardian-vault-status').textContent=state.encryptedMemoryAvailable?t('available','Chiffrement système disponible.'):t('unavailable','Chiffrement système indisponible : aucune note stockée en clair.');
    $('guardian-note-form').querySelectorAll('input,select,button').forEach(el=>el.disabled=paused||busy||!state.encryptedMemoryAvailable);
    $('guardian-vault-open').disabled=paused||busy||!state.encryptedMemoryAvailable;
    checkbox.disabled=paused||!state.encryptedMemoryAvailable||$('chat-intelligence-remote')?.checked;
    if(checkbox.disabled)checkbox.checked=false;
    const log=$('guardian-log'),frag=document.createDocumentFragment();
    for(const ev of (state.events||[]).slice(0,40)){
      const row=node('div','','guardian-log-row');
      row.append(node('span',new Date(ev.at).toLocaleTimeString()+' · '+ev.action),node('span',phase(ev.phase),phaseBadge(ev.phase)));frag.append(row);
    }
    if(!frag.childElementCount)frag.append(node('p',t('emptyLog','Aucune action enregistrée.'),'muted small'));
    log.replaceChildren(frag);
    if(state.storageFault)setFeedback(t('storageError','Journal indisponible. Les opérations sont bloquées.'),false);
    if(paused){hideNotes();window.orvionGuardianStopMedia?.();}
  }
  async function refresh(){
    try{const r=await window.iaLocale.guardianStatus();if(r?.ok){state={...state,...r};render();}}
    catch{setFeedback(t('statusError','Guardian indisponible.'),false);}
  }
  async function pause(){
    if(busy)return;busy=true;render();
    try{const r=await window.iaLocale.guardianPause();if(!r?.ok)throw new Error(r?.error||t('pauseError','Arrêt indisponible.'));state={...state,...r};render();}
    catch(e){setFeedback(e.message,false);}finally{busy=false;await refresh();}
  }
  async function resume(){
    if(busy)return;busy=true;render();
    try{const r=await window.iaLocale.guardianResume();if(!r?.ok&&!r?.canceled)throw new Error(r?.error||t('resumeError','Reprise refusée.'));state={...state,...r};}
    catch(e){setFeedback(e.message,false);}finally{busy=false;await refresh();}
  }
  function showNotes(items){
    unlocked=true;unlockedItems=Array.isArray(items)?items.slice():[];
    const list=$('guardian-notes'),frag=document.createDocumentFragment();
    $('guardian-vault-hide').classList.remove('hidden');$('guardian-vault-open').classList.add('hidden');
    for(const n of unlockedItems){
      const row=node('div','','guardian-note-row'),del=node('button',t('deleteNote','Supprimer'),'btn btn-ghost btn-sm');del.type='button';
      row.append(node('span',n.text),del);del.addEventListener('click',async()=>{
        del.disabled=true;
        try{
          const r=await window.iaLocale.guardianNoteDelete(n.id);
          if(!r?.ok)throw new Error(r?.error||t('deleteError','Suppression non autorisée.'));
          if(unlockedItems)unlockedItems=unlockedItems.filter(x=>x.id!==n.id);
          row.remove();
          if(!list.childElementCount)list.append(node('p',t('emptyVault','Aucune note protégée.'),'muted small'));
        }catch(e){del.disabled=false;setFeedback(e.message,false);}
      });frag.append(row);
    }
    if(!frag.childElementCount)frag.append(node('p',t('emptyVault','Aucune note protégée.'),'muted small'));
    list.replaceChildren(frag);
  }
  let backdropDown=false;
  dlg.addEventListener('pointerdown',e=>{backdropDown=e.target===dlg;});
  dlg.addEventListener('click',e=>{if(backdropDown&&e.target===dlg&&!busy)dlg.close();backdropDown=false;});
  $('btn-guardian').addEventListener('click',()=>{setFeedback('',false);dlg.showModal();refresh();});
  $('btn-guardian-pause').addEventListener('click',pause);
  $('guardian-stop').addEventListener('click',pause);
  $('guardian-resume').addEventListener('click',resume);
  $('guardian-refresh').addEventListener('click',refresh);
  $('guardian-close').addEventListener('click',()=>dlg.close());
  dlg.addEventListener('close',()=>{hideNotes();$('guardian-note-input').value='';});
  $('guardian-vault-hide').addEventListener('click',hideNotes);
  $('guardian-vault-open').addEventListener('click',async()=>{
    try{const r=await window.iaLocale.guardianNotes();if(!r?.ok)throw new Error(r?.error||t('readError','Lecture non autorisée.'));if(dlg.open)showNotes(r.items);}
    catch(e){setFeedback(e.message,false);}
  });
  $('guardian-note-form').addEventListener('submit',async e=>{
    e.preventDefault();const input=$('guardian-note-input');const text=input.value.trim();if(!text)return;
    $('guardian-note-form').querySelector('button').disabled=true;
    try{const r=await window.iaLocale.guardianNoteAdd({text,category:$('guardian-note-category').value});if(!r?.ok)throw new Error(r?.error||t('encryptError','Chiffrement impossible.'));input.value='';hideNotes();setFeedback(t('saved','Note chiffrée enregistrée.'),true);}
    catch(e){setFeedback(e.message,false);}finally{render();}
  });
  $('chat-intelligence-remote')?.addEventListener('change',render);
  $('workspace-select')?.addEventListener('change',()=>{hideNotes();refresh();});
  document.addEventListener('orvion:lang-change',()=>{render();if(unlocked&&unlockedItems&&dlg.open)showNotes(unlockedItems);});
  window.iaLocale.onGuardianState?.(r=>{state={...state,...r};render();});
  window.orvionGuardianRequest=()=>{const enabled=checkbox.checked&&!checkbox.disabled;checkbox.checked=false;return {guardianMemory:enabled};};
  refresh(); // status only, no unlock or action
})();
