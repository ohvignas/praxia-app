import { useEffect, useMemo, useRef, useState } from "react";
import { useChat } from "@ai-sdk/react";
import { useAui, useAuiState, type AssistantRuntime } from "@assistant-ui/react";
import { AssistantChatTransport, useAISDKRuntime } from "@assistant-ui/react-ai-sdk";
import type { AssistantChatResumableOptions } from "@assistant-ui/react-ai-sdk";
import { generateId, type ChatInit, type ChatTransport, type UIMessage } from "ai";
import { withRunError, type RunError } from "./early-persist";
import { create } from "zustand";

/**
 * Runtime de chat d'UN fil, monté par le `runtimeHook` de `useRemoteThreadListRuntime`.
 *
 * Remplace `useChatRuntime` de `@assistant-ui/react-ai-sdk@1.3.32`, qui imbriquait un
 * second `useRemoteThreadListRuntime` (adapter cloud, `allowNesting: true`) dans celui
 * de Praxia. On reprend la même composition à partir des exports publics :
 * `useChat` (`@ai-sdk/react`) + `useAISDKRuntime`, le transport « dynamique » (proxy
 * vers le dernier transport rendu) et le branchement `setRuntime` /
 * `__internal_setGetThreadListItem` d'`AssistantChatTransport`.
 *
 * Écarts voulus avec la lib :
 * - la reprise du flux (`resumeStream`) n'est tentée qu'AVANT tout envoi depuis ce
 *   fil, quand il est le fil affiché. La lib la retentait à chaque rendu tant qu'un id
 *   de flux était stocké, donc aussi en plein run (l'en-tête de reprise arrive avec la
 *   réponse) : deux `makeRequest` se chevauchaient (`TypeError … reading 'state'`) ;
 * - `resumePending` reste vrai tant que la reprise n'est pas résolue ;
 * - un envoi (ou une relance) pendant qu'un autre est en cours, ou pendant la
 *   reprise, est ignoré : une seule requête part ;
 * - l'échec d'un tour est accroché au message assistant du tour
 *   (`metadata.custom.error`, cf. `withRunError`) : la lib l'écrit en fin de run.
 */

type AISDKAdapters = NonNullable<Parameters<typeof useAISDKRuntime>[1]>["adapters"];

export interface AgentChatThreadRuntimeOptions {
  transport: ChatTransport<UIMessage>;
  sendAutomaticallyWhen: NonNullable<ChatInit<UIMessage>["sendAutomaticallyWhen"]>;
  adapters: AISDKAdapters;
  /** Traduit l'erreur d'un tour en `{ code, message }` enregistrés avec le message. */
  describeError: (e: Error) => RunError;
}

/** Le transport change à chaque rendu : la `Chat` (créée une fois) passe par ce proxy. */
function useDynamicChatTransport(transport: ChatTransport<UIMessage>): ChatTransport<UIMessage> {
  const transportRef = useRef(transport);
  useEffect(() => {
    transportRef.current = transport;
  });
  return useMemo(
    () =>
      new Proxy(transportRef.current, {
        get(_, prop) {
          const res: unknown = transportRef.current[prop as keyof ChatTransport<UIMessage>];
          return typeof res === "function" ? (res as (...a: unknown[]) => unknown).bind(transportRef.current) : res;
        },
      }),
    [],
  );
}

function getResumableAdapter(transport: ChatTransport<UIMessage>): AssistantChatResumableOptions | undefined {
  return transport instanceof AssistantChatTransport ? transport.getResumableAdapter() : undefined;
}

/** Composer verrouillé : réponse en cours, reprise du flux en attente, ou modèle pas prêt. */
export function isComposerLocked(s: {
  isRunning: boolean;
  resumePending: boolean;
  modelBusy: boolean;
  /** Historique du fil pas encore chargé : un envoi partirait sans parent (nouvelle racine). */
  historyLoading: boolean;
}): boolean {
  return s.isRunning || s.resumePending || s.modelBusy || s.historyLoading;
}

/** Envoi ignoré : un autre est en cours, la reprise du flux attend, ou l'historique charge. */
export function shouldIgnoreSend(s: { busy: boolean; resumePending: boolean; historyLoading: boolean }): boolean {
  return s.busy || s.resumePending || s.historyLoading;
}

