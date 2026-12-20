import type { JSONValue, ModelMessage, ToolSet } from "ai";

/** Outil de recherche dans les pièces de l'affaire ouverte. */
export const FORCED_PIECE_SEARCH_TOOL = "chercher_dans_ce_dossier";

// 9 caractères alphanumériques : format exigé par Mistral (`^[a-zA-Z0-9]{9}$`), accepté partout.
const TOOL_CALL_ID = "praxiaF1p";

type Execute = (input: unknown, options: { toolCallId: string; messages: ModelMessage[]; abortSignal?: AbortSignal }) => unknown;

/**
 * Garde F-1 (#546) : une question de date en portée affaire ne se répond pas depuis la seule fiche. Ollama ignore
 * `tool_choice`, donc le serveur exécute lui-même la recherche dans les pièces avant le premier tour et rend l'appel et
 * son résultat sous forme de messages à placer avant la réponse du modèle. Outil absent ou en échec : `[]`, le tour
 * continue sans.
 */
export async function runForcedPieceSearch(input: {
  tools: ToolSet;
  question: string;
  limit?: number;
  abortSignal?: AbortSignal;
}): Promise<ModelMessage[]> {
  const execute = (input.tools[FORCED_PIECE_SEARCH_TOOL] as { execute?: Execute } | undefined)?.execute;
  if (typeof execute !== "function") return [];
  const args = { query: input.question, limit: input.limit ?? 5 };
  try {
    const result: unknown = await execute(args, {
      toolCallId: TOOL_CALL_ID,
      messages: [],
      ...(input.abortSignal ? { abortSignal: input.abortSignal } : {}),
    });
    // Valeur JSON stricte (champs `undefined` retirés) : le SDK valide les messages avant l'appel au modèle.
    const value = JSON.parse(JSON.stringify(result ?? null)) as JSONValue;
    return [
      {
        role: "assistant",
        content: [{ type: "tool-call", toolCallId: TOOL_CALL_ID, toolName: FORCED_PIECE_SEARCH_TOOL, input: args }],
      },
      {
        role: "tool",
        content: [
          { type: "tool-result", toolCallId: TOOL_CALL_ID, toolName: FORCED_PIECE_SEARCH_TOOL, output: { type: "json", value } },
        ],
      },
    ];
  } catch {
    return [];
  }
}
