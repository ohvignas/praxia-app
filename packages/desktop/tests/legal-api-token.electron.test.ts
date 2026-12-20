// Preuve du lancement réel : le binaire ELECTRON, en ELECTRON_RUN_AS_NODE=1, avec exactement le `stdio` du backend
// (`BACKEND_STDIO`), exécute la vraie source de jeton du backend et reçoit un jeton puis un refus par le canal IPC.
//
// Le binaire n'est pas toujours installé (installation sans téléchargement) : le test est sauté dans ce cas. Chemin
// explicite possible par PRAXIA_TEST_ELECTRON_BINARY.
import { spawn, type StdioOptions, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";

import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { BACKEND_STDIO, attachLegalApiTokenBridge, type TokenOutcome } from "../electron/legal-api-token";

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

const binary = electronBinary();
const TOKEN = `pla1.k1.${"a".repeat(40)}.${"b".repeat(43)}`;
const serverRemote = join(__dirname, "..", "..", "server", "src", "legal-remote");
let dir = "";
let childScript = "";

/** La source de jeton du backend, transpilée telle quelle (aucune réécriture), plus un point d'entrée minimal. */
beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "praxia-electron-ipc-"));
  const js = ts.transpileModule(readFileSync(join(serverRemote, "ipc-token-source.ts"), "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  writeFileSync(join(dir, "ipc-token-source.js"), js);
  childScript = join(dir, "child.js");
  writeFileSync(
    childScript,
    `const { createIpcTokenSource, processTokenChannel } = require("./ipc-token-source.js");
const versions = "electron=" + String(process.versions.electron) + " run_as_node=" + String(process.env.ELECTRON_RUN_AS_NODE);
const channel = processTokenChannel();
if (channel === null) { process.stdout.write("RESULT no_channel " + versions + "\\n"); process.exit(2); }
const source = createIpcTokenSource({ channel, timeoutMs: 5000 });
source.get().then((token) => {
  process.stdout.write("RESULT token=" + (token !== null ? "present" : "absent") + " refusal=" + String(source.refusal()) + " " + versions + "\\n");
  process.disconnect();
  process.exit(0);
});
`,
  );
});
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function launch(stdio: StdioOptions, obtain: () => Promise<TokenOutcome>): Promise<{ out: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    // Mêmes options que `startBackend` dans main.ts : binaire Electron, ELECTRON_RUN_AS_NODE=1, `stdio` du backend.
    const child = spawn(binary as string, [childScript], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" }, stdio });
    let out = "";
    child.stdout?.on("data", (b: Buffer) => (out += b.toString()));
    child.stderr?.on("data", (b: Buffer) => (out += b.toString()));
    attachLegalApiTokenBridge(child, obtain);
    child.on("error", reject);
    child.on("exit", (code) => resolve({ out, code }));
  });
}

describe.skipIf(binary === null)("backend launched by the Electron binary with the backend stdio", () => {
  it("receives a token over the fourth descriptor", async () => {
    const res = await launch(BACKEND_STDIO, () => Promise.resolve({ token: TOKEN, expiresAt: Math.floor(Date.now() / 1000) + 900 }));
    console.log(`[electron-ipc] ${res.out.trim()}`);
    expect(res.out).toMatch(/RESULT token=present refusal=null electron=\d+\.\d+\.\d+ run_as_node=1/);
    expect(res.out).not.toContain(TOKEN);
    expect(res.code).toBe(0);
  }, 30_000);

  it("receives a portal refusal with its reason", async () => {
    const res = await launch(BACKEND_STDIO, () => Promise.resolve({ refused: "plan_free" }));
    console.log(`[electron-ipc] ${res.out.trim()}`);
    expect(res.out).toMatch(/RESULT token=absent refusal=plan_free electron=\d+/);
    expect(res.code).toBe(0);
  }, 30_000);

  it("the backend stdio is what carries the channel: without the fourth descriptor there is none", async () => {
    expect(BACKEND_STDIO[3]).toBe("ipc");
    const res = await launch(BACKEND_STDIO.slice(0, 3) as StdioOptions, () => Promise.reject(new Error("jamais appelé")));
    console.log(`[electron-ipc] ${res.out.trim()}`);
    expect(res.out).toMatch(/RESULT no_channel electron=\d+/);
    expect(res.code).toBe(2);
  }, 30_000);
});
