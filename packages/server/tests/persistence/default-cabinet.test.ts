import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveKey, generateSalt } from "@praxia/storage";
import { resolveCaseStore } from "../../src/context/production-context.js";
import { DEFAULT_CABINET_ID } from "../../src/persistence/schema.js";

function freshDataDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

const baseCreate = {
  reference: "DOSS-2026-001",
  client_name: "SAS Exemple",
  jurisdiction_id: "FR" as const,
  matter: "Dossier client",
  sensitivity: "medium" as const,
  created_by_id: 42,
};

describe("production case store seeds the desktop cabinet", () => {
  // Régression : sur une base fraîche (première installation), POST /v1/cases
  // renvoyait 500 « FOREIGN KEY constraint failed » car le cabinet du pont
  // desktop (DEFAULT_CABINET_ID) n'était jamais créé. resolveCaseStore doit
  // semer ce cabinet pour que la 1re écriture cabinet-scoped passe.
  it("lets a case be created on a fresh vault without inserting a cabinet first", async () => {
    const dataDir = freshDataDir("praxia-defcab-");
    const keyHex = deriveKey("k", generateSalt()).toString("hex");
    const store = resolveCaseStore({ PRAXIA_DB_KEY: keyHex }, dataDir);
    const created = await store.create({ ...baseCreate, cabinet_id: DEFAULT_CABINET_ID });
    expect(created.id).toBeTruthy();
  });

  it("is idempotent across reopen (second open + create still works)", async () => {
    const dataDir = freshDataDir("praxia-defcab2-");
    const keyHex = deriveKey("k", generateSalt()).toString("hex");
    const env = { PRAXIA_DB_KEY: keyHex } as NodeJS.ProcessEnv;
    await resolveCaseStore(env, dataDir).create({ ...baseCreate, cabinet_id: DEFAULT_CABINET_ID });
    const reopened = resolveCaseStore(env, dataDir);
    const created = await reopened.create({
      ...baseCreate,
      reference: "DOSS-2026-002",
      cabinet_id: DEFAULT_CABINET_ID,
    });
    expect(created.id).toBeTruthy();
  });
});
