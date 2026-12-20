import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import { parseLegalPackManifest, signManifest, verifyManifestSignature } from "./manifest.js";
import type { LegalPackManifest } from "./types.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pub = publicKey.export({ type: "spki", format: "pem" }).toString();
const priv = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

const baseManifest = {
  packId: "fr-official",
  jurisdictionId: "FR" as const,
  version: "2026.06.05",
  generatedAt: "2026-06-05T00:00:00.000Z",
  minAppVersion: "0.1.0",
  coverage: {
    label: "France officielle de test",
    canonicalNotice: "Vérifier la source officielle avant tout acte.",
    jurisdictions: ["FR" as const],
    sourceKinds: ["statute" as const],
  },
  sourceSnapshot: [
    { sourceId: "s1", checkedAt: "2026-06-05T00:00:00.000Z", upstreamVersion: "v1" },
  ],
  clientSearchIndex: true,
  artifacts: [
    {
      path: "documents.jsonl.gz",
      sha256: "0".repeat(64),
      bytes: 10,
      role: "documents" as const,
      uncompressedSha256: "a".repeat(64),
      uncompressedBytes: 42,
    },
  ],
};

describe("manifest uncompressedSha256 / uncompressedBytes on artifacts", () => {
  it("keeps uncompressedSha256 and uncompressedBytes on a gzip artifact", () => {
    const m = parseLegalPackManifest(baseManifest);
    expect(m.artifacts[0]?.uncompressedSha256).toBe("a".repeat(64));
    expect(m.artifacts[0]?.uncompressedBytes).toBe(42);
  });

  it("treats the fields as optional (plain artifact without them still parses)", () => {
    const m = parseLegalPackManifest({
      ...baseManifest,
      artifacts: [{ path: "coverage.json", sha256: "1".repeat(64), bytes: 5, role: "metadata" }],
    });
    expect(m.artifacts[0]?.uncompressedSha256).toBeUndefined();
    expect(m.artifacts[0]?.uncompressedBytes).toBeUndefined();
  });

  it("signs and verifies a manifest carrying the uncompressed fields (round-trip)", () => {
    const manifest = parseLegalPackManifest(baseManifest);
    const signature = signManifest(manifest, priv);
    expect(verifyManifestSignature(manifest, signature, pub)).toBe(true);

    // Tampering with the uncompressed hash must break the signature: the field is
    // part of the canonical JSON that gets signed.
    const tampered: LegalPackManifest = {
      ...manifest,
      artifacts: manifest.artifacts.map((artifact) => ({
        ...artifact,
        uncompressedSha256: "b".repeat(64),
      })),
    };
    expect(verifyManifestSignature(tampered, signature, pub)).toBe(false);
  });
});
