/**
 * Jeton `legal-api` : émis par le portail, vérifié par le service d'API juridique.
 *
 * ATTENTION : le jeton est SIGNÉ (HMAC-SHA256) mais PAS chiffré. Sa charge utile est lisible par
 * quiconque détient le jeton. Elle ne contient donc AUCUNE donnée personnelle : un sujet opaque
 * (`sub` = `legalSubjectOf`, HMAC de l'identifiant de licence sous la clé « sujet » du portail,
 * non réversible sans elle), l'audience, les dates (`iat`, `exp`) et le plan. Jamais d'email,
 * de nom ni de clé de licence.
 *
 * Format : `pla1.<kid>.<base64url(payloadJson)>.<base64url(hmacSha256(key[kid], "pla1.<kid>.<payloadB64>"))>`.
 * La clé HMAC est partagée entre le portail (émetteur) et l'API (vérificateur) ; rotation par `kid`.
 *
 * Module pur : seule dépendance runtime `zod`, plus `node:crypto` (natif Node). Aucun message
 * d'erreur ne reprend de valeur d'entrée.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const PREFIX = "pla1";
const MAX_TOKEN_LENGTH = 2048;
const MIN_KEY_BYTES = 32;
const HARD_MAX_TTL_SEC = 900;
const MIN_TTL_SEC = 60;
const KID_RE = /^[A-Za-z0-9_-]{1,32}$/;
const B64URL_RE = /^[A-Za-z0-9_-]+$/;

/** Durées configurables (jamais codées en dur côté appelant). */
export const LegalApiTokenConfigSchema = z
  .object({
    ttlSec: z.number().int().min(MIN_TTL_SEC).max(HARD_MAX_TTL_SEC).default(HARD_MAX_TTL_SEC),
    skewSec: z.number().int().min(0).max(300).default(60),
  })
  .strict();
export type LegalApiTokenConfig = z.infer<typeof LegalApiTokenConfigSchema>;

/** Chaîne d'environnement entière stricte (chiffres seuls) ; toute autre chaîne est refusée, jamais NaN. */
const envInt = (schema: z.ZodTypeAny) =>
  z.preprocess((v) => (typeof v === "string" && /^\d{1,15}$/.test(v) ? Number(v) : v), schema);

/** Variante « variables d'environnement » de `LegalApiTokenConfigSchema` (mêmes bornes, valeurs en chaînes). */
export const LegalApiTokenConfigEnvSchema = z
  .object({
    ttlSec: envInt(z.number().int().min(60).max(HARD_MAX_TTL_SEC).default(HARD_MAX_TTL_SEC)),
    skewSec: envInt(z.number().int().min(0).max(300).default(60)),
  })
  .strict();

export interface LegalApiKeyring {
  currentKid: string;
  keys: ReadonlyMap<string, Buffer>;
}

/**
 * Trousseau depuis une variable d'environnement : `kid1:<base64url>,kid2:<base64url>`.
 * Le premier kid est le kid courant (signature) ; tous servent à la vérification. Chaque clé décodée fait
 * au moins 32 octets. Les erreurs ne reprennent jamais le matériel de clé.
 */
export const LegalApiKeyringSchema = z.string().transform((raw, ctx): LegalApiKeyring => {
  const invalid = (): never => {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "invalid_keyring" });
    return z.NEVER;
  };
  const keys = new Map<string, Buffer>();
  let currentKid = "";
  for (const entry of raw.split(",")) {
    const parts = entry.split(":");
    if (parts.length !== 2) return invalid();
    const [kid, b64] = parts as [string, string];
    if (!KID_RE.test(kid) || keys.has(kid) || !B64URL_RE.test(b64)) return invalid();
    const key = Buffer.from(b64, "base64url");
    if (key.length < MIN_KEY_BYTES || key.toString("base64url") !== b64) return invalid();
    if (keys.size === 0) currentKid = kid;
    keys.set(kid, key);
  }
  return { currentKid, keys };
});

/**
 * Charge utile du jeton. Lisible par le porteur (signée, non chiffrée) : aucune donnée personnelle,
 * uniquement un sujet opaque, l'audience, les dates et le plan.
 */
export const LegalApiTokenPayload = z
  .object({
    aud: z.literal("legal-api"),
    sub: z.string().regex(/^[A-Za-z0-9_-]{22}$/),
    iat: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    exp: z.number().int().min(0).max(Number.MAX_SAFE_INTEGER),
    plan: z.string().regex(/^[a-z0-9_-]{1,32}$/),
  })
  .strict();
export type LegalApiTokenPayload = z.infer<typeof LegalApiTokenPayload>;

export type LegalApiTokenFailure =
  | "malformed"
  | "unknown_kid"
  | "bad_mac"
  | "expired"
  | "not_yet_valid"
  | "bad_audience"
  | "ttl_too_long";

export type VerifyLegalApiTokenResult =
  | { ok: true; payload: LegalApiTokenPayload }
  | { ok: false; reason: LegalApiTokenFailure };

/** Sujet opaque stable par licence : base64url(HMAC-SHA256(subjectKey, licenseId))[0..22]. */
export function legalSubjectOf(licenseId: string, subjectKey: Buffer): string {
  if (subjectKey.length < MIN_KEY_BYTES) throw new Error("subject key too short");
  if (licenseId.length === 0) throw new Error("empty license id");
  return createHmac("sha256", subjectKey).update(licenseId).digest("base64url").slice(0, 22);
}

