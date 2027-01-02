'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_EVENTS=250;
const ACTIONS=new Set(['agent.step','agent.plan','agent.synthesize','control.direct','control.voice','routine.run','mcp.discover','mcp.call','mcp.configure','mcp.remove','web.fetch','web.allow','file.copy','screen.capture','dictation.inject','memory.delete','memory.clear','model.remove','documents.remove','documents.clear','workspace.delete','meeting.delete','chat.delete','vault.write','vault.delete','vault.read','mesh.share','mesh.benchmark','mesh.configure','profile.import','telegram.send','alwayson.create','alwayson.enable','alwayson.run','alwayson.delete']);
const SAFE_CONTROL=new Set(['volume_up','volume_down','volume_mute','media_play_pause','media_next','media_prev','window_switch','task_view','snap_left','snap_right','window_maximize','window_minimize','desktop_next','desktop_prev','new_desktop','zoom_in','zoom_out','show_desktop','pc_status','windows_search','quick_settings','notifications','emoji_panel','select_all','press_escape','open_app','standby_on','standby_off','minority_on','minority_off','edge_open','browser_new_tab','browser_reopen_tab','browser_next_tab','browser_prev_tab','browser_back','browser_forward','browser_refresh','browser_scroll_down','browser_scroll_up','browser_top','browser_bottom','browser_zoom_reset','browser_fullscreen','browser_read_aloud','browser_find']);
const SENSITIVE_CONTROL=new Set(['window_close','close_desktop','lock_screen','sleep_pc','restart_pc','shutdown_pc','copy','paste','cut','undo','redo','save_file','press_enter','type_text','screen_vision','screenshot_tool','clipboard_history','edge_search','edge_open_url','browser_close_tab','reminder','calendar_today']);
const APP_NAMES=new Set(['explorer','notepad','calc','paint','snipping','downloads','documents','desktop_dir','settings','sound_settings','display_settings','bluetooth_settings','wifi_settings','store','browser','edge','terminal','taskmgr','outlook','word','excel','powerpoint','chrome','firefox']);
const PHASES=new Set(['requested','denied','started','completed','failed','interrupted','paused','resumed']);
const STATE_LIMIT=128*1024;
const UNTARGETED_KEYS=new Set(['type_text','copy','paste','cut','undo','redo','save_file','press_enter','window_close','close_desktop']);
const VAULT_LIMIT=256*1024;

