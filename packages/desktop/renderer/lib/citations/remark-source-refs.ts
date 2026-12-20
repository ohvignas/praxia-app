import type { PraxiaSource } from "@/lib/api/chat";
import { linkNode, replaceTextNodes, type MdNode } from "./mdast-text";

export const SOURCE_LINK_PREFIX = "praxia-source:";

/** Change `[n]` en lien `praxia-source:n`, seulement si `n` existe dans `sources`. */
export function remarkSourceRefs(sources: PraxiaSource[]) {
  const known = new Set(sources.map((s) => s.n));
  return () => (tree: unknown): void => {
    if (known.size === 0) return;
    replaceTextNodes(tree as MdNode, (node) => {
      const value = node.value ?? "";
      const out: MdNode[] = [];
      let last = 0;
      for (const m of value.matchAll(/\[(\d{1,3})\]/g)) {
        const n = Number(m[1]);
        if (!known.has(n)) continue;
        const start = m.index ?? 0;
        if (start > last) out.push({ type: "text", value: value.slice(last, start) });
        out.push(linkNode(`${SOURCE_LINK_PREFIX}${n}`, m[0]));
        last = start + m[0].length;
      }
      if (out.length === 0) return null;
      if (last < value.length) out.push({ type: "text", value: value.slice(last) });
      return out;
    });
  };
}
