#!/usr/bin/env node
// Bundle le PROCESS PRINCIPAL Electron (main + preload) en CJS auto-suffisant.
//
// Pourquoi : les paquets workspace @praxia/* sont ESM-only ("type":"module",
// exports n'expose que "import"). Le main Electron est CommonJS et tourne sur le
// Node embarqué d'Electron (v20, sans require(ESM)). Un `require("@praxia/auth")`
// au runtime packagé échoue donc avec ERR_PACKAGE_PATH_NOT_EXPORTED. En bundlant
// le main avec esbuild, ces paquets ESM sont inlinés → plus aucun require ESM au
// runtime. Les modules natifs et Electron restent externes.
//
// → outputs : packages/desktop/dist-electron/{main.js,preload.js}
import { build } from "esbuild";
import { spawnSync, execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { buildBakedOauthGlobal, buildOauthDefines, parseEnvLocal, OAUTH_PUBLIC_ID_KEYS, readEnvLocalContent } from "./oauth-bake.mjs";
import { buildPackKeyDefine } from "./pack-key-bake.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..", "..");

// Racine du worktree principal git (le `.env.local` gitignored n'y vit que là).
// Depuis un worktree, `--git-common-dir` pointe sur le `.git` principal ;
// son parent est le worktree principal. Absent de git → undefined.
function gitMainRoot() {
  try {
    const commonDir = execFileSync(
      "git",
      ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      { cwd: repo, encoding: "utf8" },
    ).trim();
    return commonDir ? dirname(commonDir) : undefined;
  } catch {
    return undefined;
  }
}

// Client IDs OAuth (Gmail/Microsoft) bakés au build — voir scripts/oauth-bake.mjs.
const envLocalContent = readEnvLocalContent(repo, {
  readText: (p) => readFileSync(p, "utf8"),
  gitMainRoot,
});
const { defines: bakedOauthDefines, baked } = buildOauthDefines(
  process.env,
  parseEnvLocal(envLocalContent),
);
for (const key of OAUTH_PUBLIC_ID_KEYS) {
  console.log(
    baked.includes(key)
      ? `bundle-electron: baking ${key}`
      : `bundle-electron: ${key} absent → lecture runtime conservée en dev seulement (app empaquetée : non configuré)`,
  );
}
// Clé du knowledge-pack (chiffrement-au-repos de l'index) bakée au build.
const { defines: bakedPackKeyDefine, baked: packKeyBaked } = buildPackKeyDefine(process.env);
console.log(
  packKeyBaked
    ? "bundle-electron: baking PRAXIA_PACK_KEY"
    : "bundle-electron: PRAXIA_PACK_KEY absent → lecture runtime conservée (dev)",
);
if (baked.length === 0) {
  console.warn(
    "bundle-electron: ⚠️  AUCUN client OAuth baké → boutons Gmail/Microsoft GRISÉS dans l'app packagée. " +
      "Vérifie que .env.local (PRAXIA_GOOGLE_DESKTOP_CLIENT_ID / PRAXIA_MS_CLIENT_ID) est accessible au build.",
  );
}

// Les paquets ESM @praxia importés par le main doivent avoir leur dist construit
// (esbuild résout via leur champ exports "import" → ./dist/index.js).
for (const packageName of [
  "@praxia/auth",
  "@praxia/storage",
  "@praxia/pii-detector",
  "@praxia/outbound-firewall",
  "@praxia/model-selector",
  "@praxia/legal-knowledge",
]) {
  const result = spawnSync("pnpm", ["--filter", packageName, "build"], {
    cwd: repo,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

const external = [
  "electron",
  "better-sqlite3-multiple-ciphers",
  "keytar",
  "onnxruntime-node",
  "onnxruntime-web",
  "onnxruntime-web/*",
  "sharp",
  "@prisma/client",
];

const common = {
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  external,
  // Bundling ESM deps to CJS makes esbuild shim `import.meta` to `{}`, so any
  // `createRequire(import.meta.url)` in a dependency gets `createRequire(undefined)`
  // → "argument 'filename' must be …, Received undefined" crash at boot. Provide a
  // real file URL from __filename instead.
  define: {
    "import.meta.url": "__praxia_import_meta_url",
    ...bakedOauthDefines,
    // Toujours posé : l'app empaquetée ne prend les IDs OAuth que du build (cf. oauthClientId, main.ts).
    ...buildBakedOauthGlobal(process.env, parseEnvLocal(envLocalContent)),
    ...bakedPackKeyDefine,
  },
  // try/catch: the SANDBOXED preload has no __filename and only a polyfilled
  // require — a bare reference would throw "ReferenceError: __filename is not
  // defined" and kill the whole preload (no window.praxia bridge).
  banner: {
    js: "var __praxia_import_meta_url = (function () { try { return require('node:url').pathToFileURL(__filename).href; } catch (e) { return ''; } })();",
  },
  sourcemap: process.env.NODE_ENV === "development" ? "inline" : false,
  logLevel: "info",
};

await build({
  ...common,
  entryPoints: [resolve(here, "..", "electron", "main.ts")],
  outfile: resolve(here, "..", "dist-electron", "main.js"),
});

await build({
  ...common,
  entryPoints: [resolve(here, "..", "electron", "preload.ts")],
  outfile: resolve(here, "..", "dist-electron", "preload.js"),
});
