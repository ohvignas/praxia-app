// Intégration réelle du canal : un vrai processus fils (la source de jeton du backend) demande un jeton à ce
// processus (le pont de l'app) par le canal IPC de `child_process`. Aucun port local, aucun fichier.
import { spawn } from "node:child_process";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { attachLegalApiTokenBridge, type TokenOutcome } from "../electron/legal-api-token";

const TOKEN = `pla1.k1.${"a".repeat(40)}.${"b".repeat(43)}`;
const tsx = join(__dirname, "..", "node_modules", ".bin", "tsx");
const childScript = join(__dirname, "..", "..", "server", "tests", "legal-remote", "fixtures", "ipc-token-child.ts");

function run(obtain: () => Promise<TokenOutcome>, stdio: Array<"ignore" | "pipe" | "ipc">): Promise<{ out: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(tsx, [childScript], { stdio, env: { ...process.env, PRAXIA_LEGAL_API_TOKEN: undefined } });
    let out = "";
    child.stdout?.on("data", (b: Buffer) => (out += b.toString()));
    child.stderr?.on("data", (b: Buffer) => (out += b.toString()));
    if (stdio.includes("ipc")) attachLegalApiTokenBridge(child, obtain);
    child.on("error", reject);
    child.on("exit", (code) => resolve({ out, code }));
  });
}

describe("legal-api token over the real child-process IPC channel", () => {
  it("the backend source gets the token from the app bridge, and the token is never printed", async () => {
    let calls = 0;
    const res = await run(() => {
      calls += 1;
      return Promise.resolve({ token: TOKEN, expiresAt: Math.floor(Date.now() / 1000) + 900 });
    }, ["ignore", "pipe", "pipe", "ipc"]);
    expect(res.out).toContain("RESULT token=present refusal=null");
    expect(res.out).not.toContain(TOKEN);
    expect(res.code).toBe(0);
    expect(calls).toBe(1);
  }, 30_000);

  it("a portal refusal crosses the channel as a reason", async () => {
    const res = await run(() => Promise.resolve({ refused: "plan_free" }), ["ignore", "pipe", "pipe", "ipc"]);
    expect(res.out).toContain("RESULT token=absent refusal=plan_free");
  }, 30_000);

  it("without an IPC channel the backend has no token source", async () => {
    const res = await run(() => Promise.reject(new Error("jamais appelé")), ["ignore", "pipe", "pipe"]);
    expect(res.out).toContain("RESULT no_channel");
    expect(res.code).toBe(2);
  }, 30_000);
});
