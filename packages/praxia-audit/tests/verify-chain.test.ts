import { describe, expect, it } from "vitest";

import { AuditLogger } from "../src/audit-logger.js";
import { verifyChain } from "../src/verify-chain.js";

import { makeMockPrisma } from "./_mock-prisma.js";

async function seedChain(logger: AuditLogger, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    await logger.log({ user_id: i, action_type: "chat" });
  }
}

describe("verifyChain — chaîne intacte", () => {
  it("returns ok=true on an empty DB", async () => {
    const { prisma } = makeMockPrisma();
    const r = await verifyChain(prisma);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.checked).toBe(0);
  });

  it("returns ok=true after appending N entries via logger", async () => {
    const { prisma } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    await seedChain(logger, 10);
    const r = await verifyChain(prisma);
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.checked).toBe(10);
  });
});

describe("verifyChain — détection de tampering", () => {
  it("detects modification of an audit field (entry_hash_mismatch)", async () => {
    const { prisma, rows } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    await seedChain(logger, 5);

    const target = rows[2];
    expect(target).toBeDefined();
    target!.tokens_in = 9999;

    const r = await verifyChain(prisma);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe("entry_hash_mismatch");
      expect(r.failedId).toBe(target!.id);
    }
  });

  it("detects modification of entry_hash directly", async () => {
    const { prisma, rows } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    await seedChain(logger, 5);

    const tampered = rows[1];
    expect(tampered).toBeDefined();
    const originalHash = tampered!.entry_hash;
    tampered!.entry_hash = "deadbeef".repeat(8);

    const r = await verifyChain(prisma);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe("entry_hash_mismatch");
      expect(r.failedId).toBe(tampered!.id);
      expect(r.expected).toBe(originalHash);
    }
  });

  it("detects removal of an entry (chain_break on the next one)", async () => {
    const { prisma, rows } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    await seedChain(logger, 4);

    rows.splice(1, 1);

    const r = await verifyChain(prisma);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe("chain_break");
    }
  });

  it("detects missing genesis (first entry has wrong prev_log_hash)", async () => {
    const { prisma, rows } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    await seedChain(logger, 3);

    const first = rows[0];
    expect(first).toBeDefined();
    first!.prev_log_hash = "should-be-null";

    const r = await verifyChain(prisma);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.reason).toBe("missing_genesis");
      expect(r.failedId).toBe(first!.id);
    }
  });
});

describe("verifyChain — perf sanity", () => {
  it("verifies 1000 entries in < 2s (target Plan 07 : 100k < 5s)", async () => {
    const { prisma } = makeMockPrisma();
    const logger = new AuditLogger(prisma);
    for (let i = 0; i < 1000; i++) {
      await logger.log({ user_id: i, action_type: "chat" });
    }
    const start = performance.now();
    const r = await verifyChain(prisma);
    const elapsed = performance.now() - start;
    expect(r.ok).toBe(true);
    expect(elapsed).toBeLessThan(2000);
  });
});
