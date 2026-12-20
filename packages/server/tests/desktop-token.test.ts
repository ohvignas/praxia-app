import { describe, expect, it } from "vitest";

import { createDesktopTokenAuth } from "../src/auth/desktop-token.js";

describe("createDesktopTokenAuth", () => {
  it("accepts only the configured desktop token", async () => {
    const auth = createDesktopTokenAuth("secret-token-with-enough-runtime-entropy");

    await expect(auth?.verifyBearer("secret-token-with-enough-runtime-entropy")).resolves.toEqual({
      userId: 42,
      cabinetId: "cab-1",
      isAdmin: true,
    });
    await expect(auth?.verifyBearer("demo")).resolves.toBeNull();
    await expect(auth?.verifyBearer(null)).resolves.toBeNull();
  });

  it("does not create auth when no runtime token exists", () => {
    expect(createDesktopTokenAuth("")).toBeNull();
    expect(createDesktopTokenAuth(undefined)).toBeNull();
  });

  it("does not create auth for a weak runtime token", () => {
    expect(createDesktopTokenAuth("short-token")).toBeNull();
  });
});
