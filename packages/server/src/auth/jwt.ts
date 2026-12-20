// JWT HS256 minimal (pas de dep) — sign + verify avec HMAC-SHA256.
//
// Choix du signing : HMAC HS256 partagé avec une clé serveur (stockée dans
// la Keychain via @praxia/auth en prod). Pour Mode Server multi-instance,
// rotater la clé via redéploiement coupe toutes les sessions ; pour des
// déploiements >2 nodes, basculer sur RS256 dans une V2.
import { createHmac, timingSafeEqual } from "node:crypto";

import type { JwtPayload, Role } from "./types.js";

const HEADER_B64 = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));

export const DEFAULT_TTL_SECONDS = 24 * 60 * 60;

export interface SignJwtInput {
  userId: number;
  cabinetId: string;
  role: Role;
  ttlSeconds?: number;
  /** Permet de fixer iat (utile en test). Sinon Date.now(). */
  iat?: number;
}

export function signJwt(secret: string | Buffer, input: SignJwtInput): string {
  const iat = input.iat ?? Math.floor(Date.now() / 1000);
  const exp = iat + (input.ttlSeconds ?? DEFAULT_TTL_SECONDS);
  const payload: JwtPayload = {
    sub: input.userId,
    cabinet_id: input.cabinetId,
    role: input.role,
    iat,
    exp,
  };
  const payloadB64 = b64url(JSON.stringify(payload));
  const sig = sign(secret, `${HEADER_B64}.${payloadB64}`);
  return `${HEADER_B64}.${payloadB64}.${sig}`;
}

export type VerifyResult =
  | { ok: true; payload: JwtPayload }
  | { ok: false; reason: "malformed" | "bad_signature" | "expired" | "future" };

export function verifyJwt(secret: string | Buffer, token: string, now?: number): VerifyResult {
  const parts = token.split(".");
  if (parts.length !== 3) return { ok: false, reason: "malformed" };
  const [h, p, s] = parts;
  if (h !== HEADER_B64) return { ok: false, reason: "malformed" };
  const expected = sign(secret, `${h}.${p!}`);
  const a = Buffer.from(expected, "utf-8");
  const b = Buffer.from(s!, "utf-8");
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: "bad_signature" };
  let payload: JwtPayload;
  try {
    payload = JSON.parse(Buffer.from(p!, "base64url").toString("utf-8")) as JwtPayload;
  } catch {
    return { ok: false, reason: "malformed" };
  }
  const nowS = now ?? Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== "number" || nowS >= payload.exp) return { ok: false, reason: "expired" };
  if (typeof payload.iat !== "number" || payload.iat > nowS + 30) return { ok: false, reason: "future" };
  return { ok: true, payload };
}

function sign(secret: string | Buffer, data: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

function b64url(s: string): string {
  return Buffer.from(s, "utf-8").toString("base64url");
}
