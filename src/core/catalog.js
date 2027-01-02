'use strict';
const { appleMemoryBudget } = require('./platform');
const { MLX_PROFILES, mlxFit, mlxScore } = require('./mlx_catalog');

/**
 * Catalogue des LLM locaux verifies (Strata & Ollama) + moteur d'evaluation
 * et d'adaptation automatique selon les ressources reelles de la machine.
 */

const MODEL_CATALOG = [
  {
    id: 'strata-qwen4-35b-a3b-ultra-abl',
    name: 'Qwen4-35B-A3B Ultra (Non censuré)',
    engine: 'strata',
    family: 'qwen4-35b-a3b',
    pack: 'Ultra',
    uncensored: true,
    params: '35B MoE (3B actifs)',
    diskGB: 39,
    minVramGB: 24,
    idealVramGB: 32,
    minRamGB: 32,
    capabilities: ['texte', 'code', 'outils', 'vision', 'raisonnement'],
    speedHint: { ultra: '90–180 tok/s', high: '25–55 tok/s', default: 'Lent' },
    sourceUrl: 'https://huggingface.co/SC117/Qwen4-35B-A3B-abliterated-Strata',
    description: 'Qualité maximale en format natif Strata pour cartes 24–32 Go VRAM.',
  },
  {
    id: 'strata-qwen4-35b-a3b-balanced-v3-abl',
    name: 'Qwen4-35B-A3B Balanced-v3 (Non censuré)',
    engine: 'strata',
    family: 'qwen4-35b-a3b',
    pack: 'Balanced-v3',
    uncensored: true,
    params: '35B MoE (3B actifs)',
    diskGB: 36,
    minVramGB: 20,
    idealVramGB: 24,
    minRamGB: 32,
    capabilities: ['texte', 'code', 'outils', 'vision', 'raisonnement'],
    speedHint: { ultra: '110–200 tok/s', high: '35–70 tok/s', default: 'Lent' },
    sourceUrl: 'https://huggingface.co/SC117/Qwen4-35B-A3B-abliterated-Strata',
    description: 'Version v3 recommandée par SC117 pour les RTX 3090 / 4090 / 5090 (24–32 Go).',
  },
  {
    id: 'strata-qwen4-35b-a3b-compact-abl',
    name: 'Qwen4-35B-A3B Compact (Non censuré)',
    engine: 'strata',
    family: 'qwen4-35b-a3b',
    pack: 'Compact',
    uncensored: true,
    params: '35B MoE (3B actifs)',
    diskGB: 23,
    minVramGB: 10,
    idealVramGB: 16,
    minRamGB: 24,
    capabilities: ['texte', 'code', 'outils', 'vision', 'raisonnement'],
    speedHint: { ultra: '180+ tok/s', high: '115–165 tok/s', 'mid-high': '70–120 tok/s', default: 'Lent' },
    sourceUrl: 'https://huggingface.co/SC117/Qwen4-35B-A3B-abliterated-Strata',
    hfRepo: 'SC117/Qwen4-35B-A3B-abliterated-Strata',
    description: 'Le meilleur compromis vitesse/intelligence sur 12–16 Go VRAM (testé à 127–165 tok/s sur RTX 4080).',
  },
  {
    id: 'ollama-qwen3.8-27b-abl',
    name: 'Qwen3.8-27B Abliterated',
    engine: 'ollama',
    pullTag: 'huihui_ai/Qwen3.8-abliterated:27b',
    uncensored: true,
    params: '27B dense',
    diskGB: 17,
    minVramGB: 16,
    idealVramGB: 24,
    minRamGB: 24,
    capabilities: ['texte', 'code', 'outils', 'raisonnement'],
    speedHint: { ultra: '50–90 tok/s', high: '22–40 tok/s', default: 'Lent' },
    description: 'Modèle dense très solide en logique et code ; limite sur 16 Go VRAM (contexte 8K–16K).',
  },
  {
    id: 'ollama-gemma4-26b-abl',
    name: 'Gemma 4 26B Abliterated',
    engine: 'ollama',
    pullTag: 'huihui_ai/gemma-4-abliterated:26b',
    uncensored: true,
    params: '26B MoE',
    diskGB: 18,
    minVramGB: 16,
    idealVramGB: 24,
    minRamGB: 24,
    capabilities: ['texte', 'code', 'multimodal'],
    speedHint: { ultra: '65–110 tok/s', high: '30–55 tok/s', default: 'Lent' },
    description: 'Très bon équilibre rédaction et raisonnement, idéal sur 20–24 Go VRAM.',
  },
  {
    id: 'ollama-gemma4-12b-abl',
    name: 'Gemma 4 12B Abliterated',
    engine: 'ollama',
    pullTag: 'huihui_ai/gemma-4-abliterated:12b',
    uncensored: true,
    params: '12B dense',
    diskGB: 8,
    minVramGB: 8,
    idealVramGB: 12,
    minRamGB: 16,
    capabilities: ['texte', 'code', 'multimodal'],
    speedHint: { ultra: '100+ tok/s', high: '75–110 tok/s', 'mid-high': '55–85 tok/s', mid: '35–55 tok/s', default: '6–12 tok/s (CPU)' },
    description: 'Tient 100 % en VRAM dès 12 Go (et fluide sur 8 Go). Excellent choix polyvalent et rapide.',
  },
  {
    id: 'ollama-gemma4-e4b-abl',
    name: 'Gemma 4 E4B Abliterated',
    engine: 'ollama',
    pullTag: 'huihui_ai/gemma-4-abliterated:e4b',
    uncensored: true,
    params: '~4B compact',
    diskGB: 4,
    minVramGB: 4,
    idealVramGB: 6,
    minRamGB: 8,
    capabilities: ['texte', 'léger'],
    speedHint: { ultra: '150+ tok/s', high: '120+ tok/s', mid: '80+ tok/s', entry: '45–75 tok/s', 'cpu-ram': '18–30 tok/s', 'cpu-light': '10–20 tok/s' },
    description: 'Ultra-léger et réactif pour PC portables, cartes 4–6 Go VRAM ou CPU seul.',
  },
  {
    id: 'ollama-gemma4-e2b-abl',
    name: 'Gemma 4 E2B Abliterated',
    engine: 'ollama',
    pullTag: 'huihui_ai/gemma-4-abliterated:e2b',
    uncensored: true,
    params: '~2B ultra-léger',
    diskGB: 2.5,
    minVramGB: 0,
    idealVramGB: 4,
    minRamGB: 6,
    capabilities: ['texte', 'ultra-léger'],
    speedHint: { 'cpu-light': '20–35 tok/s', 'cpu-ram': '25–40 tok/s', default: '100+ tok/s' },
    description: 'Passe partout, même sur une machine sans carte graphique dédiée.',
  },
  {
    id: 'ollama-qwen3.8-27b-std',
    name: 'Qwen3.8-27B (Standard)',
    engine: 'ollama',
    pullTag: 'qwen3.8:27b',
    uncensored: false,
    params: '27B dense',
    diskGB: 17,
    minVramGB: 16,
    idealVramGB: 24,
    minRamGB: 24,
    capabilities: ['texte', 'code', 'outils', 'raisonnement'],
    speedHint: { ultra: '50–90 tok/s', high: '22–40 tok/s', default: 'Lent' },
    description: 'Version officielle alignée (filtres de sécurité actifs).',
  },
];

