import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, renameSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));

// Pur : interprète la sortie de la sonde. Testable sans Electron.
export function interpretProbe(stdout, code) {
  const text = String(stdout || "");
  const ok = text.match(/NATIVE_ABI_OK (\d+)/);
  if (code === 0 && ok) return { ok: true, abi: ok[1], error: null };
  const fail = text.match(/NATIVE_ABI_FAIL (.*)/);
  if (code === null && !fail) {
    return {
      ok: false,
      abi: null,
      error: "sonde tuée par un signal (souvent : .node réécrit sur place, signature invalide → recopier dans un nouvel inode)",
    };
  }
  return { ok: false, abi: null, error: fail ? fail[1].trim() : `probe exited ${code} sans marqueur` };
}

// macOS (Apple Silicon) garde en cache la signature d'un binaire par inode : un `.node`
// réécrit sur place par electron-rebuild est tué (SIGKILL « Code Signature Invalid ») au
// premier dlopen. Recopier dans un fichier neuf puis renommer donne un nouvel inode.
export function refreshInode(file) {
  const tmp = `${file}.fresh`;
  copyFileSync(file, tmp);
  renameSync(tmp, file);
}

// Le .node que le paquet chargera. La 13.x n'exporte que `.` et `./package.json` : on part de
// sa racine. Son chargeur (lib/binding.js) prend build/Release s'il a été compilé, sinon
// prebuilds/<plateforme>-<arch>.node ; binding.gyp ne compile pas quand ce binaire existe.
export function nativeModulePath(root = moduleRoot()) {
  const compiled = resolve(root, "build", "Release", "better_sqlite3.node");
  if (existsSync(compiled)) return compiled;
  return resolve(root, "prebuilds", `${process.platform}-${process.arch}.node`);
}

function moduleRoot() {
  const require = createRequire(resolve(here, "..", "package.json"));
  return dirname(require.resolve("better-sqlite3-multiple-ciphers/package.json"));
}

// Lance la sonde DANS le binaire Electron (ELECTRON_RUN_AS_NODE) ; cwd =
// packages/desktop → `require("better-sqlite3-multiple-ciphers")` résout le
// module qui sera empaqueté.
export function verifyNativeAbi() {
  const require = createRequire(import.meta.url);
  const electronBinary = require("electron"); // chemin absolu du binaire Electron
  const probe = resolve(here, "native-abi-probe.cjs");
  const res = spawnSync(electronBinary, [probe], {
    cwd: resolve(here, ".."),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
    encoding: "utf8",
  });
  return interpretProbe(res.stdout, res.status);
}

// CLI : `node scripts/native-abi.mjs`
if (process.argv[1] && resolve(process.argv[1]) === resolve(here, "native-abi.mjs")) {
  if (process.argv.includes("--refresh-inode")) {
    const file = nativeModulePath();
    refreshInode(file);
    process.stdout.write(`[native-abi] nouvel inode pour ${file}\n`);
    process.exit(0);
  }
  const r = verifyNativeAbi();
  if (r.ok) {
    process.stdout.write(`[native-abi] OK — better-sqlite3 charge sous Electron (ABI ${r.abi})\n`);
    process.exit(0);
  }
  process.stderr.write(`[native-abi] ECHEC — ${r.error}\n`);
  process.stderr.write("[native-abi] Le natif ne correspond PAS a l'ABI d'Electron. Lance `pnpm --filter @praxia/desktop rebuild:native` puis recommence.\n");
  process.exit(1);
}
