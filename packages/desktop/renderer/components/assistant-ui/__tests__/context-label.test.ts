import { describe, it, expect } from "vitest";
import { formatContextLabel } from "../context-label";

describe("formatContextLabel", () => {
  it("8192 → « 8k contexte »", () => expect(formatContextLabel(8192)).toBe("8k contexte"));
  it("16384 → « 16k contexte »", () => expect(formatContextLabel(16384)).toBe("16k contexte"));
  it("undefined → chaîne vide (ancien build)", () => expect(formatContextLabel(undefined)).toBe(""));
});
