// m4 (relecture #608) : « exit » peut arriver avant les derniers messages IPC du serveur (échec de migration,
// demande d'accord) — Node ne garantit pas l'ordre. La décision de relance auto attend la fermeture du canal, qui
// suit tous les messages. Course non reproduite sur macOS (parent au repos ou occupé : « exit » arrive après les
// messages) : le cas « vrai processus » est une non-régression ; la logique est prouvée par les cas simulés.
import { EventEmitter } from "node:events";
import { fork } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { afterIpcDrained } from "../electron/backend-supervisor";

class FakeChild extends EventEmitter {
  connected = true;
}

describe("décision de relance après la fin des messages IPC", () => {
  afterEach(() => vi.useRealTimers());

  it("canal encore ouvert : attend « disconnect »", () => {
    const child = new FakeChild();
    const calls: string[] = [];
    afterIpcDrained(child, () => calls.push("decide"));
    expect(calls).toEqual([]);
    child.emit("message", "late");
    child.connected = false;
    child.emit("disconnect");
    expect(calls).toEqual(["decide"]);
    child.emit("disconnect");
    expect(calls).toEqual(["decide"]);
  });

  it("canal qui ne se ferme jamais : décision au plus tard après 2 s, une seule fois", () => {
    vi.useFakeTimers();
    const child = new FakeChild();
    const calls: string[] = [];
    afterIpcDrained(child, () => calls.push("decide"));
    vi.advanceTimersByTime(1_999);
    expect(calls).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(calls).toEqual(["decide"]);
    child.connected = false;
    child.emit("disconnect");
    expect(calls).toEqual(["decide"]);
  });

  it("« disconnect » avant 2 s : une seule décision, le délai n'en déclenche pas une seconde", () => {
    vi.useFakeTimers();
    const child = new FakeChild();
    const calls: string[] = [];
    afterIpcDrained(child, () => calls.push("decide"));
    child.connected = false;
    child.emit("disconnect");
    vi.advanceTimersByTime(5_000);
    expect(calls).toEqual(["decide"]);
  });

  it("canal déjà fermé : décide tout de suite", () => {
    const child = new FakeChild();
    child.connected = false;
    const calls: string[] = [];
    afterIpcDrained(child, () => calls.push("decide"));
    expect(calls).toEqual(["decide"]);
  });

  it("vrai processus (non-régression) : tous les messages envoyés avant la sortie sont reçus avant la décision", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "praxia-exit-ipc-"));
    try {
      const script = path.join(dir, "child.cjs");
      writeFileSync(
        script,
        "for (let i = 0; i < 200; i++) process.send({ i });\nprocess.send({ last: true }, () => process.exit(1));\n",
      );
      const child = fork(script, [], { stdio: ["ignore", "ignore", "ignore", "ipc"] });
      let received = 0;
      let lastSeen = false;
      child.on("message", (m: { last?: boolean }) => {
        if (m.last) lastSeen = true;
        else received++;
      });
      const atDecision = await new Promise<{ received: number; lastSeen: boolean }>((resolve) => {
        child.on("exit", () => afterIpcDrained(child, () => resolve({ received, lastSeen })));
      });
      expect(atDecision).toEqual({ received: 200, lastSeen: true });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
