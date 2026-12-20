import { describe, it, expect, vi } from "vitest";
import { onCasesChanged, emitCasesChanged } from "../cases-events";

describe("cases-events", () => {
  it("notifies every subscriber on emit", () => {
    const a = vi.fn();
    const b = vi.fn();
    const offA = onCasesChanged(a);
    const offB = onCasesChanged(b);
    emitCasesChanged();
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).toHaveBeenCalledTimes(1);
    offA();
    offB();
  });

  it("stops notifying after unsubscribe", () => {
    const a = vi.fn();
    const off = onCasesChanged(a);
    off();
    emitCasesChanged();
    expect(a).not.toHaveBeenCalled();
  });
});
