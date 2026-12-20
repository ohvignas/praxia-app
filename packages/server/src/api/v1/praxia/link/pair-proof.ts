import { createHmac, timingSafeEqual } from "node:crypto";

export interface LicenseKeyPayload {
  readonly v: 1;
  readonly email: string;
  readonly sub: string;
  readonly seat: number;
  readonly iat: number;
}

const KEY_PREFIX = "lic_";

function isLicenseKeyPayload(value: unknown): value is LicenseKeyPayload {
  if (typeof value !== "object" || value === null) return false;
  const item = value as Record<string, unknown>;
  return (
    item.v === 1 &&
    typeof item.email === "string" &&
    item.email.length > 0 &&
    typeof item.sub === "string" &&
    item.sub.length > 0 &&
    typeof item.seat === "number" &&
    Number.isSafeInteger(item.seat) &&
    item.seat >= 1 &&
    Number.isSafeInteger(item.iat)
  );
}

/** Parse `lic_<base64url>.<sig>` payload (signature not verified here). */
export function parseLicenseKey(key: string): LicenseKeyPayload | null {
  if (!key.startsWith(KEY_PREFIX)) return null;
  const parts = key.slice(KEY_PREFIX.length).split(".");
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;
  try {
    const parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as unknown;
    return isLicenseKeyPayload(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function pairProofMessage(sub: string, seat: number, deviceId: string, nonce: string): string {
  return `${sub}:${seat}:${deviceId}:${nonce}`;
}

function computePairProof(licenseKey: string, sub: string, seat: number, deviceId: string, nonce: string): string {
  return createHmac("sha256", licenseKey)
    .update(pairProofMessage(sub, seat, deviceId, nonce))
    .digest("base64url");
}

function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  if (bufA.length === 0) return false;
  return timingSafeEqual(bufA, bufB);
}

export function buildPairProof(input: {
  licenseKey: string;
  deviceId: string;
  nonce: string;
}): { sub: string; seat: number; proof: string } {
  const payload = parseLicenseKey(input.licenseKey);
  if (!payload) throw new Error("invalid_license");
  return {
    sub: payload.sub,
    seat: payload.seat,
    proof: computePairProof(input.licenseKey, payload.sub, payload.seat, input.deviceId, input.nonce),
  };
}

export function verifyPairProof(input: {
  hostLicenseKey: string;
  clientSub: string;
  clientSeat: number;
  deviceId: string;
  nonce: string;
  proof: string;
}): "strong" | "weak" | null {
  const hostPayload = parseLicenseKey(input.hostLicenseKey);
  if (!hostPayload) return null;
  if (hostPayload.sub !== input.clientSub) return null;

  const expected = computePairProof(
    input.hostLicenseKey,
    input.clientSub,
    input.clientSeat,
    input.deviceId,
    input.nonce,
  );
  if (timingSafeStringEqual(expected, input.proof)) {
    return "strong";
  }

  if (input.proof.length >= 16) {
    return "weak";
  }

  return null;
}
