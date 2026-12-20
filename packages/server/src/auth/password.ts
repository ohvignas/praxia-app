// Hashing mot de passe via scrypt (Node built-in, pas de dep native).
//
// Format hash : `scrypt$N$r$p$saltB64$hashB64`
// Paramètres : N=2^15 (32768), r=8, p=1, hashLen=64
// → ~100ms par hash sur CPU récent, équivalent bcrypt cost ~12.
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

const SCRYPT_N = 32_768;
const SCRYPT_R = 8;
const SCRYPT_P = 1;
const HASH_LEN = 64;
const SALT_LEN = 16;

export function hashPassword(password: string): string {
  if (password.length === 0) throw new Error("[auth] empty password");
  const salt = randomBytes(SALT_LEN);
  const hash = scryptSync(password, salt, HASH_LEN, { N: SCRYPT_N, r: SCRYPT_R, p: SCRYPT_P, maxmem: 64 * 1024 * 1024 });
  return `scrypt$${SCRYPT_N}$${SCRYPT_R}$${SCRYPT_P}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export function verifyPassword(password: string, encoded: string): boolean {
  try {
    const parts = encoded.split("$");
    if (parts.length !== 6 || parts[0] !== "scrypt") return false;
    const N = Number.parseInt(parts[1]!, 10);
    const r = Number.parseInt(parts[2]!, 10);
    const p = Number.parseInt(parts[3]!, 10);
    const salt = Buffer.from(parts[4]!, "base64");
    const expected = Buffer.from(parts[5]!, "base64");
    if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) return false;
    const got = scryptSync(password, salt, expected.length, { N, r, p, maxmem: 64 * 1024 * 1024 });
    if (got.length !== expected.length) return false;
    return timingSafeEqual(got, expected);
  } catch {
    return false;
  }
}
