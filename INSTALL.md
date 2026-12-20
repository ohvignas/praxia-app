# Praxia — Installation

Application desktop Praxia pour macOS Apple Silicon (ARM64).

Cette version embarque :
- **Praxia.app** (Electron) — interface DESIGN.md conforme
- **Bridge Praxia** auto-lancé par l'app (`127.0.0.1:3001`)
- **Ollama embarqué** (`127.0.0.1:11434`)
- **AnythingLLM server + collector embarqués** (`127.0.0.1:3002` et `127.0.0.1:8888`)
- **Runtime documentaire local** pour la normalisation des documents

Il n'y a pas de frontend AnythingLLM dans l'application. L'unique interface produit est l'UI Praxia dans `packages/desktop/renderer/`.

## Pré-requis

- macOS Apple Silicon (M1/M2/M3/M4)
- Node 22.13+ (`node --version`)
- pnpm 9+ (`pnpm --version`, sinon `npm i -g pnpm`)

---

## A. Méthode rapide — utiliser le .dmg pré-buildé

Si tu as déjà le fichier `release/Praxia-0.1.0-arm64.dmg` :

1. **Double-clique** `Praxia-0.1.0-arm64.dmg`
2. **Drag-and-drop** `Praxia.app` dans `Applications`
3. **Premier lancement** : macOS dira "Praxia n'a pas pu être ouvert car son développeur n'a pas pu être vérifié"
   → Va dans `Réglages système → Confidentialité et sécurité` → en bas, clique `Ouvrir quand même`
   → Tu auras ce warning une seule fois
4. L'app s'ouvre, les services locaux embarqués démarrent tout seuls.

`Praxia.app` est l'application exécutable. `Praxia-0.1.0-arm64.dmg` est l'image d'installation macOS qui transporte cette app pour la distribuer proprement. L'usage normal macOS est de copier `Praxia.app` dans `Applications`, puis de lancer cette app copiée. Pour **tester** un build, ne pas l'ouvrir sur la vraie base : passer par le mode essai (build d'essai sur une copie des données, `PRAXIA_DEV_USER_DATA_DIR`, cf. section B ci-dessous) ou, pour le binaire signé, par la sonde de `ship-mac.sh` (dossier jetable, aucun service démarré).

---

## B. Méthode complète — depuis les sources

```bash
cd <dossier du dépôt>

# 1. Installer les dépendances (~1 min première fois)
pnpm install

# 2. Builder l'app .dmg + .app
pnpm desktop:dist
```

Le résultat sort dans **`packages/desktop/release/`** :

```
release/
├── mac-arm64/
│   └── Praxia.app           ← drag-droppable dans /Applications
└── Praxia-0.1.0-arm64.dmg   ← distribution
```

Le build ARM64 prépare d'abord un runtime AnythingLLM pruné dans `packages/desktop/dist-runtime/anythingllm`. Ce runtime garde le serveur et le collecteur nécessaires au RAG, mais n'embarque pas le frontend AnythingLLM, les dossiers de tests, les stockages temporaires, les `.env` ou les artefacts de développement.

Pour installer :

```bash
open packages/desktop/release/Praxia-0.1.0-arm64.dmg
# puis drag-and-drop Praxia.app dans Applications
```

Le script `dist` construit d'abord `release/mac-arm64/Praxia.app`, puis crée un DMG HFS+ local avec :
- `Praxia.app`
- un lien `Applications`
- l'icône de volume Praxia
- vérification `hdiutil verify`
- vérification `codesign --verify`

Il copie aussi par défaut les artefacts sur le Bureau :

```text
~/Desktop/Praxia.app
~/Desktop/Praxia-0.1.0-arm64.dmg
```

Ce build est un **build d'essai** (marqueur `praxiaDevProfile`) : il refuse de démarrer sans l'une des deux variables
suivantes, pour ne jamais ouvrir la vraie base avec du code non publié (double-clic, Dock et `open -a` affichent le refus) :

