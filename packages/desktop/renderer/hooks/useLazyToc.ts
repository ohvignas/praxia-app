import { useCallback, useEffect, useState } from "react";
import {
  getLegalLibraryTocRoots,
  getLegalLibraryTocChildren,
  type LegalLibraryTocLazyEntryDto,
} from "@/lib/api/legal-library";
import { type LazyNode, setChildren, toggle as toggleNodes } from "@/lib/legal-library/lazy-tree";

/** Map a server DTO to a LazyNode, using `path_key` verbatim (opaque, never recomputed). */
const toNode = (e: LegalLibraryTocLazyEntryDto): LazyNode => ({
  id: e.id,
  title: e.title,
  depth: e.depth,
  pathKey: e.path_key,
  hasChildren: e.has_children,
  articleNumber: e.article_number,
  expanded: false,
  children: undefined,
});

export interface UseLazyTocResult {
  nodes: LazyNode[];
  onToggle: (node: LazyNode) => void;
}

/**
 * Loads the TOC roots on mount (limit 300). `onToggle` lazily fetches a node's
 * children once (limit 500) via `getLegalLibraryTocChildren(jur, node.pathKey)`
 * and applies `setChildren`; on subsequent toggles it just flips `expanded`.
 */
export function useLazyToc(jurisdictionId: string | null): UseLazyTocResult {
  const [nodes, setNodes] = useState<LazyNode[]>([]);

  useEffect(() => {
    if (jurisdictionId === null) {
      setNodes([]);
      return;
    }
    let cancelled = false;
    getLegalLibraryTocRoots(jurisdictionId, { limit: 300 })
      .then((p) => {
        if (!cancelled) setNodes(p.data.map(toNode));
      })
      .catch(() => {
        if (!cancelled) setNodes([]);
      });
    return () => {
      cancelled = true;
    };
  }, [jurisdictionId]);

  const onToggle = useCallback(
    (node: LazyNode) => {
      if (jurisdictionId === null) return;
      if (!node.expanded && node.children === undefined && node.hasChildren) {
        getLegalLibraryTocChildren(jurisdictionId, node.pathKey, { limit: 500 })
          .then((p) => setNodes((cur) => setChildren(cur, node.pathKey, p.data.map(toNode))))
          .catch(() => undefined);
      } else {
        setNodes((cur) => toggleNodes(cur, node.pathKey));
      }
    },
    [jurisdictionId],
  );

  return { nodes, onToggle };
}
