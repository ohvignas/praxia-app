/**
 * Éléments masqués d'une réponse de l'assistant (cf. serveur `agent/citation-mask-stream.ts`).
 * Le serveur remplace dans le flux tout article, chiffre ou arrêt non retrouvé dans les extraits
 * de la bibliothèque par « [non trouvé dans la bibliothèque] » (le texte enregistré, la copie et
 * les exports sont donc déjà masqués) et n'attache que des COMPTES à `metadata.custom.citationCheck`.
 */

export interface MaskedCounts {
  article: number;
  chiffre: number;
  jurisprudence: number;
}

const KINDS = ["article", "chiffre", "jurisprudence"] as const;

/** Comptes d'éléments masqués, ou null s'il n'y en a pas (absent, invalide ou tout à zéro). */
export function readMaskedCounts(metadata: unknown): MaskedCounts | null {
  if (!metadata || typeof metadata !== "object") return null;
  const custom = (metadata as { custom?: unknown }).custom;
  if (!custom || typeof custom !== "object") return null;
  const check = (custom as { citationCheck?: unknown }).citationCheck;
  if (!check || typeof check !== "object") return null;
  const masked = (check as { masked?: unknown }).masked;
  if (!masked || typeof masked !== "object") return null;
  const out: MaskedCounts = { article: 0, chiffre: 0, jurisprudence: 0 };
  for (const k of KINDS) {
    const v = (masked as Record<string, unknown>)[k];
    if (typeof v === "number" && Number.isFinite(v) && v > 0) out[k] = Math.floor(v);
  }
  return out.article + out.chiffre + out.jurisprudence > 0 ? out : null;
}
