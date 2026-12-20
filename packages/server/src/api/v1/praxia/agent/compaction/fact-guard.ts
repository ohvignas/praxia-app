// Extrait les faits saillants a ne jamais perdre dans un resume juridique :
// montants, dates, references/articles. Volontairement haute-precision (pas de
// noms propres, trop bruites). Sert de filet : ce que le modele omet est re-injecte.

/**
 * Extrait les faits saillants (montants, dates, references) d un texte juridique.
 * Haute-precision : seuls les patterns numeriques et references normalisees sont captures.
 */
export function extractSalientFacts(text: string): string[] {
  const facts = new Set<string>();
  const add = (s: string): void => {
    const t = s.trim();
    if (t.length > 1) facts.add(t);
  };

  // Montants : 4500 EUR, 4 500,00 EUR, 1 200 euros, 4500 $, USD
  // Ordre : euros? avant EUR sinon EUR matche le prefixe "eur" de "euros"
  for (const m of text.matchAll(/\d[\d .,]*\s*(?:€|euros?|EUR|\$|USD)/gi)) {
    add(m[0]);
  }

  // Dates numeriques : 12/03/2026, 12.03.2026, 12-03-2026 (tiret en fin de classe)
  for (const m of text.matchAll(/\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b/g)) {
    add(m[0]);
  }

  // Dates ISO : 2026-03-12
  for (const m of text.matchAll(/\b\d{4}-\d{2}-\d{2}\b/g)) {
    add(m[0]);
  }

  // Dates textuelles FR : 12 mars 2026
  for (const m of text.matchAll(
    /\b\d{1,2}\s+(?:janvier|f[eé]vrier|mars|avril|mai|juin|juillet|ao[uû]t|septembre|octobre|novembre|d[eé]cembre)\s+\d{4}\b/gi,
  )) {
    add(m[0]);
  }

  // References numerotees : RG 24/0190, n° 12-345, no 12. On EXIGE des chiffres
  // apres le marqueur, sinon un "no" nu capturerait "Notre"/"Nous"/"note".
  for (const m of text.matchAll(/\b(?:RG|n[°ºo])\s?°?\s?\d[\w./-]*/gi)) {
    add(m[0]);
  }
  // Articles de loi : art. 700, article L1234-1, art L. 132-1 (prefixe L/R/D optionnel).
  // Le \s+ apres le marqueur evite de capturer "artisan", "partie", etc.
  for (const m of text.matchAll(/\b(?:articles?|art\.?)\s+[LRD]?\.?\s?\d[\w./-]*/gi)) {
    add(m[0]);
  }

  return [...facts];
}

const SUMMARY_CUT = "\n(Résumé coupé : il dépassait la place disponible.)";
const leftOut = (n: number): string => `\n(${n} autres montants, dates ou références non repris, faute de place.)`;

/**
 * Re-injecte en annexe verbatim les faits du source absents du resume (substring exact).
 * Retourne le resume inchange si tous les faits sont presents.
 * Ne fait rien si le resume est vide (le modele n a rien produit).
 * `maxChars` borne le tout ; ce qui n'entre pas est compte dans le texte, jamais omis en silence.
 */
export function ensureFactsPreserved(
  summary: string,
  sourceTexts: ReadonlyArray<string>,
  maxChars: number = Infinity,
): string {
  // Garde-fou : pas de fabrication sur resume vide
  if (summary.trim().length === 0) return summary;
  if (summary.length > maxChars) {
    const room = summary.slice(0, Math.max(0, maxChars - SUMMARY_CUT.length));
    return `${room.slice(0, Math.max(room.lastIndexOf("\n"), Math.floor(room.length / 2)))}${SUMMARY_CUT}`;
  }

  const facts = extractSalientFacts(sourceTexts.join("\n"));
  const missing = facts.filter((f) => !summary.includes(f));
  if (missing.length === 0) return summary;

  let out = `${summary}\n\n## Faits bruts (preserves)`;
  for (const [i, fact] of missing.entries()) {
    const rest = i < missing.length - 1 ? leftOut(missing.length - i - 1).length : 0;
    if (out.length + fact.length + 3 + rest > maxChars) return `${out}${leftOut(missing.length - i)}`;
    out += `\n- ${fact}`;
  }
  return out;
}
