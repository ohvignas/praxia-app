import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import type { PraxiaStorageLayout } from "../electron/storage-config";
import { resolveStorageLayout } from "../electron/storage-config";
import {
  computeStorageUsage,
  createStorageUsageCache,
  directorySize,
  type StorageUsage,
} from "../electron/storage-usage";

function tmpRoot(): string {
  return mkdtempSync(join(tmpdir(), "praxia-usage-"));
}

describe("directorySize", () => {
  it("returns 0 for a missing path", () => {
    expect(directorySize(join(tmpRoot(), "nope"))).toBe(0);
  });

  it("sums file sizes recursively", () => {
    const root = tmpRoot();
    mkdirSync(join(root, "sub"), { recursive: true });
    writeFileSync(join(root, "a.bin"), Buffer.alloc(1000));
    writeFileSync(join(root, "sub", "b.bin"), Buffer.alloc(500));
    expect(directorySize(root)).toBe(1500);
  });
});

describe("computeStorageUsage", () => {
  it("splits total into models vs data (total - models)", () => {
    const root = tmpRoot();
    const layout = resolveStorageLayout(root);
    mkdirSync(layout.ollamaModelsDir, { recursive: true });
    mkdirSync(layout.serverStorageDir, { recursive: true });
    writeFileSync(join(layout.ollamaModelsDir, "model.gguf"), Buffer.alloc(4000));
    writeFileSync(join(layout.serverStorageDir, "praxia-data.db"), Buffer.alloc(1000));

    const usage = computeStorageUsage(layout);
    expect(usage.modelsBytes).toBe(4000);
    expect(usage.totalBytes).toBeGreaterThanOrEqual(5000);
    expect(usage.dataBytes).toBe(usage.totalBytes - usage.modelsBytes);
  });

  it("reports zero usage for an empty (but resolvable) layout", () => {
    const usage = computeStorageUsage(resolveStorageLayout(tmpRoot()));
    expect(usage.totalBytes).toBe(0);
    expect(usage.modelsBytes).toBe(0);
    expect(usage.dataBytes).toBe(0);
  });
});

describe("createStorageUsageCache", () => {
  it("computes once then serves the cached value within the TTL, and recomputes after it expires", () => {
    const layout = resolveStorageLayout(tmpRoot());
    let calls = 0;
    let clock = 1_000;
    const compute = (_l: PraxiaStorageLayout): StorageUsage => {
      calls += 1;
      return { totalBytes: calls, modelsBytes: 0, dataBytes: calls };
    };
    const cached = createStorageUsageCache({ ttlMs: 30_000, now: () => clock, compute });

    // First call computes.
    expect(cached(layout)).toEqual({ totalBytes: 1, modelsBytes: 0, dataBytes: 1 });
    expect(calls).toBe(1);

    // Subsequent call within the TTL returns the SAME value without recomputing.
    clock = 1_000 + 29_999;
    expect(cached(layout)).toEqual({ totalBytes: 1, modelsBytes: 0, dataBytes: 1 });
    expect(calls).toBe(1);

    // Once the TTL has elapsed, it recomputes (fresh value).
    clock = 1_000 + 30_000;
    expect(cached(layout)).toEqual({ totalBytes: 2, modelsBytes: 0, dataBytes: 2 });
    expect(calls).toBe(2);
  });

  it("delegates to the real computeStorageUsage by default (same shape)", () => {
    const root = tmpRoot();
    const layout = resolveStorageLayout(root);
    mkdirSync(layout.ollamaModelsDir, { recursive: true });
    writeFileSync(join(layout.ollamaModelsDir, "model.gguf"), Buffer.alloc(2000));
    const cached = createStorageUsageCache();
    expect(cached(layout)).toEqual(computeStorageUsage(layout));
  });
});
