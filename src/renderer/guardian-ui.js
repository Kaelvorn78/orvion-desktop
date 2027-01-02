'use strict';
(()=>{
  const $=id=>document.getElementById(id);
  const dlg=$('guardian-dialog');if(!dlg)return;
  const t=(key,fallback)=>window.orvionI18n?.t('guardian.'+key,fallback)||fallback;
  const error=$('guardian-error'),checkbox=$('chat-guardian-memory');
  let state={paused:true,encryptedMemoryAvailable:false,events:[]},busy=false,unlocked=false;
  const phase=s=>({requested:'Demandé',denied:'Refusé',started:'Lancé',completed:'Terminé',failed:'Échec',interrupted:'Interrompu',paused:'Pause',resumed:'Reprise'}[s]||s);
  function node(tag,text,cls){const n=document.createElement(tag);n.textContent=String(text||'');if(cls)n.className=cls;return n;}
  function hideNotes(){unlocked=false;$('guardian-notes').replaceChildren();$('guardian-vault-hide').classList.add('hidden');$('guardian-vault-open').classList.remove('hidden');}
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
    const log=$('guardian-log');log.replaceChildren();
    for(const ev of (state.events||[]).slice(0,40)){
      const row=node('div','','guardian-log-row');
      row.append(node('span',new Date(ev.at).toLocaleTimeString()+' · '+ev.action),node('span',phase(ev.phase),'badge info'));log.append(row);
    }
    if(!log.childElementCount)log.append(node('p',t('emptyLog','Aucune action enregistrée.'),'muted small'));
    if(state.storageFault)error.textContent=t('storageError','Journal indisponible. Les opérations sont bloquées.');
    if(paused){hideNotes();window.orvionGuardianStopMedia?.();}
  }
  async function refresh(){
    try{const r=await window.iaLocale.guardianStatus();if(r?.ok){state={...state,...r};render();}}
    catch{error.textContent=t('unavailable','Guardian indisponible.');}
  }
  async function pause(){
    if(busy)return;busy=true;render();
    try{const r=await window.iaLocale.guardianPause();if(!r?.ok)throw new Error(r?.error||'Arrêt indisponible.');state={...state,...r};render();}
    catch(e){error.textContent=e.message;}finally{busy=false;await refresh();}
  }
  async function resume(){
    if(busy)return;busy=true;render();
    try{const r=await window.iaLocale.guardianResume();if(!r?.ok&&!r?.canceled)throw new Error(r?.error||'Reprise refusée.');state={...state,...r};}
    catch(e){error.textContent=e.message;}finally{busy=false;await refresh();}
  }
  function showNotes(items){
    unlocked=true;const list=$('guardian-notes');list.replaceChildren();$('guardian-vault-hide').classList.remove('hidden');$('guardian-vault-open').classList.add('hidden');
    for(const n of items||[]){
      const row=node('div','','guardian-note-row'),del=node('button',t('deleteNote','Supprimer'),'btn btn-ghost btn-sm');del.type='button';
      row.append(node('span',n.text),del);del.addEventListener('click',async()=>{
        try{const r=await window.iaLocale.guardianNoteDelete(n.id);if(!r?.ok)throw new Error(r?.error||'Suppression non autorisée.');row.remove();}
        catch(e){error.textContent=e.message;}
      });list.append(row);
    }
    if(!list.childElementCount)list.append(node('p',t('emptyVault','Aucune note protégée.'),'muted small'));
  }
  $('btn-guardian').addEventListener('click',()=>{error.textContent='';dlg.showModal();refresh();});
  $('btn-guardian-pause').addEventListener('click',pause);
  $('guardian-stop').addEventListener('click',pause);
  $('guardian-resume').addEventListener('click',resume);
  $('guardian-refresh').addEventListener('click',refresh);
  $('guardian-close').addEventListener('click',()=>dlg.close());
  dlg.addEventListener('close',()=>{hideNotes();$('guardian-note-input').value='';});
  $('guardian-vault-hide').addEventListener('click',hideNotes);
  $('guardian-vault-open').addEventListener('click',async()=>{
    try{const r=await window.iaLocale.guardianNotes();if(!r?.ok)throw new Error(r?.error||'Lecture non autorisée.');if(dlg.open)showNotes(r.items);}
    catch(e){error.textContent=e.message;}
  });
  $('guardian-note-form').addEventListener('submit',async e=>{
    e.preventDefault();const input=$('guardian-note-input');const text=input.value.trim();if(!text)return;
    $('guardian-note-form').querySelector('button').disabled=true;
    try{const r=await window.iaLocale.guardianNoteAdd({text,category:$('guardian-note-category').value});if(!r?.ok)throw new Error(r?.error||'Chiffrement impossible.');input.value='';hideNotes();error.textContent=t('saved','Note chiffrée enregistrée.');}
    catch(e){error.textContent=e.message;}finally{render();}
  });
  $('chat-intelligence-remote')?.addEventListener('change',render);
  window.iaLocale.onGuardianState?.(r=>{state={...state,...r};render();});
  window.orvionGuardianRequest=()=>{const enabled=checkbox.checked&&!checkbox.disabled;checkbox.checked=false;return {guardianMemory:enabled};};
  refresh(); // status only, no unlock or action
})();
