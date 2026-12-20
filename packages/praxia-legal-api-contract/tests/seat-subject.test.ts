import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";

import { LegalApiTokenPayload, legalSeatSubjectOf } from "../src/index.js";

const key = randomBytes(32);
const of = (subscriptionId: string, seat: number, month = "2026-11") => legalSeatSubjectOf({ subscriptionId, seat, month }, key);

describe("legalSeatSubjectOf", () => {
  it("is stable, 22 characters and accepted as a token subject", () => {
    const sub = of("sub_1PxAbCdEf", 3);
    expect(sub).toBe(of("sub_1PxAbCdEf", 3));
    expect(LegalApiTokenPayload.shape.sub.safeParse(sub).success).toBe(true);
  });

  it("differs per seat, per subscription, per month and per key", () => {
    const base = of("sub_a", 1);
    expect(of("sub_a", 2)).not.toBe(base);
    expect(of("sub_b", 1)).not.toBe(base);
    expect(of("sub_a", 1, "2026-12")).not.toBe(base);
    expect(legalSeatSubjectOf({ subscriptionId: "sub_a", seat: 1, month: "2026-11" }, randomBytes(32))).not.toBe(base);
  });

  it("neighbouring (subscription, seat) pairs never collide", () => {
    expect(of("sub_a", 12)).not.toBe(of("sub_a1", 2));
    expect(of("sub_a1", 2)).not.toBe(of("sub_a12", 1));
  });

  it("refuses a short key and malformed inputs, without echoing them", () => {
    expect(() => legalSeatSubjectOf({ subscriptionId: "sub_a", seat: 1, month: "2026-11" }, randomBytes(16))).toThrow("subject key too short");
    for (const bad of [
      { subscriptionId: "", seat: 1, month: "2026-11" },
      { subscriptionId: "sub\0a", seat: 1, month: "2026-11" },
      { subscriptionId: "sub_a", seat: 0, month: "2026-11" },
      { subscriptionId: "sub_a", seat: 1.5, month: "2026-11" },
      { subscriptionId: "sub_a", seat: 1, month: "2026-13" },
      { subscriptionId: "sub_a", seat: 1, month: "2026-1" },
    ]) {
      let message = "";
      try {
        legalSeatSubjectOf(bad, key);
      } catch (e) {
        message = (e as Error).message;
      }
      expect(message).toMatch(/^invalid (subscription id|seat|month)$/);
    }
  });
});
