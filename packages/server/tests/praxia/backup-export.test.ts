import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { PraxiaEncryptionError } from "@praxia/storage";

import { exportEncryptedDb } from "../../src/api/v1/praxia/backup/export.js";
import { handleExportBackup } from "../../src/api/v1/praxia/backup/handlers.js";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { makePraxiaCtx } from "./_fixtures.js";

const SQLITE_MAGIC = "SQLite format 3";

function seedVault() {
  const dir = mkdtempSync(join(tmpdir(), "praxia-backup-"));
  const key = randomBytes(32);
  const db = openPraxiaDb({ path: join(dir, "praxia.db"), key });
  db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run(
    "cab-1",
    "Cabinet Test",
    0,
    "2026-08-18T00:00:00.000Z",
  );
  db.prepare(
    `INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at)
     VALUES (?,?,?,?,?,?,?,?,?)`,
  ).run(
    "case-1",
    "cab-1",
    "2026/0001",
    "Client Test",
    "Dossier export",
    "medium",
    1,
    0,
    "2026-08-18T00:00:00.000Z",
  );
  return { dir, key, db };
}

describe("exportEncryptedDb", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
    dirs.length = 0;
  });

  it("copie un coffre opaque rouvrable avec la même clé", async () => {
    const { dir, key, db } = seedVault();
    dirs.push(dir);
    const destPath = join(dir, "out", "praxia-backup.db");

    await exportEncryptedDb({ db, destPath });

    const header = readFileSync(destPath).subarray(0, 16);
    expect(header.subarray(0, SQLITE_MAGIC.length).toString("utf8")).not.toBe(SQLITE_MAGIC);

    const restored = openPraxiaDb({ path: destPath, key });
    const count = (restored.prepare("SELECT count(*) AS n FROM case_file").get() as { n: number }).n;
    expect(count).toBe(1);
    const row = restored.prepare("SELECT reference FROM case_file WHERE id = ?").get("case-1") as {
      reference: string;
    };
    expect(row.reference).toBe("2026/0001");
    restored.close();
    db.close();
  });

  it("refuse d'ouvrir l'export avec une mauvaise clé", async () => {
    const { dir, db } = seedVault();
    dirs.push(dir);
    const destPath = join(dir, "praxia-backup.db");

    await exportEncryptedDb({ db, destPath });
    db.close();

    expect(() => openPraxiaDb({ path: destPath, key: randomBytes(32) })).toThrow(PraxiaEncryptionError);
  });
});

describe("handleExportBackup", () => {
  const dirs: string[] = [];
  afterEach(() => {
    for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
    dirs.length = 0;
  });

  it("401 sans bearer", async () => {
    const { dir, db } = seedVault();
    dirs.push(dir);
    const r = await handleExportBackup(null, makePraxiaCtx(), { db });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
    db.close();
  });

  it("200 octet-stream opaque avec bearer valide", async () => {
    const { dir, key, db } = seedVault();
    dirs.push(dir);
    const r = await handleExportBackup("valid-token", makePraxiaCtx(), { db });
    expect(r.ok).toBe(true);
    if (!r.ok || !("bytes" in r)) return;
    expect(r.status).toBe(200);
    expect(r.contentType).toBe("application/octet-stream");
    expect(r.filename).toBe("praxia-backup.db");
    expect(r.bytes.subarray(0, SQLITE_MAGIC.length).toString("utf8")).not.toBe(SQLITE_MAGIC);

    const exported = join(dir, "from-handler.db");
    writeFileSync(exported, r.bytes);
    const restored = openPraxiaDb({ path: exported, key });
    expect((restored.prepare("SELECT count(*) AS n FROM case_file").get() as { n: number }).n).toBe(1);
    restored.close();
    expect(() => openPraxiaDb({ path: exported, key: randomBytes(32) })).toThrow(PraxiaEncryptionError);
    db.close();
  });
});
