import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import {
  hashManifest,
  parseLegalPackManifest,
  signManifest,
  verifyManifestSignature,
} from "../src/index.js";

const manifest = {
  packId: "praxia-legal-fr",
  jurisdictionId: "FR",
  version: "2026.05.21",
  generatedAt: "2026-05-21T00:00:00.000Z",
  minAppVersion: "0.1.0",
  coverage: {
    label: "France - codes et jurisprudence selectionnes",
    canonicalNotice: "Verifier la source officielle avant tout acte ou depot.",
    jurisdictions: ["FR"],
    sourceKinds: ["statute", "case_law"],
  },
  sourceSnapshot: [
    { sourceId: "legifrance", checkedAt: "2026-05-21T00:00:00.000Z", upstreamVersion: "2026-05-21" },
  ],
  artifacts: [{ path: "metadata/fr.json", sha256: "a".repeat(64), bytes: 128, role: "metadata" }],
} as const;

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const privateKeyPem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
const publicKeyPem = publicKey.export({ format: "pem", type: "spki" }).toString();

describe("legal pack manifest", () => {
  it("parses and hashes manifests deterministically", () => {
    const parsed = parseLegalPackManifest(manifest);
    expect(parsed.jurisdictionId).toBe("FR");
    expect(hashManifest(parsed)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashManifest(parsed)).toBe(hashManifest({ ...parsed, packId: "praxia-legal-fr" }));
  });

  it("verifies signatures and rejects tampered versions", () => {
    const parsed = parseLegalPackManifest(manifest);
    const signature = signManifest(parsed, privateKeyPem);
    expect(verifyManifestSignature(parsed, signature, publicKeyPem)).toBe(true);
    expect(verifyManifestSignature({ ...parsed, version: "2026.05.22" }, signature, publicKeyPem)).toBe(false);
    expect(verifyManifestSignature(parsed, signature, "")).toBe(false);
  });

  it("rejects unsafe artifact paths", () => {
    for (const path of ["../secrets.json", "C:/Users/antoine/secrets.json", "https://example.com/pack.json"]) {
      expect(() =>
        parseLegalPackManifest({
          ...manifest,
          artifacts: [{ path, sha256: "a".repeat(64), bytes: 1, role: "metadata" }],
        }),
      ).toThrow("invalid legal pack artifact path");
    }
  });

  it("rejects unsafe pack identifiers and malformed app versions", () => {
    expect(() =>
      parseLegalPackManifest({
        ...manifest,
        packId: "../praxia-legal-fr",
      }),
    ).toThrow();
    expect(() =>
      parseLegalPackManifest({
        ...manifest,
        minAppVersion: "0.1.0-beta",
      }),
    ).toThrow();
  });

  it("requires coverage metadata on legal pack manifests", () => {
    const parsed = parseLegalPackManifest(manifest);

    expect(parsed.coverage.label).toContain("France");
    expect(parsed.coverage.jurisdictions).toEqual(["FR"]);
  });

  it("keeps a signed deltaGap mark, strictly shaped, and leaves a manifest without gap byte for byte unchanged", () => {
    const gap = { sinceTimestamp: "20261119-213000", oldestDelta: "20261123-213000" };
    const marked = parseLegalPackManifest({ ...manifest, deltaGap: gap });
    expect(marked.deltaGap).toEqual(gap);
    // La marque est couverte par la signature : la retirer l'invalide.
    const signature = signManifest(marked, privateKey.export({ type: "pkcs8", format: "pem" }).toString());
    const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
    expect(verifyManifestSignature(marked, signature, pem)).toBe(true);
    expect(verifyManifestSignature(parseLegalPackManifest(manifest), signature, pem)).toBe(false);
    expect(() => parseLegalPackManifest({ ...manifest, deltaGap: { ...gap, extra: 1 } })).toThrow();
    expect(() => parseLegalPackManifest({ ...manifest, deltaGap: { sinceTimestamp: "2026-11-19", oldestDelta: gap.oldestDelta } })).toThrow();
    // Sans trou : aucune clé `deltaGap`, donc mêmes octets signés qu'avant.
    expect(Object.keys(parseLegalPackManifest(manifest))).not.toContain("deltaGap");
    expect(hashManifest(parseLegalPackManifest(manifest))).toBe(hashManifest(manifest as never));
  });

  it("a manifest without a gap keeps the canonical bytes it had before the deltaGap field existed (frozen vector)", () => {
    // Empreinte relevée sur le schéma d'avant ADR-037 : si elle change, toutes les signatures déjà publiées tombent.
    expect(hashManifest(parseLegalPackManifest(manifest))).toBe("873a5d8ab9ad5651e2ff431430ac3238196f99b6b3c1a1f5c8c4f33da372a046");
  });

  it("parse et signe un manifeste à paliers (tier + additionalTiers, sans stripper)", () => {
    const coreManifest = {
      ...manifest,
      tier: "core",
      additionalTiers: [{ tier: "case_law", path: "jurisprudence" }],
    };
    const parsed = parseLegalPackManifest(coreManifest);
    expect(parsed.tier).toBe("core");
    expect(parsed.additionalTiers).toEqual([{ tier: "case_law", path: "jurisprudence" }]);
    // La signature couvre tier/additionalTiers : un manifeste re-parsé doit vérifier.
    const signature = signManifest(parsed, privateKeyPem);
    expect(verifyManifestSignature(parsed, signature, publicKeyPem)).toBe(true);
    // Retirer un palier = falsification → la signature ne vérifie plus.
    expect(
      verifyManifestSignature({ ...parsed, additionalTiers: [] }, signature, publicKeyPem),
    ).toBe(false);

    // Le manifeste du palier jurisprudence porte tier:"case_law" et pas d'additionalTiers.
    const caseLaw = parseLegalPackManifest({ ...manifest, tier: "case_law" });
    expect(caseLaw.tier).toBe("case_law");
    expect(caseLaw.additionalTiers).toBeUndefined();
  });

  it("rejette un chemin de palier non sûr (underscore, traversal)", () => {
    for (const path of ["case_law", "../jurisprudence", "a/b"]) {
      expect(() =>
        parseLegalPackManifest({
          ...manifest,
          tier: "core",
          additionalTiers: [{ tier: "case_law", path }],
        }),
      ).toThrow();
    }
  });

  it("rejects manifests that pretend to have coverage without source kinds", () => {
    expect(() =>
      parseLegalPackManifest({
        ...manifest,
        coverage: {
          label: "Toute la loi francaise complete",
          canonicalNotice: "",
          jurisdictions: [],
          sourceKinds: [],
        },
      }),
    ).toThrow();
  });
});
