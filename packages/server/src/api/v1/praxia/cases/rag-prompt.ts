import type { PraxiaEvidenceHit } from "./document-model.js";

// Neutralize prompt-structure delimiters in untrusted document text so a poisoned
// uploaded document cannot forge a tag/instruction (prompt injection).
export function sanitizeForPrompt(text: string): string {
  return text.replace(/</g, "‹").replace(/>/g, "›");
}

export function buildRagPrompt(hits: PraxiaEvidenceHit[]): string {
  if (hits.length === 0) return "";

  const lines = [
    "Outil Praxia utilise: searchCaseDocuments.",
    "Extraits locaux du dossier client. Reponds uniquement avec les informations appuyees par ces extraits quand la question porte sur le dossier.",
    "Si les extraits ne suffisent pas, dis clairement ce qui manque.",
    "Citation obligatoire: [source, page].",
  ];

  for (const hit of hits) {
    const label = sanitizeForPrompt(hit.sourceLabel);
    const citation = hit.pageRange ? `[${label}, ${sanitizeForPrompt(hit.pageRange)}]` : `[${label}]`;
    lines.push(`${citation}\n${sanitizeForPrompt(hit.snippet)}`);
  }

  return lines.join("\n\n");
}