function computeAdaptiveParams(hw, model) {
  if (hw.platform === 'darwin' && hw.arch === 'arm64') {
    return { context: hw.totalRamGB <= 8 && model.engine === 'mlx' ? '4k' : '8k', kv: model.engine === 'mlx' ? 'fp16' : 'q4_0', vision: 'cpu', asrDevice: 'cpu',
      disableLocaliveRouter: true, note: 'Mémoire unifiée Apple Silicon : contexte initial 8K, à tester avec le modèle réel.' };
  }
  const vramGB = hw.gpu ? hw.gpu.totalMiB / 1024 : 0;
  const ramGB = hw.totalRamGB || 8;
  const hasCuda = hw.gpu && hw.gpu.vendor === 'nvidia';

  if (model.engine === 'strata') {
    if (vramGB >= 24) {
      return {
        context: '128k',
        kv: 'int8',
        vision: 'gpu',
        asrDevice: hasCuda ? 'cuda' : 'cpu',
        disableLocaliveRouter: false,
        note: 'Marge VRAM confortable : contexte 128K, vision GPU et écoute CUDA possibles.',
      };
    }
    if (vramGB >= 14) {
      return {
        context: '64k',
        kv: 'q4_0',
        vision: 'cpu',
        asrDevice: 'cpu',
        disableLocaliveRouter: true,
        note: 'Profil RTX 4080 / 16 Go : 64K en KV q4_0, vision et écoute sur CPU pour éviter tout OOM.',
      };
    }
    return {
      context: '32k',
      kv: 'q4_0',
      vision: 'cpu',
      asrDevice: 'cpu',
      disableLocaliveRouter: true,
      note: 'Profil compact VRAM : 32K en q4_0, mode hors-VRAM pour les services vocaux.',
    };
  }

  // Ollama / autres moteurs
  const margin = vramGB - model.minVramGB;
  if (vramGB >= model.idealVramGB + 6) {
    return {
      context: '64k',
      kv: 'int8',
      vision: 'gpu',
      asrDevice: hasCuda ? 'cuda' : 'cpu',
      disableLocaliveRouter: false,
      note: 'Large marge VRAM : contexte long et accélération GPU complète.',
    };
  }
  if (margin >= 2 && ramGB >= 16) {
    return {
      context: '32k',
      kv: 'q4_0',
      vision: 'cpu',
      asrDevice: 'cpu',
      disableLocaliveRouter: true,
      note: 'Bon équilibre : modèle 100 % en VRAM avec contexte 32K fluide.',
    };
  }
  if (vramGB >= model.minVramGB && vramGB > 0) {
    return {
      context: '16k',
      kv: 'q4_0',
      vision: 'off',
      asrDevice: 'cpu',
      disableLocaliveRouter: true,
      note: 'VRAM juste : contexte limité à 16K pour rester stable sans swap.',
    };
  }
  return {
    context: '8k',
    kv: 'q4_0',
    vision: 'off',
    asrDevice: 'cpu',
    disableLocaliveRouter: true,
    note: 'Mode CPU / mémoire partagée : contexte réduit à 8K pour préserver la réactivité.',
  };
}

