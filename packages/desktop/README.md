# @praxia/desktop

Application Electron macOS de Praxia.

## Role

`packages/desktop` contient l'app utilisateur :

- UI Praxia : `renderer/`
- Electron main/preload : `electron/`
- build renderer : `dist/`
- build Electron : `dist-electron/`
- runtime prepare : `dist-runtime/`
- artefacts macOS : `release/`

La seule UI produit est `renderer/`. Le frontend AnythingLLM historique dans `packages/shared/frontend` n'est pas utilise par ce package.

## Commandes

Depuis la racine du repo :

```bash
pnpm desktop:dev       # Vite :5173 pour l'UI Praxia
pnpm desktop:electron  # Electron dev shell
pnpm desktop:dist      # Praxia.app + DMG local
pnpm desktop:run       # ouvre ~/Desktop/Praxia.app et attend /health
```

Depuis ce package :

```bash
pnpm build
pnpm prepare:document-runtime
pnpm dist
pnpm test
```

## Runtime Packagé

Le DMG contient :

```text
Praxia.app
  Contents/Resources/app.asar
  Contents/Resources/app.asar.unpacked
  Contents/Resources/ollama/darwin-arm64
  Contents/Resources/document-tools
  Contents/Resources/legal-packs
```

Le DMG ne doit pas contenir le frontend AnythingLLM. Le smoke test `scripts/release/smoke-local-dmg.sh` verifie l'absence des dossiers applicatifs AnythingLLM interdits (`server/frontend`, `server/client`, `server/public`, `server/dist`, `server/swagger`, `server/__tests__`, `server/.env`, `collector/storage`, `collector/hotdir`, `collector/__tests__`). Les dossiers `node_modules/**/dist` de dependances npm sont normaux.

Voir aussi : `docs/DEV_PROD_ARCHITECTURE.md`.
