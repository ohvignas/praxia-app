import { describe, it, expect } from "vitest";
import { signalLabel } from "../ConformityTab";

describe("signalLabel", () => {
  it("maps jurisdiction_coverage to French", () => {
    expect(signalLabel("jurisdiction_coverage")).toBe("Couverture juridictionnelle");
  });
});