function evaluateModel(model, hw, installed = {}) {
  if (hw.platform === 'darwin' && hw.arch === 'arm64') {
    if (model.engine==='mlx') {
      const isInstalled=(installed.mlxModels||[]).includes(model.id);
      const {fit,reason}=mlxFit(model,hw,isInstalled);
      return {...model,fit,reason,isInstalled,score:mlxScore(model,installed.mlxGoal||'balanced'),
        speedEstimate:'MLX / Metal · à mesurer',recommendedParams:computeAdaptiveParams(hw,model)};
    }
    const budget = appleMemoryBudget(hw.totalRamGB);
    const isInstalled = model.engine === 'ollama' && (installed.ollamaModels || []).some(t => t.toLowerCase() === String(model.pullTag || '').toLowerCase());
    const diskOK = isInstalled || !hw.disk || hw.disk.freeGB >= model.diskGB + 5;
    const knownSize = Number.isFinite(model.diskGB) && model.diskGB > 0;
    const fit = model.engine === 'strata' || !diskOK ? 'incompatible'
      : !knownSize ? 'tight' : model.diskGB + 4 <= budget ? 'good' : model.diskGB <= budget ? 'tight' : 'incompatible';
    return { ...model, fit, score: (isInstalled ? 50 : 0) + (fit === 'good' ? 50 : 0),
      isInstalled, speedEstimate: 'À mesurer sur le Mac',
      reason: model.engine === 'strata' ? 'Strata Windows non porté.'
        : !diskOK ? 'Espace disque insuffisant.'
        : !knownSize ? 'Taille inconnue : tester la mémoire réelle.'
        : `Estimation prudente : ${budget} Go pour le modèle et son contexte (mémoire unifiée, non VRAM dédiée).`,
      recommendedParams: computeAdaptiveParams(hw, model) };
  }
  const vramGB = hw.gpu ? hw.gpu.totalMiB / 1024 : 0;
  const ramGB = hw.totalRamGB || 0;
  const freeDiskGB = hw.disk ? hw.disk.freeGB : 999;
  const tierId = hw.tier ? hw.tier.id : 'cpu-light';

  const isInstalled =
    model.engine === 'strata'
      ? Boolean(installed.strataPackInstalled && model.pack === 'Compact')
      : Boolean(installed.ollamaModels && model.pullTag && installed.ollamaModels.some((t) => t.toLowerCase() === model.pullTag.toLowerCase()));

  let fit = 'compatible';
  let score = 50;
  let reason = '';

  if (!isInstalled && freeDiskGB < model.diskGB + 5) {
    fit = 'incompatible';
    score = 5;
    reason = `Espace disque insuffisant (${freeDiskGB} Go libres, ~${model.diskGB + 5} Go requis).`;
  } else if (model.engine === 'strata' && hw.gpu && hw.gpu.vendor !== 'nvidia' && hw.gpu.vendor !== 'amd' && hw.gpu.vendor !== 'intel') {
    fit = 'incompatible';
    score = 10;
    reason = 'Strata nécessite un GPU dédié NVIDIA, AMD ou Intel Arc.';
  } else if (model.engine === 'strata' && ramGB < model.minRamGB - 4) {
    fit = 'incompatible';
    score = 15;
    reason = `RAM insuffisante (${ramGB} Go détectés, ${model.minRamGB} Go recommandés).`;
  } else if (model.minVramGB > 0 && vramGB < model.minVramGB - 2 && model.engine === 'strata') {
    fit = 'incompatible';
    score = 18;
    reason = `VRAM insuffisante (${vramGB.toFixed(0)} Go, min ${model.minVramGB} Go pour Strata ${model.pack}).`;
  } else if (vramGB >= model.idealVramGB - 0.5 && ramGB >= model.minRamGB) {
    fit = 'optimal';
    // Prefer largest model that fits cleanly & matches user's uncensored priority
    score = 90 + (model.uncensored ? 6 : 0) + Math.min(20, model.diskGB / 2);
    if (model.engine === 'strata' && model.pack === 'Compact' && vramGB < 22) score += 12;
    if (model.engine === 'strata' && model.pack === 'Balanced-v3' && vramGB >= 22) score += 15;
    reason =
      model.engine === 'strata'
        ? `Idéal sur votre configuration (hybride GPU ${vramGB.toFixed(0)} Go + RAM ${ramGB} Go).`
        : `Tient confortablement en VRAM (${vramGB.toFixed(0)} Go disponibles).`;
  } else if (model.minVramGB === 0 && vramGB < 4 && ramGB >= model.minRamGB) {
    fit = model.diskGB <= 4 ? 'optimal' : 'good';
    score = model.diskGB <= 4 ? 88 : 65;
    reason = 'Idéal sans carte graphique dédiée (fonctionne sur CPU / RAM).';
  } else if (vramGB >= model.minVramGB - 0.5 && ramGB >= Math.min(model.minRamGB, 16)) {
    fit = 'good';
    score = 72 + (model.uncensored ? 4 : 0) + Math.min(10, model.diskGB / 3);
    reason = `Compatible en gérant le contexte (${model.minVramGB} Go VRAM min).`;
  } else if (model.minVramGB <= 4 && ramGB >= model.minRamGB) {
    fit = model.diskGB <= 4 ? 'optimal' : 'good';
    score = model.diskGB <= 4 ? 85 : 65;
    reason = 'Fonctionne sur CPU / mémoire système (plus lent sans GPU dédié).';
  } else {
    fit = 'tight';
    score = 35;
    reason = `Limite sur votre matériel (${vramGB.toFixed(0)} Go VRAM, ${ramGB} Go RAM) — préférez plus léger.`;
  }

  const speedEstimate = (model.speedHint && (model.speedHint[tierId] || model.speedHint.default)) || 'Variable';
  const recommendedParams = computeAdaptiveParams(hw, model);

  return {
    ...model,
    fit, // 'optimal' | 'good' | 'tight' | 'incompatible'
    score: Math.round(score),
    reason,
    isInstalled,
    speedEstimate,
    recommendedParams,
  };
}

