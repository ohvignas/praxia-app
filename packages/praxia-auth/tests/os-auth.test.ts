import { describe, expect, it } from "vitest";

import {
  ElectronAuthOsProviderStub,
  InMemoryAuthOsProvider,
} from "../src/os-auth.js";

describe("InMemoryAuthOsProvider", () => {
  it("encrypt then decrypt returns original data", async () => {
    const p = new InMemoryAuthOsProvider();
    const original = Buffer.from("secret-payload");
    const blob = await p.encrypt(original);
    const restored = await p.decrypt(blob);
    expect(restored.equals(original)).toBe(true);
  });

  it("isAvailable defaults to true", async () => {
    const p = new InMemoryAuthOsProvider();
    expect(await p.isAvailable()).toBe(true);
  });

  it("can be configured unavailable", async () => {
    const p = new InMemoryAuthOsProvider({ available: false });
    expect(await p.isAvailable()).toBe(false);
  });

  it("decrypt fails on invalid blob", async () => {
    const p = new InMemoryAuthOsProvider();
    await expect(p.decrypt(Buffer.from("not-our-format"))).rejects.toThrow(/invalid blob/);
  });
});

describe("ElectronAuthOsProviderStub", () => {
  it("isAvailable returns false (not wired)", async () => {
    const p = new ElectronAuthOsProviderStub();
    expect(await p.isAvailable()).toBe(false);
  });

  it("encrypt / decrypt reject with explicit error pointing to Plan 31", async () => {
    const p = new ElectronAuthOsProviderStub();
    await expect(p.encrypt(Buffer.from("x"))).rejects.toThrow(/Plan 31/);
    await expect(p.decrypt(Buffer.from("x"))).rejects.toThrow(/Plan 31/);
  });
});
