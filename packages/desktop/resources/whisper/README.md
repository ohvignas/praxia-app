# Whisper (dictée locale)

Modèle ONNX **q4** (~142 Mo) pour la dictée vocale dans le composer assistant.

## Téléchargement (build / dev)

```bash
pnpm --filter @praxia/desktop prepare:whisper
```

Les fichiers vont dans `packages/desktop/public/models/onnx-community/whisper-base/` puis sont copiés dans `dist/models/` au build Vite → embarqués dans l'app `.app`.

**Aucun téléchargement HuggingFace au runtime** (`allowRemoteModels: false`).

## CI / ship

`pnpm build:renderer` exécute `prepare:whisper` automatiquement (connexion requise sur la machine de build).
