#!/usr/bin/env node
// Stage le connecteur MCP @praxia/mcp-cabinet pour electron-builder (cf. prepare-mcp-legal.mjs).
import { spawnSync } from "node:child_process";
import { rmSync, existsSync, mkdirSync, cpSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, "..", "..", "..");
const out = resolve(here, "..", "dist-runtime", "mcp-cabinet");
const cabinetDataSrc = resolve(repo, "packages/praxia-cabinet-data");
const piiDetectorSrc = resolve(repo, "packages/praxia-pii-detector");
const storageSrc = resolve(repo, "packages/praxia-storage");
const mcpCabinetSrc = resolve(repo, "packages/praxia-mcp-cabinet");

// Versions figées : le staging s'installe sans lockfile (--ignore-workspace) ; sans épinglage,
// « ^4.2.0 » prenait la dernière @huggingface/transformers du registre, qui tirait une
// seconde onnxruntime-node (1.30.0) à côté de la 1.24.3 de pii-detector : les deux postinstall
// extraient au même endroit sous /tmp et s'effacent (chmod ENOENT). On reprend donc pour chaque
// dépendance externe la version installée dans le dépôt (= celle du lockfile).
function installedVersion(fromDir, dep) {
  for (let d = fromDir; ; d = dirname(d)) {
    const p = resolve(d, "node_modules", dep, "package.json");
    if (existsSync(p)) return JSON.parse(readFileSync(p, "utf8")).version;
    if (dirname(d) === d) throw new Error(`prepare-mcp-cabinet: ${dep} introuvable depuis ${fromDir}`);
  }
}
function pinDependencies(pkg, fromDir) {
  for (const [dep, range] of Object.entries(pkg.dependencies ?? {})) {
    if (range.startsWith("file:") || range.startsWith("workspace:")) continue;
    pkg.dependencies[dep] = installedVersion(fromDir, dep);
  }
}

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

for (const pkg of ["@praxia/storage", "@praxia/cabinet-data", "@praxia/pii-detector", "@praxia/mcp-cabinet"]) {
  const build = spawnSync("pnpm", ["--filter", pkg, "build"], {
    cwd: repo,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (build.status !== 0) process.exit(build.status ?? 1);
}

cpSync(resolve(repo, "packages/praxia-mcp-cabinet/dist"), resolve(out, "dist"), { recursive: true });
const pkgJson = JSON.parse(
  readFileSync(resolve(repo, "packages/praxia-mcp-cabinet/package.json"), "utf8"),
);
pkgJson.dependencies = {
  ...pkgJson.dependencies,
  "@praxia/cabinet-data": "file:./vendor/cabinet-data",
  "@praxia/pii-detector": "file:./vendor/pii-detector",
};
pinDependencies(pkgJson, mcpCabinetSrc);
// Une seule onnxruntime-node dans l'arbre, celle que GLiNER (pii-detector) épingle.
pkgJson.pnpm = {
  ...pkgJson.pnpm,
  overrides: { "onnxruntime-node": installedVersion(piiDetectorSrc, "onnxruntime-node") },
};
writeFileSync(resolve(out, "package.json"), `${JSON.stringify(pkgJson, null, 2)}\n`);

const vendorCabinetData = resolve(out, "vendor", "cabinet-data");
mkdirSync(vendorCabinetData, { recursive: true });
cpSync(resolve(cabinetDataSrc, "dist"), resolve(vendorCabinetData, "dist"), { recursive: true });
const vendorCabinetPkg = JSON.parse(
  readFileSync(resolve(cabinetDataSrc, "package.json"), "utf8"),
);
vendorCabinetPkg.dependencies = {
  ...vendorCabinetPkg.dependencies,
  "@praxia/storage": "file:../storage",
};
pinDependencies(vendorCabinetPkg, cabinetDataSrc);
writeFileSync(resolve(vendorCabinetData, "package.json"), `${JSON.stringify(vendorCabinetPkg, null, 2)}\n`);

const vendorStorage = resolve(out, "vendor", "storage");
mkdirSync(vendorStorage, { recursive: true });
cpSync(resolve(storageSrc, "dist"), resolve(vendorStorage, "dist"), { recursive: true });
const vendorStoragePkg = JSON.parse(readFileSync(resolve(storageSrc, "package.json"), "utf8"));
pinDependencies(vendorStoragePkg, storageSrc);
writeFileSync(resolve(vendorStorage, "package.json"), `${JSON.stringify(vendorStoragePkg, null, 2)}\n`);

const vendorPiiDetector = resolve(out, "vendor", "pii-detector");
mkdirSync(vendorPiiDetector, { recursive: true });
cpSync(resolve(piiDetectorSrc, "dist"), resolve(vendorPiiDetector, "dist"), { recursive: true });
const vendorPiiPkg = JSON.parse(
  readFileSync(resolve(piiDetectorSrc, "package.json"), "utf8"),
);
delete vendorPiiPkg.dependencies?.gliner;
pinDependencies(vendorPiiPkg, piiDetectorSrc);
writeFileSync(resolve(vendorPiiDetector, "package.json"), `${JSON.stringify(vendorPiiPkg, null, 2)}\n`);

const install = spawnSync(
  "pnpm",
  ["install", "--prod", "--ignore-workspace", "--config.node-linker=hoisted", "--no-lockfile"],
  { cwd: out, stdio: "inherit", shell: process.platform === "win32" },
);
if (install.status !== 0) process.exit(install.status ?? 1);

const binDirs = spawnSync(
  "find",
  [resolve(out, "node_modules"), "-type", "d", "-name", ".bin"],
  { encoding: "utf8" },
);
for (const dir of (binDirs.stdout ?? "").trim().split("\n").filter(Boolean)) {
  rmSync(dir, { recursive: true, force: true });
}

const links = spawnSync("find", [out, "-type", "l"], { encoding: "utf8" });
if ((links.stdout ?? "").trim().length > 0) {
  console.error(`prepare-mcp-cabinet: symlinks restants:\n${links.stdout}`);
  process.exit(1);
}

for (const required of [
  `${out}/dist/server.js`,
  `${out}/package.json`,
  `${out}/node_modules/zod`,
  `${out}/node_modules/@modelcontextprotocol/sdk`,
  `${out}/node_modules/@praxia/cabinet-data/dist/index.js`,
  `${out}/node_modules/@praxia/pii-detector/dist/index.js`,
]) {
  if (!existsSync(required)) {
    console.error(`prepare-mcp-cabinet: fichier attendu manquant: ${required}`);
    process.exit(1);
  }
}
const onnx = spawnSync("find", [resolve(out, "node_modules"), "-type", "f", "-path", "*/onnxruntime-node/package.json"], { encoding: "utf8" });
const onnxVersions = new Set(
  (onnx.stdout ?? "").trim().split("\n").filter(Boolean).map((f) => JSON.parse(readFileSync(f, "utf8")).version),
);
if (onnxVersions.size > 1) {
  console.error(`prepare-mcp-cabinet: plusieurs onnxruntime-node : ${[...onnxVersions].join(", ")}`);
  process.exit(1);
}
console.log(`✓ mcp-cabinet staged (autonome) → ${out}`);
