/**
 * Enregistrement de journal de l'API juridique : AUCUN contenu.
 *
 * Contrainte du plan : le serveur n'a pas de mémoire du contenu des requêtes ni des réponses. Un journal
 * ne porte que des compteurs, la latence, les codes d'erreur, la version servie, et deux empreintes
 * HMAC (requête, licence) sous une clé de journal propre au service : sans cette clé, ni la requête
 * ni la licence ne se retrouvent depuis le journal.
 *
 * Module pur : `zod` et `node:crypto` (natif). Aucune E/S, aucune horloge. Aucune erreur ne reprend
 * de valeur d'entrée.
 */
import { createHmac } from "node:crypto";
import { z } from "zod";
import { LegalApiTokenPayload } from "./token.js";
import { ApiErrorCode } from "./v1.js";

const MIN_LOG_KEY_BYTES = 32;

export const LegalApiLogRecordV1 = z
  .object({
    route: z.enum(["search", "get", "links", "status", "healthz", "resolve"]),
    status: z.number().int().min(100).max(599),
    durationMs: z.number().int().min(0).max(600_000),
    /** HMAC-SHA256(logKey, "q\0" + texte de la requête) en hexadécimal, jamais le texte. */
    querySha256: z.string().regex(/^[a-f0-9]{64}$/).nullable(),
    /** base64url(HMAC-SHA256(logKey, "l\0" + sub))[0..22], jamais l'email, le nom ni la clé de licence. */
    licenseIdHash: z.string().regex(/^[A-Za-z0-9_-]{22}$/).nullable(),
    resultCount: z.number().int().min(0).nullable(),
    baseVersion: z.string().regex(/^[A-Za-z0-9._:-]{1,64}$/).nullable(),
    errorCode: ApiErrorCode.nullable(),
  })
  .strict()
  // Un code d'erreur n'accompagne qu'une réponse en erreur (status >= 400).
  .superRefine((r, ctx) => {
    if (r.errorCode !== null && r.status < 400) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["errorCode"], message: "errorCode requires status >= 400" });
    }
  });
export type LegalApiLogRecordV1 = z.infer<typeof LegalApiLogRecordV1>;

export interface LogRequestInput {
  route: LegalApiLogRecordV1["route"];
  status: number;
  durationMs: number;
  /** `search` : texte de la requête ; `get`/`links` : forme sérialisée des identifiants ; `null` pour `status`/`healthz`. */
  queryText: string | null;
  resultCount: number | null;
  baseVersion: string | null;
  errorCode: ApiErrorCode | null;
}

function hmac(key: Buffer, domain: string, text: string): Buffer {
  return createHmac("sha256", key).update(`${domain}\0${text}`).digest();
}

/**
 * Construit l'enregistrement champ par champ (jamais de spread de l'entrée), puis le valide.
 * `durationMs` est arrondi (Math.round) puis borné à 0..600000 ; `status` reste strict.
 * Cette fonction peut lever : l'appelant doit envelopper la journalisation dans un try/catch pour
 * qu'un échec de journal ne fasse jamais échouer une requête.
 */
export function buildLogRecord(
  request: LogRequestInput,
  license: { sub: string } | null,
  logKey: Buffer,
): LegalApiLogRecordV1 {
  if (logKey.length < MIN_LOG_KEY_BYTES) throw new Error("log key too short");
  // Le sujet doit être celui du jeton (22 base64url, opaque), jamais un email ni un identifiant brut.
  if (license !== null && !LegalApiTokenPayload.shape.sub.safeParse(license.sub).success) {
    throw new Error("invalid license subject");
  }
  const candidate = {
    route: request.route,
    status: request.status,
    durationMs: Number.isFinite(request.durationMs) ? Math.min(600_000, Math.max(0, Math.round(request.durationMs))) : request.durationMs,
    querySha256: request.queryText === null ? null : hmac(logKey, "q", request.queryText).toString("hex"),
    licenseIdHash: license === null ? null : hmac(logKey, "l", license.sub).toString("base64url").slice(0, 22),
    resultCount: request.resultCount,
    baseVersion: request.baseVersion,
    errorCode: request.errorCode,
  };
  const parsed = LegalApiLogRecordV1.safeParse(candidate);
  if (!parsed.success) throw new Error("invalid log record");
  return parsed.data;
}
