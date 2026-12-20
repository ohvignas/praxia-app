import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  parseDeltaManifest,
  signDeltaManifest,
  verifyDeltaManifestSignature,
} from "../src/index.js";

const deltaManifest = {
  packId: "praxia-legal-fr",
  jurisdictionId: "FR",
  fromVersion: "2026.06.01",
  toVersion: "2026.06.02",
  generatedAt: "2026-06-02T00:00:00.000Z",
  addedCount: 2,
  updatedCount: 1,
  removedCount: 1,
  artifacts: [
    { path: "delta/2026.06.01-2026.06.02/documents.jsonl", sha256: "a".repeat(64), bytes: 256, role: "documents" },
    { path: "delta/2026.06.01-2026.06.02/tombstones.jsonl", sha256: "b".repeat(64), bytes: 32, role: "tombstones" },
  ],
} as const;

const { privateKey, publicKey } = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});
const otherKeyPair = generateKeyPairSync("ed25519", {
  publicKeyEncoding: { type: "spki", format: "pem" },
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
});

describe("delta manifest", () => {
  it("parses a valid delta manifest", () => {
    const parsed = parseDeltaManifest(deltaManifest);
    expect(parsed.fromVersion).toBe("2026.06.01");
    expect(parsed.toVersion).toBe("2026.06.02");
    expect(parsed.addedCount).toBe(2);
    expect(parsed.artifacts).toHaveLength(2);
  });

  it("rejects a negative count", () => {
    expect(() => parseDeltaManifest({ ...deltaManifest, addedCount: -1 })).toThrow();
  });

  it("rejects a non-integer count", () => {
    expect(() => parseDeltaManifest({ ...deltaManifest, removedCount: 1.5 })).toThrow();
  });

  it("rejects unsafe artifact paths", () => {
    for (const path of ["../secrets.jsonl", "C:/Users/antoine/secrets.jsonl", "https://example.com/x.jsonl"]) {
      expect(() =>
        parseDeltaManifest({
          ...deltaManifest,
          artifacts: [{ path, sha256: "a".repeat(64), bytes: 1, role: "documents" }],
        }),
      ).toThrow("invalid legal pack artifact path");
    }
  });

  it("verifies a signed delta manifest and rejects a wrong key", () => {
    const parsed = parseDeltaManifest(deltaManifest);
    const signature = signDeltaManifest(parsed, privateKey);
    expect(verifyDeltaManifestSignature(parsed, signature, publicKey)).toBe(true);
    expect(verifyDeltaManifestSignature(parsed, signature, otherKeyPair.publicKey)).toBe(false);
    expect(verifyDeltaManifestSignature({ ...parsed, toVersion: "2026.06.03" }, signature, publicKey)).toBe(false);
  });
});
