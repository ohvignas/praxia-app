// packages/desktop/renderer/lib/agents/__tests__/refs.test.ts
import { describe, it, expect } from "vitest";
import { parseSegments, insertRef, makeRef } from "../refs";

describe("refs", () => {
  it("parses text into text + ref segments", () => {
    const segs = parseSegments("Bonjour {{$:o1:results.0.titre}} fin");
    expect(segs).toEqual([
      { kind: "text", text: "Bonjour " },
      { kind: "ref", nodeId: "o1", path: "results.0.titre" },
      { kind: "text", text: " fin" },
    ]);
  });
  it("makeRef + insertRef append a token", () => {
    expect(makeRef("o1", "count")).toBe("{{$:o1:count}}");
    expect(insertRef("Voici ", "o1", "count")).toBe("Voici {{$:o1:count}}");
  });
});
