'use strict';
// Limited opt-in native actions. Never interpret a user phrase as shell/AppleScript.
const os = require('node:os');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const exec = promisify(execFile);

const ACTIONS = new Set(['volume_up','volume_down','volume_mute','pc_status','edge_open']);
const audioScripts={
  volume_up:'set v to output volume of (get volume settings)\nset v to v + 5\nif v > 100 then set v to 100\nset volume output volume v\nreturn v',
  volume_down:'set v to output volume of (get volume settings)\nset v to v - 5\nif v < 0 then set v to 0\nset volume output volume v\nreturn v',
  volume_mute:'set muted to output muted of (get volume settings)\nset volume output muted (not muted)\nreturn (not muted)',
};
async function macosControlAction(action,{dryRun=false,runner=exec,platform=process.platform}={}) {
  if(platform!=='darwin')return {ok:false,error:'Action réservée à macOS.'};
  if(!ACTIONS.has(action))return {ok:false,error:'Cette commande système n’est pas encore portée sur macOS.'};
  if(dryRun)return {ok:true,executed:false,dry_run:true,message:'Action macOS autorisée : '+action};
  try {
    let reply='';
    if(action==='pc_status'){
      let battery='';
      try{const b=await runner('/usr/bin/pmset',['-g','batt'],{timeout:3000});battery=b.stdout.match(/\b\d{1,3}%/)?.[0]||'';}catch{}
      reply='Mac : '+Math.round(os.totalmem()/1024**3)+' Go de mémoire unifiée, '+new Date().toLocaleTimeString('fr-FR')+(battery?', batterie '+battery:'')+'.';
    } else if(action==='edge_open'){
      await runner('/usr/bin/open',['-a','Microsoft Edge'],{timeout:5000});
      reply='Microsoft Edge ouvert.';
    } else {
      const r=await runner('/usr/bin/osascript',['-e',audioScripts[action]],{timeout:5000});
      reply=action==='volume_mute'?(r.stdout.trim()==='true'?'Son coupé.':'Son réactivé.') : 'Volume : '+r.stdout.trim()+' %';
    }
    return {ok:true,executed:true,message:reply,spoken_reply:reply};
  } catch(err){return {ok:false,error:'Commande macOS indisponible : '+err.message};}
}
module.exports={macosControlAction,ACTIONS};
