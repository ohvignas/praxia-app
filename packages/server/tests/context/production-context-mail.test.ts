import { describe, it, expect } from "vitest";
import type { PraxiaHandlerContext } from "../../src/api/v1/praxia/context.js";

describe("PraxiaHandlerContext expose mail", () => {
  it("accepte mail null", () => {
    const ctx = { mail: null } as Pick<PraxiaHandlerContext, "mail">;
    expect(ctx.mail).toBeNull();
  });
});
