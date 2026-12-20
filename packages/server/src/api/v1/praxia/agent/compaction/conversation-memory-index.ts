import type { ConversationSummaryStore } from "./conversation-summary-store.js";
import { compactionMetrics, logCompaction } from "./metrics.js";

export type EmbedLike = (text: string) => Promise<number[]>;

// Indexe les messages compactés dans le namespace conversation du thread.
// Dégradation douce : toute erreur d'embedding -> 0 indexé, AUCUNE exception propagée
// (le résumé couvre la période ; le rappel sera juste indisponible).
export async function indexMessages(args: {
  embed: EmbedLike;
  store: ConversationSummaryStore;
  threadId: string;
  messages: ReadonlyArray<{ id: string; role: string; content: string }>;
}): Promise<number> {
  if (args.messages.length === 0) return 0;
  try {
    const items: Array<{ messageId: string; vector: number[] }> = [];
    for (const m of args.messages) {
      const vector = await args.embed(`${m.role}: ${m.content}`);
      items.push({ messageId: m.id, vector });
    }
    args.store.appendMessageVectors({ threadId: args.threadId, items });
    compactionMetrics.indexed += items.length;
    return items.length;
  } catch (e) {
    compactionMetrics.indexFailures++;
    logCompaction("index failed", e);
    return 0;
  }
}

// Renvoie les messageIds anciens les plus pertinents pour la requête courante.
// [] si pas de vecteurs ou si l'embedding échoue.
export async function recallRelevant(args: {
  embed: EmbedLike;
  store: ConversationSummaryStore;
  threadId: string;
  query: string;
  limit: number;
}): Promise<string[]> {
  if (!args.store.hasVectors(args.threadId)) return [];
  try {
    const queryVector = await args.embed(args.query);
    const ids = args.store
      .searchVectors({ threadId: args.threadId, queryVector, limit: args.limit })
      .map((h) => h.messageId);
    if (ids.length > 0) compactionMetrics.recalls++;
    return ids;
  } catch (e) {
    compactionMetrics.recallFailures++;
    logCompaction("recall failed", e);
    return [];
  }
}
