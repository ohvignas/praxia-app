import { createDecipheriv, hkdfSync } from "node:crypto";

const MAGIC = Buffer.from("PRXENC1\0", "latin1");
const IV_LEN = 12;
const TAG_LEN = 16;
const HEADER_LEN = MAGIC.length + IV_LEN + TAG_LEN;

function fileKey(): Buffer {
  const keyHex = process.env.PRAXIA_DB_KEY?.trim();
  if (!keyHex || keyHex.length !== 64) {
    throw new Error("PRAXIA_DB_KEY manquante ou invalide.");
  }
  const master = Buffer.from(keyHex, "hex");
  return Buffer.from(
    hkdfSync("sha256", master, Buffer.alloc(0), Buffer.from("praxia-file-at-rest-v1"), 32),
  );
}

function isEncryptedFile(buf: Buffer): boolean {
  return buf.length >= MAGIC.length && buf.subarray(0, MAGIC.length).equals(MAGIC);
}

function decryptBytes(enc: Buffer): Buffer {
  const key = fileKey();
  const iv = enc.subarray(MAGIC.length, MAGIC.length + IV_LEN);
  const tag = enc.subarray(MAGIC.length + IV_LEN, HEADER_LEN);
  const ciphertext = enc.subarray(HEADER_LEN);
  const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_LEN });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

export function decryptIfNeeded(buf: Buffer): Buffer {
  return isEncryptedFile(buf) ? decryptBytes(buf) : buf;
}
