import { describe, it, expect, vi } from "vitest";
import { chunkBuffer, backupBytes, restoreBytes, createVaultHttpClient, type VaultHttpClient } from "../electron/vault-backup";

function inMemoryClient(): VaultHttpClient & { store: Map<number, string> } {
  const store = new Map<number, string>();
  return {
    store,
    putChunk: (i, b64) => { store.set(i, b64); return Promise.resolve(); },
    getManifest: () => Promise.resolve({ chunkCount: store.size, totalBytes: 0, updatedAt: null }),
    getChunk: (i) => Promise.resolve({ blob_b64: store.get(i)! }),
    deleteVault: () => { store.clear(); return Promise.resolve(); },
  };
}

describe("chunkBuffer", () => {
  it("splits into pieces, last one smaller", () => {
    expect(chunkBuffer(Buffer.from("abcdefg"), 3).map((x) => x.toString())).toEqual(["abc", "def", "g"]);
  });
  it("single chunk when smaller than chunkSize", () => {
    expect(chunkBuffer(Buffer.from("ab"), 10)).toHaveLength(1);
  });
  it("throws on non-positive chunkSize", () => {
    expect(() => chunkBuffer(Buffer.from("a"), 0)).toThrow();
  });
});

describe("backup/restore round-trip", () => {
  it("backupBytes then restoreBytes reproduces the original bytes", async () => {
    const client = inMemoryClient();
    const original = Buffer.from("the quick brown fox ".repeat(100));
    const { chunkCount } = await backupBytes(original, client, 64);
    expect(chunkCount).toBe(client.store.size);
    const restored = await restoreBytes(client);
    expect(restored.equals(original)).toBe(true);
  });
  it("backup wipes a previous larger backup first (no orphan chunks)", async () => {
    const client = inMemoryClient();
    await backupBytes(Buffer.from("x".repeat(500)), client, 64); // many chunks
    await backupBytes(Buffer.from("small"), client, 64);          // 1 chunk
    expect(client.store.size).toBe(1);
    expect((await restoreBytes(client)).toString()).toBe("small");
  });
});

describe("createVaultHttpClient", () => {
  it("PUTs a chunk with Bearer auth + JSON body to the right URL", async () => {
    const fetchImpl = vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ok: true }), { status: 200 }))) as unknown as typeof fetch;
    const c = createVaultHttpClient({ portalUrl: "https://p/", licenseKey: "lic_x", fetchImpl });
    await c.putChunk(2, "QUJD");
    const calls = (fetchImpl as unknown as { mock: { calls: [string, RequestInit][] } }).mock.calls;
    expect(calls[0][0]).toBe("https://p/api/vault/blobs/2");
    expect(calls[0][1].method).toBe("PUT");
    expect((calls[0][1].headers as Record<string, string>).Authorization).toBe("Bearer lic_x");
    expect(JSON.parse(calls[0][1].body as string)).toEqual({ blob_b64: "QUJD" });
  });
  it("throws on a non-ok response", async () => {
    const fetchImpl = (() => Promise.resolve(new Response("nope", { status: 413 }))) as unknown as typeof fetch;
    const c = createVaultHttpClient({ portalUrl: "https://p", licenseKey: "lic_x", fetchImpl });
    await expect(c.putChunk(0, "QQ==")).rejects.toThrow();
  });
  it("getManifest returns the parsed manifest", async () => {
    const fetchImpl = (() => Promise.resolve(new Response(JSON.stringify({ chunkCount: 3, totalBytes: 9, updatedAt: "t" }), { status: 200 }))) as unknown as typeof fetch;
    const c = createVaultHttpClient({ portalUrl: "https://p", licenseKey: "lic_x", fetchImpl });
    expect(await c.getManifest()).toEqual({ chunkCount: 3, totalBytes: 9, updatedAt: "t" });
  });
});
