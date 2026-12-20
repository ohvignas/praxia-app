import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";

const MAGIC = Buffer.from("PXE1"); // Praxia Encrypted v1
const IV_LEN = 12;
const TAG_LEN = 16;

export async function writeEncryptedFile(path: string, plaintext: Buffer, key: Buffer | Uint8Array): Promise<void> {
  const iv = randomBytes(IV_LEN);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_LEN });
  const enc = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();
  await writeFile(path, Buffer.concat([MAGIC, iv, tag, enc]), { mode: 0o600 });
}

export async function readEncryptedFile(path: string, key: Buffer | Uint8Array): Promise<Buffer> {
  const blob = await readFile(path);
  if (!blob.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("encrypted-file: bad magic header");
  const iv = blob.subarray(MAGIC.length, MAGIC.length + IV_LEN);
  const tag = blob.subarray(MAGIC.length + IV_LEN, MAGIC.length + IV_LEN + TAG_LEN);
  const enc = blob.subarray(MAGIC.length + IV_LEN + TAG_LEN);
  const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: TAG_LEN });
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]);
}
