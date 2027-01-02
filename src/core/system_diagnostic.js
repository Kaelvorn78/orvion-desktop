'use strict';

const os = require('node:os');
const { collectLiveMetrics } = require('./hardware');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);

function normalize(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/[’'–—\-]/g,' ').replace(/\s+/g,' ').trim();
}
// A deterministic, read-only route, separate from the optional action/agent mode.
// Remote/NAS queries and general how-to questions must never be treated as local.
function isLocalDiagnosticIntent(text) {
  const t=normalize(text);
  if (!t || t.length>240 || /\b(?:synology|nas|vps|serveur distant|remote|autre (?:pc|mac|ordinateur|machine)|pc distant|mac distant|a distance)\b/.test(t)) return false;
  if (/\b(?:tutoriel|exemple|script|code|explique|pourquoi|comment verifier|comment connaitre|comment afficher|comment voir|comment faire|hypothetique)\b/.test(t)) return false;
  if (/\b(?:ne donne pas|n affiche pas|ne verifie pas|sans verifier|ne diagnostique pas)\b/.test(t)) return false;
  const local=/\b(?:mon|ma|mes|du|de mon|de ma|de l|cet|cette|le|la)\s+(?:pc|mac(?:book)?|ordinateur|machine|systeme|materiel)\b/.test(t)
    || /\b(?:etat|statut|diagnostic|ressources)\s+(?:pc|mac|systeme|ordinateur)\b/.test(t);
  const metric=/\b(?:etat|statut|diagnostic|sante|performance[s]?|ressources|charge|utilisation|occupation|memoire|ram|cpu|processeur|disque[s]?|ssd|batterie|gpu|temperature|stockage)\b/.test(t);
  if(local&&(metric||/\bcomment va\b/.test(t)))return true;
  return /\b(?:combien|quelle?s?|quel|affiche|donne|mesure|verifie|montre|check|show|status)\b/.test(t)
    && /\b(?:ma ram|memoire libre|ram libre|charge cpu|utilisation cpu|espace disque|stockage libre|niveau de batterie|temperature gpu|etat du systeme)\b/.test(t);
}
function totals() {
  let total=0,idle=0;
  for(const c of os.cpus())for(const [k,v] of Object.entries(c.times)){total+=v;if(k==='idle')idle+=v;}
  return {total,idle};
}
async function freshCpuPct(delayMs=300) {
  const a=totals();await new Promise(r=>setTimeout(r,delayMs));const b=totals();
  const dt=b.total-a.total;
  return dt>0?Math.round(Math.max(0,Math.min(100,100*(1-(b.idle-a.idle)/dt)))):null;
}
async function batteryStatus(platform=process.platform) {
  if(platform!=='darwin')return null;
  try {
    const {stdout}=await exec('/usr/bin/pmset',['-g','batt'],{timeout:3000});
    const pct=stdout.match(/\b(\d{1,3})%/);
    if(!pct)return null;
    return {pct:Number(pct[1]),charging:/AC Power/i.test(stdout)};
  }catch{return null;}
}
async function macMemoryIndicator() {
  if(process.platform!=='darwin')return null;
  try {
    const {stdout}=await exec('/usr/bin/memory_pressure',['-Q'],{timeout:3000});
    const result=stdout.match(/System-wide memory free percentage:\s*(\d{1,3})%/i);
    return result?Number(result[1]):null;
  }catch{return null;}
}
function fmt(n) { return Number.isFinite(n) ? String(Math.round(n*10)/10).replace('.',',') : 'non mesuré'; }
function statusLine(name, state) {return '- '+name+' : '+(state===true?'actif':state===false?'non joignable':'non vérifié');}

function formatDiagnostic({metrics,cpuPct,cpuModel,platform,arch,battery,memoryIndicator=null,services={},now=new Date()}) {
  const isApple=platform==='darwin'&&arch==='arm64';
  const machine=isApple?'Mac Apple Silicon':platform==='darwin'?'Mac':platform==='win32'?'PC Windows':'système local';
  const rows=[
    '### État du '+machine,
    '*Mesures locales effectuées à '+now.toLocaleTimeString('fr-FR')+' — aucune estimation du modèle.*\n',
    '- **Processeur** : '+(cpuModel||'non identifié')+', '+(metrics.logicalCores||'?')+' threads ; charge '+fmt(cpuPct)+(Number.isFinite(cpuPct)?' % (échantillon instantané)':'')+'.',
    '- **'+(isApple?'Mémoire unifiée':'Mémoire RAM')+'** : '+fmt(metrics.totalRamGB)+' Gio au total ; '+fmt(metrics.freeRamGB)+' Gio libres bruts. La RAM libre brute ne représente pas la mémoire récupérable.',
  ];
  if(isApple)rows.push(Number.isFinite(memoryIndicator)?'- **Indicateur mémoire macOS (memory_pressure)** : '+memoryIndicator+' % disponible selon le système.':'- **Indicateur mémoire macOS** : non mesuré.');
  rows.push(metrics.disk?'- **Stockage** : '+fmt(metrics.disk.freeGB)+' Gio libres sur '+fmt(metrics.disk.totalGB)+' Gio (volume de données).':'- **Stockage** : non mesuré.');
  if(isApple)rows.push('- **GPU** : Metal intégré et mémoire partagée ; charge, température et VRAM dédiée non mesurées.');
  else if(metrics.gpu?.exact)rows.push('- **GPU** : '+metrics.gpu.name+' ; utilisation '+fmt(metrics.gpu.utilPct)+' %'+(Number.isFinite(metrics.gpu.tempC)?', température '+fmt(metrics.gpu.tempC)+' °C':'')+'.');
  else rows.push('- **GPU** : télémétrie détaillée non disponible.');
  if(battery)rows.push('- **Batterie** : '+battery.pct+' %'+(battery.charging?' (sur secteur)':' (sur batterie)')+'.');
  else if(platform==='darwin')rows.push('- **Batterie** : non mesurée.');
  if(Object.keys(services).length) {
    rows.push('\n**Services Orvion**');
    for(const [name,state] of Object.entries(services))rows.push(statusLine(name,state));
  }
  rows.push('\nCes mesures décrivent la charge actuelle ; elles ne suffisent pas à diagnostiquer l’état physique du disque ou du Mac.');
  return rows.join('\n');
}

async function collectDiagnostic({dataDir,services={},getMetrics=collectLiveMetrics,getCpu=freshCpuPct,getBattery=batteryStatus,getMemoryIndicator=macMemoryIndicator}={}) {
  const [metrics,cpuPct,battery,memoryIndicator]=await Promise.all([getMetrics(dataDir),getCpu(),getBattery(),getMemoryIndicator()]);
  return formatDiagnostic({metrics,cpuPct,battery,memoryIndicator,services,platform:process.platform,arch:process.arch,
    cpuModel:os.cpus()?.[0]?.model,now:new Date()});
}
module.exports={isLocalDiagnosticIntent,formatDiagnostic,collectDiagnostic,freshCpuPct};
