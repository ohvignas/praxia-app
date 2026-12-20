// File-level encryption at rest for confidential client artifacts (original
// uploads, extracted markdown, per-case manifest). These sit on disk as files —
// not in praxia.db — so without this they leak in cleartext on a stolen disk or
// backup (secret professionnel). AES-256-GCM (authenticated) with a key derived
// from the same PRAXIA_DB_KEY that already keys praxia.db, via HKDF for domain
// separation from the SQLCipher usage.
//
// On-disk layout: MAGIC(8) | IV(12) | TAG(16) | ciphertext. The MAGIC prefix lets
// readers transparently detect and migrate legacy plaintext files (decrypt if
// encrypted, read as-is if not; the next write re-encrypts).
import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const MAGIC = Buffer.from("PRXENC1\0", "latin1"); // 8 bytes
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + IV_LEN + TAG_LEN;

/** Derive the 32-byte AES key from PRAXIA_DB_KEY (or an explicit override for tests). */
function fileKey(explicitKey?: Buffer): Buffer {
  if (explicitKey) return explicitKey;
  const keyHex = process.env.PRAXIA_DB_KEY?.trim();
  if (!keyHex) {
    throw new Error(
      "PRAXIA_DB_KEY is required to encrypt case files at rest. " +
        "Set it via the desktop app (Touch ID) or dev-local.",
    );
  }
  if (keyHex.length !== 64) {
    throw new Error("PRAXIA_DB_KEY must be 64 hex characters (a 32-byte key).");
  }
  const master = Buffer.from(keyHex, "hex");
  return Buffer.from(
    hkdfSync("sha256", master, Buffer.alloc(0), Buffer.from("praxia-file-at-rest-v1"), 32),
  );
}

/** True if `buf` is a praxia-encrypted file (vs legacy plaintext). */
export function isEncryptedFile(buf: Buffer): boolean {
  return buf.length >= MAGIC.length && buf.subarray(0, MAGIC.length).equals(MAGIC);
}

/** Encrypt bytes for at-rest storage. */
export function encryptBytes(plain: Buffer, explicitKey?: Buffer): Buffer {
  const key = fileKey(explicitKey);
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_LEN });
  const ciphertext = Buffer.concat([cipher.update(plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([MAGIC, iv, tag, ciphertext]);
}

/** Decrypt bytes produced by `encryptBytes`. Throws on a non-praxia file or auth failure. */
export function decryptBytes(enc: Buffer, explicitKey?: Buffer): Buffer {
  if (!isEncryptedFile(enc)) {
    throw new Error("not a praxia-encrypted file");
  }
  if (enc.length < HEADER_LEN) {
    throw new Error("praxia-encrypted file is truncated (header incomplete)");
  }
  const key = fileKey(explicitKey);
  const iv = enc.subarray(MAGIC.length, MAGIC.length + IV_LEN);
  const tag = enc.subarray(MAGIC.length + IV_LEN, HEADER_LEN);
  const ciphertext = enc.subarray(HEADER_LEN);
  const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_LEN });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/** Decrypt if encrypted, else return as-is (legacy plaintext migration on read). */
export function decryptIfNeeded(buf: Buffer, explicitKey?: Buffer): Buffer {
  if (isEncryptedFile(buf)) return decryptBytes(buf, explicitKey);
  // Mode strict (opt-in, `PRAXIA_REQUIRE_ENCRYPTED=1`) : plus de passe-plat en clair.
  if (process.env.PRAXIA_REQUIRE_ENCRYPTED === "1") {
    throw new Error("file is not PRXENC1-encrypted (PRAXIA_REQUIRE_ENCRYPTED=1)");
  }
  return buf;
}

/**
 * Read a file that may be encrypted-at-rest and return its UTF-8 text. A legacy
 * plaintext file is read through unchanged (migration on read).
 */
export async function readTextFileMaybeEncrypted(path: string): Promise<string> {
  return decryptIfNeeded(await readFile(path)).toString("utf8");
}

/** Write UTF-8 text encrypted-at-rest (AES-256-GCM). */
export async function writeEncryptedTextFile(path: string, text: string): Promise<void> {
  await writeFile(path, encryptBytes(Buffer.from(text, "utf8")));
}

/** Encrypt an existing (possibly plaintext) file in place. No-op if already encrypted. */
export async function encryptFileInPlace(path: string): Promise<void> {
  const current = await readFile(path);
  if (isEncryptedFile(current)) return;
  await writeFile(path, encryptBytes(current));
}

/** Encrypt the bytes of `sourcePath` at rest into `destPath` (used when storing uploads). */
export async function encryptFileTo(sourcePath: string, destPath: string): Promise<void> {
  await writeFile(destPath, encryptBytes(await readFile(sourcePath)));
}

/**
 * Decrypt an at-rest file (or pass through if legacy plaintext) into a short-lived
 * temp file, invoke `fn` with the plaintext temp path — for external tools (Docling,
 * Tesseract, poppler) that can only read a real file by path — then delete the
 * temp dir (plain `rm`, not a secure wipe). `fn` may write its own cleartext
 * outputs next to the temp file: they are deleted with it.
 * `extension` is appended so extension-based engine routing still works.
 */
export async function withDecryptedTempFile<T>(
  encryptedPath: string,
  extension: string,
  fn: (plaintextTempPath: string) => Promise<T>,
): Promise<T> {
  const plain = decryptIfNeeded(await readFile(encryptedPath));
  const dir = await makePlaintextTempDir();
  const tmpPath = join(dir, `original${extension}`);
  try {
    await writeFile(tmpPath, plain);
    return await fn(tmpPath);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

const PLAINTEXT_TMP_PREFIX = "praxia-dec-";
/** Ancien format sans pid (`praxia-dec-XXXXXX`) : orphelin s'il a plus d'une heure. */
const LEGACY_TMP_MAX_AGE_MS = 60 * 60 * 1000;

/**
 * Short-lived dir (0700) for cleartext derived from client files (decrypted
 * originals, rasterized pages). Named `praxia-dec-<pid>-XXXXXX` so the boot
 * sweep can tell orphans of a dead process from dirs still in use.
 */
export function makePlaintextTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), `${PLAINTEXT_TMP_PREFIX}${process.pid}-`));
}

function isProcessAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM";
  }
}

/**
 * Boot sweep: delete `praxia-dec-*` dirs left in cleartext by a crashed or
 * killed backend (the `finally` never ran). A dir whose owner pid is still
 * alive is kept (another backend, or a test worker, may be using it); legacy
 * pid-less dirs are removed only once older than an hour. Returns the count.
 */
export async function sweepOrphanPlaintextTempDirs(): Promise<number> {
  const root = tmpdir();
  let entries: string[];
  try {
    entries = await readdir(root);
  } catch {
    return 0;
  }
  let removed = 0;
  for (const name of entries) {
    if (!name.startsWith(PLAINTEXT_TMP_PREFIX)) continue;
    const path = join(root, name);
    const pidMatch = /^(\d+)-/.exec(name.slice(PLAINTEXT_TMP_PREFIX.length));
    let orphan: boolean;
    if (pidMatch) {
      orphan = !isProcessAlive(Number.parseInt(pidMatch[1]!, 10));
    } else {
      const info = await stat(path).catch(() => null);
      orphan = info !== null && Date.now() - info.mtimeMs > LEGACY_TMP_MAX_AGE_MS;
    }
    if (!orphan) continue;
    try {
      await rm(path, { recursive: true, force: true });
      removed += 1;
    } catch {
      // best-effort
    }
  }
  return removed;
}
