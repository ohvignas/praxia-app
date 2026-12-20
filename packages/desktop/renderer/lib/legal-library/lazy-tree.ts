export interface LazyNode {
  id: string;
  title: string;
  depth: number;
  pathKey: string;
  hasChildren: boolean;
  articleNumber: string | null;
  expanded: boolean;
  children?: LazyNode[] | undefined; // undefined = not yet loaded
}

/** Flatten only expanded subtrees into a single render list (for virtualization). */
export function flattenVisible(nodes: LazyNode[]): LazyNode[] {
  const out: LazyNode[] = [];
  const walk = (list: LazyNode[]): void => {
    for (const n of list) {
      out.push(n);
      if (n.expanded && n.children) walk(n.children);
    }
  };
  walk(nodes);
  return out;
}

/** Immutably set children/expanded on the node with the given pathKey. */
export function setChildren(nodes: LazyNode[], pathKey: string, children: LazyNode[]): LazyNode[] {
  return nodes.map((n) =>
    n.pathKey === pathKey
      ? { ...n, expanded: true, children }
      : n.children
        ? { ...n, children: setChildren(n.children, pathKey, children) }
        : n,
  );
}

export function toggle(nodes: LazyNode[], pathKey: string): LazyNode[] {
  return nodes.map((n) =>
    n.pathKey === pathKey
      ? { ...n, expanded: !n.expanded }
      : n.children
        ? { ...n, children: toggle(n.children, pathKey) }
        : n,
  );
}
