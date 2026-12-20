import { estimateMessageTokens } from "./token-estimate.js";

export type CompactionMsg = { role: string; content: string };

// Garde les messages les plus RÉCENTS verbatim tant qu'ils tiennent dans `budget`,
// et renvoie le surplus ancien dans `toCompact` (à résumer/indexer).
// Invariant : si `messages` est non vide, `live` contient au moins le dernier
// message (on n'envoie jamais une conversation vide au modèle).
export function splitWindow(opts: {
  messages: ReadonlyArray<CompactionMsg>;
  budget: number;
}): { live: CompactionMsg[]; toCompact: CompactionMsg[] } {
  const { messages, budget } = opts;
  if (messages.length === 0) return { live: [], toCompact: [] };

  const live: CompactionMsg[] = [];
  let used = 0;
  let i = messages.length - 1;
  for (; i >= 0; i--) {
    const m = messages[i]!;
    const cost = estimateMessageTokens(m);
    if (live.length > 0 && used + cost > budget) break;
    live.unshift(m);
    used += cost;
  }
  const toCompact = messages.slice(0, i + 1);
  return { live, toCompact };
}