/** Fils (id local assistant-ui) dont la reprise du flux est en attente — lu par le composer. */
const useResumePendingStore = create<{ ids: string[]; set: (id: string, pending: boolean) => void }>((set) => ({
  ids: [],
  set: (id, pending) =>
    set((s) => {
      const has = s.ids.includes(id);
      if (pending === has) return s;
      return { ids: pending ? [...s.ids, id] : s.ids.filter((x) => x !== id) };
    }),
}));

/** Reprise du flux en attente sur le fil affiché (à lire sous le provider assistant-ui). */
export function useMainThreadResumePending(): boolean {
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  return useResumePendingStore((s) => s.ids.includes(mainThreadId));
}

export function useAgentChatThreadRuntime(options: AgentChatThreadRuntimeOptions): {
  runtime: AssistantRuntime;
  resumePending: boolean;
} {
  const transport = useDynamicChatTransport(options.transport);
  const id = useAuiState((s) => s.threadListItem.id);
  const isMain = useAuiState((s) => s.threads.mainThreadId === s.threadListItem.id);
  const aui = useAui();
  const describeErrorRef = useRef(options.describeError);
  describeErrorRef.current = options.describeError;
  const setMessagesRef = useRef<((update: (m: UIMessage[]) => UIMessage[]) => void) | null>(null);

  const chat = useChat<UIMessage>({
    id,
    transport,
    sendAutomaticallyWhen: options.sendAutomaticallyWhen,
    // Appelé AVANT le passage en statut « error » : le message porte déjà l'erreur
    // quand la lib enregistre le tour (fin de run).
    onError: (e) => {
      const error = describeErrorRef.current(e);
      setMessagesRef.current?.((m) => withRunError(m, error, generateId));
    },
  });
  setMessagesRef.current = chat.setMessages;

  const [resumePending, setResumePending] = useState(false);
  const resumePendingRef = useRef(resumePending);
  resumePendingRef.current = resumePending;
  // Un envoi est parti de ce fil : un id de flux trouvé ensuite est celui de CE run.
  const sentRef = useRef(false);

  // Une seule requête à la fois : un envoi pendant un autre (double Entrée, double clic)
  // ou pendant la reprise est ignoré au lieu d'ouvrir un second `makeRequest`.
  const busyRef = useRef(false);
  const runtimeRef = useRef<AssistantRuntime | null>(null);
  const guard =
    <A extends unknown[]>(fn: (...args: A) => Promise<void>) =>
    async (...args: A): Promise<void> => {
      const historyLoading = runtimeRef.current?.thread.getState().isLoading ?? false;
      if (shouldIgnoreSend({ busy: busyRef.current, resumePending: resumePendingRef.current, historyLoading })) {
        console.debug("[agent] envoi ignoré : une réponse est déjà en cours");
        return;
      }
      busyRef.current = true;
      sentRef.current = true;
      try {
        await fn(...args);
      } finally {
        busyRef.current = false;
      }
    };
  const guardedChat: typeof chat = {
    ...chat,
    sendMessage: guard(chat.sendMessage),
    regenerate: guard(chat.regenerate),
  };

  const runtime = useAISDKRuntime(guardedChat, { adapters: options.adapters });
  runtimeRef.current = runtime;
  if (transport instanceof AssistantChatTransport) {
    transport.setRuntime(runtime);
    transport.__internal_setGetThreadListItem(() => (aui.threadListItem.source ? aui.threadListItem() : undefined));
  }

  // Reprise (rechargement en plein run) : vérifiée quand le fil devient le fil affiché
  // (l'id de flux est rangé sous le fil affiché), tant que rien n'est parti de ce fil.
  // Après un envoi, jamais : on ne reprend pas son propre run.
  const resumeFiredRef = useRef(false);
  const resumeStream = chat.resumeStream;
  useEffect(() => {
    if (!isMain || resumeFiredRef.current || sentRef.current) return;
    const adapter = getResumableAdapter(transport);
    if (!adapter?.storage.getStreamId()) return;
    resumeFiredRef.current = true;
    setResumePending(true);
    resumeStream()
      .catch((err: unknown) => {
        console.warn("[agent] reprise du flux impossible ; id de reprise effacé", err);
        adapter.storage.clear();
      })
      .finally(() => setResumePending(false));
  }, [isMain, transport, resumeStream]);

  const setStorePending = useResumePendingStore((s) => s.set);
  useEffect(() => {
    setStorePending(id, resumePending);
  }, [id, resumePending, setStorePending]);
  useEffect(() => () => setStorePending(id, false), [id, setStorePending]);

  return { runtime, resumePending };
}
