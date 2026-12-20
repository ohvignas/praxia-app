export type ParsedTextToolCall = {
  toolName: string;
  input: Record<string, unknown>;
};

/**
 * Parse a leaked plain-text tool call (model printed JSON instead of using the
 * native tool channel). Accepts both `parameters` (Anthropic-style) and
 * `arguments` (OpenAI-style). Null values are dropped so optional fields like
 * `limit: null` do not reach the tool.
 */
export function parseTextToolCall(text: string): ParsedTextToolCall | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }

  const obj = parsed as {
    name?: unknown;
    parameters?: unknown;
    arguments?: unknown;
  };
  if (typeof obj.name !== "string" || obj.name.length === 0) {
    return null;
  }

  const rawInput = obj.parameters ?? obj.arguments;
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
    return null;
  }

  const input: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(rawInput)) {
    if (value !== null) input[key] = value;
  }
  return { toolName: obj.name, input };
}

export function isLeakedTextToolCall(text: string): boolean {
  return parseTextToolCall(text) !== null;
}
