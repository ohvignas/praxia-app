import { afterEach, describe, expect, it } from "vitest";

import { LegalPackKeyError, resolveKnowledgePackKeyHex } from "./legal-pack-db.js";

const saved = process.env.PRAXIA_PACK_KEY;
afterEach(() => {
  if (saved === undefined) delete process.env.PRAXIA_PACK_KEY;
  else process.env.PRAXIA_PACK_KEY = saved;
});

describe("resolveKnowledgePackKeyHex", () => {
  it("returns the explicit key", () => {
    expect(resolveKnowledgePackKeyHex("b".repeat(64))).toBe("b".repeat(64));
  });
  it("reads PRAXIA_PACK_KEY from env", () => {
    process.env.PRAXIA_PACK_KEY = "c".repeat(64);
    expect(resolveKnowledgePackKeyHex()).toBe("c".repeat(64));
  });
  it("returns null when absent", () => {
    delete process.env.PRAXIA_PACK_KEY;
    expect(resolveKnowledgePackKeyHex()).toBeNull();
  });
  it("throws on a malformed key", () => {
    expect(() => resolveKnowledgePackKeyHex("nothex")).toThrow(LegalPackKeyError);
  });
});
