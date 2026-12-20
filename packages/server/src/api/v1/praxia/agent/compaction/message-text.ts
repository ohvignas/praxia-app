// Aplatit un CoreMessage (string ou parts) en texte. Les parts d'outils ne sont PAS
// perdues : on garde un digest court (nom + extrait du resultat), pas le payload brut.
//
// Formes observees dans l'AI SDK v5 (@ai-sdk/provider-utils 4.x) :
//   ToolCallPart  : { type: 'tool-call',   toolName: string, input: unknown }
//   ToolResultPart: { type: 'tool-result', toolName: string, output: { type: 'text'|'json', value } }
// On reste defensif : fallbacks sur 'result'/'args' pour compatibilite future.

export function coreMessageToText(m: unknown): string {
  const content = (m as { content?: unknown }).content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map(partToText)
      .filter((s) => s.length > 0)
      .join(" ")
      .trim();
  }
  return "";
}

/**
 * Textes d'un message, découpés comme à l'envoi au modèle : ceux d'un assistant y sont collés, ceux d'un utilisateur
 * séparés. Même contenu exact, donc même empreinte dans le cache du masquage. Outils : extrait court, à part.
 */
export function coreMessageTexts(m: unknown): string[] {
  const { content, role } = m as { content?: unknown; role?: unknown };
  if (!Array.isArray(content)) return [coreMessageToText(m)];
  const isText = (p: unknown): p is { text: string } =>
    (p as { type?: unknown }).type === "text" && typeof (p as { text?: unknown }).text === "string";
  const texts = content.filter(isText).map((p) => p.text);
  const others = content.filter((p) => !isText(p)).map(partToText);
  return [...(role === "assistant" ? [texts.join("")] : texts), ...others].filter((t) => t.trim().length > 0);
}

function partToText(p: unknown): string {
  const part = p as {
    type?: unknown;
    text?: unknown;
    toolName?: unknown;
    // ToolResultPart (AI SDK v5) : output = { type: 'text'|'json', value }
    output?: unknown;
    // Fallbacks defensifs pour compatibilite
    result?: unknown;
    input?: unknown;
    args?: unknown;
  };

  // Part textuelle - cas le plus courant
  if (typeof part.text === "string") return part.text;

  const type = typeof part.type === "string" ? part.type : "";

  if (type.startsWith("tool")) {
    const name =
      typeof part.toolName === "string"
        ? part.toolName
        : type.replace(/^tool-?/, "") || "outil";

    // ToolResultPart : output peut etre { type: 'text'|'json', value } ou direct
    const rawOutput = part.output ?? part.result;
    if (rawOutput !== undefined) {
      // Deballe { type: 'text'|'json', value } produit par AI SDK v5
      const unwrapped =
        rawOutput !== null &&
        typeof rawOutput === "object" &&
        "value" in rawOutput
          ? (rawOutput).value
          : rawOutput;
      return `[outil ${name} -> ${digest(unwrapped)}]`;
    }

    // ToolCallPart (appel sans resultat encore)
    if (part.input !== undefined || part.args !== undefined) {
      return `[appel outil ${name}]`;
    }

    return `[outil ${name}]`;
  }

  return "";
}

function digest(v: unknown, max = 200): string {
  let s: string;
  try {
    s = typeof v === "string" ? v : JSON.stringify(v);
  } catch {
    s = String(v);
  }
  s = s.replace(/\s+/g, " ").trim();
  return s.length > max ? s.slice(0, max) + "..." : s;
}
