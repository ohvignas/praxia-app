import { createHash, generateKeyPairSync } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { signManifest } from "@praxia/legal-knowledge";
import { describe, expect, it } from "vitest";

import { createLegalIntegrityGuard } from "../src/api/v1/praxia/legal-library/integrity-guard.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pubPem = publicKey.export({ type: "spki", format: "pem" }).toString();
const privPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();

function sha256(value: string): string {
  return createHash("sha256").update(Buffer.from(value, "utf8")).digest("hex");
}

function writeSignedPack(dataRoot: string, body: string): string {
  const dir = join(dataRoot, "legal-knowledge", "active", "FR");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "documents.jsonl"), body);
  const manifest = {
    packId: "frtest",
    jurisdictionId: "FR",
    version: "2026.06.01",
    generatedAt: "2026-06-01T00:00:00.000Z",
    minAppVersion: "0.1.0",
    coverage: { label: "t", canonicalNotice: "n", jurisdictions: ["FR"], sourceKinds: ["statute"] },
    sourceSnapshot: [{ sourceId: "s1", checkedAt: "2026-06-01T00:00:00.000Z", upstreamVersion: "v1" }],
    artifacts: [
      { path: "documents.jsonl", sha256: sha256(body), bytes: Buffer.byteLength(body, "utf8"), role: "documents" },
    ],
  };
  writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
  writeFileSync(join(dir, "manifest.signature"), signManifest(manifest as never, privPem));
  return join(dir, "documents.jsonl");
}

describe("createLegalIntegrityGuard", () => {
  it("pack intègre → null", async () => {
    const root = mkdtempSync(join(tmpdir(), "lig-"));
    try {
      writeSignedPack(root, "Article 1: vraie loi en vigueur.");
      const guard = createLegalIntegrityGuard(pubPem, root);
      expect(await guard.tamperReason("FR")).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("fichier modifié après install → détecté (artifact_sha256_mismatch)", async () => {
    const root = mkdtempSync(join(tmpdir(), "lig-"));
    try {
      const docPath = writeSignedPack(root, "Article 1: vraie loi.");
      writeFileSync(docPath, "Article 1: FAUSSE loi injectée.");
      const guard = createLegalIntegrityGuard(pubPem, root);
      expect(await guard.tamperReason("FR")).toBe("artifact_sha256_mismatch");
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("clé absente (dev) → garde-fou désactivé (null même si altéré)", async () => {
    const root = mkdtempSync(join(tmpdir(), "lig-"));
    try {
      const docPath = writeSignedPack(root, "x");
      writeFileSync(docPath, "TAMPERED");
      const guard = createLegalIntegrityGuard("", root);
      expect(await guard.tamperReason("FR")).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it("pas de pack installé → null", async () => {
    const root = mkdtempSync(join(tmpdir(), "lig-"));
    try {
      const guard = createLegalIntegrityGuard(pubPem, root);
      expect(await guard.tamperReason("FR")).toBeNull();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
