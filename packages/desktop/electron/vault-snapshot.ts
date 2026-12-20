import { unlinkSync, existsSync } from "node:fs";
import { openEncryptedDb } from "@praxia/storage";

export interface SnapshotOptions {
  /** Absolute path to the source SQLCipher DB. */
  srcPath: string;
  /** 64-char hex key used to open the source (and to encrypt the snapshot). */
  keyHex: string;
  /** Destination path — overwritten if it exists. */
  destPath: string;
}

/**
 * Creates a consistent, encrypted snapshot of a SQLCipher DB using VACUUM INTO.
 *
 * VACUUM INTO copies the live DB into a new file using the same page-level
 * encryption as the source (SQLite3MultipleCiphers preserves the cipher
 * config across VACUUM INTO). The result is readable with the same key and is
 * never written as plaintext.
 *
 * Note: `sqlcipher_export` is not available in SQLite3MultipleCiphers (it is a
 * SQLCipher-only extension). `.backup()` is not usable across cipher-vs-plain
 * connections. VACUUM INTO is the correct mechanism here.
 */
export async function snapshotEncryptedDb(opts: SnapshotOptions): Promise<void> {
  const { srcPath, keyHex, destPath } = opts;

  // Remove stale destination so VACUUM INTO starts fresh.
  if (existsSync(destPath)) {
    unlinkSync(destPath);
  }

  const db = openEncryptedDb({
    path: srcPath,
    key: Buffer.from(keyHex, "hex"),
    readonly: true,
  });

  try {
    // VACUUM INTO creates a new, compacted copy of the DB.
    // Because the source connection is opened with SQLCipher, the output file
    // inherits the same cipher and key — verified empirically via byte-header
    // check (first 16 bytes are NOT the plaintext "SQLite format 3\0" magic).
    db.exec(`VACUUM INTO '${destPath.replace(/'/g, "''")}'`);
  } finally {
    db.close();
  }
}
