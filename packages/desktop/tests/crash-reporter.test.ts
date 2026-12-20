import { describe, it, expect } from "vitest";
import { localCrashReporterOptions } from "../electron/crash-reporter";

describe("localCrashReporterOptions", () => {
  it("never uploads crash data to a remote server (sovereignty)", () => {
    const opts = localCrashReporterOptions();
    expect(opts.uploadToServer).toBe(false);
  });
  it("does not point at any submit endpoint", () => {
    expect(localCrashReporterOptions().submitURL).toBe("");
  });
  it("identifies the product and compresses dumps", () => {
    const opts = localCrashReporterOptions();
    expect(opts.productName).toBe("Praxia");
    expect(opts.companyName).toBe("Illith");
    expect(opts.compress).toBe(true);
  });
});
