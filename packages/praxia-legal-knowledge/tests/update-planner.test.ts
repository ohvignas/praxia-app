import { generateKeyPairSync } from "node:crypto";

import { describe, expect, it } from "vitest";

import { planLegalPackUpdate, signManifest } from "../src/index.js";
import type { LegalPackManifest } from "../src/index.js";

const remote = {
  packId: "praxia-legal-fr",
  jurisdictionId: "FR",
  version: "2026.05.21",
  generatedAt: "2026-05-21T00:00:00.000Z",
  minAppVersion: "0.1.0",
  coverage: {
    label: "France - base juridique de test",
    canonicalNotice: "Verifier la source officielle avant tout acte.",
    jurisdictions: ["FR"],
    sourceKinds: ["statute"],
  },
  sourceSnapshot: [
    { sourceId: "legifrance", checkedAt: "2026-05-21T00:00:00.000Z", upstreamVersion: "2026-05-21" },
  ],
  artifacts: [{ path: "metadata/fr.json", sha256: "a".repeat(64), bytes: 128, role: "metadata" }],
} satisfies LegalPackManifest;

const { privateKey, publicKey } = generateKeyPairSync("ed25519");
const privateKeyPem = privateKey.export({ format: "pem", type: "pkcs8" }).toString();
const publicKeyPem = publicKey.export({ format: "pem", type: "spki" }).toString();

describe("legal pack update planner", () => {
  const signature = signManifest(remote, privateKeyPem);

  it("installs a pack when no local version exists", () => {
    const plan = planLegalPackUpdate({
      installed: null,
      remote,
      signature,
      signaturePublicKey: publicKeyPem,
      currentAppVersion: "0.1.0",
    });
    expect(plan.action).toBe("install");
    expect(plan.targetVersion).toBe("2026.05.21");
    expect(plan.stagingDirName).toBe("praxia-legal-fr-2026.05.21.staging");
    expect(plan.rollbackVersion).toBeNull();
    expect(plan.artifacts).toEqual(remote.artifacts);
  });

  it("updates only when the remote version is newer", () => {
    expect(
      planLegalPackUpdate({
        installed: { ...remote, version: "2026.05.20" },
        remote,
        signature,
        signaturePublicKey: publicKeyPem,
        currentAppVersion: "0.1.0",
      }),
    ).toMatchObject({
      action: "update",
      rollbackVersion: "2026.05.20",
    });
    expect(
      planLegalPackUpdate({
        installed: remote,
        remote,
        signature,
        signaturePublicKey: publicKeyPem,
        currentAppVersion: "0.1.0",
      }).action,
    ).toBe("none");
    expect(
      planLegalPackUpdate({
        installed: { ...remote, version: "2026.05.22" },
        remote,
        signature,
        signaturePublicKey: publicKeyPem,
        currentAppVersion: "0.1.0",
      }).action,
    ).toBe("none");
  });

  it("blocks cross-jurisdiction update manifests", () => {
    expect(() =>
      planLegalPackUpdate({
        installed: { ...remote, jurisdictionId: "CA-QC" },
        remote,
        signature,
        signaturePublicKey: publicKeyPem,
        currentAppVersion: "0.1.0",
      }),
    ).toThrow("legal pack jurisdiction mismatch");
  });

  it("rejects unsigned or tampered remote manifests", () => {
    expect(() =>
      planLegalPackUpdate({
        installed: null,
        remote,
        signature: "",
        signaturePublicKey: publicKeyPem,
        currentAppVersion: "0.1.0",
      }),
    ).toThrow("legal pack signature invalid");
    expect(() =>
      planLegalPackUpdate({
        installed: null,
        remote: { ...remote, version: "2026.05.22" },
        signature,
        signaturePublicKey: publicKeyPem,
        currentAppVersion: "0.1.0",
      }),
    ).toThrow("legal pack signature invalid");
  });

  it("rejects packs that require a newer app version", () => {
    expect(() =>
      planLegalPackUpdate({
        installed: null,
        remote: { ...remote, minAppVersion: "9.0.0" },
        signature: signManifest({ ...remote, minAppVersion: "9.0.0" }, privateKeyPem),
        signaturePublicKey: publicKeyPem,
        currentAppVersion: "0.1.0",
      }),
    ).toThrow("legal pack requires app version 9.0.0");
  });

  it("rejects malformed current app versions fail-closed", () => {
    expect(() =>
      planLegalPackUpdate({
        installed: null,
        remote,
        signature,
        signaturePublicKey: publicKeyPem,
        currentAppVersion: "0.1.0-beta",
      }),
    ).toThrow("invalid current app version");
  });

  it("rejects malformed installed versions fail-closed", () => {
    expect(() =>
      planLegalPackUpdate({
        installed: { ...remote, version: "bad" },
        remote,
        signature,
        signaturePublicKey: publicKeyPem,
        currentAppVersion: "0.1.0",
      }),
    ).toThrow("invalid installed legal pack version");
  });
});
