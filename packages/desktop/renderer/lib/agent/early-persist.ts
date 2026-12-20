import type { UIMessage } from "ai";
import type { appendMessage } from "./threads-api";
import type { AgentErrorCode } from "./agent-error";

/**
 * Écritures immédiates de l'historique d'un fil, en dehors du cycle de la lib.
 *
 * `@assistant-ui/react-ai-sdk` n'écrit les messages d'un tour qu'à la FIN du run
 * (`useExternalHistory`, transition isRunning true → false). Un rechargement en
 * plein run perdait donc la question, et une erreur n'était jamais écrite.
 * Ici : la question part en base dès l'envoi. L'erreur, elle, est portée par le
 * message assistant du tour (`withRunError`) et écrite par la lib en fin de run.
 * Le serveur ignore un doublon d'id (`ON CONFLICT(id) DO NOTHING`) : quand la lib
 * réécrit la question en fin de run, rien ne change.
 */

export interface EarlyPersistDeps {
  /** Garantit la ligne du fil (idempotent) et renvoie son id en base. */
  initialize: () => Promise<{ remoteId: string }>;
  append: typeof appendMessage;
}

/** Format de stockage : celui de `aiSDKV6FormatAdapter` (le message sans son `id`). */
const FORMAT = "ai-sdk/v6";

/** `JSON.stringify` du message sans `id`, même forme que `aiSDKV6FormatAdapter.encode`. */
export function encodeAiSdkV6(message: UIMessage): string {
  // `id: undefined` : la clé disparaît du JSON (l'id est porté par la ligne).
  return JSON.stringify({ ...message, id: undefined });
}

/** Écrit la question tout de suite (avant la réponse). */
export async function persistUserMessageEarly(
  deps: EarlyPersistDeps,
  message: UIMessage,
  parentId: string | null,
): Promise<void> {
  const { remoteId } = await deps.initialize();
  await deps.append(remoteId, {
    id: message.id,
    parent_id: parentId,
    format: FORMAT,
    content: encodeAiSdkV6(message),
  });
}

/** Échec d'un tour, tel qu'enregistré dans `metadata.custom.error`. */
export interface RunError {
  code: AgentErrorCode;
  message: string;
}

/**
 * Accroche l'échec d'un tour au message assistant du tour : le dernier message s'il
 * est assistant (réponse partielle gardée, erreur dessous), sinon un message
 * assistant vide créé pour l'occasion. La lib l'écrit avec le reste du tour (fin de
 * run) : au rechargement, c'est le dernier message du fil et l'erreur réapparaît.
 */
export function withRunError(messages: UIMessage[], error: RunError, newId: () => string): UIMessage[] {
  const last = messages.at(-1);
  if (last?.role === "assistant") {
    const metadata = (last.metadata ?? {}) as { custom?: Record<string, unknown> };
    return [
      ...messages.slice(0, -1),
      { ...last, metadata: { ...metadata, custom: { ...metadata.custom, error } } },
    ];
  }
  return [...messages, { id: newId(), role: "assistant", parts: [], metadata: { custom: { error } } }];
}

/** Message assistant sans contenu ni erreur (ex. arrêt avant le premier mot) : rien à garder. */
export function isEmptyAssistant(message: UIMessage): boolean {
  return message.role === "assistant" && message.parts.length === 0 && readPersistedError(message.metadata) === null;
}

/**
 * Erreur persistée d'un message (`metadata.custom.error`), renvoyée sous la forme
 * JSON `{ code, message }` que lit `parseAgentError`. `null` si absente.
 * Une chaîne (et pas un objet) pour rester stable dans un sélecteur d'état.
 */
export function readPersistedError(metadata: unknown): string | null {
  if (!metadata || typeof metadata !== "object") return null;
  const custom = (metadata as { custom?: unknown }).custom;
  if (!custom || typeof custom !== "object") return null;
  const error = (custom as { error?: unknown }).error;
  if (!error || typeof error !== "object") return null;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (typeof code !== "string") return null;
  return JSON.stringify({ code, ...(typeof message === "string" ? { message } : {}) });
}
