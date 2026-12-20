# Praxia — Changelog

Toutes les versions notables. Format : [Keep a Changelog](https://keepachangelog.com/fr/1.1.0/).

---

## Versions distribuées (app macOS signée — notes montrées aux utilisateurs)

> Ces sections `## [X.Y.Z]` sont **publiées telles quelles aux utilisateurs** (site
> `praxia.illith.com/#telecharger` + `/compte`) lors d'une mise à jour. Règles : **une
> amélioration par ligne** commençant par `-`, langage clair (pas de jargon), bénéfice
> d'abord. `scripts/release/ship-mac.sh X.Y.Z` lit la section correspondante pour publier
> les notes → **ajouter la section AVANT de release** (le script refuse de publier sans).

## [0.2.0]

- Bibliothèque juridique en ligne : codes, lois et jurisprudence sont consultés sur notre serveur, toujours à jour, sans plus rien télécharger sur votre Mac
- Droit français : la recherche juridique demande désormais une licence active et une connexion internet, elle n'est plus disponible hors ligne (vos affaires, pièces et messages restent, eux, sur votre Mac). Pour les autres pays, la bibliothèque installée sur votre Mac reste utilisée, comme avant
- Ancienne bibliothèque de droit français installée sur votre Mac : un bouton dans Réglages › Bibliothèque légale libère cette place en un clic, après confirmation, sans toucher à vos dossiers
- Réglages › Bibliothèque légale affiche la version de la base de droit servie et sa date, lues sur notre serveur
- Noms de sociétés : avant un envoi au modèle en ligne, Praxia remplace par des codes les noms de personnes, adresses, coordonnées et numéros ; les noms de sociétés suivis de leur forme (SARL, SAS…) partent en clair, et un nom de personne accolé à une forme sociale peut partir avec eux. Cette règle est rappelée dans Réglages › Modèle en ligne
- Assistant en pleine page, avec plusieurs conversations en parallèle, la dictée vocale sur votre Mac et des citations juridiques cliquables ; quand l'assistant cite un article, un chiffre, un taux ou un arrêt introuvable dans la bibliothèque juridique, il est masqué dans la réponse et un bandeau en donne le nombre
- Analyses et conclusions appuyées sur les textes de loi applicables, avec leur lien officiel, et conservées dans l'affaire
- Affaires : partie représentée, partie adverse et juridiction saisie, étape du dossier, affichage en liste ou en colonnes par étape du dossier
- Nouvel écran Clients : fiche complète, affaires et messages du client, fiche d'identification et de vigilance du client (obligations anti-blanchiment)
- Agenda des échéances de toutes vos affaires
- Mise à jour plus sûre : avant de convertir vos données au nouveau format, Praxia en fait une copie de sauvegarde chiffrée et la vérifie ; si la conversion échoue, vos données sont remises telles qu'avant
- Honoraires : suivi du temps passé avec chronomètre, convention et note d'honoraires en Word, forfait inclus ou non sur la note
- Messages : e-mails affichés au format HTML, pièces jointes et réponses mieux enchaînées
- Praxia Link : connectez un second Mac au cabinet sur le réseau local
- Connecteur « Données cabinet » pour relier une autre IA (par exemple Cursor) à vos clients et dossiers
- macOS 14 (Sonoma) ou plus récent est désormais nécessaire ; sur un Mac plus ancien, la mise à jour n'est pas proposée et la version installée continue de fonctionner

## [0.1.8] — 2026-07-01
- Installation de la jurisprudence fiabilisée : elle ne peut plus saturer l'espace disque de votre Mac (ce qui pouvait ralentir l'application et abîmer la recherche). Si la place manque, la jurisprudence s'installera plus tard automatiquement, et la recherche dans les codes et lois reste disponible entre-temps.
- Recherche juridique encore plus juste : le bon article de loi remonte plus souvent en tête, et plus vite (par exemple pour le plafonnement du loyer d'un bail commercial, le congé d'un bail commercial ou la garantie des vices cachés).