```bash
PRAXIA_DEV_USER_DATA_DIR="$HOME/praxia-copie" ~/Desktop/Praxia.app/Contents/MacOS/Praxia   # copie (scripts/dev/copy-data-profile.sh)
PRAXIA_DEV_USE_REAL_DATA=1 ~/Desktop/Praxia.app/Contents/MacOS/Praxia                      # vraie base, choix explicite
```

---

## Que voir dans l'app

Après le double-clic sur `Praxia.app` :

| Zone | Conforme DESIGN.md § |
|---|---|
| **Top-bar 48px** avec brand mark Praxia (serif) + breadcrumb + status pill | §top-bar |
| **Sidebar gauche 260px** — Dossiers récents + Mon équipe + Réglages | §sidebar |
| **Main centré 880 max** — chat éditorial, bulles utilisateur à droite, prose assistant à gauche | §chat |
| **Conformité** — accès par icône top-bar, panneau affiché seulement quand demandé | §compliance-panel |

Tu peux :
- **Cliquer un dossier** dans la sidebar → ouvre le chat associé
- **Taper un message** dans le composer → réponse locale via Bridge Praxia, AnythingLLM et Ollama
- **Ouvrir la conformité** depuis l'icône top-bar

Le bouton "Local · Qwen 2.5 7B" en vert souverain montre que toutes les requêtes restent locales.

---

## C. Mode dev (pas besoin de build)

Pour développer / itérer sur l'UI Praxia :

```bash
# Terminal 1 — Vite sur :5173, UI Praxia uniquement
pnpm desktop:dev

# Terminal 2 — shell Electron dev
pnpm desktop:electron
```

`5173` est un port de développement Vite. Il ne doit pas apparaître lors d'un test DMG ou d'un lancement production. Le frontend AnythingLLM historique n'est pas un workspace pnpm et ne doit pas être lancé.

---

## D. Tester l'API en CLI

L'app embarque un serveur Express compatible OpenAI sur **localhost:3001**. En runtime normal, Electron génère un token local et le transmet à l'UI via `window.praxia.getBridgeConfig()`. Le token `demo` n'est accepté que si tu démarres volontairement le serveur avec `PRAXIA_ALLOW_DEMO_AUTH=true`.

```bash
# health
curl http://localhost:3001/health | jq

# Exemple dev explicite seulement :
export PRAXIA_ALLOW_DEMO_AUTH=true
export PRAXIA_BRIDGE_TOKEN=dev-local-token-with-enough-entropy

curl http://localhost:3001/v1/models \
  -H "Authorization: Bearer $PRAXIA_BRIDGE_TOKEN" | jq

# chat completion
curl -X POST http://localhost:3001/v1/chat/completions \
  -H "Authorization: Bearer $PRAXIA_BRIDGE_TOKEN" -H "Content-Type: application/json" \
  -d '{"model":"qwen2.5:7b","messages":[{"role":"user","content":"bonjour"}]}' | jq

# liste des dossiers (Praxia-specific)
curl http://localhost:3001/v1/cases \
  -H "Authorization: Bearer $PRAXIA_BRIDGE_TOKEN" | jq
```

SDK Python OpenAI fonctionne en drop-in :

```python
from openai import OpenAI
client = OpenAI(base_url="http://localhost:3001/v1", api_key="dev-local-token-with-enough-entropy")
print(client.chat.completions.create(
    model="qwen2.5:7b",
    messages=[{"role": "user", "content": "bonjour"}]
).choices[0].message.content)
```

---

## Architecture runtime

```
┌─────────────────────────────────────────────────────┐
│  Praxia.app  (Electron)                             │
│                                                     │
│  ┌─────────────────┐    ┌─────────────────────┐    │
│  │  main process   │    │  renderer (Chrome)  │    │
│  │                 │    │                     │    │
│  │  spawn backend  │    │  PraxiaDemo (React) │    │
│  │  open window    │◄──►│  conforme DESIGN.md │    │
│  └────────┬────────┘    └──────────┬──────────┘    │
│           │                        │                │
│           ▼                        ▼                │
│  ┌─────────────────┐    ┌─────────────────────┐    │
│  │ backend-bundle  │    │  fetch API HTTP     │    │
│  │ Bridge Praxia   │◄───┤  localhost:3001     │    │
│  │ Express local   │    │                     │    │
│  └─────────────────┘    └─────────────────────┘    │
│           │                                         │
│           ├── AnythingLLM server :3002              │
│           ├── AnythingLLM collector :8888           │
│           └── Ollama embarqué :11434                │
└─────────────────────────────────────────────────────┘
```

