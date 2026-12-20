import { describe, it, expect, vi } from "vitest";
import { createInactivityWatchdog } from "../../src/api/v1/praxia/agent/route.js";

describe("createInactivityWatchdog", () => {
  it("aborte après idleMs sans bump()", () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const w = createInactivityWatchdog(controller, 120_000);
    vi.advanceTimersByTime(119_000);
    expect(controller.signal.aborted).toBe(false);
    vi.advanceTimersByTime(2_000);
    expect(controller.signal.aborted).toBe(true);
    w.stop();
    vi.useRealTimers();
  });

  it("bump() repousse l'échéance ; stop() désarme", () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const w = createInactivityWatchdog(controller, 120_000);
    vi.advanceTimersByTime(100_000);
    w.bump();
    vi.advanceTimersByTime(100_000);
    expect(controller.signal.aborted).toBe(false);
    w.stop();
    vi.advanceTimersByTime(300_000);
    expect(controller.signal.aborted).toBe(false);
    vi.useRealTimers();
  });
});