function atomicWrite(file,data){
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const tmp=file+'.'+crypto.randomUUID()+'.tmp';
  try{
    fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600});
    const fd=fs.openSync(tmp,'r+');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
    fs.renameSync(tmp,file);
  }finally{try{fs.unlinkSync(tmp);}catch{}}
}
function readBounded(file,limit){
  const st=fs.lstatSync(file);
  if(!st.isFile()||st.isSymbolicLink()||st.size>limit)throw new Error('Fichier Guardian invalide.');
  return fs.readFileSync(file,'utf8');
}
function cleanEvent(x){
  if(!x||!PHASES.has(x.phase)||!(ACTIONS.has(x.action)||x.action==='guardian')||typeof x.at!=='string'||!Number.isFinite(Date.parse(x.at)))return null;
  return {at:x.at,action:x.action,phase:x.phase,id:typeof x.id==='string'&&/^[a-f0-9-]{36}$/.test(x.id)?x.id:''};
}
function loadState(file){
  try{
    const x=JSON.parse(readBounded(file,STATE_LIMIT));
    if(x.version!==1||typeof x.paused!=='boolean'||!Array.isArray(x.events))throw new Error('format');
    return {version:1,paused:x.paused,events:x.events.map(cleanEvent).filter(Boolean).slice(-MAX_EVENTS)};
  }catch(e){if(e.code==='ENOENT')return {version:1,paused:false,events:[]};return {version:1,paused:true,events:[],unreadable:true};}
}
function confirmationDetail(data){
  // JSON.stringify escapes embedded control characters, so a model cannot
  // fabricate a visually distinct dialog line. Bidi formatting is escaped too.
  let s=JSON.stringify(data,null,2);
  if(typeof s!=='string'||Buffer.byteLength(s,'utf8')>16000)throw new Error('Détails trop volumineux pour une approbation fiable.');
  s=s.replace(/[\u202a-\u202e\u2066-\u2069\u200e\u200f]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));
  return s;
}
function controlSpec(action,arg=''){
  if(typeof action!=='string'||(!SAFE_CONTROL.has(action)&&!SENSITIVE_CONTROL.has(action)))return null;
  if(typeof arg!=='string'||arg.length>2000)return null;
  if(action==='open_app'&&!APP_NAMES.has(arg.toLowerCase()))return null;
  return {action,arg,untargeted:UNTARGETED_KEYS.has(action),confirmation:SENSITIVE_CONTROL.has(action)||action==='open_app'&&['terminal','taskmgr'].includes(arg.toLowerCase()),network:['edge_search','edge_open_url','edge_open'].includes(action)||action==='open_app'&&['browser','edge','chrome','firefox'].includes(arg.toLowerCase())};
}
class Guardian {
  constructor(file,{confirm=async()=>false,now=()=>Date.now()}={}){
    this.file=file;this.confirm=confirm;this.now=now;this.state=loadState(file);
    this.epoch=0;this.active=new Map();this.pending=false;this.storageFault=!!this.state.unreadable;
  }
  get paused(){return this.state.paused||this.storageFault;}
  snapshot(){return {paused:this.paused,storageFault:this.storageFault,active:this.active.size,events:this.state.events.slice(-80).reverse()};}
  persist(){
    atomicWrite(this.file,JSON.stringify({version:1,paused:this.state.paused,events:this.state.events.slice(-MAX_EVENTS)}));
  }
  audit(action,phase,id){
    if(!(ACTIONS.has(action)||action==='guardian')||!PHASES.has(phase))return false;
    this.state.events.push({at:new Date(this.now()).toISOString(),action,phase,id});
    this.state.events=this.state.events.slice(-MAX_EVENTS);
    try{this.persist();return true;}catch{
      this.storageFault=true;this.state.paused=true;this.epoch++;
      for(const ctrl of this.active.values())ctrl.abort();
      return false;
    }
  }
  pause(){
    this.state.paused=true;this.epoch++;
    for(const ctrl of this.active.values())ctrl.abort();
    this.audit('guardian','paused',crypto.randomUUID());
    return this.snapshot();
  }
  async resume(){
    if(!this.paused)return {ok:true,...this.snapshot()};
    if(this.pending)return {ok:false,error:'Une confirmation Guardian est déjà ouverte.'};
    const epoch=this.epoch;
    this.pending=true;
    let yes=false;try{yes=await this.confirm({action:'guardian.resume',detail:'Réactiver les opérations supervisées. Always-On reste désactivé après un arrêt d’urgence jusqu’à son activation explicite.'});}catch{}finally{this.pending=false;}
    if(!yes||epoch!==this.epoch)return {ok:false,canceled:true,...this.snapshot()};
    this.state.paused=false;
    try{this.persist();this.storageFault=false;}catch{this.state.paused=true;this.storageFault=true;return {ok:false,error:'Impossible de sauvegarder l’état Guardian.',...this.snapshot()};}
    this.epoch++;
    if(!this.audit('guardian','resumed',crypto.randomUUID()))return {ok:false,error:'Journal Guardian indisponible.',...this.snapshot()};
    return {ok:true,...this.snapshot()};
  }
  async run(action,{detail={},requiresConfirmation=true,check=()=>true}={},execute){
    if(!ACTIONS.has(action)||typeof execute!=='function')return {ok:false,error:'Capacité Guardian inconnue.'};
    const id=crypto.randomUUID(),epoch=this.epoch;
    if(this.paused||!check())return {ok:false,error:'Guardian bloque cette opération.'};
    let display;
    try{display=confirmationDetail(detail);}catch(e){return {ok:false,error:e.message};}
    if(!this.audit(action,'requested',id))return {ok:false,error:'Journal Guardian indisponible.'};
    if(requiresConfirmation){
      if(this.pending){this.audit(action,'denied',id);return {ok:false,error:'Une confirmation Guardian est déjà ouverte.'};}
      this.pending=true;
      let yes=false;try{yes=await this.confirm({action,detail:display});}catch{}finally{this.pending=false;}
      if(!yes||this.paused||this.epoch!==epoch||!check()){
        this.audit(action,'denied',id);return {ok:false,canceled:true,error:'Opération non autorisée ou interrompue.'};
      }
    }
    if(this.paused||this.epoch!==epoch||!check()){this.audit(action,'denied',id);return {ok:false,error:'Autorisation expirée.'};}
    const controller=new AbortController();this.active.set(id,controller);
    if(!this.audit(action,'started',id)){this.active.delete(id);return {ok:false,error:'Journal Guardian indisponible.'};}
    try{
      const result=await execute(controller.signal);
      const interrupted=controller.signal.aborted||epoch!==this.epoch;
      this.audit(action,interrupted?'interrupted':result?.ok===false?'failed':'completed',id);
      // An already dispatched OS action may have taken effect. Never label it
      // "undone" just because the stop button was pressed in the meantime.
      if(interrupted)return {ok:false,interrupted:true,error:'Guardian a interrompu le traitement ; vérifiez les effets déjà exécutés.'};
      return result;
    }catch{
      this.audit(action,controller.signal.aborted?'interrupted':'failed',id);
      return {ok:false,error:controller.signal.aborted?'Opération interrompue.':'Opération Guardian échouée.'};
    }finally{this.active.delete(id);}
  }
}

