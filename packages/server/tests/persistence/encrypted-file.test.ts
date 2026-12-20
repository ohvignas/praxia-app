import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { writeEncryptedFile, readEncryptedFile } from "../../src/persistence/encrypted-file.js";

describe("encrypted-file", () => {
  it("round-trips and leaves no plaintext on disk", async () => {
    const key = randomBytes(32);
    const path = join(mkdtempSync(join(tmpdir(), "praxia-ef-")), "doc.md.enc");
    const plain = Buffer.from("# Contrat\nclause confidentielle ACME", "utf8");
    await writeEncryptedFile(path, plain, key);
    expect(readFileSync(path).includes(Buffer.from("confidentielle"))).toBe(false);
    const out = await readEncryptedFile(path, key);
    expect(out.equals(plain)).toBe(true);
  });

  it("fails to decrypt with the wrong key (auth tag)", async () => {
    const path = join(mkdtempSync(join(tmpdir(), "praxia-ef-")), "doc.enc");
    await writeEncryptedFile(path, Buffer.from("secret"), randomBytes(32));
    await expect(readEncryptedFile(path, randomBytes(32))).rejects.toThrow();
  });
});
