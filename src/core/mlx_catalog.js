'use strict';

const { appleMemoryBudget } = require('./platform');
// Curated standard (non-modified) MLX weights, immutable HF revisions. Sizes
// are rounded up from the safetensors bytes at those revisions, in GiB.
// The rankings are heuristic profiles, not measured benchmark claims.
const profiles = [
  ['mlx-qwen3-1.7b','Qwen3 1.7B','mlx-community/Qwen3-1.7B-4bit','3b1b1768f8f8cf8351c712464f906e86c2b8269e',1,1,'1.7B dense','Très léger : commandes simples et réponses courtes.',1,99,1],
  ['mlx-qwen35-4b','Qwen3.5 4B','mlx-community/Qwen3.5-4B-4bit','0e7ffd5c629ef7719d4cbc04069232580bfa9d9c',3,2,'4B dense','Assistant réactif, classement et reformulation.',3,95,3],
  ['mlx-qwen35-9b','Qwen3.5 9B','mlx-community/Qwen3.5-9B-4bit','8b2b98c00a6b4d291155e4890773ca8f769aee53',6,3,'9B dense','Conversation, résumé, français et raisonnement courant.',5,85,5],
  ['mlx-coder7b','Qwen2.5 Coder 7B','mlx-community/Qwen2.5-Coder-7B-Instruct-4bit','019cc73c45c770444708a6dd8690c66243cc5c80',4,2,'7B dense','Modèle spécialisé pour le code sur machine modeste.',4,90,8],
  ['mlx-coder14b','Qwen2.5 Coder 14B','mlx-community/Qwen2.5-Coder-14B-Instruct-4bit','29efdbab55a161237ab1e432a3abaf6c7ae2b477',8,3,'14B dense','Complétion et explications de code.',6,75,9],
  ['mlx-mistral24b','Mistral Small 3.2 24B','mlx-community/Mistral-Small-3.2-24B-Instruct-2506-4bit','2a1d5eabfc504747bdc24178394821a1efc0edde',13,4,'24B dense','Alternative francophone et multilingue polyvalente (texte).',7,50,6],
  ['mlx-gemma26b','Gemma 4 26B-A4B','mlx-community/gemma-4-26b-a4b-it-4bit','0d77464eeb233a2da68ebf9d7dc4edaac7db956d',15,4,'26B MoE (4B actifs)','Alternative MoE polyvalente pour mémoire unifiée intermédiaire.',8,78,7],
  ['mlx-qwen36-27b','Qwen3.6 27B','mlx-community/Qwen3.6-27B-4bit','c000ac2c2057d94be3fa931000c31723aac53282',15,4,'27B dense','Alternative dense pour raisonnement et code.',9,52,9],
  ['mlx-qwen36-35b','Qwen3.6 35B-A3B','mlx-community/Qwen3.6-35B-A3B-4bit','38740b847e4cb78f352aba30aa41c76e08e6eb46',20,4,'35B MoE (3B actifs)','Profil équilibré qualité/réactivité pour M3 Max 32–36 Go et plus.',10,88,10],
  ['mlx-qwen35-122b','Qwen3.5 122B-A10B','mlx-community/Qwen3.5-122B-A10B-4bit','e9c67b08899964be5fdd069bb1b4bc8907fe68f5',65,7,'122B MoE (10B actifs)','Profil qualité pour Mac à très grande mémoire ; pas pour 36 Go.',12,48,11],
].map(([id,name,repo,revision,diskGB,overhead,params,description,quality,latency,code]) =>
  Object.freeze({id,name:name+' · MLX 4 bits',repo,revision,diskGB,overhead,params,description,quality,latency,code,engine:'mlx',
    sourceUrl:'https://huggingface.co/'+repo,uncensored:false,capabilities:['texte','code','raisonnement'],
    minRamGB:0,minVramGB:0,idealVramGB:0}));
const MLX_PROFILES = Object.freeze(profiles);
function getMlxProfile(id) { return MLX_PROFILES.find(p=>p.id===id) || null; }
function mlxFit(profile, hw, installed = false) {
  const budget = appleMemoryBudget(hw.totalRamGB);
  const supported = hw.platform==='darwin' && hw.arch==='arm64';
  const need = profile.diskGB + profile.overhead;
  const diskNeed = profile.diskGB + 5;
  if (!supported) return {fit:'incompatible',reason:'MLX nécessite un Mac Apple Silicon.',budget};
  if (budget < need) return {fit:'incompatible',reason:need+' Gio nécessaires avec marge ; budget '+budget+' Gio.',budget};
  if (!installed && hw.disk && hw.disk.freeGB < diskNeed) return {fit:'incompatible',reason:diskNeed+' Gio de disque libre nécessaires.',budget};
  return {fit:'optimal',reason:'Poids ~'+profile.diskGB+' Gio + marge '+profile.overhead+' Gio, budget unifié '+budget+' Gio. Vitesse réelle à mesurer.',budget};
}
function mlxScore(profile, goal='balanced') {
  if(goal==='speed') return profile.latency*10+profile.quality;
  if(goal==='code') return profile.code*100+profile.latency;
  if(goal==='quality') return profile.quality*100+profile.latency;
  // Favor the fast MoE over large dense models; balance quality, not just size.
  return profile.quality*50+profile.latency*3;
}
function chooseMlxProfile(hw, installedIds=[], goal='balanced') {
  return MLX_PROFILES.filter(p=>mlxFit(p,hw,installedIds.includes(p.id)).fit==='optimal')
    .sort((a,b)=>mlxScore(b,goal)-mlxScore(a,goal))[0] || null;
}
module.exports={MLX_PROFILES,getMlxProfile,mlxFit,mlxScore,chooseMlxProfile};
