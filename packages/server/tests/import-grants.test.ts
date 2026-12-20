import { describe, expect, it, vi } from "vitest";

import { handleImportCaseDocuments } from "../src/api/v1/praxia/cases/handlers.js";
import {
  createImportGrantStore,
  isImportGrantIssuerAuthorized,
} from "../src/api/v1/praxia/cases/import-grants.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./praxia/_fixtures.js";

describe("createImportGrantStore", () => {
  it("allows only paths covered by an unconsumed grant", () => {
    const grants = createImportGrantStore({ now: () => 1_000 });
    const grant = grants.issue(["/Users/a/Client/file.pdf", "/Users/a/Client/Sub"]);

    expect(grants.consume(grant, ["/Users/a/Client/file.pdf"])).toBe(true);
    expect(grants.consume(grant, ["/Users/a/Client/file.pdf"])).toBe(false);
  });

  it("rejects paths that were not selected by the picker", () => {
    const grants = createImportGrantStore({ now: () => 1_000 });
    const grant = grants.issue(["/Users/a/Client/file.pdf"]);

    expect(grants.consume(grant, ["/Users/a/.ssh/id_rsa"])).toBe(false);
  });

  it("does not expand selected directories to descendant paths", () => {
    const grants = createImportGrantStore({ now: () => 1_000 });
    const grant = grants.issue(["/Users/a/Client/Sub"]);

    expect(grants.consume(grant, ["/Users/a/Client/Sub/inside.pdf"])).toBe(false);
  });

  it("expires grants after five minutes", () => {
    let now = 1_000;
    const grants = createImportGrantStore({ now: () => now });
    const grant = grants.issue(["/Users/a/Client/file.pdf"]);
    now += 301_000;

    expect(grants.consume(grant, ["/Users/a/Client/file.pdf"])).toBe(false);
  });

  it("normalizes paths before comparing them", () => {
    const grants = createImportGrantStore({ now: () => 1_000 });
    const grant = grants.issue(["/Users/a/Client/../Client/file.pdf"]);

    expect(grants.consume(grant, ["/Users/a/Client/file.pdf"])).toBe(true);
  });
});

describe("isImportGrantIssuerAuthorized", () => {
  it("requires the hidden native-picker issuer token", () => {
    const token = "native-picker-token-with-enough-runtime-entropy";

    expect(isImportGrantIssuerAuthorized(token, token)).toBe(true);
    expect(isImportGrantIssuerAuthorized(token, "renderer-token-with-enough-runtime-entropy")).toBe(false);
    expect(isImportGrantIssuerAuthorized(token, null)).toBe(false);
    expect(isImportGrantIssuerAuthorized(undefined, token)).toBe(false);
  });
});

describe("handleImportCaseDocuments import grants", () => {
  it("rejects imports without a valid picker grant", async () => {
    const documents = {
      import: vi.fn(() => Promise.resolve({ data: [] })),
    };

    const result = await handleImportCaseDocuments(
      SAMPLE_CASE.id,
      { source_paths: ["/tmp/piece.txt"], import_grant: "invalid-picker-grant-token" },
      "valid-token",
      makePraxiaCtx(),
      { dataDir: "/tmp/praxia", documents, importGrants: createImportGrantStore() },
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.status).toBe(403);
    expect(documents.import).not.toHaveBeenCalled();
  });

  it("consumes a valid picker grant exactly once", async () => {
    const sourcePaths = ["/tmp/piece.txt"];
    const importGrants = createImportGrantStore({ now: () => 1_000 });
    const importGrant = importGrants.issue(sourcePaths);
    const documents = {
      import: vi.fn(() => Promise.resolve({ data: [] })),
    };

    const first = await handleImportCaseDocuments(
      SAMPLE_CASE.id,
      { source_paths: sourcePaths, import_grant: importGrant },
      "valid-token",
      makePraxiaCtx(),
      { dataDir: "/tmp/praxia", documents, importGrants },
    );
    const second = await handleImportCaseDocuments(
      SAMPLE_CASE.id,
      { source_paths: sourcePaths, import_grant: importGrant },
      "valid-token",
      makePraxiaCtx(),
      { dataDir: "/tmp/praxia", documents, importGrants },
    );

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.status).toBe(403);
    expect(documents.import).toHaveBeenCalledTimes(1);
  });
});
