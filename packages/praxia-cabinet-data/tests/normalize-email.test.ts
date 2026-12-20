import { describe, it, expect } from "vitest";
import { normalizeEmail, parseFromAddress } from "../src/normalize-email.js";

describe("normalizeEmail", () => {
  it("lowercase et trim", () => {
    expect(normalizeEmail("  Foo@Bar.COM ")).toBe("foo@bar.com");
  });
});

describe("parseFromAddress", () => {
  it("parse Nom <email>", () => {
    expect(parseFromAddress("Me Dupont <dupont@x.fr>")).toEqual({
      name: "Me Dupont",
      email: "dupont@x.fr",
    });
  });

  it("parse email seul", () => {
    expect(parseFromAddress("dupont@x.fr")).toEqual({
      name: null,
      email: "dupont@x.fr",
    });
  });
});
