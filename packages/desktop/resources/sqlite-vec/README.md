# sqlite-vec loadable extension (bundled data file)

Praxia charge l'extension `vec0` au runtime via `db.loadExtension(path)` sur le
pack juridique CHIFFRÉ (recherche dense KNN). On bundle le binaire de l'extension
comme **data file** (pas de rebuild ABI : l'extension SQLite est indépendante de
la version V8/Electron — elle survit aux MAJ electron-updater).

## Version épinglée

sqlite-vec **v0.1.6** (https://github.com/asg017/sqlite-vec/releases/tag/v0.1.6).
Ne PAS bumper sans re-tester la requête KNN sur le pack chiffré (cf. plan
`docs/superpowers/plans/2026-06-24-legal-rag-phase2-B-client-dense.md`, smoke natif).

## Procédure de fetch (par plateforme cible)

Télécharger l'archive de loadable extension de la release v0.1.6 et déposer le
binaire dans le dossier de plateforme correspondant (NE PAS commiter le binaire ;
géré comme les binaires Ollama — fetch au build) :

- macOS arm64 → `resources/sqlite-vec/darwin-arm64/vec0.dylib`
  (archive `sqlite-vec-0.1.6-loadable-macos-aarch64.tar.gz`, fichier `vec0.dylib`)
- Windows x64 → `resources/sqlite-vec/win32-x64/vec0.dll` (scaffolding, non distribué)
- Linux x64 → `resources/sqlite-vec/linux-x64/vec0.so` (scaffolding, non distribué)

> Aujourd'hui SEUL `darwin-arm64` est réellement packagé et testé. Les dossiers
> `win32-x64`/`linux-x64` sont du scaffolding (le resolver `resolveSqliteVecEnv`
> dégrade en `{}` → FTS-only si le binaire manque).

Vérification rapide (macOS) :

```
unset -f node npm npx pnpm corepack 2>/dev/null; hash -r 2>/dev/null; export PATH=/opt/homebrew/opt/node@22/bin:$PATH
node -e "const D=require('better-sqlite3-multiple-ciphers');const db=new D(':memory:');db.loadExtension('resources/sqlite-vec/darwin-arm64/vec0.dylib');console.log(db.prepare('select vec_version()').get())"
```
