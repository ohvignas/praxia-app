#!/usr/bin/env node
// Stage le connecteur MCP @praxia/mcp-legal (ADR-020) pour l'embed electron-builder.
//
// Pourquoi : extraResources copiait `../praxia-mcp-legal/node_modules` tel quel —
// or sous pnpm ce dossier ne contient que des SYMLINKS vers la virtual store du
// repo. Les liens copiés dans l'app pointent dans le vide → electron-builder
// échoue à la signature (`ENOENT … Resources/mcp-legal/node_modules/typescript`).
// `pnpm deploy --prod` produit un paquet AUTONOME (dist + package.json +
// node_modules réels, devDeps exclues) que l'on peut embarquer tel quel.
//
// → output : packages/desktop/dist-runtime/mcp-legal (référencé par electron-builder.yml)
import { spawnSync } from "node:child_process";
import { rmSync, existsSync, mkdirSync, cpSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..", "..");
const out = resolve(here, "..", "dist-runtime", "mcp-legal");
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// 1. Build frais du paquet + copie de dist/ et package.json (PAS node_modules).
const build = spawnSync("pnpm", ["--filter", "@praxia/mcp-legal", "build"], {
  cwd: repo, stdio: "inherit", shell: process.platform === "win32",
});
if (build.status !== 0) process.exit(build.status ?? 1);
cpSync(resolve(repo, "packages/praxia-mcp-legal/dist"), resolve(out, "dist"), { recursive: true });
cpSync(resolve(repo, "packages/praxia-mcp-legal/package.json"), resolve(out, "package.json"));

// 2. node_modules PLAT et RÉEL : install hoisted DANS le staging (hors workspace).
//    pnpm deploy/cp -RL ne marchent pas : symlinks pnpm (electron-builder les casse)
//    ou deps transitives perdues au déréférencement. node-linker=hoisted = zéro lien.
const install = spawnSync(
  "pnpm",
  ["install", "--prod", "--ignore-workspace", "--config.node-linker=hoisted", "--no-lockfile"],
  { cwd: out, stdio: "inherit", shell: process.platform === "win32" },
);
if (install.status !== 0) process.exit(install.status ?? 1);

// .bin (liens vers les CLIs des deps) est inutile au runtime — server.js est
// spawné par node directement — et c'est la dernière source de symlinks.
rmSync(resolve(out, "node_modules", ".bin"), { recursive: true, force: true });

const links = spawnSync("find", [out, "-type", "l"], { encoding: "utf8" });
if ((links.stdout ?? "").trim().length > 0) {
  console.error(`prepare-mcp-legal: symlinks restants:\n${links.stdout}`);
  process.exit(1);
}

// Sanity : le serveur MCP et ses deps réelles doivent être là.
for (const required of [
  `${out}/dist/server.js`,
  `${out}/package.json`,
  `${out}/node_modules/zod`,
  `${out}/node_modules/@modelcontextprotocol/sdk`,
]) {
  if (!existsSync(required)) {
    console.error(`prepare-mcp-legal: fichier attendu manquant: ${required}`);
    process.exit(1);
  }
}
console.log(`✓ mcp-legal staged (autonome) → ${out}`);
