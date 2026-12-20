import { describe, expect, it } from "vitest";
import { normalizeLegalQueryText } from "../../src/legal-remote/prepare-query.js";

describe("normalizeLegalQueryText", () => {
  it.each(["licenciement  abusif ?", "bail c( )/ commercial", " , ; préavis", "a".repeat(30) + " c( )/ b"])(
    "est idempotente : %j",
    (raw) => {
      const once = normalizeLegalQueryText(raw);
      expect(normalizeLegalQueryText(once)).toBe(once);
    },
  );
});
