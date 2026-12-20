import { mkdtemp, rm as realRm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { InMemoryAuthOsProvider } from "@praxia/auth";
import { afterEach, describe, expect, it, vi } from "vitest";

// Ordre des écritures à la confirmation : le marqueur « confirmée » est écrit AVANT la suppression de la phrase
// en attente. Une coupure entre les deux laisse au pire la phrase relisible, jamais un poste sans phrase ni marqueur.
const calls: string[] = [];
vi.mock("node:fs/promises", async (importOriginal) => {
  const actual = await importOriginal<typeof import("node:fs/promises")>();
  return {
    ...actual,
    writeFile: (...args: Parameters<typeof actual.writeFile>) => {
      calls.push(`write:${String(args[0]).split("/").pop()}`);
      return actual.writeFile(...args);
    },
    rm: (...args: Parameters<typeof actual.rm>) => {
      calls.push(`rm:${String(args[0]).split("/").pop()}`);
      return actual.rm(...args);
    },
  };
});

const { confirmRecoveryPhrase, recoveryPhraseStatus, setupNewKey } = await import("../../electron/auth/db-key");

let dir = "";
afterEach(async () => {
  if (dir) await realRm(dir, { recursive: true, force: true });
  dir = "";
});

describe("confirmation de la phrase : ordre « marqueur puis suppression »", () => {
  it("le marqueur est écrit avant que la phrase en attente soit supprimée", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-dbkey-order-"));
    await setupNewKey({ dir, provider: new InMemoryAuthOsProvider() });
    calls.length = 0;
    await confirmRecoveryPhrase(dir);
    const marker = calls.indexOf("write:praxia-recovery.confirmed");
    const removal = calls.indexOf("rm:praxia-recovery-pending.bin");
    expect(marker).toBeGreaterThanOrEqual(0);
    expect(removal).toBeGreaterThan(marker);
    expect(await recoveryPhraseStatus(dir)).toBe("confirmed");
  });
});
