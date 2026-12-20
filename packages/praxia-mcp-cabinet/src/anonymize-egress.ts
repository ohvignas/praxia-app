import { detectSync } from "@praxia/pii-detector";

/** Titres civils + nom(s) — complément regex-only pour l'egress MCP (sans GLiNER). */
const PARTICLE = "(?:d['’]|de |du |des |van |von ){0,4}";
const NAME_TOKEN = "[A-ZÀ-Ÿ][\\wà-ÿ'’\\-]{0,40}\\.?";
const TITLED_PERSON_NAME = new RegExp(
  `\\b(?:M\\.|Mme|Me\\.?|Mlle|Ma[iî]tre)\\s+${PARTICLE}${NAME_TOKEN}(?:[ -]${PARTICLE}${NAME_TOKEN}){0,3}`,
  "g",
);

/** Redacte une chaîne (regex PII + titres civils pour les noms sans GLiNER). */
function redactString(text: string): string {
  if (text.length === 0) return text;
  let out = detectSync(text).redactedText;
  out = out.replace(TITLED_PERSON_NAME, "[personne 1]");
  return out;
}

/**
 * Anonymise récursivement un payload JSON renvoyé par les tools MCP cabinet.
 * Utilisé pour l'accès externe (Cursor / Claude Desktop via SSE) : aucune PII
 * ne quitte la machine en clair.
 */
export function anonymizeCabinetPayload(data: unknown): unknown {
  if (data === null || data === undefined) return data;
  if (typeof data === "string") return redactString(data);
  if (typeof data === "number" || typeof data === "boolean") return data;
  if (Array.isArray(data)) return data.map((item) => anonymizeCabinetPayload(item));
  if (typeof data === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(data as Record<string, unknown>)) {
      out[key] = anonymizeCabinetPayload(value);
    }
    return out;
  }
  return data;
}
