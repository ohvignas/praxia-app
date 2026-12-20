// packages/desktop/renderer/lib/agents/refs.ts
export type Segment = { kind: "text"; text: string } | { kind: "ref"; nodeId: string; path: string };
const RE = /\{\{\$:([^:}]+):([^}]*)\}\}/g;

export function makeRef(nodeId: string, path: string): string { return `{{$:${nodeId}:${path}}}`; }

export function parseSegments(value: string): Segment[] {
  const out: Segment[] = [];
  let last = 0;
  for (const m of value.matchAll(RE)) {
    const i = m.index ?? 0;
    if (i > last) out.push({ kind: "text", text: value.slice(last, i) });
    out.push({ kind: "ref", nodeId: m[1] ?? "", path: m[2] ?? "" });
    last = i + m[0].length;
  }
  if (last < value.length) out.push({ kind: "text", text: value.slice(last) });
  return out;
}

export function insertRef(value: string, nodeId: string, path: string): string {
  const sep = value.length > 0 && !value.endsWith(" ") ? " " : "";
  return value + sep + makeRef(nodeId, path);
}
