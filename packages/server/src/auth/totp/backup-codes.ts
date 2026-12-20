// Backup codes : 10 codes one-shot, stockés HASHÉS en DB. Si l'utilisateur
// perd son téléphone, il en utilise un (puis on le marque comme consumé).
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

const DEFAULT_COUNT = 10;
const CODE_BYTES = 5; // → 10 chars hex

export interface BackupCode {
  /** Code en clair pour affichage à l'utilisateur lors de la génération. */
  code: string;
  /** Hash SHA-256 à stocker en DB. */
  hash: string;
}

export function generateBackupCodes(count = DEFAULT_COUNT): BackupCode[] {
  const codes: BackupCode[] = [];
  for (let i = 0; i < count; i++) {
    const code = randomBytes(CODE_BYTES).toString("hex");
    codes.push({ code, hash: sha256Hex(code) });
  }
  return codes;
}

export function verifyBackupCode(code: string, candidateHashes: readonly string[]): { matched: false } | { matched: true; hashUsed: string } {
  const want = sha256Hex(code);
  const wantBuf = Buffer.from(want, "hex");
  for (const h of candidateHashes) {
    const hBuf = Buffer.from(h, "hex");
    if (hBuf.length === wantBuf.length && timingSafeEqual(hBuf, wantBuf)) {
      return { matched: true, hashUsed: h };
    }
  }
  return { matched: false };
}

function sha256Hex(s: string): string {
  return createHash("sha256").update(s, "utf-8").digest("hex");
}
