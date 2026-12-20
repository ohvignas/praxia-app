# Ollama binaries

Ce dossier reçoit les binaires Ollama bundlés dans l'app Praxia Desktop.

**Les binaires ne sont jamais committés** (cf. `.gitignore` racine) — ils pèsent ~150 Mo chacun et changent à chaque release Ollama. Seule la structure de dossiers est versionnée via les `.gitkeep`.

## Layout

```
packages/desktop/resources/ollama/
├── darwin-arm64/ollama        # macOS Apple Silicon
├── darwin-x64/ollama          # macOS Intel (binaire universel partagé avec arm64)
├── linux-x64/ollama           # Linux x86_64
└── win32-x64/ollama.exe       # Windows x64
```

Le `OllamaManager` (cf. `electron/ollama-manager.ts`) résout ce chemin via `process.resourcesPath` une fois packagé, ou via `packages/desktop/resources/` en dev.

## Procédure de fetch

Avant tout `electron-builder` packaging :

```bash
# Plateforme courante uniquement (dev local)
scripts/fetch-ollama.sh

# Cible explicite (ex. build mac Intel depuis Apple Silicon)
scripts/fetch-ollama.sh darwin-x64

# Toutes les plateformes (release CI)
scripts/fetch-ollama.sh --all
```

Le script :
1. télécharge le binaire / archive officiel depuis `github.com/ollama/ollama/releases/download/<version>/...`
2. vérifie le SHA-256 contre la liste pinned dans le script (abort si mismatch)
3. extrait (pour les tgz/zip) et installe à l'emplacement attendu

## Version

Pinned à `v0.4.7`. Pour bump :

1. éditer `OLLAMA_VERSION` dans `scripts/fetch-ollama.sh`
2. mettre à jour les 4 hashes `SHA_*` (source : `https://github.com/ollama/ollama/releases/download/<version>/sha256sum.txt`)
3. relancer `scripts/fetch-ollama.sh --all`
4. tester en local que l'app démarre Ollama
5. commit du script (jamais des binaires)

## Sécurité

- Le manager passe `OLLAMA_HOST=127.0.0.1:11434` au spawn → Ollama bind UNIQUEMENT sur localhost. Voir tests `tests/ollama-manager.test.ts`.
- Praxia ne fallback pas vers une installation système d'Ollama : un bundle incomplet doit échouer explicitement.
- Tout binaire dont le SHA-256 ne correspond pas est rejeté par `fetch-ollama.sh`.
