// Preuve du lancement réel (issue #496) : un vrai processus fils, lancé comme le backend (`BACKEND_STDIO`,
// `backendSecretsEnv()`), exécute le vrai code de réception du backend (`boot-secrets.ts`, transpilé tel quel),
// reçoit les secrets par le canal IPC, et `ps eww` ne les montre pas dans son environnement.
//
// Deux binaires : Node (toujours), et le binaire ELECTRON en ELECTRON_RUN_AS_NODE=1 (comme dans l'app ; sauté s'il
// n'est pas installé, chemin explicite possible par PRAXIA_TEST_ELECTRON_BINARY).
import { execFileSync, spawn, type StdioOptions, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attachBackendSecretsBridge, backendSecretsEnv } from "../electron/backend-secrets";
import { BACKEND_STDIO } from "../electron/legal-api-token";

function electronBinary(): string | null {
  const fromEnv = process.env.PRAXIA_TEST_ELECTRON_BINARY?.trim();
  if (fromEnv) return existsSync(fromEnv) ? fromEnv : null;
  try {
    const path = createRequire(import.meta.url)("electron") as unknown;
    if (typeof path !== "string" || !existsSync(path)) return null;
    // Electron 42+ télécharge son binaire au premier require : sur une machine Linux sans
    // bibliothèques graphiques (libnspr4…), il existe mais ne démarre pas. Ces essais
    // portent sur le canal IPC, pas sur ces bibliothèques : on les saute, comme sans binaire.
    // PRAXIA_TEST_ELECTRON_BINARY, lui, force l'essai.
    const probe = spawnSync(path, ["-e", "process.exit(0)"], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" },
      encoding: "utf8",
      timeout: 30_000,
    });
    if (probe.status === 0) return path;
    const reason = (probe.error?.message ?? probe.stderr ?? "").trim().split("\n")[0] || `code ${String(probe.status)}`;
    console.warn(`IPC Electron sauté : binaire ne démarre pas (${reason})`);
    return null;
  } catch {
    return null;
  }
}

// Valeurs FACTICES marquées, construites pour l'essai : jamais de vraies clés.
const DB_KEY = `FACTICE-cle-base-${"d".repeat(47)}`;
const LICENSE = "FACTICE-cle-licence-0123456789";
const BRIDGE = "FACTICE-jeton-pont";
let dir = "";
let childScript = "";

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "praxia-boot-secrets-"));
  const source = readFileSync(join(__dirname, "..", "..", "server", "src", "boot-secrets.ts"), "utf8");
  writeFileSync(
    join(dir, "boot-secrets.js"),
    ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText,
  );
  childScript = join(dir, "child.js");
  // Même enchaînement que `packages/server/src/boot.ts` : recevoir, poser en mémoire, puis seulement « démarrer ».
  writeFileSync(
    childScript,
    `const { applyBootSecrets, receiveBootSecrets } = require("./boot-secrets.js");
const versions = "electron=" + String(process.versions.electron) + " run_as_node=" + String(process.env.ELECTRON_RUN_AS_NODE);
const atLaunch = "launch_db=" + (process.env.PRAXIA_DB_KEY ? "present" : "absent") + " launch_license=" + (process.env.PRAXIA_LICENSE_KEY ? "present" : "absent");
(async () => {
  if (process.env.PRAXIA_SECRETS_SOURCE === "ipc") applyBootSecrets(process.env, await receiveBootSecrets(process, { timeoutMs: 5000 }));
  // Empreinte de la clé reçue : le test la compare sans que la valeur ne soit jamais écrite ni mise dans l'environnement.
  const digest = process.env.PRAXIA_DB_KEY ? require("node:crypto").createHash("sha256").update(process.env.PRAXIA_DB_KEY).digest("hex") : "none";
  process.stdout.write("RESULT " + atLaunch + " db=" + (process.env.PRAXIA_DB_KEY ? "present" : "absent") + " db_sha256=" + digest + " license=" + (process.env.PRAXIA_LICENSE_KEY ? "present" : "absent") + " " + versions + "\\n");
  // Reste en vie le temps que le test lise son environnement avec ps.
  if (process.send) { process.on("message", (m) => { if (m && m.type === "test:exit") { process.disconnect(); process.exit(0); } }); setTimeout(() => process.exit(0), 8000); }
  else setTimeout(() => process.exit(0), 3000);
})().catch((err) => { process.stdout.write("RESULT failed reason=" + String(err && err.reason) + " " + versions + "\\n"); process.exit(3); });
`,
  );
});
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/**
 * Ce qu'un autre processus du même utilisateur voit de l'environnement du fils (`ps eww`), réduit à des booléens.
 *
 * RÈGLE (incident du 21/11/2026 : une assertion ratée a imprimé un environnement contenant de vrais secrets) :
 *  - le fils tourne avec un environnement MINIMAL construit pour l'essai (`minimalEnv`), sans rien hériter de la
 *    machine : même sa sortie brute ne contiendrait aucun vrai secret ;
 *  - la sortie brute de `ps` ne quitte jamais `readPs` : elle n'est ni rendue, ni affichée, ni passée à `expect` ;
 *  - un message d'échec ne dit que « variable X présente/absente ».
 */
