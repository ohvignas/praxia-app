export interface Item { json: Record<string, unknown> }

function asRecord(v: unknown): Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : { value: v };
}
function isItem(v: unknown): v is Item {
  return typeof v === "object" && v !== null && "json" in v && typeof v.json === "object";
}

export function toItems(output: unknown): Item[] {
  if (Array.isArray(output)) return output.map((o) => (isItem(o) ? o : { json: asRecord(o) }));
  if (output !== null && typeof output === "object") return [{ json: output as Record<string, unknown> }];
  return [{ json: { value: output } }];
}

export function getPath(obj: unknown, path: string): unknown {
  let cur: unknown = obj;
  for (const seg of path.split(".")) {
    if (cur === null || cur === undefined) return undefined;
    cur = (cur as Record<string, unknown>)[seg];
  }
  return cur;
}

const REF_RE = /\{\{\$:([^:}]+):([^}]*)\}\}/g;

export function resolveRefs(value: string, outputs: Record<string, Item[]>): string {
  return value.replace(REF_RE, (_m, nodeId: string, path: string) => {
    const items = outputs[nodeId];
    if (!items || !items[0]) return "";
    const v = getPath(items[0].json, path);
    if (v === undefined || v === null) return "";
    if (typeof v === "string") return v;
    if (typeof v === "number" || typeof v === "boolean" || typeof v === "bigint") return String(v);
    return JSON.stringify(v);
  });
}

export function resolveConfig(config: Record<string, unknown>, outputs: Record<string, Item[]>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(config)) out[k] = typeof v === "string" ? resolveRefs(v, outputs) : v;
  return out;
}