// Narrow bridge for protected Sense controls. This is not a user credential
// and is protected by the user's local filesystem, not sent over Mesh.
function senseTicket(keyFile,action,arg='',now=Date.now()){
  if(!controlSpec(action,arg))throw new Error('Action Sense inconnue.');
  let key;
  try{
    const st=fs.lstatSync(keyFile);
    if(!st.isFile()||st.isSymbolicLink()||st.size!==32)throw new Error('Clé de liaison invalide.');
    key=fs.readFileSync(keyFile);
  }catch(e){
    if(e.code!=='ENOENT')throw e;
    fs.mkdirSync(path.dirname(keyFile),{recursive:true,mode:0o700});
    try{fs.writeFileSync(keyFile,crypto.randomBytes(32),{flag:'wx',mode:0o600});}catch(err){if(err.code!=='EEXIST')throw err;}
    const st=fs.lstatSync(keyFile);if(!st.isFile()||st.isSymbolicLink()||st.size!==32)throw new Error('Clé de liaison invalide.');
    key=fs.readFileSync(keyFile);
  }
  const timestamp=String(Math.floor(now/1000)),nonce=crypto.randomBytes(16).toString('hex');
  const prefix=Buffer.from(timestamp+':'+nonce+':'+action+':'+Buffer.byteLength(arg,'utf8')+':','utf8');
  const mac=crypto.createHmac('sha256',key).update(prefix).update(arg,'utf8').digest('hex');
  return timestamp+'.'+nonce+'.'+mac;
}
function secureStorageAvailable(safeStorage){
  try{
    return !!safeStorage?.isEncryptionAvailable()&&safeStorage.getSelectedStorageBackend?.()!=='basic_text';
  }catch{return false;}
}
function validateVaultItems(items){
  if(!Array.isArray(items)||items.length>50)throw new Error('Coffre invalide.');
  return items.map(n=>{
    if(!n||typeof n.text!=='string'||!n.text.trim()||n.text.length>400||typeof n.id!=='string'||!/^[a-f0-9-]{36}$/.test(n.id))throw new Error('Note protégée invalide.');
    return {id:n.id,category:['preference','fact','project','note'].includes(n.category)?n.category:'note',text:n.text,createdAt:String(n.createdAt||'').slice(0,40)};
  });
}
function readProtectedNotes(file,safeStorage){
  if(!secureStorageAvailable(safeStorage))return {ok:false,available:false,error:'Chiffrement système indisponible. Aucun repli en clair.'};
  try{
    let raw;try{raw=readBounded(file,VAULT_LIMIT);}catch(e){if(e.code==='ENOENT')return {ok:true,available:true,items:[]};throw e;}
    const stored=JSON.parse(raw);
    if(stored.version!==1||typeof stored.ciphertext!=='string'||!stored.ciphertext)throw new Error('format');
    const decoded=safeStorage.decryptString(Buffer.from(stored.ciphertext,'base64'));
    return {ok:true,available:true,items:validateVaultItems(JSON.parse(decoded))};
  }catch{return {ok:false,available:true,error:'Le coffre est verrouillé ou corrompu. Aucun fichier ne sera écrasé.'};}
}
function saveProtectedNotes(file,safeStorage,items){
  if(!secureStorageAvailable(safeStorage))throw new Error('Chiffrement système indisponible.');
  const cleaned=validateVaultItems(items);
  const plaintext=JSON.stringify(cleaned);
  const ciphertext=safeStorage.encryptString(plaintext);
  // Verify with the current system key before replacing the ciphertext.
  if(!Buffer.isBuffer(ciphertext)||safeStorage.decryptString(ciphertext)!==plaintext)throw new Error('Échec de la vérification du chiffrement.');
  atomicWrite(file,JSON.stringify({version:1,ciphertext:ciphertext.toString('base64')}));
  return {ok:true,available:true,items:cleaned};
}
function addProtectedNote(file,safeStorage,input){
  const current=readProtectedNotes(file,safeStorage);if(!current.ok)return current;
  const text=typeof input?.text==='string'?input.text.trim():'';
  if(!text||text.length>400||current.items.length>=50)return {ok:false,error:'Note vide, trop longue (400 caractères) ou coffre plein (50 notes).'};
  try{return saveProtectedNotes(file,safeStorage,[...current.items,{id:crypto.randomUUID(),category:input.category,text,createdAt:new Date().toISOString()}]);}
  catch{return {ok:false,error:'Enregistrement chiffré impossible.'};}
}
function removeProtectedNote(file,safeStorage,id){
  const current=readProtectedNotes(file,safeStorage);if(!current.ok)return current;
  const next=current.items.filter(n=>n.id!==id);
  if(next.length===current.items.length)return {ok:false,error:'Note introuvable.'};
  try{return saveProtectedNotes(file,safeStorage,next);}catch{return {ok:false,error:'Suppression chiffrée impossible.'};}
}
module.exports={Guardian,controlSpec,confirmationDetail,senseTicket,secureStorageAvailable,readProtectedNotes,addProtectedNote,removeProtectedNote};