interface PsView {
  read: boolean;
  sourceMarker: boolean;
  dbKeyValue: boolean;
  dbKeyName: boolean;
  licenseValue: boolean;
}

const SEEN = (present: boolean): string => (present ? "présente" : "absente");
/** Compare l'attendu au constaté, variable par variable, avec un message qui ne contient aucune valeur. */
function expectPs(actual: PsView, expected: PsView): void {
  expect(actual.read, "lecture de l'environnement du processus par ps : impossible").toBe(true);
  const labels: Record<Exclude<keyof PsView, "read">, string> = {
    sourceMarker: "PRAXIA_SECRETS_SOURCE=ipc",
    dbKeyName: "nom PRAXIA_DB_KEY",
    dbKeyValue: "valeur factice de PRAXIA_DB_KEY",
    licenseValue: "valeur factice de PRAXIA_LICENSE_KEY",
  };
  for (const key of Object.keys(labels) as Array<keyof typeof labels>) {
    expect(actual[key], `${labels[key]} : ${SEEN(actual[key])} dans ps, attendue ${SEEN(expected[key])}`).toBe(expected[key]);
  }
}

interface Run {
  out: string;
  code: number | null;
  ps: PsView;
}

function readPs(pid: number): PsView {
  let raw = "";
  try {
    raw = execFileSync("ps", ["eww", "-o", "command=", "-p", String(pid)], { encoding: "utf8" });
  } catch {
    return { read: false, sourceMarker: false, dbKeyValue: false, dbKeyName: false, licenseValue: false };
  }
  return {
    read: raw.length > 0,
    sourceMarker: raw.includes("PRAXIA_SECRETS_SOURCE=ipc"),
    dbKeyValue: raw.includes(DB_KEY),
    dbKeyName: raw.includes("PRAXIA_DB_KEY="),
    licenseValue: raw.includes(LICENSE),
  };
}

function launch(binary: string, o: { stdio: StdioOptions; env: NodeJS.ProcessEnv; bridge: boolean }): Promise<Run> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, [childScript], { env: o.env, stdio: o.stdio });
    let out = "";
    let ps: PsView | null = null;
    child.stderr?.on("data", (b: Buffer) => (out += b.toString()));
    child.stdout?.on("data", (b: Buffer) => {
      out += b.toString();
      if (out.includes("RESULT") && ps === null && child.pid !== undefined) {
        ps = readPs(child.pid);
        try {
          if (child.connected) child.send({ type: "test:exit" }, () => {});
        } catch {
          // Fils déjà arrêté.
        }
      }
    });
    if (o.bridge) attachBackendSecretsBridge(child, () => ({ PRAXIA_DB_KEY: DB_KEY, PRAXIA_LICENSE_KEY: LICENSE, PRAXIA_BRIDGE_TOKEN: BRIDGE }));
    child.on("error", reject);
    child.on("exit", (code) =>
      resolve({ out, code, ps: ps ?? { read: false, sourceMarker: false, dbKeyValue: false, dbKeyName: false, licenseValue: false } }),
    );
  });
}

