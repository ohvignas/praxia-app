// TOTP RFC 6238 — pure node:crypto (HMAC-SHA1), pas de dep.
//
// Spec : T = floor(now/30), HMAC-SHA1(secret, T) → 4-byte dynamic truncation
// → modulo 10^6 → token 6 digits. Window=1 = on accepte T-1, T, T+1 pour
// tolérer le drift d'horloge client.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

const DIGITS = 6;
const PERIOD_SECONDS = 30;
const ALGORITHM = "sha1";

/** Base32 RFC 4648 alphabet (sans padding). */
const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function generateSecret(byteLength = 20): string {
  return toBase32(randomBytes(byteLength));
}

export interface GenerateOptions {
  /** Timestamp Unix s. Défaut Date.now()/1000. */
  now?: number;
  /** Période. Défaut 30s. */
  period?: number;
}

export function generateTotp(secretBase32: string, opts: GenerateOptions = {}): string {
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const period = opts.period ?? PERIOD_SECONDS;
  const counter = Math.floor(now / period);
  return hotp(fromBase32(secretBase32), counter);
}

export interface VerifyOptions extends GenerateOptions {
  /** Tolérance ±N périodes. Défaut 1 (= 30s avant + 30s après). */
  window?: number;
}

export function verifyTotp(secretBase32: string, token: string, opts: VerifyOptions = {}): boolean {
  if (!/^\d{6}$/.test(token)) return false;
  const now = opts.now ?? Math.floor(Date.now() / 1000);
  const period = opts.period ?? PERIOD_SECONDS;
  const window = opts.window ?? 1;
  const baseCounter = Math.floor(now / period);
  const secretBytes = fromBase32(secretBase32);
  for (let offset = -window; offset <= window; offset++) {
    const candidate = hotp(secretBytes, baseCounter + offset);
    const a = Buffer.from(candidate, "utf-8");
    const b = Buffer.from(token, "utf-8");
    if (a.length === b.length && timingSafeEqual(a, b)) return true;
  }
  return false;
}

/** Génère un URI otpauth:// utilisable directement par un QR generator client. */
export function enrollUri(args: {
  secretBase32: string;
  accountName: string;
  issuer: string;
}): string {
  const label = encodeURIComponent(`${args.issuer}:${args.accountName}`);
  const params = new URLSearchParams({
    secret: args.secretBase32,
    issuer: args.issuer,
    algorithm: "SHA1",
    digits: String(DIGITS),
    period: String(PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

function hotp(secret: Buffer, counter: number): string {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const hmac = createHmac(ALGORITHM, secret).update(buf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code =
    ((hmac.readUInt32BE(offset) & 0x7f_ff_ff_ff) % 10 ** DIGITS).toString().padStart(DIGITS, "0");
  return code;
}

function toBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = "";
  for (const b of buf) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET.charAt((value >>> (bits - 5)) & 0x1f);
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET.charAt((value << (5 - bits)) & 0x1f);
  }
  return out;
}

function fromBase32(s: string): Buffer {
  const clean = s.toUpperCase().replace(/=+$/g, "").replace(/\s+/g, "");
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const c of clean) {
    const idx = BASE32_ALPHABET.indexOf(c);
    if (idx === -1) throw new Error(`[totp] invalid base32 char: ${c}`);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}
