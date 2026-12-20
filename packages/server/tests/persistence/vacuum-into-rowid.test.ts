import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { openEncryptedDb } from "@praxia/storage";

// Les sauvegardes avant migration, le coffre en ligne et l'export copient la base par VACUUM INTO, et ces
// copies peuvent redevenir la base vivante. La doc SQLite ne garantit pas les rowid d'une table sans
// INTEGER PRIMARY KEY après un VACUUM : ce test constate ce que fait NOTRE SQLite (sqlite3mc, base chiffrée).
let dir: string;
const key = randomBytes(32);

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "praxia-vacuum-rowid-"));
});
afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe("VACUUM INTO et rowid d'une table à clé TEXT", () => {
  it("conserve les rowid malgré les trous laissés par des suppressions", () => {
    const src = openEncryptedDb({ path: join(dir, "src.db"), key });
    src.exec("CREATE TABLE t (id TEXT PRIMARY KEY, v TEXT NOT NULL)");
    const ins = src.prepare("INSERT INTO t (id, v) VALUES (?, ?)");
    for (let i = 0; i < 200; i++) ins.run(`id-${randomBytes(8).toString("hex")}`, `v${String(i)}`);
    // Trous au début, au milieu et à la fin de la plage des rowid.
    src.exec("DELETE FROM t WHERE rowid <= 3 OR rowid % 7 = 0 OR rowid > 195");
    const before = src.prepare("SELECT rowid AS r, id FROM t ORDER BY id").all();
    expect(before.length).toBeGreaterThan(100);

    const dest = join(dir, "copy.db");
    src.exec(`VACUUM INTO '${dest.replace(/'/g, "''")}'`);
    src.close();

    const copy = openEncryptedDb({ path: dest, key, readonly: true });
    try {
      const after = copy.prepare("SELECT rowid AS r, id FROM t ORDER BY id").all();
      expect(after).toEqual(before);
    } finally {
      copy.close();
    }
  });
});
