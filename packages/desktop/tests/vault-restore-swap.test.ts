import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { safeReplaceDb } from "../electron/vault-restore-swap";

function dir() { return mkdtempSync(join(tmpdir(), "vswap-")); }

describe("safeReplaceDb", () => {
  it("replaces the live DB with the incoming one and keeps the original as .bak", () => {
    const d = dir();
    const dbPath = join(d, "praxia.db");
    const incoming = join(d, "incoming.db");
    writeFileSync(dbPath, "ORIGINAL");
    writeFileSync(incoming, "RESTORED");
    const res = safeReplaceDb({ dbPath, incomingPath: incoming });
    expect(readFileSync(dbPath, "utf8")).toBe("RESTORED");
    expect(readFileSync(res.backupPath, "utf8")).toBe("ORIGINAL");
    expect(existsSync(incoming)).toBe(false); // moved, not copied
  });

  it("works when there is no existing DB (first restore) — no .bak needed", () => {
    const d = dir();
    const dbPath = join(d, "praxia.db");
    const incoming = join(d, "incoming.db");
    writeFileSync(incoming, "RESTORED");
    const res = safeReplaceDb({ dbPath, incomingPath: incoming });
    expect(readFileSync(dbPath, "utf8")).toBe("RESTORED");
    expect(res.hadPrevious).toBe(false);
  });

  it("throws and leaves the original DB intact when incoming is missing (rollback)", () => {
    const d = dir();
    const dbPath = join(d, "praxia.db");
    writeFileSync(dbPath, "ORIGINAL");
    expect(() => safeReplaceDb({ dbPath, incomingPath: join(d, "does-not-exist.db") })).toThrow();
    // original still readable, not lost
    expect(readFileSync(dbPath, "utf8")).toBe("ORIGINAL");
  });

  it("overwrites a stale pre-existing .bak", () => {
    const d = dir();
    const dbPath = join(d, "praxia.db");
    const incoming = join(d, "incoming.db");
    writeFileSync(dbPath, "ORIGINAL2");
    writeFileSync(dbPath + ".bak", "OLD-STALE-BAK");
    writeFileSync(incoming, "RESTORED2");
    const res = safeReplaceDb({ dbPath, incomingPath: incoming });
    expect(readFileSync(res.backupPath, "utf8")).toBe("ORIGINAL2");
  });
});
