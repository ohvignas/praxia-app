/**
 * Occupation du contexte du modèle (jauge « X / Y tokens · Z % », façon Claude).
 *
 * Le serveur mesure les tokens occupant le contexte après chaque tour (prompt +
 * réponse) et les attache au message en `metadata.custom.contextTokens` (cf.
 * `agent/route.ts`). Le renderer divise le dernier par num_ctx EFFECTIF du modèle
 * (`StorageInfo.contextLength`, adaptatif par RAM : 8k/16k/32k/64k) — c'est le vrai
 * plafond, pas le contextWindow du catalogue (256k).
 */

/** Extrait `metadata.custom.contextTokens` (tokens) d'un message, ou `null`. */
export function readContextTokens(metadata: unknown): number | null {
  if (!metadata || typeof metadata !== "object") return null;
  const custom = (metadata as { custom?: unknown }).custom;
  if (!custom || typeof custom !== "object") return null;
  const value = (custom as { contextTokens?: unknown }).contextTokens;
  return typeof value === "number" && value > 0 ? value : null;
}

/** Tokens du DERNIER message assistant qui en porte (le tour en cours n'en a pas encore). */
export function latestContextTokens(
  messages: readonly { role: string; metadata?: unknown }[],
): number | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i]!;
    if (m.role !== "assistant") continue;
    const tokens = readContextTokens(m.metadata);
    if (tokens !== null) return tokens;
  }
  return null;
}

/** Pourcentage d'occupation, arrondi et borné à [0, 100]. */
export function contextPercent(used: number, total: number): number {
  if (total <= 0) return 0;
  return Math.min(100, Math.round((used / total) * 100));
}

/** Vrai quand un message assistant porte le drapeau de compaction (`metadata.custom.compacted`). */
export function readCompacted(metadata: unknown): boolean {
  if (!metadata || typeof metadata !== "object") return false;
  const custom = (metadata as { custom?: unknown }).custom;
  if (!custom || typeof custom !== "object") return false;
  return (custom as { compacted?: unknown }).compacted === true;
}

/**
 * Messages anciens dont la réponse ne tient pas compte (`metadata.custom.contextNotice`) : ni envoyés au modèle, ni
 * couverts par un résumé enregistré. Texte à afficher sous la réponse, ou `null`.
 */
export function readContextNotice(metadata: unknown): string | null {
  const notice = (metadata as { custom?: { contextNotice?: { omitted?: unknown; reason?: unknown } } } | null | undefined)?.custom
    ?.contextNotice;
  const n = notice?.omitted;
  if (typeof n !== "number" || n < 1) return null;
  const several = n > 1;
  const start = `Cette réponse ne tient pas compte ${several ? `des ${n} messages les plus anciens` : "du message le plus ancien"}`;
  const retry = `Reposez votre question dans quelques minutes ${several ? "s'ils sont importants" : "s'il est important"}.`;
  const whose = several ? "leur" : "son";
  if (notice?.reason === "failed") return `${start} : ${whose} résumé a échoué. Praxia réessaie après cette réponse. ${retry}`;
  if (notice?.reason === "pending") return `${start} : ${whose} résumé n'est pas encore prêt. ${retry}`;
  return `${start} : la conversation est trop longue pour le contexte du modèle.`;
}

/**
 * Plafond affiché (jauge, en-têtes) selon le moteur EFFECTIF :
 * - en ligne : la fenêtre exposée par le serveur (`AiModelSettingsView.contextWindow`) —
 *   jamais une constante du renderer qui pourrait diverger des budgets serveur ;
 * - local / premium (le chat de l'assistant reste servi par l'Ollama local) : num_ctx local ;
 * - inconnu : rien (aucun total local trompeur tant que le mode n'est pas connu).
 */
export function effectiveContextLength(
  status: "local" | "online" | "premium" | "unknown",
  windows: { online: number | undefined; local: number | undefined },
): number | undefined {
  if (status === "unknown") return undefined;
  const n = status === "online" ? windows.online : windows.local;
  return typeof n === "number" && n > 0 ? n : undefined;
}
