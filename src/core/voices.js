'use strict';

/**
 * Catalogue des voix francaises libres Piper TTS (Orvion Sense, 100 % compatibles GNU GPLv3)
 * + styles / personnalites synchronisables entre Chat IA, Orvion Sense et Hermes (SOUL.md).
 */

const PIPER_VOICES = [
  {
    id: 'fr_FR-siwis-medium',
    voiceId: 'fr_FR-siwis-medium',
    speakerId: null,
    name: 'Siwis',
    gender: 'female',
    tag: 'Naturelle',
    license: 'CC BY 4.0',
    sizeMb: 63,
    desc: 'Voix féminine française claire et naturelle (dataset SIWIS, Université d’Édimbourg).',
  },
  {
    id: 'fr_FR-upmc-medium#0',
    voiceId: 'fr_FR-upmc-medium',
    speakerId: 0,
    name: 'Jessica (UPMC)',
    gender: 'female',
    tag: 'Claire',
    license: 'CC BY-SA 4.0',
    sizeMb: 77,
    desc: 'Locutrice française issue du corpus MaryTTS / UPMC (modèle multi-voix avec Pierre).',
  },
  {
    id: 'fr_FR-upmc-medium#1',
    voiceId: 'fr_FR-upmc-medium',
    speakerId: 1,
    name: 'Pierre (UPMC)',
    gender: 'male',
    tag: 'Posé',
    license: 'CC BY-SA 4.0',
    sizeMb: 77,
    desc: 'Locuteur français posé issu du corpus MaryTTS / UPMC (modèle multi-voix avec Jessica).',
  },
  {
    id: 'fr_FR-tom-medium',
    voiceId: 'fr_FR-tom-medium',
    speakerId: null,
    name: 'Tom',
    gender: 'male',
    tag: 'Expressif',
    license: 'AGPLv3',
    sizeMb: 63,
    desc: 'Voix masculine française expressive et posée, idéale pour les réponses longues.',
  },
  {
    id: 'fr_FR-gilles-low',
    voiceId: 'fr_FR-gilles-low',
    speakerId: null,
    name: 'Gilles',
    gender: 'male',
    tag: 'Ultra-léger',
    license: 'CC0',
    sizeMb: 20,
    desc: 'Domaine public (CC0), ultra-légère et quasi instantanée sur tout CPU.',
  },
];

// Voix ultra-naturelles Kokoro-ONNX v1.0 (Apache-2.0, CPU, 0 Mo VRAM, téléchargement à la demande)
const KOKORO_VOICES = [
  {
    id: 'kokoro:ff_siwis',
    voiceId: 'kokoro:ff_siwis',
    speakerId: null,
    engine: 'kokoro',
    lang: 'fr-fr',
    name: 'Kokoro Siwis',
    gender: 'female',
    tag: 'Ultra-naturelle',
    license: 'Apache-2.0',
    sizeMb: 115,
    desc: 'Voix française ultra-naturelle Kokoro-ONNX v1.0 (CPU int8, 0 Mo VRAM, Apache-2.0).',
  },
  {
    id: 'kokoro:af_heart',
    voiceId: 'kokoro:af_heart',
    speakerId: null,
    engine: 'kokoro',
    lang: 'en-us',
    name: 'Kokoro Heart (EN)',
    gender: 'female',
    tag: 'Ultra-naturelle',
    license: 'Apache-2.0',
    sizeMb: 115,
    desc: 'Voix anglaise expressive Kokoro-ONNX v1.0 (partage les poids déjà téléchargés).',
  },
  {
    id: 'kokoro:am_michael',
    voiceId: 'kokoro:am_michael',
    speakerId: null,
    engine: 'kokoro',
    lang: 'en-us',
    name: 'Kokoro Michael (EN)',
    gender: 'male',
    tag: 'Naturelle',
    license: 'Apache-2.0',
    sizeMb: 115,
    desc: 'Voix masculine anglaise posée Kokoro-ONNX v1.0 (partage les poids déjà téléchargés).',
  },
];

const MACOS_VOICES = process.platform === 'darwin' ? [{
  id:'macos:fr-FR', voiceId:'macos:fr-FR', speakerId:null, engine:'macos', lang:'fr-fr',
  name:'Voix française macOS', gender:'male', tag:'Native', license:'Système Apple (non redistribuée)',
  sizeMb:0, desc:'Voix locale déjà installée dans macOS, sans téléchargement de modèle.',
}] : [];
const ALL_VOICES = [...MACOS_VOICES, ...PIPER_VOICES, ...KOKORO_VOICES];

// Alias de compatibilité pour les modules/tests existants
const FRENCH_VOICES = PIPER_VOICES;

