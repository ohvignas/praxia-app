import Database from "better-sqlite3-multiple-ciphers";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  PraxiaEncryptionError,
  deriveKey,
  migratePlainToEncrypted,
  openEncryptedDb,
} from "../src/index.js";

const salt = Buffer.alloc(16, 7);

let tmp: string;

beforeEach(() => {
  tmp = mkdtempSync(join(tmpdir(), "praxia-mig-"));
});

afterEach(() => {
  rmSync(tmp, { recursive: true, force: true });
});

function createPlainDb(path: string): void {
  const db = new Database(path);
  db.exec("CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT)");
  db.prepare("INSERT INTO users (id, email) VALUES (?, ?)").run(1, "a@b.io");
  db.prepare("INSERT INTO users (id, email) VALUES (?, ?)").run(2, "c@d.io");
  db.close();
}

describe("migratePlainToEncrypted", () => {
  it("migrates a plain SQLite DB to encrypted, preserving rows", () => {
    const sourcePath = join(tmp, "plain.db");
    const targetPath = join(tmp, "encrypted.db");
    const key = deriveKey("migration-pass", salt);

    createPlainDb(sourcePath);
    migratePlainToEncrypted({ sourcePath, targetPath, key });

    const db = openEncryptedDb({ path: targetPath, key });
    const rows = db.prepare("SELECT id, email FROM users ORDER BY id").all() as {
      id: number;
      email: string;
    }[];
    expect(rows).toEqual([
      { id: 1, email: "a@b.io" },
      { id: 2, email: "c@d.io" },
    ]);
    db.close();
  });

  it("refuses if source is missing", () => {
    expect(() =>
      migratePlainToEncrypted({
        sourcePath: join(tmp, "absent.db"),
        targetPath: join(tmp, "out.db"),
        key: deriveKey("k", salt),
      }),
    ).toThrow(/source DB not found/);
  });

  it("refuses if target already exists (no silent overwrite)", () => {
    const sourcePath = join(tmp, "src.db");
    const targetPath = join(tmp, "out.db");
    createPlainDb(sourcePath);
    // Pre-create target
    createPlainDb(targetPath);
    expect(() =>
      migratePlainToEncrypted({
        sourcePath,
        targetPath,
        key: deriveKey("k", salt),
      }),
    ).toThrow(/already exists/);
  });

  it("source DB remains intact after migration", () => {
    const sourcePath = join(tmp, "plain.db");
    const targetPath = join(tmp, "encrypted.db");
    const key = deriveKey("k", salt);

    createPlainDb(sourcePath);
    migratePlainToEncrypted({ sourcePath, targetPath, key });

    // Re-ouvrir le source en plain → toujours lisible
    const plain = new Database(sourcePath);
    const count = plain.prepare("SELECT COUNT(*) AS n FROM users").get() as { n: number };
    expect(count.n).toBe(2);
    plain.close();
  });

  it("post-migration, opening target with wrong key fails", () => {
    const sourcePath = join(tmp, "plain.db");
    const targetPath = join(tmp, "encrypted.db");
    createPlainDb(sourcePath);
    migratePlainToEncrypted({
      sourcePath,
      targetPath,
      key: deriveKey("good", salt),
    });
    expect(() =>
      openEncryptedDb({ path: targetPath, key: deriveKey("wrong", salt) }),
    ).toThrow(PraxiaEncryptionError);
  });
});
