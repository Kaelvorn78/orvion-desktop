# Orvion Mesh — nœuds locaux (aperçu)

Mesh découvre les modèles **déjà installés** sur des serveurs d'inférence configurés volontairement. Il ne distribue pas les poids d'un même modèle entre plusieurs machines : il répartit des requêtes indépendantes. Les appareils doivent être allumés, connectés au réseau et héberger un moteur compatible. Un nœud absent reste absent : ni téléchargement automatique, ni appel d'API payante, ni fallback cloud.

## Ajouter un nœud

Exemples à adapter à vos propres adresses (aucune connexion n'est effectuée automatiquement) :

- Ollama local : `http://127.0.0.1:11434/v1`.
- MLX-LM server local : `http://127.0.0.1:8080/v1` (utiliser le port réel du serveur, distinct des autres outils).
- Ollama distant : `http://100.x.y.z:11434/v1`, avec votre adresse IPv4 Tailscale.
- Serveur API local compatible OpenAI : choisir le moteur correspondant (MLX, Strata, LM Studio), sans jeton ni clé d'un fournisseur cloud.

Les serveurs distants doivent être explicitement activés et l'envoi de prompts autorisé pour la requête concernée. Le mode hors ligne strict bloque toute connexion distante. Mesh ne découvre pas d'appareils par balayage de ports, DNS, mDNS ou diffusion réseau. Seules les adresses littérales `127.0.0.1`, `[::1]`, et la plage IPv4 100.64.0.0/10 (CGNAT utilisée par Tailscale) sont acceptées ; la plage seule ne prouve **pas** qu'une adresse appartient à votre tailnet.

**Sécurité :** privilégiez HTTPS avec un certificat valide pour l'adresse littérale si votre configuration le permet. Mesh ne désactive pas la validation TLS et n'accepte pas les noms DNS, y compris les noms MagicDNS. HTTP ne doit être utilisé qu'entre vos appareils dans un tailnet privé, dont la connexion est chiffrée par Tailscale ; contrôlez aussi les règles d'accès du tailnet, l'identité de la machine, le pare-feu, et la configuration du serveur. N'exposez jamais un Ollama non authentifié à Internet (`0.0.0.0` sans pare-feu, Funnel, redirection de ports WAN, etc.). Mesh ne modifie aucun pare-feu, port ou service. Il ne peut pas garantir qu'un serveur tiers n'effectue lui-même pas d'appels réseau : n'ajoutez que des serveurs locaux que vous administrez et dont les fonctions distantes/cloud sont désactivées. Les variantes Ollama cloud identifiables sont exclues par leur nom, leurs métadonnées et l'absence de poids locaux.

La découverte ne transmet aucun prompt : GET `/api/tags` et, si disponible, `/api/ps` pour Ollama ; GET `/v1/models` pour les moteurs compatibles OpenAI. Les catalogues sont bornés et filtrés. Les requêtes d'inférence contiennent uniquement des messages texte, jamais d'outils ou de commande shell. La connexion est directe par adresse littérale, sans proxy partagé, redirection HTTP ou authentification tierce.

Les modèles d'une même machine (tous les moteurs de boucle locale, ou plusieurs ports sur une même adresse distante) partagent un identifiant de ressources : l'orchestrateur peut les faire passer séquentiellement au lieu de saturer inutilement la mémoire.

## Mesures et limitations

Le chemin Ollama utilise `POST /api/chat` pour limiter les tokens, borner le contexte et conserver le modèle chargé par défaut pendant cinq minutes. Le débit réel de génération est calculé uniquement si Ollama renvoie `eval_count` et `eval_duration`. Autres moteurs : `POST /v1/chat/completions`, utilisation mesurée uniquement si le serveur la fournit. La durée totale inclut le réseau et le traitement ; elle ne prétend pas être le temps au premier token. Le cache partagé dépend du moteur, pas de Mesh. Aucun chiffre n'est inventé si les métriques sont manquantes.

Tests : `node --test scripts/test-mesh.js` ; le serveur HTTP est simulé en boucle locale et les requêtes distantes utilisent un transport injecté exclusivement dans le test. Aucune machine réelle du tailnet, aucun débit de production et aucun serveur Android physique ne sont validés par ces tests.
