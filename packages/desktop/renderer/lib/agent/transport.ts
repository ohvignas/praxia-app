import {
  AssistantChatTransport,
  createResumableSessionStorage,
  type AssistantChatResumableOptions,
  type ResumableClientStorage,
} from "@assistant-ui/react-ai-sdk";
import type { ChatTransport, UIMessage } from "ai";
import { useCapabilities } from "./capabilities-store";
import { isEmptyAssistant } from "./early-persist";
import { useStopOutcomes } from "./stop-outcomes-store";

export interface BridgeAuth {
  baseUrl: string;
  token: string;
}

interface AgentTransportConfig {
  api: string;
  headers: { Authorization: string };
  // `body` est une FONCTION (Resolvable) évaluée À CHAQUE requête → l'état des
  // capacités (toggles du menu « + ») est lu frais à l'envoi, sans remontage.
  body?: () => Record<string, unknown>;
  // `fetch` est wrappé par la lib (lecture en-tête resumable + tap du flux) ; le nôtre
  // sert de base et nettoie l'id resumable quand une REPRISE tombe sur un stream mort.
  fetch: typeof fetch;
  // Reprise de stream : survit au reload/navigation du renderer, s'arrête au quit.
  resumable: AssistantChatResumableOptions;
}

/** Clé sessionStorage de l'id de stream resumable, scopée par surface (cabinet/dossier). */
export function resumeStorageKey(caseId?: string): string {
  return `praxia.agent.resume.${caseId ?? "cabinet"}`;
}

/**
 * Une réponse de REPRISE qui n'a PAS de flux à rejouer = stream mort (le store
 * resumable serveur l'a expiré/vidé, ou il a fini hors-ligne). On le détecte pour
 * nettoyer l'id périmé : sinon chaque remount retente cette reprise fantôme, qui
 * crée un fil VIDE et lève « Response with null body status cannot have body ». Pur/testable.
 */
export function isDeadResumeResponse(url: string, status: number, hasBody: boolean): boolean {
  if (!url.includes("/v1/agent/chat/resume")) return false;
  // 404 : le serveur ne reconnaît pas ce tour pour cet utilisateur (inconnu, oublié, ou pas le sien).
  return status === 204 || status === 404 || !hasBody;
}

/** Id du tour servi par cette réponse : en-tête d'un envoi, ou paramètre d'une reprise. */
function streamIdOf(url: string, res: Response): string | null {
  if (url.includes("/v1/agent/chat/resume")) {
    try {
      return new URL(url).searchParams.get("streamId");
    } catch {
      return null;
    }
  }
  return url.endsWith("/v1/agent/chat") ? res.headers.get("x-resumable-stream-id") : null;
}

/**
 * Config pure (testable) du transport. `storage` est FOURNI par le runtime (qui le
 * nettoie aussi à la fin/erreur/Stop d'un run, cf. ResumeStreamCleaner) — on ne le
 * crée donc pas ici. Le `fetch` custom nettoie l'id resumable sur une reprise morte.
 */
