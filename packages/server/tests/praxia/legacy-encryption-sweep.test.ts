import { mkdir, mkdtemp, readdir, readFile, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  encryptBytes,
  decryptIfNeeded,
  isEncryptedFile,
  sweepOrphanPlaintextTempDirs,
} from "../../src/api/v1/praxia/cases/file-crypto.js";
import { encryptLegacyCaseFiles } from "../../src/api/v1/praxia/cases/legacy-encryption-sweep.js";

const TEST_KEY = "ab".repeat(32); // 64 hex chars

let savedKey: string | undefined;

beforeEach(() => {
  savedKey = process.env.PRAXIA_DB_KEY;
  process.env.PRAXIA_DB_KEY = TEST_KEY;
});

afterEach(async () => {
  if (savedKey === undefined) {
    delete process.env.PRAXIA_DB_KEY;
  } else {
    process.env.PRAXIA_DB_KEY = savedKey;
  }
  await Promise.all(tmpDirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

const tmpDirs: string[] = [];
async function makeTempDir(): Promise<string> {
  const d = await mkdtemp(join(tmpdir(), "praxia-sweep-"));
  tmpDirs.push(d);
  return d;
}

describe("encryptLegacyCaseFiles", () => {
  it("migrates plaintext files, skips already-encrypted, returns correct counts", async () => {
    const root = await makeTempDir();

    // Create case-documents/c1/originals/r/sha1/piece.txt (plaintext)
    const origDir = join(root, "case-documents", "c1", "originals", "r", "sha1");
    await mkdir(origDir, { recursive: true });
    await writeFile(join(origDir, "piece.txt"), "SECRET-HERITAGE", "utf8");

    // Create case-documents/c1/normalized/sha1/document.md (plaintext)
    const normDir = join(root, "case-documents", "c1", "normalized", "sha1");
    await mkdir(normDir, { recursive: true });
    await writeFile(join(normDir, "document.md"), "# Document hérité", "utf8");

    // Create an already-encrypted file
    const alreadyEncDir = join(root, "case-documents", "c1", "originals", "r", "sha2");
    await mkdir(alreadyEncDir, { recursive: true });
    const encBytes = encryptBytes(Buffer.from("already-encrypted content", "utf8"));
    await writeFile(join(alreadyEncDir, "already.pdf"), encBytes);

    const result = await encryptLegacyCaseFiles(root);

    expect(result.migrated).toBe(2);
    expect(result.skipped).toBe(1);
    expect(result.failed).toBe(0);

    // Verify migrated files no longer contain plaintext bytes
    const piece = await readFile(join(origDir, "piece.txt"));
    expect(isEncryptedFile(piece)).toBe(true);
    expect(piece.includes(Buffer.from("SECRET-HERITAGE", "utf8"))).toBe(false);

    const doc = await readFile(join(normDir, "document.md"));
    expect(isEncryptedFile(doc)).toBe(true);

    // Decrypt path must return original content
    expect(decryptIfNeeded(piece).toString("utf8")).toBe("SECRET-HERITAGE");
    expect(decryptIfNeeded(doc).toString("utf8")).toBe("# Document hérité");
  });

  it("is idempotent — second run returns all skipped, none migrated", async () => {
    const root = await makeTempDir();

    const origDir = join(root, "case-documents", "c1", "originals", "r", "sha1");
    await mkdir(origDir, { recursive: true });
    await writeFile(join(origDir, "piece.txt"), "SECRET-HERITAGE", "utf8");

    const normDir = join(root, "case-documents", "c1", "normalized", "sha1");
    await mkdir(normDir, { recursive: true });
    await writeFile(join(normDir, "document.md"), "# Document hérité", "utf8");

    const alreadyEncDir = join(root, "case-documents", "c1", "originals", "r", "sha2");
    await mkdir(alreadyEncDir, { recursive: true });
    await writeFile(join(alreadyEncDir, "already.pdf"), encryptBytes(Buffer.from("already", "utf8")));

    // First run
    await encryptLegacyCaseFiles(root);

    // Second run — everything is now encrypted
    const result = await encryptLegacyCaseFiles(root);

    expect(result.migrated).toBe(0);
    expect(result.skipped).toBe(3);
    expect(result.failed).toBe(0);
  });

  it("returns zeros when case-documents directory does not exist", async () => {
    const root = await makeTempDir();
    // No case-documents dir created

    const result = await encryptLegacyCaseFiles(root);

    expect(result.migrated).toBe(0);
    expect(result.skipped).toBe(0);
    expect(result.failed).toBe(0);
  });
});

describe("sweepOrphanPlaintextTempDirs (audit H1-M2)", () => {
  async function withFakeTmp<T>(fn: (tmp: string) => Promise<T>): Promise<T> {
    const tmp = await makeTempDir();
    const saved = process.env.TMPDIR;
    process.env.TMPDIR = tmp;
    try {
      return await fn(tmp);
    } finally {
      if (saved === undefined) delete process.env.TMPDIR;
      else process.env.TMPDIR = saved;
    }
  }

  async function plantDir(tmp: string, name: string, ageMs = 0): Promise<string> {
    const dir = join(tmp, name);
    await mkdir(dir);
    await writeFile(join(dir, "original.pdf"), "%PDF en clair");
    if (ageMs > 0) {
      const t = new Date(Date.now() - ageMs);
      await utimes(dir, t, t);
    }
    return dir;
  }

  it("supprime les praxia-dec-* d'un process mort et les anciens sans pid, garde les vivants et le reste", async () => {
    await withFakeTmp(async (tmp) => {
      await plantDir(tmp, "praxia-dec-999999-aB3xyz"); // pid inexistant → orphelin
      await plantDir(tmp, `praxia-dec-${process.pid}-live01`); // ce process → en cours
      await plantDir(tmp, "praxia-dec-oldfmt", 2 * 60 * 60 * 1000); // ancien format, vieux
      await plantDir(tmp, "praxia-dec-newfmt"); // ancien format, récent (peut-être en cours)
      await plantDir(tmp, "autre-chose", 2 * 60 * 60 * 1000);

      const removed = await sweepOrphanPlaintextTempDirs();

      expect(removed).toBe(2);
      expect((await readdir(tmp)).sort()).toEqual(
        ["autre-chose", `praxia-dec-${process.pid}-live01`, "praxia-dec-newfmt"].sort(),
      );
    });
  });

  it("est lancé par le sweep de boot encryptLegacyCaseFiles", async () => {
    await withFakeTmp(async (tmp) => {
      await plantDir(tmp, "praxia-dec-999999-orphan");
      await encryptLegacyCaseFiles(await makeTempDir());
      expect((await readdir(tmp)).filter((n) => n.startsWith("praxia-dec-"))).toEqual([]);
    });
  });
});
