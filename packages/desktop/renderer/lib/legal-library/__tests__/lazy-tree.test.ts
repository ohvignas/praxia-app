import { describe, it, expect } from "vitest";
import { flattenVisible, type LazyNode } from "../lazy-tree";

const node = (id: string, hasChildren: boolean, depth = 1): LazyNode => ({
  id,
  title: id,
  depth,
  pathKey: id,
  hasChildren,
  articleNumber: null,
  expanded: false,
  children: undefined,
});

describe("flattenVisible", () => {
  it("shows roots only when collapsed", () => {
    const roots = [node("A", true), node("B", false)];
    expect(flattenVisible(roots).map((r) => r.id)).toEqual(["A", "B"]);
  });
  it("includes children of expanded nodes in order", () => {
    const a = { ...node("A", true), expanded: true, children: [node("A1", false, 2)] };
    expect(flattenVisible([a, node("B", false)]).map((r) => r.id)).toEqual(["A", "A1", "B"]);
  });
});
