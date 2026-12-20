import { describe, expect, it } from "vitest";

import { resolveTier, tierDisplayName } from "../src/tier-resolver.js";
import type { HardwareInfo } from "../src/types.js";

function hw(ramGb: number): HardwareInfo {
  return { ramGb, cpuArch: "test", diskFreeGb: 100 };
}

describe("resolveTier", () => {
  it("returns null below 8 GB", () => {
    expect(resolveTier(hw(4))).toBeNull();
    expect(resolveTier(hw(7))).toBeNull();
  });
  it("returns leger at 8-15 GB", () => {
    expect(resolveTier(hw(8))).toBe("leger");
    expect(resolveTier(hw(12))).toBe("leger");
    expect(resolveTier(hw(15))).toBe("leger");
  });
  it("returns standard at 16-31 GB", () => {
    expect(resolveTier(hw(16))).toBe("standard");
    expect(resolveTier(hw(24))).toBe("standard");
  });
  it("returns bon at 32-63 GB", () => {
    expect(resolveTier(hw(32))).toBe("bon");
    expect(resolveTier(hw(48))).toBe("bon");
  });
  it("returns pro at 64-127 GB", () => {
    expect(resolveTier(hw(64))).toBe("pro");
    expect(resolveTier(hw(96))).toBe("pro");
  });
  it("returns elite at 128+ GB", () => {
    expect(resolveTier(hw(128))).toBe("elite");
    expect(resolveTier(hw(256))).toBe("elite");
  });
});

describe("tierDisplayName", () => {
  it("returns human-readable names", () => {
    expect(tierDisplayName("leger")).toContain("8");
    expect(tierDisplayName("elite")).toContain("128");
  });
});
