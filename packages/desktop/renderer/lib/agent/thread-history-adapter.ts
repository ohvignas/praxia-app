import {
  RuntimeAdapterProvider,
  useAui,
  type ThreadHistoryAdapter,
} from "@assistant-ui/react";
import { createElement, useMemo, type PropsWithChildren } from "react";
import type { UIMessage } from "ai";
import { appendMessage, listMessages } from "./threads-api";
import { isEmptyAssistant } from "./early-persist";

/**
 * Fusionne les parts `reasoning` ADJACENTES d'un message rechargé en une seule
 * (texte joint par \n\n) et déduplique les répétitions strictement identiques.
 * Des reasoning séparées par un tool-call restent distinctes (étapes réelles).
 */
export function mergeAdjacentReasoning<T extends { type: string; text?: string }>(
  parts: readonly T[],
): T[] {
  const out: T[] = [];
  for (const part of parts) {
    const prev = out[out.length - 1];
    if (part.type === "reasoning" && prev?.type === "reasoning") {
      const a = (prev.text ?? "").trim();
      const b = (part.text ?? "").trim();
      out[out.length - 1] = { ...prev, text: a === b ? a : [a, b].filter(Boolean).join("\n\n") };
      continue;
    }
    out.push(part);
  }
  return out;
}

/**
 * Forme structurelle minimale d'un message décodé (AI SDK `UIMessage` :
 * `{ role, parts }`). `fmt.decode` renvoie un `MessageFormatItem<TMessage>`
 * avec TMessage opaque (générique de `withFormat`) — on narrow donc
 * structurellement avant de fusionner les reasoning des messages assistant.
 */
type DecodedLike = { message?: { role?: string; parts?: { type: string; text?: string }[] } };

/** Applique `mergeAdjacentReasoning` aux parts des messages assistant rechargés. */
function postprocessDecoded<T>(item: T): T {
  const decoded = item as DecodedLike;
  if (decoded.message?.role === "assistant" && Array.isArray(decoded.message.parts)) {
    decoded.message.parts = mergeAdjacentReasoning(decoded.message.parts);
  }
  return item;
}

/**
 * Adapter d'historique d'un fil. `useChatRuntime` (AI SDK) passe TOUJOURS par
 * `withFormat`, qui reçoit le format adapter ai-sdk de la lib — on n'en
 * construit donc PAS un nous-mêmes ; on délègue `encode`/`decode`/`getId`/`format`
 * au `fmt` fourni. Les `load`/`append` du haut sont requis par le type mais
 * inutilisés sur ce chemin (fournis triviaux).
 *
 * Pour le fil ACTIF (`aui.threadListItem()`) :
 *   load()   = GET messages → `fmt.decode` chaque ligne (content = JSON.parse).
 *   append() = `initialize()` (garantit la ligne fil) → POST `fmt.encode` (content = JSON.stringify).
 *
 * Le backend renvoie les messages du plus ancien au plus récent : on N'inverse
 * PAS (contrairement à la persistance cloud qui renvoie l'ordre inverse).
 */
function useAgentThreadHistoryAdapter(): ThreadHistoryAdapter {
  const aui = useAui();
  return useMemo<ThreadHistoryAdapter>(
    () => ({
      // Requis par le type mais inutilisés avec useChatRuntime (passe par withFormat).
      load: () => Promise.resolve({ messages: [] }),
      append: () => Promise.resolve(),
      withFormat: (fmt) => ({
        async load() {
          const remoteId = aui.threadListItem().getState().remoteId;
          if (!remoteId) return { messages: [] };
          const { data } = await listMessages(remoteId);
          return {
            messages: data.map((row) =>
              postprocessDecoded(
                fmt.decode({
                  id: row.id,
                  parent_id: row.parent_id,
                  format: row.format,
                  // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment -- JSON.parse renvoie any ; fmt.decode attend le format de stockage générique.
                  content: JSON.parse(row.content),
                }),
              ),
            ),
          };
        },
        async append(item) {
          // Assistant vide (arrêt avant le premier mot) : rien à relire, on n'écrit pas.
          if (isEmptyAssistant(item.message as UIMessage)) return;
          const { remoteId } = await aui.threadListItem().initialize();
          await appendMessage(remoteId, {
            id: fmt.getId(item.message),
            parent_id: item.parentId,
            format: fmt.format,
            content: JSON.stringify(fmt.encode(item)),
          });
        },
      }),
    }),
    [aui],
  );
}

/**
 * `unstable_Provider` du RemoteThreadListAdapter : enveloppe chaque fil actif et
 * monte son adapter d'historique via `RuntimeAdapterProvider`. C'est le seul
 * endroit où l'adapter d'historique a accès au `remoteId` du fil courant.
 */
export function AgentThreadHistoryProvider({ children }: PropsWithChildren) {
  const history = useAgentThreadHistoryAdapter();
  return createElement(RuntimeAdapterProvider, { adapters: { history }, children });
}
