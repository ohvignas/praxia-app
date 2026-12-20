// Sanitizer de prompt — 2 étapes :
//   1. Redact PII via @praxia/pii-detector (rapide, déterministe)
//   2. Si un LLM est fourni, lui demander de reformuler en question publique
//
// Si pas de LLM, on retourne le prompt redacted brut (tokens [personne 1], etc.)
// utilisable tel quel pour une recherche.
import { detectSync, redact } from "@praxia/pii-detector";

import type { PromptSanitizerLlm } from "./types.js";

export interface SanitizeResult {
  sanitized: string;
  /** True si le LLM a effectivement été appelé. */
  reformulated: boolean;
  /** Nombre d'entités PII détectées initialement. */
  piiCount: number;
}

export async function sanitizePrompt(
  prompt: string,
  llm?: PromptSanitizerLlm,
): Promise<SanitizeResult> {
  const { entities } = detectSync(prompt);
  const { redactedText } = redact(prompt, entities);

  if (!llm) {
    return { sanitized: redactedText, reformulated: false, piiCount: entities.length };
  }

  let reformulated: string;
  try {
    reformulated = await llm.rewrite(redactedText);
  } catch {
    // Fallback : si le LLM échoue, on retourne le redacted brut.
    return { sanitized: redactedText, reformulated: false, piiCount: entities.length };
  }
  return {
    sanitized: reformulated.trim(),
    reformulated: true,
    piiCount: entities.length,
  };
}
