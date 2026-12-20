#!/usr/bin/env node
// Garde de build de production : refuse un app.asar dont le package.json porte `praxiaDevProfile`
// (marqueur des builds d'essai non signés de build-mac-local.sh, qui autorise PRAXIA_DEV_USER_DATA_DIR).
// Usage : node scripts/release/assert-no-dev-profile.mjs <chemin/vers/app.asar>
import { readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

function loadAsar() {
  // @electron/asar est une dépendance transitive d'electron-builder (non hissée par pnpm) : on la prend dans le store.
  const store = path.join(repoRoot, "node_modules/.pnpm");
  const dir = readdirSync(store).filter((d) => d.startsWith("@electron+asar@")).sort().pop();
  if (!dir) throw new Error("@electron/asar introuvable dans node_modules/.pnpm");
  return createRequire(import.meta.url)(path.join(store, dir, "node_modules/@electron/asar"));
}

export function devProfileFlag(asarPath, asar = loadAsar()) {
  const pkg = JSON.parse(asar.extractFile(asarPath, "package.json").toString("utf8"));
  return pkg.praxiaDevProfile;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const asarPath = process.argv[2];
  if (!asarPath) {
    console.error("usage: assert-no-dev-profile.mjs <app.asar>");
    process.exit(2);
  }
  let flag;
  try {
    flag = devProfileFlag(asarPath);
  } catch (error) {
    console.error(`✗ lecture de package.json dans ${asarPath} impossible : ${error.message}`);
    process.exit(1);
  }
  if (flag !== undefined) {
    console.error(`✗ ${asarPath} porte praxiaDevProfile=${JSON.stringify(flag)} : build d'essai, jamais publiable.`);
    process.exit(1);
  }
  console.log(`✓ ${asarPath} : pas de marqueur d'essai (PRAXIA_DEV_USER_DATA_DIR refusé).`);
}
