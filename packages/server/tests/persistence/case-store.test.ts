import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveKey, generateSalt } from "@praxia/storage";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SqlCipherCaseStore } from "../../src/persistence/case-store.js";

function freshStore() {
  const key = deriveKey("k", generateSalt());
  const path = join(mkdtempSync(join(tmpdir(), "praxia-cs-")), "praxia.db");
  const db = openPraxiaDb({ path, key });
  db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("cab-1", "Cab1", 0, "2026-05-28");
  db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run("cab-2", "Cab2", 0, "2026-05-28");
  return { db, store: new SqlCipherCaseStore(db), path, key };
}

const baseCreate = {
  reference: "DUP-2026-001",
  client_name: "SAS Exemple",
  jurisdiction_id: "FR" as const,
  matter: "Dossier client",
  sensitivity: "medium" as const,
};

describe("SqlCipherCaseStore", () => {
  it("creates and reads back a case", async () => {
    const { store } = freshStore();
    const created = await store.create({ ...baseCreate, cabinet_id: "cab-1", created_by_id: 1 });
    expect(created.id).toBeTruthy();
    const got = await store.get({ id: created.id, cabinet_id: "cab-1" });
    expect(got?.reference).toBe("DUP-2026-001");
    expect(got?.client_name).toBe("SAS Exemple");
  });

  it("persiste et relit partie représentée, partie adverse et juridiction saisie", async () => {
    const { store } = freshStore();
    const created = await store.create({
      ...baseCreate,
      client_role: "demandeur",
      opposing_party: "Ateliers Rhône-Mécanique SAS",
      court: "Conseil de prud'hommes de Lyon",
      cabinet_id: "cab-1",
      created_by_id: 1,
    });
    const got = await store.get({ id: created.id, cabinet_id: "cab-1" });
    expect(got).toMatchObject({
      client_role: "demandeur",
      opposing_party: "Ateliers Rhône-Mécanique SAS",
      court: "Conseil de prud'hommes de Lyon",
    });
  });

  it("anciennes affaires : rôle, adverse et juridiction nuls", async () => {
    const { store } = freshStore();
    const created = await store.create({ ...baseCreate, cabinet_id: "cab-1", created_by_id: 1 });
    expect(created).toMatchObject({ client_role: null, opposing_party: null, court: null });
  });

  it("persiste et relit l'avocat adverse ; les colonnes v23 sont nulles par défaut", async () => {
    const { store } = freshStore();
    const created = await store.create({
      ...baseCreate,
      opposing_counsel: "Me Martin",
      cabinet_id: "cab-1",
      created_by_id: 1,
    });
    const got = await store.get({ id: created.id, cabinet_id: "cab-1" });
    expect(got?.opposing_counsel).toBe("Me Martin");
    expect(got).toMatchObject({
      closed_at: null,
      closure_reason: null,
      retain_until: null,
      conflict_checked_at: null,
      conflict_hits: null,
    });
    const sans = await store.create({ ...baseCreate, reference: "R2", cabinet_id: "cab-1", created_by_id: 1 });
    expect(sans.opposing_counsel).toBeNull();
  });

  it("mémorise le contrôle des conflits fait à la création", async () => {
    const { store } = freshStore();
    const hits = [{ kind: "partie_adverse" as const, label: "M. Marc DURAND", caseId: "c-3", caseReference: "AFF-2026-0003" }];
    const created = await store.create({
      ...baseCreate,
      conflict_checked_at: "2026-11-14T10:00:00.000Z",
      conflict_hits: hits,
      cabinet_id: "cab-1",
      created_by_id: 1,
    });
    expect(created).toMatchObject({ conflict_checked_at: "2026-11-14T10:00:00.000Z", conflict_hits: hits });
    const got = await store.get({ id: created.id, cabinet_id: "cab-1" });
    expect(got).toMatchObject({ conflict_checked_at: "2026-11-14T10:00:00.000Z", conflict_hits: hits });
  });

  it("isolates cabinets: cab-2 cannot read cab-1 case", async () => {
    const { store } = freshStore();
    const created = await store.create({ ...baseCreate, cabinet_id: "cab-1", created_by_id: 1 });
    expect(await store.get({ id: created.id, cabinet_id: "cab-2" })).toBeNull();
    const list2 = await store.list({ limit: 50, cabinet_id: "cab-2", user_id: 9, isAdmin: true });
    expect(list2.data).toHaveLength(0);
  });

  it("persists across reopen", async () => {
    const { store, db, path, key } = freshStore();
    const created = await store.create({ ...baseCreate, cabinet_id: "cab-1", created_by_id: 1 });
    db.close();
    const db2 = openPraxiaDb({ path, key });
    const got = await new SqlCipherCaseStore(db2).get({ id: created.id, cabinet_id: "cab-1" });
    expect(got?.id).toBe(created.id);
  });
});
