/**
 * Durée de réflexion (« chain-of-thought ») d'un message assistant.
 *
 * Le serveur mesure le temps passé par le modèle à émettre son raisonnement et
 * l'attache au message via `metadata.custom.reasoningMs` (cf. `agent/route.ts`).
 * Ce champ transite par le canal metadata d'AI SDK → assistant-ui (étalé dans
 * `message.metadata`) et est persisté tel quel par l'adapter de format, donc il
 * est disponible aussi bien en direct qu'au rechargement d'une conversation.
 */

/** Extrait `metadata.custom.reasoningMs` (ms) d'un message, ou `null` si absent/invalide. */
export function readReasoningMs(metadata: unknown): number | null {
  if (!metadata || typeof metadata !== "object") return null;
  const custom = (metadata as { custom?: unknown }).custom;
  if (!custom || typeof custom !== "object") return null;
  const value = (custom as { reasoningMs?: unknown }).reasoningMs;
  return typeof value === "number" && value > 0 ? value : null;
}

/** Formate une durée de réflexion en libellé court FR : « 6 s », « 1 min 5 s ». */
export function formatReasoningDuration(ms: number): string {
  const totalSeconds = Math.max(1, Math.round(ms / 1000));
  if (totalSeconds < 60) return `${totalSeconds} s`;
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return seconds === 0 ? `${minutes} min` : `${minutes} min ${seconds} s`;
}
