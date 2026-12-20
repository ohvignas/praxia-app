// Le backend signale l'état de migration (dont la demande d'accord en build d'essai) par process.send, puis s'arrête
// sur l'erreur. process.send est asynchrone : un process.exit immédiat peut perdre ces messages, et l'app ne
// saurait pas pourquoi le serveur s'est arrêté.
import { fork } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

describe("sortie du backend après envoi des messages IPC", () => {
  it("tous les messages envoyés avant la sortie arrivent, code de sortie conservé", async () => {
    const child = fork(path.resolve(__dirname, "fixtures/exit-after-ipc-child.ts"), [], {
      execArgv: ["--import", "tsx"],
      stdio: ["ignore", "ignore", "inherit", "ipc"],
    });
    const received: number[] = [];
    child.on("message", (m) => {
      const msg = m as { type?: string; i?: number };
      if (msg.type === "praxia:migration-status" && typeof msg.i === "number") received.push(msg.i);
    });
    const code = await new Promise<number | null>((resolve) => child.on("exit", (c) => resolve(c)));
    expect(code).toBe(1);
    expect(received).toHaveLength(50);
  }, 30_000);

  it.each(["boot.ts", "dev-server.ts"])("%s sort par exitAfterIpcFlush, jamais par process.exit direct", (file) => {
    const src = readFileSync(path.resolve(__dirname, "../src", file), "utf8");
    expect(src).toContain("exitAfterIpcFlush(1)");
    expect(src).not.toMatch(/process\.exit\(/);
  });
});
