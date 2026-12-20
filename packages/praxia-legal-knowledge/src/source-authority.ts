// packages/praxia-legal-knowledge/src/source-authority.ts
/**
 * Tier d'autorité d'une source juridique (0 = plus haute autorité).
 * Discriminateur clé contre le DRM : sur le pack FR, le bruit qui « ressemble »
 * lexicalement à la requête est massivement du `regulation` (décrets/arrêtés,
 * 598k/871k chunks) ; les articles de Code/loi sont du `statute`. Classer
 * `statute` avant `regulation` vire ce bruit du haut du classement.
 * Affinage : une citation « Arrêté … » est rétrogradée même si `sourceKind`
 * la dit `statute` (données pack imparfaites observées).
 */
const TIER_BY_KIND: Record<string, number> = {
  statute: 0,
  constit: 0,
  convention: 1,
  case_law: 2,
  administrative_guidance: 3,
  regulation: 3,
};

const DEMOTED_CITATION = /^\s*(arr[êe]t[ée]|d[ée]cret|ordonnance)(?!\w)/i;

export function sourceAuthorityTier(input: {
  sourceKind?: string | null;
  citation?: string | null;
}): number {
  const base = input.sourceKind != null ? (TIER_BY_KIND[input.sourceKind] ?? 4) : 4;
  if (input.citation != null && DEMOTED_CITATION.test(input.citation)) {
    return Math.max(base, 3);
  }
  return base;
}
