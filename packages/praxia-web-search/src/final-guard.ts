// Garde finale : avant TOUTE requête sortante, on relit le prompt nettoyé et
// on vérifie qu'aucune PII résiduelle ne traîne. Si oui → erreur typée +
// log audit (le caller doit relayer dans audit_log avec action_type='web_search'
// + status='blocked').
import { detectSync } from "@praxia/pii-detector";

import { WebSearchBlockedError } from "./types.js";

/**
 * Vérifie que `sanitizedPrompt` est exempt de toute PII détectable.
 * Lève `WebSearchBlockedError` sinon.
 */
export function assertNoPii(sanitizedPrompt: string): void {
  const { entities } = detectSync(sanitizedPrompt);
  if (entities.length > 0) {
    throw new WebSearchBlockedError(entities);
  }
}

/**
 * Variante non-throwing pour les UI qui veulent montrer les PII détectées
 * avant de bloquer (proposer correction utilisateur).
 */
export function checkPii(sanitizedPrompt: string): { ok: boolean; pii: ReturnType<typeof detectSync>["entities"] } {
  const { entities } = detectSync(sanitizedPrompt);
  return { ok: entities.length === 0, pii: entities };
}
