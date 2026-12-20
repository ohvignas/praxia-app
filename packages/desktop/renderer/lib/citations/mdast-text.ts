/** Noeud mdast minimal (pas de dépendance directe à `mdast`/`unist`). */
export interface MdNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdNode[];
  data?: Record<string, unknown>;
  position?: { start: { offset?: number }; end: { offset?: number } };
}

const SKIPPED = new Set(["link", "linkReference", "code", "inlineCode"]);

/**
 * Remplace, dans chaque noeud texte (hors liens et code), la valeur par une
 * suite de noeuds quand `split` en renvoie une ; `null` laisse le noeud tel quel.
 */
export function replaceTextNodes(tree: MdNode, split: (node: MdNode) => MdNode[] | null): void {
  const children = tree.children;
  if (!children) return;
  const next: MdNode[] = [];
  for (const child of children) {
    if (child.type === "text" && typeof child.value === "string") {
      next.push(...(split(child) ?? [child]));
    } else {
      if (!SKIPPED.has(child.type)) replaceTextNodes(child, split);
      next.push(child);
    }
  }
  tree.children = next;
}

export function linkNode(url: string, text: string): MdNode {
  return { type: "link", url, children: [{ type: "text", value: text }] };
}
