import { mkdtemp, mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import Database from "better-sqlite3-multiple-ciphers";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { isPlaintextSqlite } from "@praxia/legal-knowledge";
import { migrateLegalPackEncryption } from "../electron/legal-pack-migrate";

const KEY = "3".repeat(64);

let root: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "lp-migrate-"));
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

function writePlaintextIndex(path: string): void {
  const db = new Database(path);
  db.exec(
    "CREATE TABLE legal_chunks (rowid INTEGER PRIMARY KEY, id TEXT, text TEXT); INSERT INTO legal_chunks (id,text) VALUES ('p','plain');",
  );
  db.close();
}

describe("migrateLegalPackEncryption", () => {
  it("ré-encode un search.sqlite plaintext existant (Cœur + palier)", async () => {
    const active = join(root, "legal-knowledge", "active", "FR");
    await mkdir(join(active, "jurisprudence"), { recursive: true });
    const core = join(active, "search.sqlite");
    const tier = join(active, "jurisprudence", "search.sqlite");
    writePlaintextIndex(core);
    writePlaintextIndex(tier);
    expect(isPlaintextSqlite(core)).toBe(true);

    const res = await migrateLegalPackEncryption({ dataRoot: root, keyHex: KEY, freeDiskBytes: () => Promise.resolve(1024 ** 4) });

    expect(res.migrated).toContain(core);
    expect(res.migrated).toContain(tier);
    expect(isPlaintextSqlite(core)).toBe(false);
    expect(isPlaintextSqlite(tier)).toBe(false);
  });

  it("est idempotent : un 2e sweep ne migre rien (déjà chiffré)", async () => {
    const active = join(root, "legal-knowledge", "active", "FR");
    await mkdir(active, { recursive: true });
    writePlaintextIndex(join(active, "search.sqlite"));
    await migrateLegalPackEncryption({ dataRoot: root, keyHex: KEY, freeDiskBytes: () => Promise.resolve(1024 ** 4) });
    const second = await migrateLegalPackEncryption({ dataRoot: root, keyHex: KEY, freeDiskBytes: () => Promise.resolve(1024 ** 4) });
    expect(second.migrated).toEqual([]);
  });

  it("ne touche pas rollback/ ni staging/", async () => {
    const rollback = join(root, "legal-knowledge", "rollback", "FR", "2026.01.01");
    await mkdir(rollback, { recursive: true });
    writePlaintextIndex(join(rollback, "search.sqlite"));
    const res = await migrateLegalPackEncryption({ dataRoot: root, keyHex: KEY, freeDiskBytes: () => Promise.resolve(1024 ** 4) });
    expect(res.migrated).toEqual([]);
    expect(isPlaintextSqlite(join(rollback, "search.sqlite"))).toBe(true);
  });

  it("dataRoot sans pack : no-op (pas de throw)", async () => {
    const res = await migrateLegalPackEncryption({ dataRoot: root, keyHex: KEY, freeDiskBytes: () => Promise.resolve(1024 ** 4) });
    expect(res.migrated).toEqual([]);
  });
});
