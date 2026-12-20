import type { PraxiaDocumentChunk } from "./document-model.js";

/**
 * Préfixe de contexte SANS LLM (titre doc + chemin de section) — améliore le retrieval
 * (le texte indexé/embeddé porte d'où il vient) à coût nul. Cf. contextual retrieval « lite ».
 *
 * Séparateur U+203A (›) entre titre et sections.
 */
export function cheapContextPrefix(input: {
  docTitle: string;
  headingPath?: readonly string[];
}): string {
  if (!input.docTitle) return "";
  const path = (input.headingPath ?? []).filter(Boolean);
  const parts = [input.docTitle, ...path];
  return `[${parts.join(" › ")}] `;
}

/**
 * Applique le préfixe au texte INDEXÉ (indexText) seulement ; le texte affiché reste intact.
 * Si le chunk n'a pas de titre doc, il est retourné inchangé.
 */
export function applyCheapContext(
  docTitle: string,
  chunks: PraxiaDocumentChunk[],
): PraxiaDocumentChunk[] {
  return chunks.map((c) => {
    const prefix = cheapContextPrefix({ docTitle, headingPath: c.headingPath });
    return prefix ? { ...c, indexText: `${prefix}${c.indexText ?? c.text}` } : c;
  });
}
