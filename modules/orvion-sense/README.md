# Orvion Sense — Module Voix & Vision 100 % GPLv3

Alternative libre, locale et autonome à **Localive** et **Cornelius** (qui sont sous *PolyForm Noncommercial 1.0.0*). Aucun code ni binaire tiers n'est copié ni versionné dans ce dépôt.

## Stack & Licences vérifiées (100 % compatibles GNU GPLv3)

| Brique | Outil / Modèle | Licence | Rôle |
|---|---|---|---|
| **Serveur & Miroir** | `orvion-sense` (FastAPI + WebRTC natif) | **GNU GPLv3 (`GPL-3.0-only`)** | API locale `127.0.0.1:8790` et miroir web |
| **Écoute (ASR)** | `faster-whisper` + poids OpenAI Whisper | **MIT** | Transcription vocale CPU (`int8`, 0 Mo VRAM) |
| **Parole (TTS)** | `piper-tts` (`OHF-Voice/piper1-gpl`) | **GPL-3.0-or-later** | Synthèse vocale ONNX hors-ligne en mémoire |
| **Voix FR `siwis`** | `fr_FR-siwis-medium` (63 Mo) | **CC BY 4.0** | Voix féminine naturelle (Université d'Édimbourg) |
| **Voix FR `upmc`** | `fr_FR-upmc-medium` (77 Mo) | **CC BY-SA 4.0** | Multi-voix (`0 = Jessica`, `1 = Pierre`) |
| **Voix FR `tom`** | `fr_FR-tom-medium` (63 Mo) | **AGPLv3** | Voix masculine posée |
| **Voix FR `gilles`** | `fr_FR-gilles-low` (20 Mo) | **CC0** | Domaine public, ultra-légère |
| **Vision** | Pillow + NumPy + LLM multimodal local | **HPND / BSD-3** | Redimensionnement JPEG, détection de mouvement et envoi à Strata/Ollama |
| **Recherche Web (optionnelle)** | `ddgs` + repli Wikipedia FR (`httpx`) | **MIT / CC BY-SA** | Recherche à la demande sans clé API, bloquée en mode hors-ligne strict |

> **Zéro jeton Hugging Face requis** et **zéro écriture disque** pour la voix ou la caméra : l'audio et les images restent exclusivement en mémoire vive (RAM).

## Installation & Démarrage rapide (Windows)

```powershell
cd modules\orvion-sense
.\scripts\setup.ps1     # Crée .venv Python 3.12 via uv et installe les paquets CPU-first
.\scripts\start.ps1     # Lance http://127.0.0.1:8790 et ouvre le miroir
```

Pour arrêter :

```powershell
.\scripts\stop.ps1
```

## Endpoints API (`127.0.0.1:8790`)

- `GET /` — Interface Miroir WebRTC locale (caméra, micro, vu-mètre, détection mouvement, voix Piper).
- `GET /health` & `GET /api/status` — État de santé, LLM local (`127.0.0.1:8080/v1`), ASR et voix installées.
- `GET /api/voices` & `POST /api/voices/{voice_id}/download` — Catalogue et téléchargement résumable (`.part`).
- `GET /api/asr/models` — Catalogue des modèles Whisper MIT (`tiny`, `base`, `small`, `medium`, `large-v3-turbo`) et mot d'activation.
- `POST /api/config` — Met à jour `config.toml` dans `%LOCALAPPDATA%\Orvion\sense\config.toml`.
- `POST /api/tts` & **`POST /v1/audio/speech`** — Synthèse vocale WAV (compatible OpenAI).
- `POST /api/asr` & **`POST /v1/audio/transcriptions`** — Reconnaissance vocale (compatible OpenAI).
- `POST /api/wake/check` — Détection locale du mot d'activation (« Orvion » + variantes phonétiques).
- `POST /api/vision/motion` — Score de mouvement et luminosité entre deux images.
- `POST /api/search` — Recherche web à la demande (`ddgs` + repli Wikipedia FR), bloquée si `offline_strict = true`.
- `POST /api/interact/stream` — Pipeline temps réel en **streaming SSE** (texte token par token + synthèse Piper phrase par phrase en file audio FIFO).
- `POST /api/interact` — Pipeline complet en 1 appel JSON : Audio + Image caméra + recherche web optionnelle (`web_search=auto|true|false`) → Whisper → LLM local → Piper WAV + sources.

## Sécurité

- Écoute forcée sur `127.0.0.1` uniquement (port `8790` par défaut, zéro conflit avec Localive `8787` ou Cornelius `3000`).
- Middleware de vérification de l'en-tête `Host` contre les attaques DNS-rebinding (`403` sur tout hôte non local).
- Limites strictes sur les envois (15 Mo audio, 8 Mo image, 2 000 caractères TTS).
- Modèles stockés hors dépôt dans `%LOCALAPPDATA%\Orvion\sense\models\`.
- Mode hors-ligne strict supporté (`offline_strict = true`).

## Tests unitaires

```powershell
.\.venv\Scripts\python.exe -m pytest tests\test_sense.py -v
```
