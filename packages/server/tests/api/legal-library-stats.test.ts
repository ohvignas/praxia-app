import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { handleGetLegalLibraryStats } from "../../src/api/v1/praxia/legal-library/handlers.js";

let dataRoot: string;
beforeEach(() => {
  dataRoot = mkdtempSync(join(tmpdir(), "praxia-stats-api-"));
  const active = join(dataRoot, "legal-knowledge", "active", "FR");
  mkdirSync(active, { recursive: true });
  // install-record minimal : champs exigés par InstalledLegalPackRecordSchema
  // (packId, jurisdictionId, version, activeDir, installedAt datetime, previousVersion).
  writeFileSync(
    join(active, "install-record.json"),
    JSON.stringify({
      packId: "fr-official",
      jurisdictionId: "FR",
      version: "2026.06.12",
      activeDir: active,
      installedAt: "2026-06-12T17:18:41.368Z",
      previousVersion: null,
      generatedAt: "2026-06-12T08:06:37.502Z",
    }),
  );
  writeFileSync(join(active, "manifest.json"), JSON.stringify({ version: "2026.06.12" }));
  writeFileSync(
    join(active, "library-stats.v1.json"),
    JSON.stringify({
      packVersion: "2026.06.12",
      computedAt: "2026-06-13T00:00:00.000Z",
      totalDocuments: 1399189,
      documentsBySourceKind: { case_law: 716872, regulation: 486883, statute: 195434 },
    }),
  );
});
afterEach(() => rmSync(dataRoot, { recursive: true, force: true }));

describe("GET legal-library stats", () => {
  it("renvoie les stats du sidecar (snake_case)", async () => {
    const res = await handleGetLegalLibraryStats({ dataRoot, jurisdictionId: "FR" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.body.data.total_documents).toBe(1399189);
    expect(res.body.data.documents_by_source_kind.case_law).toBe(716872);
    expect(res.body.data.pack_version).toBe("2026.06.12");
  });

  it("404 stats_pending si le sidecar n'existe pas encore", async () => {
    rmSync(join(dataRoot, "legal-knowledge", "active", "FR", "library-stats.v1.json"));
    const res = await handleGetLegalLibraryStats({ dataRoot, jurisdictionId: "FR" });
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.status).toBe(404);
  });
});
