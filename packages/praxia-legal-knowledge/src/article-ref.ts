/**
 * Détecte des références d'article (« L1234-1 », « L. 1234-1 », « R5124-1 »,
 * « D. 8222-5 ») dans une requête en langage naturel et les normalise (lettre
 * majuscule, sans point ni espace : « L1234-1 »). Le tokenizer FTS casse ces
 * numéros (drop des tokens < 3 caractères, « L » jeté) → un lookup direct par
 * `articleNumber`/`citation` les retrouve là où le MATCH FTS échoue.
 */
// eslint-disable-next-line security/detect-unsafe-regex -- \b anchors prevent runaway backtracking; segments are \d+ separated by a single char
const ARTICLE_REF = /\b([LRD])\.?\s?(\d+(?:[-\s]\d+)*)\b/gi;

export function parseArticleRefs(query: string): string[] {
  const out: string[] = [];
  for (const match of query.matchAll(ARTICLE_REF)) {
    // Groups 1 and 2 are always defined when the regex matches.
    const letter = match[1]!.toUpperCase();
    const digits = match[2]!.replace(/\s+/g, "-");
    const ref = `${letter}${digits}`;
    if (!out.includes(ref)) out.push(ref);
  }
  return out;
}
