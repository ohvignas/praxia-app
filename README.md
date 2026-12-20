# Praxia OS

Praxia est une application de bureau (macOS) d'intelligence artificielle pour les avocats. Le modèle de langage
tourne sur le poste de l'avocat, grâce à [Ollama](https://ollama.com) : les pièces des dossiers, les questions et les
réponses ne quittent pas l'ordinateur.

L'application est construite sur [AnythingLLM](https://github.com/Mintplex-Labs/anything-llm) (Mintplex Labs, licence
MIT), dont elle est un fork : application Electron, serveur local embarqué, modèle ouvert lancé par Ollama.

Ce dépôt contient le code de l'application. Il est publié sous licence AGPL-3.0-or-later (voir plus bas).

## Ce que fait l'application

- Un assistant de rédaction et de recherche qui s'exécute en local (modèles lancés par Ollama, embarqué dans l'app).
- Une recherche dans les dossiers du cabinet, sur le poste, sans envoi de contenu à un service tiers.
- Une détection locale des données personnelles avant tout appel sortant éventuel.
- Un pare-feu de sortie : seuls les domaines autorisés sont joignables.
- Un journal d'audit chaîné, qui rend toute modification visible.
- Des connecteurs MCP (droit, cabinet) pour brancher l'application à d'autres outils.

## La base juridique

L'application fonctionne sans base juridique. La base de droit français à jour (textes, jurisprudence, mise à jour
quotidienne) est un **service payant distinct**, accessible par compte. Elle n'est pas dans ce dépôt : sa fabrication,
son serveur et le portail de comptes restent privés. L'application sait installer et vérifier une base signée ; le
code de ce contrôle est ici, lisible.

## Fabriquer l'application depuis les sources

Prérequis : macOS 14 ou plus récent sur processeur Apple, Node.js 22.13 ou plus récent (`.nvmrc`), pnpm 9.

```bash
pnpm install
scripts/fetch-ollama.sh            # télécharge Ollama (empreintes SHA-256 vérifiées)
scripts/release/build-mac-local.sh # fabrique un DMG d'essai, non signé
```

Le DMG d'essai n'est ni signé ni notarisé : macOS demandera une confirmation au premier lancement. La signature
(`scripts/release/build-mac-production.sh`) demande un compte Apple Developer et ses identifiants, qui ne sont pas
dans le dépôt.

Pour travailler sur l'application en développement : `pnpm desktop:dev`. Les contrôles : `pnpm lint`, `pnpm typecheck`,
`pnpm test`.

## Organisation

- `packages/desktop` : l'application Electron (interface React dans `renderer/`).
- `packages/server` : le serveur local embarqué dans l'application.
- `packages/praxia-*` : modules (audit, authentification, données du cabinet, détection de données personnelles,
  pare-feu, stockage chiffré, recherche web, connecteurs MCP, client de bases juridiques).
- `DESIGN.md` : le système de design de l'interface.

## Contribuer

Voir [CONTRIBUTING.md](CONTRIBUTING.md). Une faille de sécurité se signale selon [SECURITY.md](SECURITY.md), pas par
un ticket public.

## Licence

Le code de Praxia est publié sous **GNU Affero General Public License v3.0 ou ultérieure** (AGPL-3.0-or-later), voir
[LICENSE](LICENSE). Copyright (c) 2026 ILLITH GROUP, éditeur de Praxia (voir NOTICE).

Praxia est un fork d'AnythingLLM (Mintplex Labs Inc.), publié sous licence MIT : le texte d'origine est conservé dans
[LICENSES/MIT-AnythingLLM.txt](LICENSES/MIT-AnythingLLM.txt). Les mentions des composants tiers (polices, bibliothèques)
sont dans [NOTICE](NOTICE).
