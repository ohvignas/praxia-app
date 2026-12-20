import { describe, expect, it } from "vitest";

import { buildPackKeyDefine } from "../scripts/pack-key-bake.mjs";

describe("buildPackKeyDefine", () => {
  it("bakes a valid 64-hex key", () => {
    const { defines, baked } = buildPackKeyDefine({ PRAXIA_PACK_KEY: "e".repeat(64) });
    expect(baked).toBe(true);
    expect(defines["process.env.PRAXIA_PACK_KEY"]).toBe(JSON.stringify("e".repeat(64)));
  });
  it("skips when absent", () => {
    expect(buildPackKeyDefine({}).baked).toBe(false);
    expect(buildPackKeyDefine({}).defines).toEqual({});
  });
  it("skips when malformed", () => {
    expect(buildPackKeyDefine({ PRAXIA_PACK_KEY: "short" }).baked).toBe(false);
    expect(buildPackKeyDefine({ PRAXIA_PACK_KEY: "z".repeat(64) }).baked).toBe(false);
  });
});
