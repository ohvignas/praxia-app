import { describe, expect, it, vi } from "vitest";

import { HttpOtsClient, InMemoryOtsClient } from "../../src/timestamping/opentimestamps-client.js";

const SAMPLE_HASH = "a".repeat(64);

describe("InMemoryOtsClient", () => {
  it("submit retourne un proof avec hashHex + 1 calendar", async () => {
    const c = new InMemoryOtsClient();
    const p = await c.submit(SAMPLE_HASH);
    expect(p.hashHex).toBe(SAMPLE_HASH);
    expect(p.calendars).toEqual(["mock://test"]);
    expect(p.proof.length).toBeGreaterThan(0);
  });

  it("submit rejette un hash non-hex64", async () => {
    const c = new InMemoryOtsClient();
    await expect(c.submit("invalid")).rejects.toThrow(/invalid hashHex/);
  });

  it("verify confirme un proof valide", async () => {
    const c = new InMemoryOtsClient();
    const p = await c.submit(SAMPLE_HASH);
    const r = await c.verify(SAMPLE_HASH, p.proof);
    expect(r.status).toBe("confirmed");
  });

  it("verify rejette un proof tampered", async () => {
    const c = new InMemoryOtsClient();
    const p = await c.submit(SAMPLE_HASH);
    p.proof[5] = 0xff;
    const r = await c.verify(SAMPLE_HASH, p.proof);
    expect(r.status).toBe("invalid");
  });

  it("verify rejette si hashHex ≠ proof hash", async () => {
    const c = new InMemoryOtsClient();
    const p = await c.submit(SAMPLE_HASH);
    const r = await c.verify("b".repeat(64), p.proof);
    expect(r.status).toBe("invalid");
    expect(r.reason).toMatch(/hash mismatch/);
  });
});

describe("HttpOtsClient — round-trip via fetch mock", () => {
  function makeProofBytes(seed: number): Buffer {
    return Buffer.from(`proof-${seed}`.padEnd(32, "."), "utf-8");
  }

  it("submit POST aux 3 calendars + envelope contient les proofs reçus", async () => {
    const fetchImpl = vi.fn((url: string | URL) => {
      const s = String(url);
      const seed = s.includes("alice") ? 1 : s.includes("b.pool") ? 2 : 3;
      return Promise.resolve(new Response(makeProofBytes(seed), { status: 200 }));
    }) as unknown as typeof globalThis.fetch;
    const c = new HttpOtsClient({ fetchImpl });
    const p = await c.submit(SAMPLE_HASH);
    expect(p.calendars.length).toBe(3);
    const r = await c.verify(SAMPLE_HASH, p.proof);
    expect(r.status).toBe("pending");
  });

  it("submit tolère 2 calendars down si au moins 1 répond", async () => {
    let count = 0;
    const fetchImpl = vi.fn(() => {
      count++;
      if (count <= 2) return Promise.reject(new Error("network"));
      return Promise.resolve(new Response(makeProofBytes(99), { status: 200 }));
    }) as unknown as typeof globalThis.fetch;
    const c = new HttpOtsClient({ fetchImpl });
    const p = await c.submit(SAMPLE_HASH);
    expect(p.calendars.length).toBe(1);
  });

  it("submit rejette si tous les calendars échouent", async () => {
    const fetchImpl = vi.fn(async () =>
      Promise.resolve(new Response("err", { status: 500 })),
    ) as unknown as typeof globalThis.fetch;
    const c = new HttpOtsClient({ fetchImpl });
    await expect(c.submit(SAMPLE_HASH)).rejects.toThrow(/all calendars failed/);
  });

  it("verify rejette une enveloppe corrompue", async () => {
    const c = new HttpOtsClient();
    const r = await c.verify(SAMPLE_HASH, Buffer.from("garbage data here"));
    expect(r.status).toBe("invalid");
  });
});
