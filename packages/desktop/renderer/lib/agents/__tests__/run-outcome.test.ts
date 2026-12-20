import { describe, it, expect } from "vitest";
import { runOutcome } from "../summarize";

describe("runOutcome", () => {
  it("error when run failed", () => {
    expect(runOutcome([{ type: "run-done", status: "error" } as any]).state).toBe("error");
  });
  it("partial when a stub node ran", () => {
    const r = runOutcome([
      { type: "node-done", label: "Cassation", output: { stub: true, note: "x" } },
      { type: "run-done", status: "ok" },
    ]);
    expect(r.state).toBe("partial");
    expect(r.stubCount).toBe(1);
  });
  it("success when all nodes real", () => {
    const r = runOutcome([
      { type: "node-done", label: "Agent", output: { text: "ok" } },
      { type: "run-done", status: "ok" },
    ]);
    expect(r.state).toBe("success");
  });
});
