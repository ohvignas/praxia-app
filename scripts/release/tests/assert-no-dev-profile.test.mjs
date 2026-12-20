import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.resolve(here, "../assert-no-dev-profile.mjs");
const store = path.resolve(here, "../../../node_modules/.pnpm");
const asar = createRequire(import.meta.url)(
  path.join(store, readdirSync(store).filter((d) => d.startsWith("@electron+asar@")).sort().pop(), "node_modules/@electron/asar"),
);

const root = mkdtempSync(path.join(tmpdir(), "praxia-asar-"));
after(() => rmSync(root, { recursive: true, force: true }));

async function makeAsar(name, pkg) {
  const src = path.join(root, `${name}-src`);
  mkdirSync(src, { recursive: true });
  writeFileSync(path.join(src, "package.json"), JSON.stringify(pkg));
  // Le code de l'app contient la chaîne `praxiaDevProfile` : seul le package.json doit compter.
  writeFileSync(path.join(src, "main.js"), "const k = 'praxiaDevProfile';");
  const out = path.join(root, `${name}.asar`);
  await asar.createPackage(src, out);
  return out;
}

function run(asarPath) {
  try {
    execFileSync(process.execPath, [script, asarPath], { stdio: "pipe" });
    return 0;
  } catch (error) {
    return error.status;
  }
}

test("build de production sans marqueur : accepté", async () => {
  assert.equal(run(await makeAsar("prod", { name: "@praxia/desktop", version: "0.2.0" })), 0);
});

test("build d'essai marqué : refusé", async () => {
  assert.equal(run(await makeAsar("essai", { name: "@praxia/desktop", praxiaDevProfile: true })), 1);
});

test("marqueur à une autre valeur : refusé aussi", async () => {
  assert.equal(run(await makeAsar("autre", { name: "@praxia/desktop", praxiaDevProfile: false })), 1);
});

test("asar illisible : refusé", () => {
  const bad = path.join(root, "bad.asar");
  writeFileSync(bad, "pas un asar");
  assert.equal(run(bad), 1);
});