## [0.1.7] — 2026-06-29
- Mise à jour de la base juridique fiabilisée : après l'installation d'une nouvelle base, la recherche fonctionne immédiatement (avant, elle pouvait rester vide jusqu'au redémarrage de l'application).
- Le bouton « Nouveau dossier » de la barre latérale ouvre de nouveau directement la création d'un dossier.

## [0.1.6] — 2026-06-29
- Assistant « Demander à Praxia » corrigé : il pouvait afficher « modèle introuvable » au lieu de répondre (notamment si un autre logiciel d'IA tournait déjà sur votre Mac) — l'assistant répond désormais de façon fiable.
- Recherche juridique beaucoup plus pertinente : l'application comprend désormais le sens de votre question (recherche sémantique), pas seulement les mots-clés — le bon article de loi remonte en tête.
- Le bon code en premier : pour une question de droit du travail, le Code du travail passe avant les autres codes (fini les articles hors-sujet en tête de liste).
- Correction d'un plantage de la recherche sur certains termes (par exemple « vice caché »).
- Recherche dans les pièces de vos dossiers réparée : l'analyse des documents s'active automatiquement au démarrage.
- Correction d'un blocage au déverrouillage après une mise en veille.
- Bibliothèque juridique plus fiable : reprise automatique des téléchargements coupés, plus d'installation incomplète.

## [0.1.5] — 2026-06-24
- Correction d'un blocage au déverrouillage : l'erreur qui empêchait parfois l'application de se rouvrir après une mise en veille ne se reproduit plus.
- Bibliothèque juridique plus fiable : reprise automatique si un téléchargement est coupé, et plus aucun risque d'installation incomplète lors des mises à jour.
- Les nouveautés de chaque version s'affichent maintenant directement dans le bandeau de mise à jour, même sans connexion internet.
- Recherche juridique plus pertinente : les articles de loi (Codes) passent désormais avant les décrets et arrêtés, et chercher un numéro d'article (par exemple « L1234-1 ») renvoie directement le bon article.
- Recherche dans les pièces de vos dossiers réparée : l'analyse des documents s'active automatiquement au démarrage.
- Verrouillage automatique désactivé par défaut : l'application ne se reverrouille plus toute seule (réglable dans Réglages › Sécurité).

## [0.1.4] — 2026-06-22
- Nouvel onglet « Nouveautés » dans les Réglages : retrouvez l'historique des versions et les améliorations de chacune, directement dans l'application.
- Ces nouveautés sont aussi consultables sur votre espace en ligne.

## [0.1.3] — 2026-06-22
- Mises à jour automatiques : l'application se met désormais à jour toute seule (téléchargement en arrière-plan puis redémarrage en un clic).
- Plus besoin de retélécharger le programme manuellement à chaque nouvelle version.

## [0.1.1] — 2026-06-22
- Première version distribuée signée et notarisée Apple (installation macOS sans avertissement de sécurité).

---

## Historique de développement (interne)

## [Unreleased]

À planifier dans la prochaine session :
- Brancher Ollama réel (Plan 32)
- Intégration Prisma SQLCipher pour persistance (Plan 08 différé)
- Tests E2E Playwright sur Electron (Plan 39)

---

## [0.3.0] — 2026-05-19 · Tag `praxia-app-v0.3`

### Ajouté
- **Wizard onboarding 6 étapes** : Bienvenue (3 features vulgarisées) → Hardware (vraies specs via IPC) → Modèle → Téléchargement (progress bar + SHA-256) → Charte → Prêt
- **IPC Electron** (`electron/preload.ts`) qui expose `window.praxia.getSystemInfo()` et `window.praxia.downloadAuditLog()` via `contextBridge`
- **Vraies specs hardware** dans le wizard : processeur, cœurs, RAM, arch via `node:os` côté main process
- **Étape téléchargement modèle** : progress bar animée 0→100%, vérification SHA-256 visuelle, badge "Installé"
- **Lien "Vous préférez un autre modèle ?"** dans l'étape Modèle → info-note "Bientôt disponible" (recherche dans bibliothèque Ollama)
- **Drawer Conformité** : bouton bouclier vert en top-bar à droite → drawer 420px slide-in avec :
  - Status local + détail "Aucune donnée n'a quitté votre Mac"
  - Métriques (score, PII masquées, registre Loi 25, modèle actif, chiffrement, 2FA)
  - Bouton "Télécharger le registre (JSON)" qui ouvre `dialog.showSaveDialog` Electron
  - Section "Vérifications de sécurité" (4 check-items détaillés)
- **Suppression du panneau conformité permanent** (remplacé par le drawer)
- `Esc` ferme le drawer

### Modifié
- **3 features de bienvenue vulgarisées** pour avocats non-techniques (au lieu de "Audit chaîné Merkle horodaté")

### Sécurité
- IPC handlers Electron isolés via `contextBridge` + sandbox renderer activé

---

## [0.2.0] — 2026-05-19 · Tag `praxia-app-v0.2`

### Ajouté
- **Wizard onboarding 5 étapes** au 1er lancement (avec persistance `localStorage`)
- **Empty states** stylisés (sidebar vide, main vide, chat vide, team vide)
- **Modal de création de dossier** (4 champs validés + sensibilité segmented control)
- **DevTools** accessible via `Cmd+Option+I` dans la build packagée

### Modifié
- **Backend mocks vidés** : `mockCases = []`, `mockAgents = []`, audit `[]`
- **Score initial** : 100/100 (au lieu de 87/100 fake)
- **Top-bar** : `trafficLightPosition` configuré pour aligner les feux macOS
- **UI refonte complète** conforme DESIGN.md (zéro hex ad-hoc, tokens uniquement)

### Supprimé
- Faux dossiers (Dupont, Martin, Legrand)
- Faux agents (Rédacteur, Veilleur, Secrétaire)
- Faux audit entries
- Footer debug "POC démo · Backend mock"

---

## [0.1.0] — 2026-05-19 · Tag `praxia-app-poc`

### Ajouté
- **`packages/desktop/`** : app Electron avec main process + preload + renderer Vite
- **`backend-bundle.cjs`** : esbuild bundle 3.9 Mo auto-suffisant du dev-server
- **`Praxia.app`** + **`Praxia-0.1.0-arm64.dmg`** Mac ARM64 (non-signés)
- Backend Express auto-spawn par Electron au démarrage
- `pnpm --filter @praxia/desktop dist` produit le `.dmg` complet

---

## Plans terminés cette session (22-30)

### [`plan-30-complete`] — 2026-05-19
- **Plan 30** : 2FA TOTP RFC 6238 + backup codes (14 tests) — SAML/OIDC reportés

### [`plan-29-complete`] — 2026-05-19
- **Plan 29** : Auth multi-user JWT HS256 + scrypt + RBAC 4 rôles + rate limiter in-memory (24 tests)

### [`plan-28-complete`] — 2026-05-19
- **Plan 28** : Endpoints Praxia-specific (cases CRUD, agents list/run, score, health) (20 tests)

### [`plan-27-complete`] — 2026-05-19
- **Plan 27** : Handlers OpenAI-compat (chat completions, embeddings, models, SSE streaming) (21 tests)
- Init `packages/server/` avec Express + cors + tsx

### [`plan-26-complete`] — 2026-05-19
- **Plan 26** : OpenTimestamps anchor — HttpOtsClient + InMemoryOtsClient + Publisher horaire + Verifier (15 tests)

### [`plan-25-complete`] — 2026-05-19
- **Plan 25** : Recovery cloud opt-in — backup/restore master key via passphrase BIP39 vers Bubble (11 tests)

### [`plan-24-complete`] — 2026-05-19
- **Plan 24** : `@praxia/policies` — pull fail-secure des routing policies depuis Bubble + signature HMAC (24 tests)

### [`plan-23-complete`] — 2026-05-19
- **Plan 23** : Bubble HTTP client typé Zod (13 endpoints §16.2) (12 tests)

### [`plan-22-complete`] — 2026-05-19
- **Plan 22** : `@praxia/cloud-sync` — queue locale + worker async + backoff 9 paliers (30s→24h) (19 tests)

---

## Plans à faire (23 / 53)

Voir [STATUS.md](./STATUS.md) pour la liste complète avec dépendances externes et coûts.
