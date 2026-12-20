import { describe, expect, it } from "vitest";

import { createSingleFlight } from "../electron/single-flight";

describe("createSingleFlight", () => {
  it("shares the same running promise instead of starting duplicate work", async () => {
    let calls = 0;
    const singleFlight = createSingleFlight(async () => {
      calls += 1;
      return "ready";
    });

    const [first, second] = await Promise.all([singleFlight.run(), singleFlight.run()]);

    expect(first).toBe("ready");
    expect(second).toBe("ready");
    expect(calls).toBe(1);
  });

  it("allows a retry after a failure", async () => {
    let calls = 0;
    const singleFlight = createSingleFlight(async () => {
      calls += 1;
      if (calls === 1) throw new Error("boom");
      return "ready";
    });

    await expect(singleFlight.run()).rejects.toThrow("boom");

    await expect(singleFlight.run()).resolves.toBe("ready");
    expect(calls).toBe(2);
  });
});
