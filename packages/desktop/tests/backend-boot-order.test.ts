// Le point d'entrée du backend (`packages/server/src/boot.ts`) doit recevoir les secrets AVANT que `dev-server.ts`
// ne soit évalué (il lit `PRAXIA_DB_KEY` à son chargement). Vérifié sur le vrai `boot.ts`, empaqueté comme le fait
// `scripts/bundle-backend.mjs` (esbuild, un seul fichier CommonJS), avec un `dev-server` factice qui note ce qu'il voit.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { build } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { attachBackendSecretsBridge, backendSecretsEnv } from "../electron/backend-secrets";
import { BACKEND_STDIO } from "../electron/legal-api-token";

let dir = "";
let bundle = "";

beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), "praxia-boot-order-"));
  // Module ESM, comme le vrai dev-server : esbuild l'enveloppe dans une fonction d'initialisation évaluée à l'import().
  const stub = join(dir, "dev-server-stub.mjs");
  writeFileSync(
    stub,
    `import { hostname } from "node:os";
export const loadedOn = hostname();
process.stdout.write("DEV_SERVER_LOADED db=" + (process.env.PRAXIA_DB_KEY ? "present" : "absent") + " bridge=" + (process.env.PRAXIA_BRIDGE_TOKEN ? "present" : "absent") + "\\n");
setTimeout(() => process.exit(0), 50);`,
  );
  bundle = join(dir, "backend-bundle.cjs");
  await build({
    entryPoints: [resolve(__dirname, "..", "..", "server", "src", "boot.ts")],
    bundle: true,
    platform: "node",
    format: "cjs",
    target: "node20",
    outfile: bundle,
    logLevel: "silent",
    plugins: [
      {
        name: "stub-dev-server",
        setup(b) {
          b.onResolve({ filter: /dev-server\.js$/ }, () => ({ path: stub }));
        },
      },
    ],
  });
}, 60_000);
afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

function run(o: { env: NodeJS.ProcessEnv; ipc: boolean; bridge: boolean }): Promise<{ out: string; code: number | null }> {
  return new Promise((done, reject) => {
    const child = spawn(process.execPath, [bundle], { env: o.env, stdio: o.ipc ? BACKEND_STDIO : ["ignore", "pipe", "pipe"] });
    let out = "";
    child.stdout?.on("data", (b: Buffer) => (out += b.toString()));
    child.stderr?.on("data", (b: Buffer) => (out += b.toString()));
    if (o.bridge) attachBackendSecretsBridge(child, () => ({ PRAXIA_DB_KEY: "c".repeat(64), PRAXIA_BRIDGE_TOKEN: "pont-essai" }));
    child.on("error", reject);
    child.on("exit", (code) => done({ out, code }));
  });
}

const clean = (extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv => ({ PATH: process.env.PATH, HOME: process.env.HOME, ...extra });

describe("backend boot order in the real bundle", () => {
  it("dev-server is evaluated only after the secrets arrived over IPC", async () => {
    const res = await run({ env: clean(backendSecretsEnv()), ipc: true, bridge: true });
    expect(res.out).toContain("DEV_SERVER_LOADED db=present bridge=present");
    expect(res.code).toBe(0);
  }, 30_000);

  it("témoin — without the channel the server is never loaded and the process exits with an error", async () => {
    const res = await run({ env: clean(backendSecretsEnv()), ipc: false, bridge: false });
    expect(res.out).not.toContain("DEV_SERVER_LOADED");
    expect(res.out).toContain("démarrage impossible");
    expect(res.code).toBe(1);
  }, 30_000);

  it("outside the app (no PRAXIA_SECRETS_SOURCE): environment variables are read as before", async () => {
    const res = await run({ env: clean({ PRAXIA_DB_KEY: "e".repeat(64) }), ipc: false, bridge: false });
    expect(res.out).toContain("DEV_SERVER_LOADED db=present bridge=absent");
    expect(res.code).toBe(0);
  }, 30_000);
});