export function agentTransportConfig(
  bridge: BridgeAuth,
  storage: ResumableClientStorage,
  opts: { caseId?: string; jurisdictionId?: string } = {},
): AgentTransportConfig {
  const cfg: AgentTransportConfig = {
    api: `${bridge.baseUrl}/v1/agent/chat`,
    headers: { Authorization: `Bearer ${bridge.token}` },
    fetch: async (input, init) => {
      const res = await fetch(input, init);
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (isDeadResumeResponse(url, res.status, res.body !== null)) storage.clear();
      // Requête annulée (« Arrêter », ou changement de fil pendant une rédaction) : la génération serveur est détachée
      // (elle survit à un rechargement), elle n'est coupée que par cet arrêt explicite, qui écrit aussi l'audit
      // « cancelled ». Un changement de fil annule déjà la rédaction côté app et efface l'id de reprise du fil sortant
      // (`ActiveThreadTracker`) : la suite n'aurait été ni reprise ni enregistrée, l'arrêter ne perd rien.
      // Un rechargement n'annule pas la requête : la reprise reste possible.
      // La réponse de l'arrêt donne l'issue réelle de chaque écriture déjà lancée (réussie, échouée, encore en cours
      // après 30 s) : elle est retenue par toolCallId et affichée sur la carte de l'action.
      const streamId = streamIdOf(url, res);
      const signal = init?.signal;
      if (streamId && signal && !signal.aborted) {
        signal.addEventListener(
          "abort",
          () => {
            void fetch(`${bridge.baseUrl}/v1/agent/chat/stop`, {
              method: "POST",
              headers: { Authorization: `Bearer ${bridge.token}`, "Content-Type": "application/json" },
              body: JSON.stringify({ streamId }),
            })
              .then(async (stop) => (stop.ok ? ((await stop.json()) as { actions?: unknown }) : null))
              .then((body) => useStopOutcomes.getState().record(body?.actions))
              .catch(() => undefined);
          },
          { once: true },
        );
      }
      return res;
    },
    // L'id de run renvoyé par le serveur (en-tête x-resumable-stream-id) est mémorisé
    // en sessionStorage (clé scopée par surface) : il survit au reload du renderer et
    // est vidé à la fermeture (= quit de l'app). Au remount, useChatRuntime reprend
    // automatiquement via ce GET en réutilisant le Bearer ci-dessus (jamais de token en URL).
    resumable: {
      storage,
      resumeApi: (streamId) => `${bridge.baseUrl}/v1/agent/chat/resume?streamId=${encodeURIComponent(streamId)}`,
    },
  };
  cfg.body = () => ({
    ...(opts.caseId ? { caseId: opts.caseId } : {}),
    // Portée « bibliothèque » (sans dossier) : juridiction du pack pour le RAG juridique.
    ...(opts.jurisdictionId && !opts.caseId ? { praxia_jurisdiction_id: opts.jurisdictionId } : {}),
    capabilities: useCapabilities.getState().forRequest(),
  });
  return cfg;
}

/** Crée le stockage de l'id resumable (sessionStorage), scopé par surface. */
export function createResumeStorage(caseId?: string): ResumableClientStorage {
  return createResumableSessionStorage({ key: resumeStorageKey(caseId) });
}

/** Appelé juste avant l'envoi d'une question (ou sa relance), avec le message précédent. */
export type OnBeforeSend = (lastUser: UIMessage, parentId: string | null) => void;

type SendOptions = Parameters<ChatTransport<UIMessage>["sendMessages"]>[0];

/**
 * Dernière question d'un envoi et l'id du message qui la précède (`null` en tête de
 * fil). Un assistant vide (`isEmptyAssistant`) n'est jamais écrit : on le saute.
 */
export function lastUserWithParent(
  messages: readonly UIMessage[],
): { lastUser: UIMessage; parentId: string | null } | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (m?.role !== "user") continue;
    let j = i - 1;
    while (j >= 0 && isEmptyAssistant(messages[j]!)) j--;
    return { lastUser: m, parentId: messages[j]?.id ?? null };
  }
  return null;
}

/** `AssistantChatTransport` qui prévient `onBeforeSend` avant chaque envoi (persistance immédiate). */
class PraxiaAgentTransport extends AssistantChatTransport<UIMessage> {
  constructor(
    config: AgentTransportConfig,
    private readonly onBeforeSend?: OnBeforeSend,
  ) {
    super(config);
  }

  override sendMessages(options: SendOptions) {
    const found = this.onBeforeSend ? lastUserWithParent(options.messages) : null;
    if (found) this.onBeforeSend?.(found.lastUser, found.parentId);
    return super.sendMessages(options);
  }
}

/** Transport assistant-ui (AI SDK) pointant sur /v1/agent/chat, scope dossier ou bibliothèque optionnel. */
export function buildAgentTransport(
  bridge: BridgeAuth,
  storage: ResumableClientStorage,
  opts: { caseId?: string; jurisdictionId?: string; onBeforeSend?: OnBeforeSend } = {},
) {
  const { onBeforeSend, ...scope } = opts;
  return new PraxiaAgentTransport(agentTransportConfig(bridge, storage, scope), onBeforeSend);
}
