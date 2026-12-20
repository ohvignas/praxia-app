import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import {
  activateLegalPack,
  legalKnowledgeRoot,
  listInstalledLegalPacks,
  rollbackLegalPack,
} from "../src/index.js";

let dir = "";

const manifest = {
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
    {
      sourceId: "legifrance",
      checkedAt: "2026-05-21T00:00:00.000Z",
      upstreamVersion: "2026-05-21",
    },
  ],
  artifacts: [{ path: "chunks.jsonl", sha256: "a".repeat(64), bytes: 0, role: "index" }],
};

afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true });
  dir = "";
});

describe("legal pack store", () => {
  it("activates a staged pack atomically and records rollback metadata", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-store-"));
    const staging = join(legalKnowledgeRoot(dir), "staging", "praxia-legal-fr-2026.05.21.staging");
    await mkdir(staging, { recursive: true });
    await writeFile(join(staging, "manifest.json"), JSON.stringify(manifest));
    await writeFile(join(staging, "chunks.jsonl"), "");

    const installed = await activateLegalPack({ dataRoot: dir, stagingDir: staging });

    expect(installed).toMatchObject({
      jurisdictionId: "FR",
      packId: "praxia-legal-fr",
      previousVersion: null,
      version: "2026.05.21",
      coverage: {
        label: "France - base juridique de test",
        sourceKinds: ["statute"],
      },
      sourceSnapshot: [
        {
          sourceId: "legifrance",
          checkedAt: "2026-05-21T00:00:00.000Z",
        },
      ],
    });
    await expect(listInstalledLegalPacks(dir)).resolves.toMatchObject([
      {
        jurisdictionId: "FR",
        version: "2026.05.21",
        coverage: {
          label: "France - base juridique de test",
          sourceKinds: ["statute"],
        },
      },
    ]);
    expect(
      await readFile(join(legalKnowledgeRoot(dir), "active", "FR", "manifest.json"), "utf8"),
    ).toContain("2026.05.21");
  });

  it("rolls back to the previous active pack", async () => {
    dir = await mkdtemp(join(tmpdir(), "praxia-legal-store-"));
    await stagePack("2026.05.20");
    await activateLegalPack({
      dataRoot: dir,
      stagingDir: join(legalKnowledgeRoot(dir), "staging", "praxia-legal-fr-2026.05.20.staging"),
    });
    await stagePack("2026.05.21");
    await activateLegalPack({
      dataRoot: dir,
      stagingDir: join(legalKnowledgeRoot(dir), "staging", "praxia-legal-fr-2026.05.21.staging"),
    });

    const rolledBack = await rollbackLegalPack({ dataRoot: dir, jurisdictionId: "FR" });

    expect(rolledBack.version).toBe("2026.05.20");
    expect((await listInstalledLegalPacks(dir))[0]?.version).toBe("2026.05.20");
  });
});

async function stagePack(version: string): Promise<void> {
  const staging = join(legalKnowledgeRoot(dir), "staging", `praxia-legal-fr-${version}.staging`);
  await mkdir(staging, { recursive: true });
  await writeFile(join(staging, "manifest.json"), JSON.stringify({ ...manifest, version }));
  await writeFile(join(staging, "chunks.jsonl"), "");
}
