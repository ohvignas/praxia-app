import { describe, it, expect, beforeEach } from "vitest";
import { useCapabilities } from "../../renderer/lib/agent/capabilities-store";
describe("capabilities-store", () => {
  beforeEach(() => useCapabilities.getState().reset());
  it("toggle web search", () => {
    expect(useCapabilities.getState().forRequest().webSearch).toBe(false);
    useCapabilities.getState().toggle("webSearch");
    expect(useCapabilities.getState().forRequest().webSearch).toBe(true);
  });
  it("forRequest() expose un objet sérialisable", () => {
    const r = useCapabilities.getState().forRequest();
    expect(r).toMatchObject({ webSearch: false, deepResearch: false });
  });
});
