import type { TocNodeFixture, TocBranchFixture, TocLeafFixture } from "@/lib/fixtures/library";
import type { LegalLibraryTocEntryDto } from "@/lib/api/legal-library";

// Trade-off: the TOC DTO does not expose article_number — we use entry.id as
// the articleRef stand-in for leaves. Branch vs leaf is decided purely by
// whether an entry has children in the dataset.

const ROOT_KEY = "__root__";

function pathKey(parts: string[]): string {
  return parts.length === 0 ? ROOT_KEY : parts.join("\x00");
}

/**
 * Transforms a flat list of TOC entries (each carrying path[] + parent_path[])
 * into a recursive TocBranchFixture / TocLeafFixture tree.
 *
 * @param activeArticleRef  The currently-selected document id. Matching leaf is
 *                          marked active=true.
 */
export function buildTocTree(
  entries: readonly LegalLibraryTocEntryDto[],
  activeArticleRef?: string,
): readonly TocNodeFixture[] {
  if (entries.length === 0) return [];

  // Pass A: group entries by their parent_path key so we can quickly tell
  // whether any entry has children.
  const childrenOf = new Map<string, LegalLibraryTocEntryDto[]>();
  for (const entry of entries) {
    const parentKey = pathKey(entry.parent_path);
    if (!childrenOf.has(parentKey)) childrenOf.set(parentKey, []);
    childrenOf.get(parentKey)!.push(entry);
  }

  // Pass B: recursively build nodes from a given parent key.
  function buildNodes(parentKey: string, depth: number): TocNodeFixture[] {
    const children = childrenOf.get(parentKey) ?? [];
    return children.map((entry): TocNodeFixture => {
      const myKey = pathKey(entry.path);
      const myChildren = childrenOf.get(myKey);

      if (myChildren && myChildren.length > 0) {
        // This entry has children → render as branch.
        const branch: TocBranchFixture = {
          kind: "branch",
          label: entry.title,
          expanded: depth <= 1, // expand first two levels by default
          children: buildNodes(myKey, depth + 1),
        };
        return branch;
      }

      // No children → render as leaf. entry.id is the real document id (used to
      // fetch the article); the badge shows the article number when present.
      const leaf: TocLeafFixture = {
        kind: "leaf",
        documentId: entry.id,
        articleRef: entry.article_number ? `art. ${entry.article_number}` : "",
        label: entry.title,
        active: activeArticleRef !== undefined && entry.id === activeArticleRef,
      };
      return leaf;
    });
  }

  return buildNodes(ROOT_KEY, 0);
}

/**
 * Walks the tree and returns the document id of the very first leaf found,
 * or null if there are no leaves.
 */
export function findFirstLeafRef(nodes: readonly TocNodeFixture[]): string | null {
  for (const node of nodes) {
    if (node.kind === "leaf") return node.documentId;
    const found = findFirstLeafRef(node.children);
    if (found !== null) return found;
  }
  return null;
}
