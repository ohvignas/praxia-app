import { describe, it, expect } from "vitest";
import { toItems, getPath, resolveRefs, resolveConfig } from "../../src/api/v1/praxia/agents/data-refs.js";

describe("data-refs", () => {
  it("normalises any output into items", () => {
    expect(toItems({ a: 1 })).toEqual([{ json: { a: 1 } }]);
    expect(toItems([{ json: { a: 1 } }])).toEqual([{ json: { a: 1 } }]);
    expect(toItems([{ a: 1 }])).toEqual([{ json: { a: 1 } }]);
    expect(toItems("hi")).toEqual([{ json: { value: "hi" } }]);
  });
  it("reads dotted paths incl. array index", () => {
    const o = { results: [{ titre: "Cass. 12/03" }] };
    expect(getPath(o, "results.0.titre")).toBe("Cass. 12/03");
    expect(getPath(o, "nope.x")).toBeUndefined();
  });
  it("resolves {{$:nodeId:path}} tokens from outputs", () => {
    const outputs = { o1: [{ json: { results: [{ titre: "Cass. 12/03" }], count: 3 } }] };
    expect(resolveRefs("Voici: {{$:o1:results.0.titre}} ({{$:o1:count}})", outputs)).toBe("Voici: Cass. 12/03 (3)");
    expect(resolveRefs("{{$:missing:x}}", outputs)).toBe("");
  });
  it("resolveConfig resolves only string fields", () => {
    const outputs = { o1: [{ json: { count: 3 } }] };
    expect(resolveConfig({ to: "{{$:o1:count}} arrêts", limit: 5 }, outputs)).toEqual({ to: "3 arrêts", limit: 5 });
  });
});
