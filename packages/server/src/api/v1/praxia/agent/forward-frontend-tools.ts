import { jsonSchema, type ToolSet } from "ai";

/**
 * Reproduit `frontendTools()` d'assistant-ui SANS dépendance React :
 * convertit les schémas JSON envoyés par le CLIENT en outils AI SDK SANS execute
 * (le modèle peut les appeler ; l'exécution se fait côté navigateur).
 *
 * `tools` vient du corps de requête (donnée NON fiable) : on narrow défensivement
 * et on IGNORE toute entrée malformée plutôt que de planter le stream (500).
 */
export function forwardFrontendTools(tools: unknown): ToolSet {
  const out: ToolSet = {};
  if (!tools || typeof tools !== "object" || Array.isArray(tools)) return out;

  for (const [name, raw] of Object.entries(tools as Record<string, unknown>)) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const tool = raw as { description?: unknown; parameters?: unknown };
    const params = tool.parameters;
    // JSON Schema = objet non-null, non-array. Sinon on saute (jsonSchema crasherait).
    if (!params || typeof params !== "object" || Array.isArray(params)) continue;

    out[name] = {
      ...(typeof tool.description === "string" ? { description: tool.description } : {}),
      inputSchema: jsonSchema(params as Parameters<typeof jsonSchema>[0]),
    };
  }
  return out;
}
