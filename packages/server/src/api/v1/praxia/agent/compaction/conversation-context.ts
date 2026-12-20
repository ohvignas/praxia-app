import { estimateMessagesTokens } from "./token-estimate.js";
import { computeBudget, isOverThreshold, RECALL_MARGIN, THRESHOLD_RATIO } from "./conversation-budget.js";
import { splitWindow } from "./conversation-window.js";
import { recallRelevant, indexMessages, type EmbedLike } from "./conversation-memory-index.js";
import { chunkLimits, summarizeConversation, type ChatLike, type SummaryMasking } from "./conversation-summarizer.js";
import { takeChunk, type ChunkCursor, type SummaryUnit } from "./summary-chunks.js";
import type { ConversationSummaryStore } from "./conversation-summary-store.js";
import { compactionMetrics, logCompaction } from "./metrics.js";

/** `texts` : textes du message tels qu'envoyés au modèle (réutilise leur analyse de masquage) ; absent → `content`. */
export type PlainMsg = { id?: string; role: string; content: string; texts?: readonly string[] };
const RECALL_LIMIT = 3;

type StoredSummary = ReturnType<ConversationSummaryStore["getSummary"]>;

/** Position du dernier message couvert par le résumé stocké ; -1 = aucun. */
function coveredIndexOf(messages: ReadonlyArray<PlainMsg>, summary: StoredSummary): number {
  return summary ? messages.findIndex((m) => m.id === summary.coversUpTo) : -1;
}

/** Jetons de conversation gardés tels quels (résumé et rappel déduits). */
function windowBudgetOf(args: { numCtx: number; systemTokens: number; sourcesTokens: number; summaryTokens: number }): number {
  return Math.max(256, computeBudget(args).conversationBudget - RECALL_MARGIN);
}

// Assemble la liste de messages compactée envoyée au modèle :
//   [system résumé?] + [system rappel?] + fenêtre vive (récents verbatim)
// Garantit que l'estimation reste sous le hardCap (num_ctx - marge réponse).
export async function buildCompactedMessages(args: {
  store: ConversationSummaryStore;
  embed: EmbedLike;
  threadId: string | null;
  messages: ReadonlyArray<PlainMsg>;
  numCtx: number;
  systemTokens: number;
  sourcesTokens: number;
}): Promise<{
  messages: Array<{ role: string; content: string }>;
  systemBlocks: Array<{ role: "system"; content: string }>;
  liveCount: number;
  usedSummary: boolean;
  usedRecall: boolean;
  /** Messages ni envoyés ni couverts par un résumé stocké : la réponse n'en tient pas compte. */
  omitted: PlainMsg[];
  /** Dernier message couvert, si un résumé stocké remplace des messages sortis de la fenêtre ; sinon null. */
  replacedUpTo: string | null;
}> {
  const existing = args.threadId ? args.store.getSummary(args.threadId) : null;
  const windowBudget = windowBudgetOf({ ...args, summaryTokens: existing?.summaryTokens ?? 0 });
  const plain = args.messages.map((m) => ({ role: m.role, content: m.content }));
  const { live, toCompact } = splitWindow({ messages: plain, budget: windowBudget });

  const out: Array<{ role: string; content: string }> = [];
  const systemBlocks: Array<{ role: "system"; content: string }> = [];
  let usedSummary = false;
  let usedRecall = false;

  if (existing && existing.summary.trim().length > 0) {
    const block = {
      role: "system" as const,
      content: `<resume_conversation>\n${existing.summary}\n</resume_conversation>`,
    };
    out.push(block);
    systemBlocks.push(block);
    usedSummary = true;
  }

  // Rappel sémantique : uniquement si on a compacté quelque chose et qu'un thread existe.
  if (args.threadId && toCompact.length > 0) {
    const lastUser = [...plain].reverse().find((m) => m.role === "user");
    if (lastUser) {
      const ids = await recallRelevant({
        embed: args.embed,
        store: args.store,
        threadId: args.threadId,
        query: lastUser.content,
        limit: RECALL_LIMIT,
      });
      if (ids.length > 0) {
        const byId = new Map(args.messages.filter((m) => m.id).map((m) => [m.id!, m]));
        const recalled = ids.map((id) => byId.get(id)).filter((m): m is PlainMsg => Boolean(m));
        const recalledTrimmed = trimToBudget(recalled, RECALL_MARGIN);
        if (recalledTrimmed.length > 0) {
          const block = {
            role: "system" as const,
            content:
              `<rappel>\n` +
              recalledTrimmed.map((m) => `${m.role}: ${m.content}`).join("\n") +
              `\n</rappel>`,
          };
          out.push(block);
          systemBlocks.push(block);
          usedRecall = true;
        }
      }
    }
  }

  out.push(...live);
  const coveredIndex = coveredIndexOf(args.messages, existing);
  return {
    messages: out,
    systemBlocks,
    liveCount: live.length,
    usedSummary,
    usedRecall,
    omitted: args.messages.slice(coveredIndex + 1, toCompact.length).filter((m) => m.content.trim().length > 0),
    replacedUpTo: usedSummary && coveredIndex >= 0 && toCompact.length > 0 ? (existing?.coversUpTo ?? null) : null,
  };
}

