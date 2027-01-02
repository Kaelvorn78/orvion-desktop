'use strict';
// Local opt-in scheduler. No model-created schedules, external actions, raw file access,
// or tool calls. Each approved job is an explicit user-authored text or reminder.
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {secureStorageAvailable}=require('./guardian');
const MAX_TASKS=20, MAX_DATA=512*1024, DAY=86400000, MAX_PROMPT=1800, MAX_RESULT=6000;
const ID=/^[a-f0-9-]{36}$/;
const WS=/^[a-z0-9_-]{1,48}$/;
const STATUS=new Set(['scheduled','running','completed','failed','interrupted','cancelled','expired','needs_review']);
const REPEATS=new Set(['once','daily','weekly']);
const KINDS=new Set(['reminder','local_text']);
const nowZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone;
const validTime=x=>Number.isSafeInteger(x)&&x>0&&x<8640000000000000;
const cleanText=(s,max)=>typeof s==='string'&&s.trim().length>0&&s.length<=max&&!/[\x00-\x08\x0b\x0c\x0e-\x1f\u202a-\u202e\u2066-\u2069]/.test(s);
function fail(error){return {ok:false,error};}
function validateInput(input,workspace,now=Date.now(),zone=nowZone()){
  if(typeof workspace!=='string'||!WS.test(workspace)||!input||typeof input!=='object'||!KINDS.has(input.kind)||!REPEATS.has(input.repeat))return fail('Tâche ou espace invalide.');
  if(!cleanText(input.title,80)||!cleanText(input.prompt,MAX_PROMPT))return fail('Titre (80) ou texte (1 800 caractères maximum) invalide.');
  if(!validTime(input.at)||input.at<now+1000||input.at>now+366*DAY)return fail('Choisissez une date future dans les 12 prochains mois.');
  if(typeof zone!=='string'||zone.length>100)return fail('Fuseau horaire indisponible.');
  const d=new Date(input.at);
  return {ok:true,task:{id:crypto.randomUUID(),workspace,title:input.title.trim(),prompt:input.prompt.trim(),kind:input.kind,repeat:input.repeat,
    zone,hour:d.getHours(),minute:d.getMinutes(),nextAt:input.at,createdAt:now,status:'scheduled',last:null}};
}
function nextOccurrence(task,now){
  if(task.repeat==='once')return null;
  const d=new Date(task.nextAt),step=task.repeat==='daily'?1:7;
  d.setDate(d.getDate()+step);d.setHours(task.hour,task.minute,0,0);
  // Calendar recurrence rather than 24h arithmetic: preserve local wall time across DST.
  // Never run an accumulated backlog. Large gaps are advanced arithmetically then checked.
  const gap=Math.max(0,Math.floor((now-d.getTime())/(step*DAY))-1);
  if(gap)d.setDate(d.getDate()+gap*step);
  for(let i=0;i<6&&d.getTime()<=now;i++){d.setDate(d.getDate()+step);d.setHours(task.hour,task.minute,0,0);}
  return validTime(d.getTime())&&d.getTime()>now?d.getTime():null;
}
function validateStored(raw){
  if(!raw||raw.version!==1||typeof raw.enabled!=='boolean'||!Array.isArray(raw.tasks)||raw.tasks.length>MAX_TASKS)throw Error('État Always-On invalide.');
  const ids=new Set();
  for(const t of raw.tasks){
    if(!t||typeof t.id!=='string'||!ID.test(t.id)||ids.has(t.id)||typeof t.workspace!=='string'||!WS.test(t.workspace)||!cleanText(t.title,80)||!cleanText(t.prompt,MAX_PROMPT)||!KINDS.has(t.kind)||!REPEATS.has(t.repeat)||!STATUS.has(t.status)||
      !validTime(t.createdAt)||!(t.nextAt===null||validTime(t.nextAt))||typeof t.zone!=='string'||t.zone.length>100||!Number.isInteger(t.hour)||t.hour<0||t.hour>23||!Number.isInteger(t.minute)||t.minute<0||t.minute>59)throw Error('Tâche Always-On invalide.');
    if(['scheduled','running'].includes(t.status)&&!validTime(t.nextAt))throw Error('Échéance invalide.');
    if(t.last!==null&&(!t.last||!STATUS.has(t.last.status)||!validTime(t.last.at)||typeof t.last.text!=='string'||t.last.text.length>MAX_RESULT||typeof t.last.model!=='string'||t.last.model.length>160))throw Error('Résultat Always-On invalide.');
    ids.add(t.id);
  }
  return raw;
}
function atomicWrite(file,data){
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const tmp=file+'.'+crypto.randomUUID()+'.tmp';
  try{fs.writeFileSync(tmp,data,{flag:'wx',mode:0o600});const fd=fs.openSync(tmp,'r+');try{fs.fsyncSync(fd);}finally{fs.closeSync(fd);}fs.renameSync(tmp,file);}finally{try{fs.unlinkSync(tmp);}catch{}}
}
function load(file,storage){
  if(!secureStorageAvailable(storage))throw Error('Chiffrement système indisponible. Aucun repli en clair.');
  try{
    const stat=fs.lstatSync(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>MAX_DATA)throw Error('Fichier invalide.');
    const data=JSON.parse(fs.readFileSync(file,'utf8'));
    if(data.version!==1||typeof data.ciphertext!=='string'||!data.ciphertext)throw Error('Format invalide.');
    return validateStored(JSON.parse(storage.decryptString(Buffer.from(data.ciphertext,'base64'))));
  }catch(e){if(e.code==='ENOENT')return {version:1,enabled:false,tasks:[]};throw Error('Planning verrouillé ou corrompu. Aucun fichier ne sera écrasé.');}
}
class AlwaysOn{
  constructor(file,{safeStorage,guardian,now=()=>Date.now(),zone=nowZone,workspaceExists=()=>false,canRun=()=>false,generate=async()=>fail('Moteur indisponible.'),notify=()=>{},onChange=()=>{}}={}){
    this.file=file;this.storage=safeStorage;this.guardian=guardian;this.now=now;this.zone=zone;this.workspaceExists=workspaceExists;this.canRun=canRun;this.generate=generate;this.notify=notify;this.onChange=onChange;
    this.state={version:1,enabled:false,tasks:[]};this.fault='';this.active=null;this.timer=null;this.stopping=false;
    try{this.state=load(file,safeStorage);
      let changed=false;
      for(const t of this.state.tasks)if(t.status==='running'){this.finish(t,'interrupted','Arrêt précédent : aucune relance automatique de cette exécution.','',now());changed=true;}
      // Guardian's emergency stop persists; never silently reactivate autonomy.
      if(guardian.paused&&this.state.enabled){this.state.enabled=false;changed=true;}
      if(changed)this.persist();
    }catch(e){this.fault=e.message;this.state.enabled=false;}
  }
  get busy(){return this.active!==null;}
  available(){return !this.fault&&secureStorageAvailable(this.storage);}
  snapshot(workspace){
    return {ok:true,available:this.available(),enabled:this.available()&&this.state.enabled,paused:this.guardian.paused,busy:this.busy,error:this.fault,
      tasks:this.available()?this.state.tasks.filter(t=>t.workspace===workspace).map(t=>({...t,last:t.last?{...t.last}:null})):[]};
  }
  persist(){
    if(!this.available())throw Error('Planning indisponible.');
    try{
      validateStored(this.state);const text=JSON.stringify(this.state);const encrypted=this.storage.encryptString(text);
      if(!Buffer.isBuffer(encrypted)||this.storage.decryptString(encrypted)!==text)throw Error('Chiffrement invalide.');
      const data=JSON.stringify({version:1,ciphertext:encrypted.toString('base64')});if(Buffer.byteLength(data)>MAX_DATA)throw Error('Planning trop volumineux.');
      atomicWrite(this.file,data);
    }catch(e){this.fault='Impossible de sauvegarder le planning chiffré. Always-On bloqué.';this.state.enabled=false;this.active?.controller.abort();throw Error(this.fault);}
  }
  changed(){try{this.onChange();}catch{}}
  setEnabled(enabled){
    if(enabled!==true){this.state.enabled=false;this.active?.controller.abort();this.changed();}
    if(!this.available())return fail(this.fault||'Chiffrement indisponible.');
    if(enabled&&this.guardian.paused)return fail('Guardian est en pause.');
    this.state.enabled=enabled===true;if(!this.state.enabled)this.active?.controller.abort();
    try{this.persist();this.changed();return {ok:true,enabled:this.state.enabled};}catch(e){return fail(e.message);}
  }
  add(task){
    if(!this.available()||this.guardian.paused)return fail('Planning ou Guardian indisponible.');
    if(!task||!this.workspaceExists(task.workspace)||!validTime(task.nextAt)||task.nextAt<=this.now()||this.state.tasks.length>=MAX_TASKS)return fail('Échéance expirée, espace absent ou limite de 20 tâches atteinte.');
    try{validateStored({...this.state,tasks:[...this.state.tasks,task]});}catch{return fail('Tâche invalide.');}
    this.state.tasks.push({...task});
    try{this.persist();this.changed();return {ok:true,id:task.id};}catch(e){return fail(e.message);}
  }
  cancel(id,workspace){
    const t=this.state.tasks.find(t=>t.id===id&&t.workspace===workspace);
    if(!this.available()||!t)return fail('Tâche introuvable.');
    if(!['scheduled','running','needs_review'].includes(t.status))return fail('Cette tâche est déjà terminée.');
    if(this.active?.id===id)this.active.controller.abort();
    t.status='cancelled';t.nextAt=null;t.last={status:'cancelled',at:this.now(),text:'Annulée par l’utilisateur.',model:''};
    try{this.persist();this.changed();return {ok:true};}catch(e){return fail(e.message);}
  }
  remove(id,workspace){
    const t=this.state.tasks.find(t=>t.id===id&&t.workspace===workspace);
    if(!this.available()||!t||['running','scheduled'].includes(t.status))return fail('Annulez d’abord la tâche active.');
    this.state.tasks=this.state.tasks.filter(x=>x!==t);
    try{this.persist();this.changed();return {ok:true};}catch(e){return fail(e.message);}
  }
  removeWorkspace(workspace){
    if(!this.available())return fs.existsSync(this.file)?fail('Planning chiffré indisponible : suppression de l’espace bloquée pour protéger les tâches.'):{ok:true};
    if(this.state.tasks.some(t=>t.workspace===workspace)){
      if(this.active?.workspace===workspace)this.active.controller.abort();
      this.state.tasks=this.state.tasks.filter(t=>t.workspace!==workspace);
      try{this.persist();}catch(e){this.changed();return fail(e.message);}this.changed();
    }
    return {ok:true};
  }
  finish(t,status,text,model='',at=this.now()){
    t.last={status,at,text:String(text||'').slice(0,MAX_RESULT),model:String(model||'').slice(0,160)};
    const next=nextOccurrence(t,at);t.nextAt=next;t.status=next?'scheduled':status;
  }
  start(){if(this.timer)return;this.timer=setInterval(()=>{this.tick().catch(()=>{});},5000);this.timer.unref?.();}
  shutdown(){this.stopping=true;clearInterval(this.timer);this.timer=null;this.active?.controller.abort();}
  async tick(){
    if(this.stopping||!this.available()||this.busy||!this.state.enabled)return;
    if(this.guardian.paused){this.setEnabled(false);return;}
    const now=this.now();
    // Dates are evaluated only for explicitly created jobs. No synthetic catch-up storm.
    for(const t of this.state.tasks){
      if(t.status!=='scheduled')continue;
      if(!this.workspaceExists(t.workspace)){t.status='cancelled';t.nextAt=null;t.last={status:'cancelled',at:now,text:'Espace de travail absent.',model:''};this.persist();this.changed();continue;}
      if(t.repeat!=='once'&&t.zone!==this.zone()){t.status='needs_review';t.nextAt=null;t.last={status:'needs_review',at:now,text:'Fuseau modifié : recréez la tâche pour confirmer son heure locale.',model:''};this.persist();this.changed();}
      else if(t.nextAt<=now-DAY){this.finish(t,'expired','Échéance manquée (plus de 24 h). Aucune relance du retard.','',now);this.persist();this.changed();}
    }
    const task=this.state.tasks.filter(t=>t.status==='scheduled'&&t.nextAt<=now&&(t.kind==='reminder'||this.canRun())).sort((a,b)=>a.nextAt-b.nextAt)[0];
    if(!task)return;
    const controller=new AbortController();this.active={id:task.id,workspace:task.workspace,kind:task.kind,controller};task.status='running';
    try{this.persist();this.changed();
      const approved=await this.guardian.run('alwayson.run',{detail:{kind:task.kind,workspace:task.workspace,id:task.id},requiresConfirmation:false,
        check:()=>!this.stopping&&this.state.enabled&&this.available()&&!controller.signal.aborted&&this.workspaceExists(task.workspace)},async signal=>{
        const combined=AbortSignal.any([signal,controller.signal,AbortSignal.timeout(120000)]);
        if(combined.aborted)return fail('Interrompu.');
        if(task.kind==='reminder')return {ok:true,text:task.prompt,model:''};
        return this.generate({prompt:task.prompt,signal:combined});
      });
      // Cancellation/deletion is authoritative; never write stale output.
      if(!this.state.tasks.includes(task)||task.status!=='running')return;
      const interrupted=controller.signal.aborted||this.guardian.paused||!this.state.enabled||this.stopping||approved?.interrupted;
      if(interrupted){
        if(this.guardian.paused)this.state.enabled=false;
        this.finish(task,'interrupted','Traitement interrompu. Aucune action externe exécutée.','');
      }else if(approved?.ok&&typeof approved.text==='string'&&approved.text.trim()){
        this.finish(task,'completed',approved.text,approved.model||'');
      }else this.finish(task,'failed','Tâche non terminée : moteur local indisponible ou délai dépassé.','');
      this.persist();this.changed();
      // No prompt, title or response on lock screen. Results remain in the workspace.
      if(!interrupted&&!this.guardian.paused&&this.state.enabled)this.notify(task.last.status==='failed'?'Une tâche locale a échoué.':task.kind==='reminder'?'Un rappel est arrivé à échéance.':'Une réponse locale est prête.');
    }catch{
      if(task.status==='running'&&this.available()){this.finish(task,'failed','Le traitement a échoué.','');try{this.persist();}catch{}}
    }finally{this.active=null;this.changed();}
  }
}
module.exports={AlwaysOn,validateInput,nextOccurrence,MAX_TASKS};
