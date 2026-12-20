#!/usr/bin/env node
// Bundle le backend dev-server.ts + les helpers runtime workspace en fichiers
// CJS auto-suffisants que l'app Electron peut utiliser une fois packagée.
//
// → outputs : packages/desktop/dist-electron/backend-bundle.cjs
//             packages/desktop/dist-electron/legal-pack-validator.cjs
import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

import { buildPackKeyDefine } from "./pack-key-bake.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..", "..");

// Clé du knowledge-pack bakée dans le backend (c'est LUI qui ouvre le search.sqlite
// chiffré via resolveKnowledgePackKeyHex → process.env.PRAXIA_PACK_KEY). Absente en
// dev → lecture runtime conservée.
const { defines: bakedPackKeyDefine, baked: packKeyBaked } = buildPackKeyDefine(process.env);
console.log(
  packKeyBaked
    ? "bundle-backend: baking PRAXIA_PACK_KEY"
    : "bundle-backend: PRAXIA_PACK_KEY absent → lecture runtime conservée (dev)",
);

// Bundling ESM deps to CJS makes esbuild shim `import.meta` to `{}`, so any
// `createRequire(import.meta.url)` in a dependency becomes `createRequire(undefined)`
// → "argument 'filename' must be …, Received undefined" crash. Provide a real file URL.
const importMetaFix = {
  define: { "import.meta.url": "__praxia_import_meta_url", ...bakedPackKeyDefine },
  // try/catch: keeps the shim safe in restricted contexts (no __filename / polyfilled require).
  banner: { js: "var __praxia_import_meta_url = (function () { try { return require('node:url').pathToFileURL(__filename).href; } catch (e) { return ''; } })();" },
};

// Ordre = dépendances d'abord (@praxia/web-search importe @praxia/pii-detector).
// @praxia/legal-api-contract : importé par le serveur (legal-remote/*), n'est pas une dépendance du desktop.
for (const packageName of [
  "@praxia/legal-api-contract",
  "@praxia/audit",
  "@praxia/pii-detector",
  "@praxia/model-selector",
  "@praxia/legal-knowledge",
  "@praxia/storage",
  "@praxia/web-search",
]) {
  const result = spawnSync("pnpm", ["--filter", packageName, "build"], {
    cwd: repo,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

await build({
  // boot.ts reçoit les secrets de démarrage par le canal IPC, puis charge dev-server.ts (import différé).
  entryPoints: [resolve(repo, "packages/server/src/boot.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  outfile: resolve(here, "..", "dist-electron", "backend-bundle.cjs"),
  ...importMetaFix,
  // Native ML deps stay out of the bundle (resolved at runtime from node_modules, as for
  // the Electron main). GLiNER now also runs in the backend process (T12: strict
  // pseudonymisation before OpenRouter and the legal server, see server/src/pii-bootstrap.ts).
  external: [
    "better-sqlite3-multiple-ciphers",
    "electron",
    "onnxruntime-node",
    "onnxruntime-web",
    "onnxruntime-web/*",
    "sharp",
  ],
  sourcemap: process.env.NODE_ENV === "development" ? "inline" : false,
  logLevel: "info",
});

await build({
  entryPoints: [resolve(here, "legal-pack-validator-entry.ts")],
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  outfile: resolve(here, "..", "dist-electron", "legal-pack-validator.cjs"),
  ...importMetaFix,
  sourcemap: process.env.NODE_ENV === "development" ? "inline" : false,
  logLevel: "info",
});

// T12 : les externes natifs doivent être résolubles depuis l'emplacement du bundle (comme
// dans app.asar, où electron-builder copie les dépendances de packages/desktop). Sans
// onnxruntime-node, GLiNER ne tourne pas dans le backend et tout envoi en ligne est refusé.
const backendRequire = createRequire(resolve(here, "..", "dist-electron", "backend-bundle.cjs"));
for (const dep of ["onnxruntime-node", "sharp", "@huggingface/transformers", "better-sqlite3-multiple-ciphers"]) {
  try {
    backendRequire.resolve(dep);
  } catch {
    console.error(`✗ ${dep} introuvable depuis backend-bundle.cjs : ajoutez-le aux dépendances de @praxia/desktop`);
    process.exit(1);
  }
}

console.log("✓ backend bundled");
console.log("✓ legal pack validator bundled");
