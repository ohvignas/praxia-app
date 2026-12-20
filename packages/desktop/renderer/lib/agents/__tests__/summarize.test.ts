// packages/desktop/renderer/lib/agents/__tests__/summarize.test.ts
import { describe, it, expect } from "vitest";
import { summarizeOutput } from "../summarize";

describe("summarizeOutput", () => {
  it("summarizes results arrays", () => {
    expect(summarizeOutput({ results: [{ titre: "a" }, { titre: "b" }] })).toMatch(/2 résultat/);
  });
  it("summarizes agent text", () => {
    expect(summarizeOutput({ text: "Note de veille hebdomadaire détaillée" })).toMatch(/Note de veille/);
  });
  it("summarizes notification + stub", () => {
    expect(summarizeOutput({ notified: true, message: "ok" })).toMatch(/Notification/);
    expect(summarizeOutput({ stub: true, note: "non branché" })).toMatch(/non branché/i);
  });
  it("falls back gracefully", () => {
    expect(summarizeOutput({ a: 1, b: 2 })).toMatch(/2 champ/);
    expect(summarizeOutput(undefined)).toBe("Aucune donnée");
  });
});
