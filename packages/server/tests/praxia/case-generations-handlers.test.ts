import { describe, expect, it } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";

import {
  handleListCaseGenerations,
  handlePutCaseGeneration,
} from "../../src/api/v1/praxia/case-generations/handlers.js";
import { SqlCipherCaseGenerationStore } from "../../src/persistence/case-generation-store.js";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { makePraxiaCtx, SAMPLE_CASE } from "./_fixtures.js";

function ctxWithStore() {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','T',0,'2026-01-01')").run();
  db.prepare(
    "INSERT INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at) VALUES (?, 'cab-1', 'R', 'C', 'M', 'medium', 1, 0, '2026-01-01')",
  ).run(SAMPLE_CASE.id);
  const ctx = makePraxiaCtx();
  ctx.caseGenerations = new SqlCipherCaseGenerationStore(db);
  return ctx;
}

const BODY = {
  content: "Synthèse : licenciement pour faute grave contesté.",
  sources: [{ n: 1, type: "document", label: "lettre.txt", documentId: "doc-1", page: "p. 1", snippet: "x".repeat(900) }],
  generated_at: "2026-11-13T10:00:00.000Z",
};

describe("generations d'affaire", () => {
  it("PUT puis GET : le contenu revient, l'extrait de source est coupé à 300 caractères", async () => {
    const ctx = ctxWithStore();
    const put = await handlePutCaseGeneration(SAMPLE_CASE.id, "synthesis", BODY, "valid-token", ctx);
    expect(put.ok).toBe(true);
    expect(ctx.audit.log).toHaveBeenCalledTimes(1);

    const list = await handleListCaseGenerations(SAMPLE_CASE.id, "valid-token", ctx);
    expect(list.ok).toBe(true);
    if (!list.ok) return;
    expect(list.body.data).toHaveLength(1);
    const [gen] = list.body.data;
    expect(gen?.kind).toBe("synthesis");
    expect(gen?.content).toBe(BODY.content);
    expect(gen?.sources[0]?.snippet).toHaveLength(300);
    expect(gen?.sources[0]?.documentId).toBe("doc-1");
  });

  it("type inconnu → 400 ; corps invalide → 400", async () => {
    const ctx = ctxWithStore();
    const bad = await handlePutCaseGeneration(SAMPLE_CASE.id, "piece", BODY, "valid-token", ctx);
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.status).toBe(400);
    const empty = await handlePutCaseGeneration(SAMPLE_CASE.id, "synthesis", { ...BODY, content: "" }, "valid-token", ctx);
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.status).toBe(400);
  });

  it("affaire d'un autre cabinet ou inconnue → 404", async () => {
    const ctx = ctxWithStore();
    const put = await handlePutCaseGeneration("00000000-dddd-dddd-dddd-000000000009", "synthesis", BODY, "valid-token", ctx);
    expect(put.ok).toBe(false);
    if (!put.ok) expect(put.status).toBe(404);
    const get = await handleListCaseGenerations("00000000-dddd-dddd-dddd-000000000009", "valid-token", ctx);
    expect(get.ok).toBe(false);
    if (!get.ok) expect(get.status).toBe(404);
    const arg = ctx.cases.get.mock.calls[0]?.[0] as { cabinet_id: string };
    expect(arg.cabinet_id).toBe("cab-1");
  });

  it("sans jeton → 401 ; base non montée → 500", async () => {
    const ctx = ctxWithStore();
    const anon = await handleListCaseGenerations(SAMPLE_CASE.id, null, ctx);
    expect(anon.ok).toBe(false);
    if (!anon.ok) expect(anon.status).toBe(401);
    ctx.caseGenerations = null;
    const none = await handleListCaseGenerations(SAMPLE_CASE.id, "valid-token", ctx);
    expect(none.ok).toBe(false);
    if (!none.ok) expect(none.status).toBe(500);
  });
});
