import { describe, expect, it } from "vitest";

import { RbacError, assertRole, hasRole } from "../../src/auth/rbac.js";

describe("hasRole", () => {
  it("admin satisfait toutes les exigences", () => {
    expect(hasRole("admin", "admin")).toBe(true);
    expect(hasRole("admin", "manager")).toBe(true);
    expect(hasRole("admin", "lawyer")).toBe(true);
    expect(hasRole("admin", "readonly")).toBe(true);
  });

  it("readonly ne satisfait que readonly", () => {
    expect(hasRole("readonly", "readonly")).toBe(true);
    expect(hasRole("readonly", "lawyer")).toBe(false);
    expect(hasRole("readonly", "admin")).toBe(false);
  });

  it("lawyer satisfait lawyer + readonly", () => {
    expect(hasRole("lawyer", "lawyer")).toBe(true);
    expect(hasRole("lawyer", "readonly")).toBe(true);
    expect(hasRole("lawyer", "manager")).toBe(false);
  });
});

describe("assertRole", () => {
  it("ne throw pas si rôle suffisant", () => {
    expect(() => assertRole("admin", "manager")).not.toThrow();
  });

  it("throw RbacError si rôle insuffisant", () => {
    expect(() => assertRole("readonly", "admin")).toThrow(RbacError);
  });
});
