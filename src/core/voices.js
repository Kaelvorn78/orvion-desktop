'use strict';

/**
 * Catalogue des 15 voix francaises verifiees de gradium/phonon-voices (Localive)
 * + styles / personnalites synchronisables entre Chat IA, Hermes (SOUL.md) et Cornelius.
 */

const FRENCH_VOICES = [
  // Feminines (9)
  { id: 'Ninon', gender: 'female', cachedByDefault: true, tag: 'Naturelle', desc: 'Ton rond et équilibré, humour léger maîtrisé. Déjà en cache hors-ligne.' },
  { id: 'Noémie', gender: 'female', cachedByDefault: false, tag: 'Chaleureuse', desc: 'Jeune parisienne expressive, vive et enjouée.' },
  { id: 'Coralie', gender: 'female', cachedByDefault: false, tag: 'Pétillante', desc: 'Douce, aérienne et lumineuse, idéale pour une interaction légère.' },
  { id: 'Tiphaine', gender: 'female', cachedByDefault: false, tag: 'Posée', desc: 'Timbre grave et posé, diction nette et claire.' },
  { id: 'Maëlys', gender: 'female', cachedByDefault: false, tag: 'Dynamique', desc: 'Énergique, accueillante et directe.' },
  { id: 'Orianne', gender: 'female', cachedByDefault: false, tag: 'Douce', desc: 'Aérienne, haute et sincère.' },
  { id: 'Solène', gender: 'female', cachedByDefault: false, tag: 'Enthousiaste', desc: 'Lumineuse et chaleureuse, rythme vivant.' },
  { id: 'Lilou', gender: 'female', cachedByDefault: false, tag: 'Souriante', desc: 'Jeune parisienne joyeuse et bienveillante.' },
  { id: 'Hélène', gender: 'female', cachedByDefault: false, tag: 'Autorité calme', desc: 'Profonde et résonante, excellente diction même à vitesse élevée.' },

  // Masculines (6)
  { id: 'Lucien', gender: 'male', cachedByDefault: true, tag: 'Posé', desc: 'Rond, rassurant et bienveillant. Déjà en cache hors-ligne.' },
  { id: 'Augustin', gender: 'male', cachedByDefault: false, tag: 'Curieux', desc: 'Animé et expressif, idéal pour vulgarisation et explications.' },
  { id: 'Arnaud', gender: 'male', cachedByDefault: false, tag: 'Direct', desc: 'Grave, ferme et efficace, va droit au but.' },
  { id: 'Jules', gender: 'male', cachedByDefault: false, tag: 'Vivant', desc: 'Expressif et enthousiaste pour les échanges énergiques.' },
  { id: 'Baptiste', gender: 'male', cachedByDefault: false, tag: 'Enjoué', desc: 'Rythmé, intonations vivantes et touche légère.' },
  { id: 'Marius', gender: 'male', cachedByDefault: false, tag: 'Assuré', desc: 'Énergique et posé, ton confiant et convaincant.' },
];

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
    tagline: 'Bienveillant, fluide, humour léger (style Cornelius).',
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

function buildSystemPrompt(styleConfig) {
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
  return [langRule, formRule, core + extra].filter(Boolean).join('\n');
}

function buildCorneliusPersonality(styleConfig) {
  const s = styleConfig || {};
  const preset = AGENT_STYLES.find((x) => x.id === s.presetId) || AGENT_STYLES[1];
  const formRule = s.language === 'en'
    ? 'Reply in English.'
    : s.addressForm === 'vous'
      ? 'Vouvoie tout le monde.'
      : 'Tutoie tout le monde.';
  const core = s.presetId === 'custom' && (s.customPrompt || '').trim()
    ? s.customPrompt.trim()
    : preset.prompt;
  return `${formRule}\n${core}`;
}

module.exports = {
  FRENCH_VOICES,
  AGENT_STYLES,
  buildSystemPrompt,
  buildCorneliusPersonality,
};
