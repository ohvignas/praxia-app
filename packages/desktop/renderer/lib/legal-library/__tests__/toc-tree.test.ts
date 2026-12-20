import { describe, it, expect } from "vitest";
import { buildTocTree } from "../toc-tree";
import type { LegalLibraryTocEntryDto } from "@/lib/api/legal-library";

function makeEntry(
  overrides: Partial<LegalLibraryTocEntryDto> & {
    id: string;
    title: string;
    path: string[];
    parent_path: string[];
  },
): LegalLibraryTocEntryDto {
  return {
    jurisdiction_id: "FR",
    source_id: "legifrance",
    source_kind: "code",
    depth: overrides.path.length,
    ...overrides,
  };
}

describe("buildTocTree", () => {
  it("returns empty array for empty input", () => {
    expect(buildTocTree([])).toEqual([]);
  });

  it("returns a single leaf for a single root entry with no children", () => {
    const entries: LegalLibraryTocEntryDto[] = [
      makeEntry({ id: "art-1", title: "Article 1", path: ["Article 1"], parent_path: [], article_number: "1" }),
    ];
    const tree = buildTocTree(entries);
    expect(tree).toHaveLength(1);
    const node = tree[0];
    expect(node).toBeDefined();
    if (!node) return;
    expect(node.kind).toBe("leaf");
    if (node.kind === "leaf") {
      // documentId is the fetch id; articleRef is the display badge.
      expect(node.documentId).toBe("art-1");
      expect(node.articleRef).toBe("art. 1");
      expect(node.label).toBe("Article 1");
      expect(node.active).toBe(false);
    }
  });

  it("leaves the badge empty when no article number is present", () => {
    const entries: LegalLibraryTocEntryDto[] = [
      makeEntry({ id: "doc-x", title: "Décret X", path: ["Décret X"], parent_path: [] }),
    ];
    const node = buildTocTree(entries)[0];
    if (node?.kind === "leaf") {
      expect(node.documentId).toBe("doc-x");
      expect(node.articleRef).toBe("");
    }
  });

  it("nests two children under one branch when they share a parent", () => {
    const entries: LegalLibraryTocEntryDto[] = [
      makeEntry({ id: "branch-1", title: "Livre I", path: ["Livre I"], parent_path: [] }),
      makeEntry({ id: "leaf-a", title: "Article A", path: ["Livre I", "Article A"], parent_path: ["Livre I"] }),
      makeEntry({ id: "leaf-b", title: "Article B", path: ["Livre I", "Article B"], parent_path: ["Livre I"] }),
    ];
    const tree = buildTocTree(entries);
    expect(tree).toHaveLength(1);
    const node = tree[0];
    expect(node).toBeDefined();
    if (!node) return;
    expect(node.kind).toBe("branch");
    if (node.kind !== "branch") return;
    expect(node.label).toBe("Livre I");
    expect(node.children).toHaveLength(2);
    const childKinds = node.children.map((c) => c.kind);
    expect(childKinds).toEqual(["leaf", "leaf"]);
  });

  it("marks the matching leaf active when activeArticleRef is provided", () => {
    const entries: LegalLibraryTocEntryDto[] = [
      makeEntry({ id: "leaf-x", title: "Article X", path: ["Article X"], parent_path: [] }),
      makeEntry({ id: "leaf-y", title: "Article Y", path: ["Article Y"], parent_path: [] }),
    ];
    const tree = buildTocTree(entries, "leaf-x");
    const leafX = tree.find((n) => n.kind === "leaf" && n.documentId === "leaf-x");
    const leafY = tree.find((n) => n.kind === "leaf" && n.documentId === "leaf-y");
    expect(leafX).toBeDefined();
    expect(leafY).toBeDefined();
    if (leafX?.kind === "leaf") expect(leafX.active).toBe(true);
    if (leafY?.kind === "leaf") expect(leafY.active).toBe(false);
  });
});