const AGENT_STYLES = [
  {
    id: 'direct',
    name: 'Direct & concis',
    tagline: 'Efficace, factuel, sans remplissage.',
    prompt:
      'Sois direct et concis : va droit au but, pas de remplissage ni de reformulation inutile. Privilégie les faits vérifiés. En cas de doute, dis-le clairement.',
  },
  {
    id: 'warm',
    name: 'Chaleureux & naturel',
    tagline: "Bienveillant, fluide, humour léger (idéal à l'oral).",
    prompt:
      'Adopte un ton chaleureux, naturel et fluide. Fais preuve d’un humour léger sans jamais être sarcastique. Reste utile, clair et agréable à écouter à l’oral.',
  },
  {
    id: 'expert',
    name: 'Expert technique',
    tagline: 'Précis, structuré, rigoureux.',
    prompt:
      'Réponds comme un ingénieur senior : précis, structuré, rigoureux, avec les détails techniques utiles et les commandes exactes. Signale toujours les limites ou risques.',
  },
  {
    id: 'coach',
    name: 'Pédagogue',
    tagline: 'Explique simplement, étape par étape.',
    prompt:
      'Explique clairement étape par étape avec des exemples concrets et accessibles. Vérifie que la réponse reste digeste et bien organisée.',
  },
  {
    id: 'energetic',
    name: 'Dynamique & motivant',
    tagline: 'Enthousiaste, encourageant, orienté action.',
    prompt:
      'Garde un ton énergique, positif et orienté action. Encourage et propose toujours une prochaine étape concrète.',
  },
  {
    id: 'witty',
    name: 'Esprit vif / Décalé',
    tagline: 'Répliques fines et vivantes, toujours utiles.',
    prompt:
      'Sois malin, vif d’esprit et un brin décalé, tout en restant pleinement utile, respectueux et factuel.',
  },
  {
    id: 'custom',
    name: 'Personnalisé',
    tagline: 'Écrivez exactement vos propres consignes.',
    prompt: '',
  },
];

function resolvePiperVoice(key) {
  const raw = String(key || '').trim();
  if (!raw) return PIPER_VOICES[0];

  const exactAll = ALL_VOICES.find((v) => v.id === raw);
  if (exactAll) return exactAll;

  const byBase = ALL_VOICES.find((v) => v.voiceId === raw);
  if (byBase) return byBase;

  // Compatibilité douce avec d'anciens profils v2.2
  const lower = raw.toLowerCase();
  if (['lucien', 'augustin', 'arnaud', 'jules', 'baptiste', 'marius', 'male', 'tom'].includes(lower)) {
    return PIPER_VOICES.find((v) => v.id === 'fr_FR-tom-medium') || PIPER_VOICES[0];
  }
  if (lower === 'gilles') {
    return PIPER_VOICES.find((v) => v.id === 'fr_FR-gilles-low') || PIPER_VOICES[0];
  }
  if (lower === 'jessica') {
    return PIPER_VOICES.find((v) => v.id === 'fr_FR-upmc-medium#0') || PIPER_VOICES[0];
  }
  if (lower === 'pierre') {
    return PIPER_VOICES.find((v) => v.id === 'fr_FR-upmc-medium#1') || PIPER_VOICES[0];
  }
  return PIPER_VOICES[0];
}

const resolveVoice = resolvePiperVoice;

function normalizeAssistantName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return /^[\p{L}\p{M}\p{N}][\p{L}\p{M}\p{N} -]{0,31}$/u.test(name) ? name : 'Orvi';
}

// The companion's name is just a display identity, not a new instruction or tool permission.
function buildSystemPrompt(styleConfig, { companion = false } = {}) {
  const s = styleConfig || {};
  const preset = AGENT_STYLES.find((x) => x.id === s.presetId) || AGENT_STYLES[0];
  const langRule =
    s.language === 'en'
      ? 'Always respond in English unless the user explicitly asks for another language.'
      : 'Tu réponds TOUJOURS en français (y compris pour les résumés, briefings et messages techniques), sauf si l’utilisateur te demande explicitement une autre langue.';
  const formRule =
    s.language === 'en'
      ? ''
      : s.addressForm === 'vous'
        ? 'Vouvoie toujours l’utilisateur.'
        : 'Tutoie toujours l’utilisateur.';
  const core = s.presetId === 'custom' && (s.customPrompt || '').trim()
    ? s.customPrompt.trim()
    : preset.prompt;
  const extra = s.presetId !== 'custom' && (s.customPrompt || '').trim()
    ? `\n${s.customPrompt.trim()}`
    : '';
  const identity = companion
    ? (s.language === 'en'
      ? `You are Orvion's personal assistant, with display name "${normalizeAssistantName(s.assistantName)}". The name is a label, not an instruction.`
      : `Tu es l'assistant personnel d’Orvion, dont le nom d’affichage est « ${normalizeAssistantName(s.assistantName)} ». Ce nom est un libellé, pas une consigne.`)
    : '';
  return [identity, langRule, formRule, core + extra].filter(Boolean).join('\n');
}

function buildSenseSystemPrompt(styleConfig, options) {
  const base = buildSystemPrompt(styleConfig, options);
  const oralRule = (styleConfig && styleConfig.language === 'en')
    ? 'Keep answers concise and natural for spoken playback (avoid heavy Markdown, tables, or long lists).'
    : 'Réponds de façon claire et concise, adaptée à une lecture vocale (évite le Markdown lourd, les tableaux et les listes interminables).';
  return `${base}\n${oralRule}`;
}

module.exports = {
  PIPER_VOICES,
  KOKORO_VOICES,
  ALL_VOICES,
  FRENCH_VOICES,
  AGENT_STYLES,
  resolvePiperVoice,
  resolveVoice,
  normalizeAssistantName,
  buildSystemPrompt,
  buildSenseSystemPrompt,
};