Tous les ports sont bindés en local sur `127.0.0.1`. AnythingLLM reste un composant interne : serveur + collector seulement, aucun frontend.

---

## Limites restantes

- **Code signing Apple** : le DMG local n'est pas notarizé tant que le certificat Developer ID n'est pas installé.
- **Auto-updater app** : pas encore actif ; les mises à jour passent par un nouveau DMG.
- **Updater Ollama indépendant** : à faire ; le runtime est fourni par l'app.
- **Dépôt légal production** : la France est supportée par packs signés, mais l'URL finale de production doit être configurée avant publication publique.
- **Pays hors France** : Canada, US et Québec restent prévus/non actifs tant qu'aucun pack signé n'est publié.

Voir [docs/DEV_PROD_ARCHITECTURE.md](docs/DEV_PROD_ARCHITECTURE.md) pour le schéma dev/production complet.

---

## Lancer les tests des libs

```bash
pnpm -r test       # 430+ tests, ~30 sec
```

## Dépannage

**Praxia.app ne s'ouvre pas (warning Mac)** → `Réglages système → Confidentialité et sécurité` → `Ouvrir quand même`.

**"Port 3001 already in use"** → tue le process précédent : `lsof -ti:3001 | xargs kill -9`.

**Page blanche dans l'app** → ouvre les DevTools (View > Toggle Developer Tools dans le menu Electron). Si tu vois une erreur fetch vers localhost:3001, le backend n'a pas démarré ; relance l'app.

**Le `pnpm dist` plante** → vérifie que `pnpm bundle:backend && pnpm build:renderer && pnpm build:electron` passent chacun à part.

**Vérifier le DMG local non signé** :

```bash
scripts/release/smoke-local-dmg.sh packages/desktop/release/Praxia-0.1.0-arm64.dmg
```

Ce smoke monte le DMG, vérifie `Praxia.app`, Ollama, le runtime AnythingLLM pruné, l'icône, l'absence de `.env` et l'absence de frontend/dossiers dev.

Pour vérifier aussi le démarrage réel de toute la chaîne locale depuis le DMG monté :

```bash
scripts/release/smoke-local-dmg.sh --launch-services packages/desktop/release/Praxia-0.1.0-arm64.dmg
```

Ce mode attend jusqu'à 120 secondes que `11434`, `3002`, `8888` et `3001` soient prêts. Il ne remplace pas la notarisation Apple : le DMG de développement reste non signé tant que le certificat Developer ID n'est pas branché.

---

## Désinstaller complètement Praxia

Depuis l'application native :

1. Ouvrir `Réglages`
2. Aller à `Désinstallation`
3. Cliquer `Préparer`
4. Vérifier les chemins et tailles affichés
5. Cocher uniquement ce qui doit être retiré
6. Saisir `SUPPRIMER PRAXIA`
7. Confirmer la boîte macOS

Praxia quitte ensuite l'application puis lance un helper local qui supprime les éléments sélectionnés. Le dossier choisi par l'utilisateur n'est pas supprimé de force : Praxia supprime seulement ses sous-dossiers gérés (`server`, `collector`, `ollama`, `legal-knowledge`) puis tente de retirer le dossier racine uniquement s'il est vide.

Pour vérifier ce qui sera supprimé sans rien effacer :

```bash
scripts/uninstall-local-praxia.sh
# ou
pnpm uninstall:local
```

Pour supprimer l'installation locale Praxia, les préférences macOS, le stockage configuré, les modèles Ollama téléchargés par Praxia, les données AnythingLLM, les packs juridiques locaux et les sauvegardes de reset de test :

```bash
scripts/uninstall-local-praxia.sh --yes
```

Depuis le repo de développement, ajoute `--include-dev` pour supprimer aussi les sorties de build locales et caches de construction :

```bash
scripts/uninstall-local-praxia.sh --yes --include-dev
```
