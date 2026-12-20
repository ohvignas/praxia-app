import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { createCaseDocumentFacts } from "../src/api/v1/praxia/cases/document-facts.js";

describe("case document manifest security", () => {
  it("does not read traversal anythingLocation values", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "praxia-manifest-"));
    const caseId = "case-123";
    const manifestDir = join(dataDir, "case-documents", caseId);
    await mkdir(manifestDir, { recursive: true });
    await writeFile(
      join(dataDir, "secret.json"),
      JSON.stringify({ pageContent: "Somme qu'il vous reste à payer 999 €" }),
      "utf8",
    );
    await writeFile(
      join(manifestDir, "manifest.json"),
      JSON.stringify({
        documents: [
          {
            originalName: "evil.pdf",
            anythingLocation: "../../../secret.json",
            normalizedPath: null,
          },
        ],
      }),
      "utf8",
    );

    const facts = createCaseDocumentFacts({ dataDir });
    await expect(
      facts.answerQuestion({ caseId, question: "combien impot 2025 reste payer" }),
    ).resolves.toBeNull();
  });
});
