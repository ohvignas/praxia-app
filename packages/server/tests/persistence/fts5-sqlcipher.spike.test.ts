import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { openEncryptedDb, deriveKey, generateSalt } from "@praxia/storage";

describe("FTS5 + SQLCipher spike", () => {
  it("creates and queries an FTS5 table inside an encrypted DB", () => {
    const dir = mkdtempSync(join(tmpdir(), "praxia-spike-"));
    const key = deriveKey("master-key-hex", generateSalt());
    const db = openEncryptedDb({ path: join(dir, "spike.db"), key });
    db.exec("CREATE VIRTUAL TABLE ft USING fts5(content)");
    db.prepare("INSERT INTO ft(content) VALUES (?)").run("contrat client confidentiel");
    const row = db.prepare("SELECT content FROM ft WHERE ft MATCH ?").get("confidentiel") as { content: string };
    expect(row.content).toContain("confidentiel");
    db.close();
  });
});
