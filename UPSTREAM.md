# Upstream Source — AnythingLLM

Praxia est un hard fork d'AnythingLLM (Mintplex Labs).

## Source

- **Repo** : https://github.com/Mintplex-Labs/anything-llm
- **Version forked** : `v1.12.1`
- **Commit SHA** : `f144692903305b0dfa24efe30e5192b3eea81fed`
- **Date du fork** : 2026-05-18
- **License upstream** : MIT (https://github.com/Mintplex-Labs/anything-llm/blob/master/LICENSE)

## Stratégie de divergence

**Hard fork pur** (cf design doc §6.1).

Surveillance manuelle des `GitHub Security Advisories` sur le repo upstream.
Si une CVE critique sort, cherry-pick manuel du patch.

## Comment vérifier l'intégrité du fork

```bash
# Cloner notre fork
git clone <praxia-repo-url> praxia
cd praxia

# Vérifier le SHA upstream initial
git log --format="%H %s" --grep="import AnythingLLM"

# Comparer avec le SHA officiel
gh api repos/Mintplex-Labs/anything-llm/git/refs/tags/v1.12.1 --jq '.object.sha'
# Doit retourner : f144692903305b0dfa24efe30e5192b3eea81fed
```

## Conformité MIT

Le fichier `LICENSE` à la racine conserve la mention `Copyright (c) Mintplex Labs Inc.` conformément à la licence MIT.
Dans le dépôt public `praxia-app`, `LICENSE` contient le texte AGPL-3.0-or-later et la licence MIT d'origine est
conservée dans `LICENSES/MIT-AnythingLLM.txt` (avec les crédits dans `NOTICE`).
Le fichier `NOTICE` détaille les crédits et les modifications apportées par Praxia.