function getRecommendations(hw, installed = {}) {
  const catalog = [...MODEL_CATALOG];
  if (hw.platform === 'darwin' && hw.arch === 'arm64') {
    catalog.push(...MLX_PROFILES);
    for (const tag of installed.ollamaModels || []) {
      if (!catalog.some(m => m.pullTag === tag)) catalog.push({
        id: 'ollama-installed-' + tag, name: tag, engine: 'ollama', pullTag: tag,
        diskGB: Number(installed.ollamaDetails?.[tag]?.sizeGB || 0), minRamGB: 0, minVramGB: 0, idealVramGB: 0,
        capabilities: ['local'], description: 'Modèle Ollama déjà installé'+(installed.ollamaDetails?.[tag]?.format?' ('+installed.ollamaDetails[tag].format+')':'')+' ; compatibilité à mesurer.',
      });
    }
  }
  return catalog.map((m) => evaluateModel(m, hw, installed)).sort((a, b) => {
    const order = { optimal: 0, good: 1, tight: 2, incompatible: 3 };
    if (order[a.fit] !== order[b.fit]) return order[a.fit] - order[b.fit];
    return b.score - a.score;
  });
}

module.exports = {
  MODEL_CATALOG,
  computeAdaptiveParams,
  evaluateModel,
  getRecommendations,
};
