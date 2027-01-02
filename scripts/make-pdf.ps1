param(
  [string]$OutPdf = (Join-Path $PSScriptRoot '..\docs\Guide-Utilisation-Orvion.pdf')
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -Raw (Join-Path $root 'package.json') | ConvertFrom-Json).version
$htmlPath = Join-Path $env:TEMP ("orvion-guide-" + [guid]::NewGuid().ToString() + ".html")
$edge = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
if (-not (Test-Path $edge)) {
  $edge = 'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
}
if (-not (Test-Path $edge)) {
  throw 'Microsoft Edge introuvable pour generer le PDF.'
}

$iconPath = Join-Path $root 'assets\icon.png'
$iconB64 = ''
if (Test-Path $iconPath) {
  $iconB64 = 'data:image/png;base64,' + [Convert]::ToBase64String([IO.File]::ReadAllBytes($iconPath))
}

$html = @"
<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8" />
<title>Guide d'utilisation — Orvion v$version</title>
<style>
  @page { size: A4; margin: 16mm 15mm 18mm 15mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Segoe UI', system-ui, Arial, sans-serif;
    color: #1e293b;
    font-size: 10pt;
    line-height: 1.5;
    margin: 0;
  }
  .cover {
    page-break-after: always;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    min-height: 255mm;
    padding: 20mm 16mm;
    border-radius: 14px;
    background: linear-gradient(155deg, #090e19 0%, #0f1d38 58%, #075985 100%);
    color: #f8fafc;
  }
  .cover-badge {
    display: inline-block;
    background: rgba(56, 189, 248, 0.22);
    border: 1px solid rgba(56, 189, 248, 0.55);
    color: #bae6fd;
    padding: 4px 12px;
    border-radius: 999px;
    font-size: 9pt;
    font-weight: 700;
    letter-spacing: 0.08em;
    text-transform: uppercase;
  }
  .cover-logo { width: 78px; height: 78px; border-radius: 18px; margin-bottom: 18px; }
  .cover h1 { font-size: 32pt; line-height: 1.12; margin: 10px 0 12px; letter-spacing: -0.02em; }
  .cover p.lead { font-size: 12.5pt; color: #cbd5e1; max-width: 150mm; line-height: 1.6; }
  .cover-grid {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin-top: 22px;
  }
  .cover-kpi {
    background: rgba(255,255,255,0.08); border: 1px solid rgba(255,255,255,0.16);
    border-radius: 10px; padding: 10px 12px;
  }
  .cover-kpi strong { display: block; font-size: 13pt; color: #7dd3fc; }
  .cover-kpi span { font-size: 8.5pt; color: #e2e8f0; }
  .cover-footer { font-size: 8.8pt; color: #94a3b8; border-top: 1px solid rgba(255,255,255,0.15); padding-top: 10px; display: flex; justify-content: space-between; }

  h2 {
    color: #0f172a;
    font-size: 15pt;
    border-bottom: 2px solid #0284c7;
    padding-bottom: 4px;
    margin: 18px 0 10px;
    page-break-after: avoid;
  }
  h3 { color: #0369a1; font-size: 11.2pt; margin: 13px 0 5px; page-break-after: avoid; }
  p { margin: 5px 0 7px; }
  ul, ol { margin: 5px 0 9px 18px; padding: 0; }
  li { margin: 3px 0; }
  code {
    background: #f1f5f9; border: 1px solid #cbd5e1; border-radius: 4px;
    padding: 0.5px 4px; font-family: Consolas, monospace; font-size: 8.8pt; color: #0f172a;
  }
  pre {
    background: #0f172a; color: #e2e8f0; padding: 10px 12px; border-radius: 8px;
    font-family: Consolas, monospace; font-size: 8.6pt; line-height: 1.45; overflow: hidden;
    page-break-inside: avoid;
  }
  table {
    width: 100%; border-collapse: collapse; margin: 9px 0 12px; font-size: 9pt; page-break-inside: avoid;
  }
  th, td { border: 1px solid #cbd5e1; padding: 6px 8px; text-align: left; vertical-align: top; }
  th { background: #e0f2fe; color: #0c4a6e; font-weight: 700; }
  tr:nth-child(even) td { background: #f8fafc; }
  .box {
    border-left: 4px solid #0284c7; background: #f0f9ff; padding: 9px 12px; border-radius: 0 8px 8px 0;
    margin: 9px 0; font-size: 9.4pt; page-break-inside: avoid;
  }
  .warn {
    border-left: 4px solid #d97706; background: #fffbeb; padding: 9px 12px; border-radius: 0 8px 8px 0;
    margin: 9px 0; font-size: 9.4pt; page-break-inside: avoid;
  }
  .arch {
    background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px; padding: 12px;
    margin: 10px 0; text-align: center; page-break-inside: avoid;
  }
  .pb { page-break-before: always; }
  .faq-q { font-weight: 700; color: #0f172a; margin-top: 10px; margin-bottom: 2px; page-break-after: avoid; }
  .faq-a { margin-top: 0; margin-bottom: 6px; color: #334155; }
  .toc { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 16px; }
  .toc li { margin: 4px 0; font-size: 10pt; }
</style>
</head>
<body>

<div class="cover">
  <div>
    <img src="$iconB64" class="cover-logo" alt="Orvion" />
    <div><span class="cover-badge">Guide officiel &amp; FAQ · Version $version</span></div>
    <h1>Orvion</h1>
    <p class="lead">Manuel complet d'installation, de configuration, d'optimisation matérielle, de sécurité et de dépannage pour votre assistant IA 100 % local et 100 % libre (GNU GPLv3) sur Windows : LLM (Strata &amp; Ollama), Telegram, Orvion Sense (Piper, Whisper, WebRTC), mémoire longue &amp; RAG local hors-ligne.</p>
    <div class="cover-grid">
      <div class="cover-kpi"><strong>100 % GPLv3</strong><span>Zéro jeton HF · 127.0.0.1 uniquement</span></div>
      <div class="cover-kpi"><strong>Auto-adaptatif</strong><span>NVIDIA · AMD · Intel · CPU</span></div>
      <div class="cover-kpi"><strong>Orvion Sense</strong><span>5 voix FR Piper + Whisper CPU</span></div>
    </div>
  </div>
  <div class="cover-footer">
    <span>Licence GNU GPLv3 · Open-Source</span>
    <span>Windows 10 / 11 (x64)</span>
    <span>Janvier 2027</span>
  </div>
</div>

<h2>Sommaire</h2>
<div class="toc">
  <ol>
    <li>Présentation générale &amp; architecture</li>
    <li>Installation rapide &amp; assistant de premier lancement</li>
    <li>Tableau de bord, Modes en 1 clic &amp; Palette <code>Ctrl+K</code></li>
    <li>Choix du LLM &amp; adaptation automatique au matériel</li>
    <li>Voix, styles &amp; test micro / caméra en direct</li>
    <li>Chat IA multimodal en streaming</li>
    <li>Telegram, calendriers <code>.ics</code> &amp; briefing matinal</li>
    <li>Sécurité, Watchdog, Doctor &amp; sauvegardes</li>
    <li>Foire aux questions (FAQ) &amp; dépannage</li>
  </ol>
</div>

<h2>1. Présentation générale &amp; architecture</h2>
<p><strong>Orvion</strong> centralise dans une application bureau Windows unique les trois briques 100 % libres de votre assistant personnel privé :</p>
<div class="arch">
  <svg width="620" height="170" viewBox="0 0 620 170" xmlns="http://www.w3.org/2000/svg">
    <rect x="130" y="8" width="360" height="44" rx="10" fill="#0f172a"/>
    <text x="310" y="28" text-anchor="middle" fill="#e0f2fe" font-family="Segoe UI" font-size="13" font-weight="bold">Orvion v$version (Electron 45 + UI Antigravity + FR/EN)</text>
    <text x="310" y="44" text-anchor="middle" fill="#7dd3fc" font-family="Segoe UI" font-size="10">Modes · Catalogue LLM · Voix &amp; Style · Chat · Doctor · Watchdog</text>

    <line x1="200" y1="52" x2="100" y2="86" stroke="#0284c7" stroke-width="2"/>
    <line x1="310" y1="52" x2="310" y2="86" stroke="#0284c7" stroke-width="2"/>
    <line x1="420" y1="52" x2="520" y2="86" stroke="#0284c7" stroke-width="2"/>

    <rect x="14" y="86" width="172" height="54" rx="9" fill="#e0f2fe" stroke="#0284c7"/>
    <text x="100" y="108" text-anchor="middle" fill="#0c4a6e" font-family="Segoe UI" font-size="11.5" font-weight="bold">Strata / Ollama</text>
    <text x="100" y="124" text-anchor="middle" fill="#334155" font-family="Segoe UI" font-size="9.5">LLM local (port 8080 / 11434)</text>

    <rect x="224" y="86" width="172" height="54" rx="9" fill="#dcfce7" stroke="#16a34a"/>
    <text x="310" y="108" text-anchor="middle" fill="#14532d" font-family="Segoe UI" font-size="11.5" font-weight="bold">Hermes Agent</text>
    <text x="310" y="124" text-anchor="middle" fill="#334155" font-family="Segoe UI" font-size="9.5">Telegram + Briefing matinal</text>

    <rect x="434" y="86" width="172" height="54" rx="9" fill="#fef3c7" stroke="#d97706"/>
    <text x="520" y="108" text-anchor="middle" fill="#78350f" font-family="Segoe UI" font-size="11.5" font-weight="bold">Orvion Sense (GPLv3)</text>
    <text x="520" y="124" text-anchor="middle" fill="#334155" font-family="Segoe UI" font-size="9.5">Piper · Whisper · WebRTC :8790</text>

    <text x="310" y="162" text-anchor="middle" fill="#64748b" font-family="Segoe UI" font-size="9">Toutes les communications restent sur 127.0.0.1 (boucle locale Windows)</text>
  </svg>
</div>

<h2>2. Installation rapide &amp; premier lancement</h2>
<ol>
  <li>Double-cliquez sur <code>Orvion-Setup-${version}.exe</code> (assistant NSIS en français, aucun droit administrateur requis).</li>
  <li>Les raccourcis sont créés automatiquement sur le <strong>Bureau</strong> et dans le <strong>menu Démarrer</strong>.</li>
  <li>À la première ouverture, l'<strong>assistant en 3 étapes</strong> :
    <ul>
      <li><strong>1/3 Audit matériel</strong> : détecte votre GPU, VRAM, RAM, CPU, espace disque et propose le meilleur LLM.</li>
      <li><strong>2/3 Profil d'usage</strong> : <em>Chat seul</em>, <em>Chat + Telegram</em> ou <em>Pile complète Voix &amp; Vision (GPLv3)</em>.</li>
      <li><strong>3/3 Validation</strong> : enregistre votre profil dans <code>%APPDATA%\orvion-desktop\config.json</code>.</li>
    </ul>
  </li>
  <li>Si Sense est déjà installé, arrêtez-le et utilisez <strong>Mettre à jour Sense</strong> si ce bouton apparaît. Le logiciel conserve les modèles et les paramètres.</li>
  <li>Pour une première installation, utilisez Python 3.11 à 3.13 ou <code>uv</code>. Sur la carte <strong>Orvion Sense</strong>, cliquez sur <strong>Installer Sense</strong> une seule fois pour créer le <code>.venv</code> persistant dans <code>%LOCALAPPDATA%\Orvion\sense\.venv</code>.</li>
</ol>
<div class="warn"><strong>Note Windows SmartScreen :</strong> si Windows affiche un avertissement sur un installateur non signé commercialement, cliquez sur <em>Informations complémentaires → Exécuter quand même</em> uniquement après avoir vérifié la provenance (dépôt GitHub officiel et empreinte SHA-256).</div>

<h2 class="pb">3. Tableau de bord, Modes en 1 clic &amp; Palette <code>Ctrl+K</code></h2>
<p>Le tableau de bord regroupe la jauge <strong>VRAM GPU</strong>, la <strong>RAM libre</strong>, le <strong>disque libre</strong>, la dernière vitesse mesurée (<strong>tokens/s</strong>), l'interrupteur <strong>Démarrage auto Windows</strong> et l'état physique de la caméra / micro.</p>
<table>
  <tr><th>Mode</th><th>Services actifs</th><th>Quand l'utiliser ?</th></tr>
  <tr><td><strong>Mode IA Max</strong></td><td>Strata / Ollama + Hermes + Orvion Sense</td><td>Usage complet (chat, téléphone, voix et vision)</td></tr>
  <tr><td><strong>Mode Jeu (Libérer VRAM)</strong></td><td>Stoppe LLM et Orvion Sense</td><td>Rendre immédiatement la VRAM pour jouer</td></tr>
  <tr><td><strong>Mode Bureau</strong></td><td>LLM + Hermes Telegram uniquement</td><td>Travail discret (micro et caméra éteints)</td></tr>
  <tr><td><strong>Tout arrêter</strong></td><td>Aucun</td><td>Arrêt propre de l'ensemble de la pile</td></tr>
</table>
<ul>
  <li><strong>Mode simple / Mode expert</strong> : l'interrupteur en bas à gauche masque les réglages techniques avancés pour un usage fluide.</li>
  <li><strong>Palette de commandes (<code>Ctrl+K</code>)</strong> : lancez n'importe quelle action ou onglet instantanément au clavier.</li>
  <li><strong>Icône zone de notification (Tray)</strong> : accès rapide aux modes ; la mise en pause automatique du polling réduit le CPU à ~0 % lorsque la fenêtre est masquée.</li>
</ul>

<h2>4. Choix du LLM &amp; adaptation automatique au matériel</h2>
<p>Dans <strong>Modèles &amp; Matériel</strong>, l'application classe chaque modèle (<strong>Optimal</strong>, <strong>Fluide</strong>, <strong>Limite</strong>, <strong>Incompatible</strong>) et adapte automatiquement <code>context</code>, <code>kv</code> (<code>int8</code> / <code>q4_0</code>), <code>vision</code> et <code>asrDevice</code> (<code>cpu</code> / <code>cuda</code>) pour éviter tout dépassement de mémoire vidéo (OOM).</p>
<table>
  <tr><th>Profil matériel</th><th>Modèle recommandé</th><th>Réglages auto</th><th>Vitesse indicative</th></tr>
  <tr><td>CPU seul / &lt; 6 Go VRAM</td><td>Ollama · <code>Gemma 4 E2B / E4B Abliterated</code></td><td><code>8K</code> · <code>q4_0</code> · voix CPU</td><td>10–35 tok/s</td></tr>
  <tr><td>8 Go VRAM</td><td>Ollama · <code>Gemma 4 12B Abliterated</code></td><td><code>16K–32K</code> · <code>q4_0</code></td><td>35–55 tok/s</td></tr>
  <tr><td>12–16 Go VRAM</td><td>Strata · <code>Qwen4-35B-A3B Compact</code></td><td><code>64K</code> · <code>q4_0</code> · voix/vision CPU</td><td>70–165 tok/s</td></tr>
  <tr><td>24 Go+ VRAM</td><td>Strata · <code>Qwen4-35B-A3B Balanced-v3 / Ultra</code></td><td><code>128K</code> · <code>int8</code> · vision GPU</td><td>90–200 tok/s</td></tr>
</table>
<ul>
  <li><strong>Téléchargeur Strata intégré</strong> : reprend un téléchargement coupé (<code>.part</code>) et vérifie l'empreinte <strong>SHA-256</strong> de chaque fichier avant activation.</li>
  <li><strong>Ollama intégré</strong> : installe Ollama (<code>winget</code>), télécharge ou supprime vos modèles avec suivi en direct.</li>
  <li><strong>API externe</strong> : connectez LM Studio, OpenRouter ou vLLM ; votre clé API est chiffrée via <strong>Windows DPAPI</strong>.</li>
</ul>
<div class="box"><strong>Synchronisation anti-OOM :</strong> lorsque vous appliquez un modèle, <code>%LOCALAPPDATA%\Orvion\sense\config.toml</code> est automatiquement ajusté (ex. <code>Whisper CPU</code> sur 16 Go VRAM) afin que la voix n'entre jamais en conflit mémoire avec votre LLM.</div>

<h2>5. Voix, styles &amp; test micro / caméra en direct</h2>
<p>L'onglet <strong>Voix &amp; Style</strong> propose <strong>5 voix françaises libres Piper TTS</strong> (0 jeton Hugging Face, 0 Mo VRAM) : <em>Siwis</em> (<code>CC BY 4.0</code>), <em>Jessica UPMC</em> et <em>Pierre UPMC</em> (<code>CC BY-SA 4.0</code>), <em>Tom</em> (<code>AGPLv3</code>) et <em>Gilles</em> (<code>CC0</code>).</p>
<ul>
  <li><strong>Téléchargement &amp; aperçu (« Écouter »)</strong> : téléchargez les voix souhaitées à la demande puis testez-les hors-ligne sur CPU.</li>
  <li><strong>Réglages Orvion Sense</strong> : vitesse vocale (<code>0.85×</code> / <code>1.0×</code> / <code>1.15×</code>), modèle <strong>Whisper CPU</strong> (<code>tiny → large-v3-turbo</code>) et mot d'activation mains libres (<code>orvion</code>).</li>
  <li><strong>7 styles / personnalités</strong> : <em>Direct &amp; concis</em>, <em>Chaleureux &amp; naturel</em>, <em>Expert technique</em>, <em>Pédagogue</em>, <em>Dynamique &amp; motivant</em>, <em>Esprit vif / Décalé</em>, <em>Personnalisé</em> (+ langue et tutoiement/vouvoiement).</li>
  <li><strong>Appliquer partout</strong> : met à jour en 1 clic <strong>Chat IA</strong>, <strong>Orvion Sense</strong> (à chaud + <code>config.toml</code>) et <strong>Hermes (<code>SOUL.md</code>)</strong>.</li>
  <li><strong>Test Caméra &amp; Micro en direct</strong> : aperçu webcam et vu-mètre audio temps réel local (rien n'est enregistré).</li>
</ul>

<h2 class="pb">6. Chat IA multimodal en streaming</h2>
<ul>
  <li><strong>Streaming token par token (SSE)</strong> avec compteur <code>tok/s</code> en direct et bouton <strong>Stop</strong>.</li>
  <li><strong>Rendu Markdown enrichi et sécurisé</strong> (titres, listes, tableaux, citations, blocs de code avec bouton <strong>Copier</strong>).</li>
  <li><strong>Images (Vision)</strong> : cliquez sur <code>+</code> ou glissez-déposez des images (PNG/JPG/WebP, max 8 Mo) pour les analyser.</li>
  <li><strong>Lecture vocale</strong> : bouton <strong>Lire à voix haute</strong> sur chaque réponse assistant (via <strong>Orvion Sense / Piper CPU</strong>).</li>
  <li><strong>Historique persistant</strong> : retrouvez, ouvrez ou supprimez vos discussions depuis la colonne de gauche.</li>
</ul>

<h2>7. Telegram, calendriers <code>.ics</code> &amp; briefing matinal</h2>
<ol>
  <li><strong>Créer le bot Telegram</strong> : ouvrez <code>@BotFather</code> (coche bleue), envoyez <code>/newbot</code>, copiez le token. Récupérez ensuite votre ID numérique via <code>@userinfobot</code>.</li>
  <li><strong>Enregistrer &amp; tester</strong> : saisissez les deux valeurs dans <strong>Telegram &amp; Calendriers</strong> (jamais réaffichées), cliquez <strong>Enregistrer</strong> puis <strong>Tester le bot</strong> (affiche uniquement <code>@username</code>).</li>
  <li><strong>Calendriers privés</strong> : ajoutez vos liens <strong>Google Calendar</strong> (adresse secrète iCal), <strong>Apple iCloud</strong> (<code>webcal://</code>), <strong>Outlook</strong> ou un fichier <code>.ics</code> local, puis cliquez <strong>Tester les liens</strong>.</li>
  <li><strong>Personnaliser la ville et la gare</strong> : utilisez les champs de recherche Open-Meteo et gares Île-de-France (<code>enretardchef.fr</code>, données IDFM ODbL).</li>
  <li><strong>Aperçu / Envoi immédiat</strong> : vérifiez les données temps réel ou déclenchez le briefing matinal vers Telegram en un clic.</li>
</ol>

<h2>8. Sécurité, Watchdog, Doctor &amp; sauvegardes</h2>
<ul>
  <li><strong>Watchdog</strong> : surveille les services actifs toutes les 20 s et relance en douceur en cas de panne (<code>15 s → 45 s → 120 s</code>, max 3 essais + notification Windows).</li>
  <li><strong>Diagnostic complet (« Tout tester / Doctor »)</strong> : vérifie GPU/VRAM libre, disque, Python, conflits de ports, tâches cron Hermes cassées, exposition locale <code>127.0.0.1</code>, Telegram et réponse réelle LLM.</li>
  <li><strong>Coffre-fort Windows DPAPI</strong> : chiffre votre clé API distante via <code>safeStorage</code>.</li>
  <li><strong>Restriction ACL NTFS</strong> : bouton <em>Restreindre droits .env</em> (<code>icacls</code>) réservant la lecture/écriture à votre seul compte Windows.</li>
  <li><strong>Code PIN optionnel</strong> : verrouille l'application au lancement (hachage <code>scrypt</code>).</li>
  <li><strong>Mode Hors-Ligne strict</strong> : bloque toute requête externe initiée depuis l'interface.</li>
  <li><strong>Sauvegardes automatiques (Rollback)</strong> : 10 derniers instantanés conservés avant chaque modification (restauration en 1 clic).</li>
  <li><strong>Export / Import de profil <code>.json</code></strong> : partagez votre configuration sans aucun secret.</li>
  <li><strong>Diagnostic anonymisé</strong> : copie/enregistre un rapport technique où tokens, IDs, URLs secrètes et nom d'utilisateur Windows sont automatiquement masqués.</li>
</ul>

<h2 class="pb">8 bis. Nouveautés v2.5 &amp; v2.6 (Productivité, Voix &amp; Espaces)</h2>
<ul>
  <li><strong>Mini-barre globale (<code>Alt+Espace</code>)</strong> : fenêtre flottante façon Spotlight/Raycast 100 % locale avec dictée vocale Whisper et actions presse-papiers en 1 clic (<em>Résumer</em>, <em>Traduire FR/EN</em>, <em>Corriger</em>, <em>Expliquer</em>).</li>
  <li><strong>Mode Veille plein écran (<code>Ctrl+Shift+O</code>) &amp; Mode Kiosque miroir (<code>F</code>)</strong> : horloge, météo locale, prochains rendez-vous <code>.ics</code>, rappels actifs, présence caméra et <em>« Dis Orvion »</em>.</li>
  <li><strong>Voix Kokoro-ONNX v1.0 (Apache-2.0, CPU)</strong> : voix ultra-naturelles <code>ff_siwis</code>, <code>af_heart</code> et <code>am_michael</code> en complément des 5 voix Piper (0 Mo VRAM).</li>
  <li><strong>Actions locales encadrées</strong> : rappels/minuteurs, agenda <code>.ics</code> du jour, résumé de dossier en lecture seule et brouillons Markdown avec confirmation explicite en 1 clic.</li>
  <li><strong>RAG hybride sémantique</strong> : BM25 hors-ligne + embeddings Ollama optionnels (<code>nomic-embed-text</code>, <code>bge-m3</code>) et ouverture directe du fichier source.</li>
  <li><strong>Espaces isolés (<code>Perso</code>, <code>Travail</code>, <code>Code</code>)</strong> : mémoire longue et index RAG strictement séparés entre vos profils.</li>
  <li><strong>Thème clair / sombre</strong> : bascule <code>☀ / ☾</code> synchronisée entre l'application bureau, la mini-barre et le miroir Orvion Sense.</li>
  <li><strong>Chat IA audio/visuel &amp; pilotage audio (v2.6.1)</strong> : dictée <strong>🎙 Parler</strong> (Whisper), lecture vocale auto (Piper/Kokoro), panneau caméra/VAD/gestes intégré, barre audio Windows 1 clic et commandes vocales/écrites directes.</li>
  <li><strong>Mode Direct temps réel (v2.6.2)</strong> : bouton <strong>🎙 Direct</strong> dans le Chat IA pour converser à la voix en continu (annulation d'écho, streaming vocal phrase par phrase avec pré-synthèse, et interruption naturelle quand vous parlez).</li>
  <li><strong>Réponse vocale « Dis Orvion » (v2.6.3)</strong> : bouton <strong>👂 Dis « Orvion »</strong> (et Mode Veille / Miroir) — dire <em>« Orvion »</em> répond aussitôt <em>« Oui, je t'écoute ! »</em> et écoute votre question, ou répond directement si vous enchaînez la commande.</li>
  <li><strong>Mode Minority Report — Orvion AirControl (v2.7.0, <code>Ctrl+Shift+M</code>)</strong> : suivi de main 21 points 3D (MediaPipe Apache-2.0, CPU, 0 Mo VRAM, 2 mains) avec curseur air mouse, pincement clic/glisser, clic droit, défilement 2 doigts, vue des tâches 3 doigts, ancrage fenêtre au poing, bureaux virtuels, zoom 2 mains et arrêt d'urgence <code>Échap</code>.</li>
  <li><strong>Agent supervisé, Lecteur Web autorisé &amp; Reconnaissance faciale (v2.8.0)</strong> : nouvel onglet <em>Agent, Web &amp; Visages</em> — planification d'actions Web/Windows avec validation humaine obligatoire à chaque étape, lecture/résumé/audio de pages web (anti-SSRF + autorisation par domaine) et reconnaissance de visages 478 points 100 % locale sans photo enregistrée.</li>
  <li><strong>Agent, Web &amp; Visages intégrés au Chat IA (v2.8.1)</strong> : commandes <code>/agent &lt;objectif&gt;</code>, <code>/web &lt;url&gt;</code> et bascule <strong>🤖 Mode Agent</strong> directement dans le fil de discussion (cartes d'étapes avec validation explicite et synthèse), plus reconnaissance faciale automatique/à la demande (<em>« Qui suis-je ? »</em>, badge interlocuteur et bascule d'espace).</li>
  <li><strong>Reconnaissance vocale haute précision (v2.8.2)</strong> : capture WAV 16 kHz mono sans coupure avec tampon <strong>pre-roll 450 ms</strong> et VAD adaptatif (Chat IA, Direct, <em>Dis « Orvion »</em>, Mode Veille et Mini-barre), <strong>Whisper Small</strong> multithreadé CPU (0 Mo VRAM) préchargé par défaut, <em>beam search</em> réglable, <em>hotwords</em> personnalisés, prétraitement audio (passe-haut + normalisation), filtre anti-hallucinations, détection floue du mot d'activation et sélecteur de microphone.</li>
  <li><strong>Validation vocale « d'accord » / « ok » &amp; Gestes haute précision (v2.8.3)</strong> : répondez ou dites <em>« d'accord »</em>, <em>« ok »</em>, <em>« oui »</em> pour valider une action de l'agent ou une confirmation Web, <em>« ignore »</em> / <em>« non »</em> pour passer/annuler, ou <em>« synthétise »</em> ; moteur gestuel amélioré avec filtre <strong>1€</strong>, hystérésis de pincement, pose <strong>👍 Pouce levé</strong>, réticule &amp; arc de progression HUD, sensibilité réglable, sélecteur caméra, et détection optique adaptative monotone.</li>
  <li><strong>Pilotage Microsoft Edge à la voix et aux gestes (v2.8.4)</strong> : commandes vocales complètes (<em>« Ouvre Edge »</em>, <em>« Cherche sur Edge … »</em>, <em>« Va sur wikipedia »</em>, <em>« Nouvel onglet »</em>, <em>« Ferme l'onglet »</em>, <em>« Page précédente »</em>, <em>« Actualise la page »</em>, <em>« Descends »</em>, <em>« Lis la page dans Edge »</em>), anti-SSRF et garde anti-fermeture accidentelle, plus mode dédié <strong>🌐 Navigateur Edge</strong> dans <em>Orvion AirControl</em> (<code>Ctrl+Shift+M</code>) et cible gestes webcam dans le Chat IA.</li>
  <li><strong>Pilotage complet PC &amp; Windows à la voix (v2.8.5)</strong> : état PC (heure, RAM, batterie via Win32), raccourcis système (recherche, paramètres rapides, notifications, capture d'écran, presse-papiers, émojis, bureaux virtuels), édition clavier (<em>copie</em>, <em>colle</em>, <em>annule</em>, <em>enregistre</em>, <em>« Tape au clavier … »</em>), ouverture d'apps/dossiers/paramètres (Paint, Téléchargements, Documents, Son, Affichage, Bluetooth, Wi-Fi, Store), mode <em>AirControl</em>, et confirmation vocale obligatoire (<em>« d'accord » / « ok »</em>) pour <em>veille PC</em>, <em>redémarrer</em>, <em>éteindre</em>, <em>fermer fenêtre</em> et <em>fermer bureau virtuel</em>.</li>
  <li><strong>Interface professionnelle, Streaming 60 fps &amp; Durcissement Electron (v2.9.0)</strong> : refonte visuelle (dégradés subtils, cartes surélevées, icônes latérales, pastille d'état dynamique, recherche dans les discussions, bandeau de modes compact et 4 cartes de démarrage dans Chat IA), rendu streaming throttlé via <code>requestAnimationFrame</code>, gardes <code>will-navigate</code> / <code>setWindowOpenHandler</code> / <code>will-attach-webview</code> sur toutes les fenêtres, permissions de session strictes, et journalisation des plantages avec rotation 5 Mo et masquage des secrets.</li>
  <li><strong>Tableau de bord modulable &amp; Graphes PC temps réel (v2.10.0)</strong> : 5 catégories repliables/filtrables (<em>Modes</em>, <em>Ressources</em>, <em>Services</em>, <em>Outils</em>, <em>Actions</em>), 4 dispositions (<em>Classique</em>, <em>Monitoring PC</em>, <em>2 colonnes</em>, <em>Essentiel</em>), 3 modes d'affichage (<em>Cartes</em>, <em>Compact</em>, <em>Liste</em>) et 4 graphes Canvas locaux en direct (<strong>CPU</strong>, <strong>RAM</strong>, <strong>GPU/VRAM + température</strong>, <strong>Disque &amp; tok/s</strong>) en <em>Courbes</em>, <em>Barres</em> ou <em>Jauges</em>.</li>
  <li><strong>Productivité quotidienne (v3.0.0)</strong> : <strong>Dictée universelle Windows (<code>Ctrl+Alt+D</code>)</strong> dans n'importe quelle application sans voler le focus (Whisper CPU + <code>SendInput</code> Unicode 1 200 car.), <strong>Compte-rendu de réunions 100 % local</strong> (WASAPI loopback + micro → synthèse structurée → auto-indexation RAG, sans bot externe), <strong>Routines &amp; Scénarios</strong> en 1 clic ou à la voix, et <strong>Alertes intelligentes ressources PC</strong> (VRAM, RAM, température GPU, CPU) avec action corrective 1 clic.</li>
  <li><strong>Intelligence, Agent &amp; RAG avancés (v3.0.0)</strong> : <strong>Serveurs MCP locaux supervisés</strong> (JSON-RPC 2.0 <code>stdio</code> pur Node.js — Filesystem, SQLite, Git, Obsidian, Home Assistant — validation humaine/vocale obligatoire), <strong>Watch Folder RAG + OCR local Windows WinRT</strong> (<code>fr-FR</code>/<code>en-GB</code>, 0 Mo VRAM), <strong>Mémoire longue assistée</strong> (suggestion 1 clic <em>« Mémoriser ? »</em> + expiration TTL 24 h / 7 j / 30 j), et <strong>Arena locale côte à côte</strong> (qualité, TTFT et <code>tok/s</code> entre 2 modèles locaux).</li>
  <li><strong>Confort UX &amp; Multi-écrans (v3.0.0)</strong> : réorganisation <strong>Drag &amp; Drop</strong> des catégories du tableau de bord + <strong>préréglages nommés</strong> (<em>Dev</em>, <em>Streaming</em>, <em>Monitoring</em> + profils perso), <strong>bibliothèque de prompts slash</strong> par espace (<code>/resume</code>, <code>/mail</code>, <code>/trad</code>, <code>/code-review</code>), <strong>export Markdown / PDF</strong> des discussions, <strong>choix d'écran cible</strong>, <strong>mini-widget bureau flottant</strong> (horloge, micro, CPU/VRAM) et <strong>choix au 1er lancement</strong> (<em>Interface Essentielle recommandée</em> vs <em>Complète Expert</em>).</li>
  <li><strong>UI Antigravity, Guardian, Always-On &amp; Intelligence locale (v3.0.1)</strong> : nouvelle interface épurée style <strong>Antigravity</strong> (barre latérale conversations + sous-navigation Paramètres dédiée, thème clair/sombre, FR/EN temps réel), compagnon <strong>Orvi</strong>, courtier d'autorisation natif <strong>Guardian &amp; Coffre système</strong> (DPAPI / Keychain, arrêt d'urgence, pont Sense signé HMAC), planificateur local chiffré <strong>Orvi Always-On</strong>, <strong>Autopilot / Swarm / Mesh</strong> privé, orchestration intelligente <strong>Strata / Ollama</strong> (Ollama éteint tant que Strata tourne, bascule automatique et réveil commun dans l'Arena), et résolution directe <code>npx</code> / <code>.cmd</code> via <code>node.exe</code> pour les serveurs MCP Windows.</li>
</ul>

<h2 class="pb">9. Foire aux questions (FAQ) &amp; dépannage</h2>

<p class="faq-q">L'application envoie-t-elle mes données sur Internet ?</p>
<p class="faq-a">Non. Les services locaux écoutent uniquement sur <code>127.0.0.1</code>. Seules les intégrations que vous activez explicitement (Telegram, météo, trains, flux <code>.ics</code>, téléchargements de modèles ou API externe) accèdent au réseau. Le <em>Mode Hors-Ligne strict</em> les bloque depuis l'interface.</p>

<p class="faq-q">Pourquoi Windows affiche-t-il SmartScreen lors de l'installation ?</p>
<p class="faq-a">L'installateur n'utilise pas encore de certificat commercial de signature de code. Assurez-vous de le télécharger uniquement depuis la page Releases officielle avant de cliquer sur <em>Informations complémentaires → Exécuter quand même</em>.</p>

<p class="faq-q">Comment résoudre « HTTP 400: request exceeds the context window » dans Telegram ?</p>
<p class="faq-a">Hermes utilise ~13 000 tokens pour son prompt système et ses outils. Utilisez un contexte de <strong>64K en <code>q4_0</code></strong> sur Strata (et <code>context_length: 65536</code> dans Hermes), ou envoyez <code>/new</code> dans Telegram pour repartir d'une session vierge.</p>

<p class="faq-q">Ai-je besoin de Localive, Cornelius ou d'un jeton Hugging Face ?</p>
<p class="faq-a">Non. Depuis la version 2.3.0, <strong>Orvion Sense</strong> (100 % GPLv3 : <code>faster-whisper</code> MIT, <code>piper-tts</code> GPL-3.0-or-later, 5 voix FR libres et miroir WebRTC) remplace entièrement ces outils externes sans aucun jeton Hugging Face.</p>

<p class="faq-q">Ma webcam ou mon micro ne sont pas détectés.</p>
<p class="faq-a">Ouvrez <strong>Voix &amp; Style → Test en direct : Caméra &amp; Microphone</strong>, puis vérifiez les paramètres de confidentialité Windows. Dans le miroir WebRTC (<code>http://127.0.0.1:8790</code>), vous pouvez aussi sélectionner manuellement chaque périphérique.</p>

<p class="faq-q">Un téléchargement Strata s'est arrêté en cours de route.</p>
<p class="faq-a">Relancez simplement le téléchargement : les fichiers <code>.part</code> sont repris automatiquement grâce à HTTP Range, puis validés par empreinte <strong>SHA-256</strong>.</p>

<p class="faq-q">Puis-je annuler une modification sur mes fichiers de configuration ?</p>
<p class="faq-a">Oui : allez dans <strong>Journaux &amp; Diagnostic → Sauvegardes automatiques (Rollback)</strong> et cliquez sur <em>Restaurer</em> sur le point de restauration souhaité.</p>

<p class="faq-q">Comment signaler un bug sans dévoiler mes clés privées ?</p>
<p class="faq-a">Cliquez sur <strong>Journaux &amp; Diagnostic → Copier diagnostic</strong>, puis collez le texte anonymisé dans une Issue GitHub (modèle <em>Rapport de bug</em>). Aucun token, ID Telegram, lien <code>.ics</code> ni nom d'utilisateur Windows n'y figure.</p>

<p class="faq-q">Quelles sont les licences des outils tiers utilisés ?</p>
<p class="faq-a"><strong>Orvion</strong> et <strong>Orvion Sense</strong> sont distribués sous licence <strong>GNU GPLv3</strong>. Aucun poids ni binaire tiers n'est redistribué dans le dépôt : <em>Strata</em>, <em>Ollama</em>, <em>Hermes Agent</em>, <em>faster-whisper</em>, <em>FastAPI</em> et <em>ddgs</em> sont sous licence MIT, <em>Qwen4-35B-A3B-abliterated-Strata</em> sous Apache-2.0, <em>Piper TTS</em> sous GPL-3.0-or-later, et les voix FR Piper sous CC BY 4.0 / CC BY-SA 4.0 / AGPLv3 / CC0.</p>

<h3>Commandes utiles (développeurs)</h3>
<pre>git clone https://github.com/Kaelvorn78/orvion-desktop.git
cd orvion-desktop
npm install &amp;&amp; node node_modules/electron/install.js
npm run test:core    # Lance les tests unitaires (matériel, catalogue, voix, sécurité)
npm start            # Lance l'application en développement
npm run build        # Compile dist/Orvion-Setup-${version}.exe</pre>

</body>
</html>
"@

[System.IO.File]::WriteAllText($htmlPath, $html, (New-Object System.Text.UTF8Encoding($false)))
$outDir = Split-Path -Parent $OutPdf
New-Item -ItemType Directory -Force -Path $outDir | Out-Null
$pdfFull = [IO.Path]::GetFullPath($OutPdf)
if (Test-Path $pdfFull) { Remove-Item -Force $pdfFull }

$proc = Start-Process -FilePath $edge -ArgumentList @(
  '--headless=new',
  '--disable-gpu',
  '--no-pdf-header-footer',
  "--print-to-pdf=$pdfFull",
  "file:///$($htmlPath.Replace('\','/'))"
) -Wait -PassThru

Remove-Item -Force -ErrorAction SilentlyContinue $htmlPath
if (-not (Test-Path $pdfFull)) {
  throw "La generation du PDF a echoue (code $($proc.ExitCode))."
}
$info = Get-Item $pdfFull
Write-Host "PDF OK: $($info.FullName) ($([math]::Round($info.Length/1KB, 1)) Ko)"
