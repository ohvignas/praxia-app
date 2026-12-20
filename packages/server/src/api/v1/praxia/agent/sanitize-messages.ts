import { convertToModelMessages, type ModelMessage } from "ai";

/**
 * Convertit les UIMessages (assistant-ui) en ModelMessages pour le LLM, en TOLÉRANT les
 * messages laissés à un appel d'outil INCOMPLET par un abort — ouverture d'une nouvelle
 * conversation pendant un stream, bouton Stop, ou reload mid-réponse. Sans cette
 * tolérance, `convertToModelMessages` lève
 * `InvalidPromptError: messages do not match the ModelMessage[] schema` et la
 * conversation plante en rouge (bug concurrence chats).
 *
 * - `ignoreIncompleteToolCalls: true` : un appel d'outil resté en `input-streaming` /
 *   `input-available` (jamais résolu) est ABANDONNÉ au lieu de faire échouer toute la
 *   requête. Un tour d'outil NORMAL (`output-available`) est préservé intact.
 * - On retire ensuite les messages dont le contenu est devenu vide (toutes les parts
 *   étaient des appels incomplets abandonnés) : un ModelMessage à contenu vide n'apporte
 *   rien et peut être rejeté par certains providers.
 * - On ignore d'emblée les messages assistant SANS parts : c'est le message assistant
 *   d'un tour en échec, qui ne porte que l'erreur (`metadata.custom.error`, cf.
 *   `withRunError` côté client) pour l'afficher au rechargement. Il n'a rien à dire au modèle.
 */
export async function toModelMessages(
  uiMessages: Parameters<typeof convertToModelMessages>[0],
): Promise<ModelMessage[]> {
  const withContent = uiMessages.filter((m) => !(m.role === "assistant" && (m.parts?.length ?? 0) === 0));
  const converted = await convertToModelMessages(withContent, {
    ignoreIncompleteToolCalls: true,
  });
  return converted.filter((m) => !isEmptyContent(m.content));
}

function isEmptyContent(content: ModelMessage["content"]): boolean {
  if (typeof content === "string") return content.trim() === "";
  if (Array.isArray(content)) return content.length === 0;
  return false;
}
