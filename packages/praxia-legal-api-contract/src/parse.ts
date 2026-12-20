import type { ZodError, ZodTypeAny, z } from "zod";
import type { ApiErrorV1 } from "./v1.js";

export interface SanitizedIssue {
  code: string;
  path: (string | number)[];
}

/**
 * Ne garde de chaque erreur zod que son code et son chemin : ni message, ni valeur reçue, ni nom de clé
 * inconnue (`keys`) ne sont conservés, pour ne jamais faire écho à l'entrée.
 */
export function sanitizeIssues(error: ZodError): SanitizedIssue[] {
  return error.issues.map((issue) => ({
    // zod 3 signale un littéral absent par `invalid_literal` (received undefined) : on le ramène à
    // `invalid_type`, pour que « absent » et « valeur autre » restent distinguables sans garder la valeur.
    code: issue.code === "invalid_literal" && issue.received === undefined ? "invalid_type" : issue.code,
    path: [...issue.path],
  }));
}

/**
 * `unsupported_jurisdiction` quand une valeur autre que `FR` est donnée (`invalid_literal` sur `jurisdiction`) ;
 * une juridiction absente (`invalid_type`) reste `invalid_request`.
 */
export function errorCodeOf(issues: readonly SanitizedIssue[]): ApiErrorV1["error"] {
  return issues.some((i) => i.code === "invalid_literal" && i.path.length === 1 && i.path[0] === "jurisdiction")
    ? "unsupported_jurisdiction"
    : "invalid_request";
}

export type ParseV1Result<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiErrorV1; issues: SanitizedIssue[] };

/** Valide `input` ; en cas d'échec, ne renvoie que le code d'erreur v1 et des diagnostics sans écho. */
export function parseV1<S extends ZodTypeAny>(schema: S, input: unknown): ParseV1Result<z.infer<S>> {
  const result = schema.safeParse(input);
  if (result.success) return { ok: true, data: result.data as z.infer<S> };
  const issues = sanitizeIssues(result.error);
  return { ok: false, error: { error: errorCodeOf(issues) }, issues };
}