/** Environnement minimal du fils : rien n'est hérité de la machine de test, hormis de quoi trouver le binaire. */
const minimalEnv = (extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({ PATH: "/usr/bin:/bin", HOME: tmpdir(), ...extra });
const DB_KEY_SHA256 = createHash("sha256").update(DB_KEY).digest("hex");

function suite(name: string, binary: string | null, extraEnv: NodeJS.ProcessEnv, versionPattern: RegExp) {
  describe.skipIf(binary === null)(`backend secrets over IPC — ${name}`, () => {
    it("the backend receives its secrets over the fourth descriptor, and ps does not show them", async () => {
      const res = await launch(binary as string, { stdio: BACKEND_STDIO, env: minimalEnv({ ...extraEnv, ...backendSecretsEnv() }), bridge: true });
      console.log(`[boot-secrets ${name}] ${res.out.trim()}`);
      expect(res.out).toContain(`RESULT launch_db=absent launch_license=absent db=present db_sha256=${DB_KEY_SHA256} license=present`);
      expect(res.out).toMatch(versionPattern);
      // Vu d'un autre processus du même utilisateur : aucun secret dans l'environnement du backend.
      expectPs(res.ps, { read: true, sourceMarker: true, dbKeyValue: false, dbKeyName: false, licenseValue: false });
      expect(res.out.includes(DB_KEY), "la valeur factice de la clé ne doit pas être écrite par le fils").toBe(false);
      expect(res.code).toBe(0);
    }, 30_000);

    it("témoin — the old way (secrets in the launch environment) is exactly what ps reveals", async () => {
      const res = await launch(binary as string, {
        stdio: BACKEND_STDIO,
        env: minimalEnv({ ...extraEnv, PRAXIA_DB_KEY: DB_KEY, PRAXIA_LICENSE_KEY: LICENSE }),
        bridge: false,
      });
      expect(res.out).toMatch(/RESULT launch_db=present launch_license=present/);
      // Ce témoin prouve que la lecture par ps fonctionne : sans lui, « absent de ps » ne prouverait rien.
      expectPs(res.ps, { read: true, sourceMarker: false, dbKeyValue: true, dbKeyName: true, licenseValue: true });
    }, 30_000);

    it("témoin — without the IPC channel the backend does not start: it gets no secret", async () => {
      expect(BACKEND_STDIO[3]).toBe("ipc");
      const res = await launch(binary as string, {
        stdio: BACKEND_STDIO.slice(0, 3) as StdioOptions,
        env: minimalEnv({ ...extraEnv, ...backendSecretsEnv() }),
        bridge: false,
      });
      console.log(`[boot-secrets ${name}] ${res.out.trim()}`);
      expect(res.out).toMatch(/RESULT failed reason=no_channel/);
      expect(res.code).toBe(3);
    }, 30_000);

    it("a main process that never answers: the backend refuses to start instead of running without its keys", async () => {
      const res = await launch(binary as string, { stdio: BACKEND_STDIO, env: minimalEnv({ ...extraEnv, ...backendSecretsEnv() }), bridge: false });
      expect(res.out).toMatch(/RESULT failed reason=timeout/);
      expect(res.code).toBe(3);
    }, 30_000);
  });
}

suite("node", process.execPath, {}, /electron=undefined/);
suite("electron run-as-node", electronBinary(), { ELECTRON_RUN_AS_NODE: "1" }, /electron=\d+\.\d+\.\d+ run_as_node=1/);
