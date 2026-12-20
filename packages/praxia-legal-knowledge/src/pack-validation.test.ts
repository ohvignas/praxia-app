import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { deferredPlaceholder } from "./manifest.js";
import { validateLegalPackDirectory } from "./pack-validation.js";

let dir: string | undefined;
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = undefined;
});

describe("validateLegalPackDirectory skipSignature", () => {
  it("skipSignature ignores only manifest_signature_invalid", async () => {
    dir = await mkdtemp(join(tmpdir(), "pack-validation-"));
    await writeFile(join(dir, "coverage.json"), "{}");
    const signature = deferredPlaceholder("b".repeat(64));
    const manifest = {
      packId: "fr-official",
      jurisdictionId: "FR",
      version: "2026.11.14.1",
      generatedAt: "2026-11-14T03:00:00.000Z",
      minAppVersion: "0.1.0",
      coverage: {
        label: "France - Légifrance open data",
        canonicalNotice: "Sources officielles françaises, pack de test.",
        jurisdictions: ["FR"],
        sourceKinds: ["statute"],
      },
      sourceSnapshot: [{ sourceId: "legifrance", checkedAt: "2026-11-14T03:00:00.000Z", upstreamVersion: "x" }],
      // sha256 volontairement faux : doit rester signalé même avec skipSignature.
      artifacts: [{ path: "coverage.json", sha256: "c".repeat(64), bytes: 2, role: "metadata" }],
      signature,
    };
    await writeFile(join(dir, "manifest.json"), JSON.stringify(manifest));

    const strict = await validateLegalPackDirectory({ packDir: dir, signature, signaturePublicKey: "unused" });
    const skipped = await validateLegalPackDirectory({
      packDir: dir,
      signature,
      signaturePublicKey: "unused",
      skipSignature: true,
    });

    const codes = (r: typeof strict) => r.issues.map((issue) => issue.code);
    expect(codes(strict)).toContain("manifest_signature_invalid");
    expect(codes(skipped)).not.toContain("manifest_signature_invalid");
    expect(skipped.valid).toBe(false);
    expect(codes(skipped)).toContain("artifact_sha256_mismatch");
    expect(codes(strict).filter((c) => c !== "manifest_signature_invalid")).toEqual(codes(skipped));
  });
});
