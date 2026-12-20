import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { openPraxiaDb } from "../../../server/src/persistence/db.js";
import { ClientStore } from "../../../server/src/persistence/client-store.js";
import { MailStore } from "../../../server/src/persistence/mail-store.js";

export function openTestCabinetDb(): {
  db: DatabaseType;
  cabinetId: string;
  clients: ClientStore;
  mail: MailStore;
} {
  const path = join(mkdtempSync(join(tmpdir(), "praxia-cd-")), "praxia.db");
  const db = openPraxiaDb({ path, key: randomBytes(32) });
  const cabinetId = "cab-1";
  db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run(
    cabinetId,
    "Cabinet test",
    0,
    "2026-07-08T00:00:00.000Z",
  );
  return { db, cabinetId, clients: new ClientStore(db), mail: new MailStore(db) };
}