/**
 * Sujet opaque par SIÈGE et par MOIS : base64url(HMAC-SHA256(subjectKey, "v1\0" + abonnement + "\0" + siège + "\0" + mois))[0..22].
 * Par siège : la limite de débit est propre à chaque avocat et une révocation ne touche que lui. Par mois : le
 * pseudonyme change chaque mois, le serveur ne peut pas suivre un siège sur des années. Les séparateurs `\0` excluent
 * toute collision entre (abonnement, siège) voisins ; les entrées sont validées, jamais reprises dans une erreur.
 */
export function legalSeatSubjectOf(input: { subscriptionId: string; seat: number; month: string }, subjectKey: Buffer): string {
  if (subjectKey.length < MIN_KEY_BYTES) throw new Error("subject key too short");
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(input.subscriptionId)) throw new Error("invalid subscription id");
  if (!Number.isSafeInteger(input.seat) || input.seat < 1) throw new Error("invalid seat");
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(input.month)) throw new Error("invalid month");
  return createHmac("sha256", subjectKey)
    .update(`v1\0${input.subscriptionId}\0${input.seat}\0${input.month}`)
    .digest("base64url")
    .slice(0, 22);
}
function mac(key: Buffer, head: string): Buffer {
  return createHmac("sha256", key).update(head).digest();
}

export function signLegalApiToken(
  p: Omit<LegalApiTokenPayload, "aud">,
  keys: { kid: string; key: Buffer },
  maxTtlSec = HARD_MAX_TTL_SEC,
): string {
  if (!KID_RE.test(keys.kid)) throw new Error("invalid kid");
  if (keys.key.length < MIN_KEY_BYTES) throw new Error("key too short");
  if (!Number.isInteger(maxTtlSec) || maxTtlSec < MIN_TTL_SEC || maxTtlSec > HARD_MAX_TTL_SEC) {
    throw new Error("invalid max ttl");
  }
  const parsed = LegalApiTokenPayload.safeParse({
    aud: "legal-api",
    sub: p.sub,
    iat: p.iat,
    exp: p.exp,
    plan: p.plan,
  });
  if (!parsed.success) throw new Error("invalid payload");
  const { iat, exp } = parsed.data;
  if (exp <= iat || exp - iat > maxTtlSec) throw new Error("invalid ttl");
  const payloadB64 = Buffer.from(JSON.stringify(parsed.data), "utf8").toString("base64url");
  const head = `${PREFIX}.${keys.kid}.${payloadB64}`;
  return `${head}.${mac(keys.key, head).toString("base64url")}`;
}

const fail = (reason: LegalApiTokenFailure): { ok: false; reason: LegalApiTokenFailure } => ({ ok: false, reason });

export function verifyLegalApiToken(
  token: string,
  keys: ReadonlyMap<string, Buffer>,
  nowSec: number,
  skewSec = 60,
  maxTtlSec = HARD_MAX_TTL_SEC,
): VerifyLegalApiTokenResult {
  // Paramètres de configuration : toute valeur invalide est une erreur de programmation (jamais acceptée).
  if (!Number.isSafeInteger(nowSec) || nowSec < 0) throw new Error("invalid nowSec (seconds, integer >= 0)");
  if (!Number.isInteger(skewSec) || skewSec < 0 || skewSec > 300) throw new Error("invalid skewSec");
  if (!Number.isInteger(maxTtlSec) || maxTtlSec < MIN_TTL_SEC || maxTtlSec > HARD_MAX_TTL_SEC) throw new Error("invalid maxTtlSec");
  if (typeof token !== "string" || token.length === 0 || token.length > MAX_TOKEN_LENGTH) return fail("malformed");
  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== PREFIX) return fail("malformed");
  const [, kid, payloadB64, macB64] = parts as [string, string, string, string];
  if (!KID_RE.test(kid) || !B64URL_RE.test(payloadB64) || !B64URL_RE.test(macB64)) return fail("malformed");
  const payloadBuf = Buffer.from(payloadB64, "base64url");
  if (payloadBuf.toString("base64url") !== payloadB64) return fail("malformed");

  const key = keys.get(kid);
  if (!key || key.length < MIN_KEY_BYTES) return fail("unknown_kid");

  const expected = mac(key, `${PREFIX}.${kid}.${payloadB64}`);
  const received = Buffer.from(macB64, "base64url");
  if (received.length !== expected.length || received.toString("base64url") !== macB64) return fail("bad_mac");
  if (!timingSafeEqual(received, expected)) return fail("bad_mac");

  let raw: unknown;
  try {
    raw = JSON.parse(payloadBuf.toString("utf8"));
  } catch {
    return fail("malformed");
  }
  const parsed = LegalApiTokenPayload.safeParse(raw);
  if (!parsed.success) {
    const aud = typeof raw === "object" && raw !== null ? (raw as { aud?: unknown }).aud : undefined;
    return fail(aud !== undefined && aud !== "legal-api" ? "bad_audience" : "malformed");
  }
  const { iat, exp } = parsed.data;

  if (exp <= iat) return fail("malformed");
  if (exp - iat > maxTtlSec) return fail("ttl_too_long");
  if (iat > nowSec + skewSec) return fail("not_yet_valid");
  if (nowSec > exp + skewSec) return fail("expired");
  return { ok: true, payload: parsed.data };
}