function trimToBudget(ms: ReadonlyArray<PlainMsg>, budget: number): PlainMsg[] {
  const kept: PlainMsg[] = [];
  let used = 0;
  for (const m of ms) {
    const cost = estimateMessagesTokens([{ role: m.role, content: m.content }]);
    if (used + cost > budget) break;
    kept.push(m);
    used += cost;
  }
  return kept;
}

/** Bornes d'un passage de résumé en arrière-plan ; le tour suivant reprend là où il s'est arrêté. */
export const MAX_SUMMARY_CHUNKS = 12;
export const MAX_SUMMARY_RUN_MS = 20 * 60_000;
/** Part de la fenêtre laissée en clair après un résumé : le suivant n'est pas relancé à chaque tour. */
const KEPT_AFTER_SUMMARY = 0.5;

// Job de fond non bloquant, un par fil : résume par morceaux les messages les plus anciens dès que ce qui n'est pas
// encore résumé approche de la fenêtre, donc avant qu'un message en sorte. Le résumé est stocké après chaque morceau
// qui termine un message : un échec garde ce qui est fait. `failures` retient les fils dont le dernier passage a échoué.
export function scheduleCompaction(args: {
  inFlight: Set<string>;
  failures: Set<string>;
  store: ConversationSummaryStore;
  llm: ChatLike;
  embed: EmbedLike;
  model: string;
  threadId: string;
  messages: ReadonlyArray<PlainMsg>;
  numCtx: number;
  systemTokens: number;
  sourcesTokens: number;
  /** Textes masqués avant l'envoi (en ligne) : morceaux sous le plafond du masquage. null = moteur local. */
  masking: SummaryMasking | null;
  /** Attendu avant chaque morceau : laisse passer une question en cours. */
  idle?: (signal: AbortSignal) => Promise<void>;
}): void {
  const { threadId, store } = args;
  if (args.inFlight.has(threadId)) return;
  args.inFlight.add(threadId);

  void (async () => {
    const signal = AbortSignal.timeout(MAX_SUMMARY_RUN_MS);
    let stored = false;
    try {
      const existing = store.getSummary(threadId);
      const coveredIndex = coveredIndexOf(args.messages, existing);
      const fresh = args.messages.slice(coveredIndex + 1);
      const budget = windowBudgetOf({ ...args, summaryTokens: existing?.summaryTokens ?? 0 });
      if (!isOverThreshold(estimateMessagesTokens(fresh), THRESHOLD_RATIO * budget)) return;
      const { toCompact } = splitWindow({
        messages: fresh.map((m) => ({ role: m.role, content: m.content })),
        budget: KEPT_AFTER_SUMMARY * budget,
      });
      if (toCompact.length === 0) return;

      const units: SummaryUnit[] = fresh
        .slice(0, toCompact.length)
        .flatMap((m, message) => (m.texts ?? [m.content]).map((content) => ({ message, role: m.role, content })));
      // Résumé d'un fil modifié depuis (message couvert introuvable) : on repart de zéro, sans le mélanger.
      let summary = coveredIndex >= 0 ? (existing?.summary ?? null) : null;
      let cursor: ChunkCursor = { unit: 0, offset: 0 };
      let done = 0;
      for (let n = 0; n < MAX_SUMMARY_CHUNKS && cursor.unit < units.length; n++) {
        await args.idle?.(signal);
        signal.throwIfAborted();
        const chunk = takeChunk(units, cursor, chunkLimits(args.numCtx, summary, args.masking));
        summary = await summarizeConversation({
          llm: args.llm,
          model: args.model,
          previousSummary: summary,
          messages: chunk.pieces,
          numCtx: args.numCtx,
          masking: args.masking,
          signal,
        });
        if (summary.length === 0) throw new Error("résumé vide");
        cursor = chunk.next;
        // Messages entièrement résumés ; un message coupé ne compte qu'une fois fini.
        const complete = units[cursor.unit]?.message ?? toCompact.length;
        const finished = fresh.slice(done, complete);
        const lastId = finished.at(-1)?.id;
        if (!lastId) continue;
        await indexMessages({
          embed: args.embed,
          store,
          threadId,
          messages: finished.flatMap((m) => (m.id ? [{ id: m.id, role: m.role, content: m.content }] : [])),
        });
        store.upsertSummary({
          threadId,
          summary,
          coversUpTo: lastId,
          summaryTokens: estimateMessagesTokens([{ role: "system", content: summary }]),
        });
        done = complete;
        stored = true;
        compactionMetrics.summaries++;
      }
      args.failures.delete(threadId);
    } catch (e) {
      // L'état déjà stocké reste ; nouvel essai au prochain tour. Durée épuisée après un progrès : pas un échec.
      if (signal.aborted && stored) args.failures.delete(threadId);
      else args.failures.add(threadId);
      compactionMetrics.summaryFailures++;
      logCompaction("summarize failed", e);
    } finally {
      args.inFlight.delete(threadId);
    }
  })();
}
