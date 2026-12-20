import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SqlCipherCaseStore } from "../../src/persistence/case-store.js";

let dataDir: string;
let store: SqlCipherCaseStore;

beforeEach(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "praxia-cs-upd-"));
  const db = openPraxiaDb({ path: join(dataDir, "praxia.db"), key: randomBytes(32) });
  db.prepare(`INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','C',0,'2026-01-01')`).run();
  store = new SqlCipherCaseStore(db);
  await store.create({
    reference: "2024/0190",
    client_name: "SCI",
    matter: "Dossier client",
    sensitivity: "medium",
    jurisdiction_id: null,
    cabinet_id: "cab-1",
    created_by_id: 42,
  });
});

afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

describe("SqlCipherCaseStore.update", () => {
  it("updates reference/client/matter/jurisdiction and returns the new summary", async () => {
    const list = await store.list({ cabinet_id: "cab-1", user_id: 42, isAdmin: true, limit: 50 });
    const id = list.data[0]!.id;
    const updated = await store.update({
      id,
      cabinet_id: "cab-1",
      reference: "2024/0190-B",
      client_name: "SCI Les Tilleuls",
      matter: "Contentieux fiscal immobilier",
      jurisdiction_id: "FR",
    });
    expect(updated).not.toBeNull();
    expect(updated!.reference).toBe("2024/0190-B");
    expect(updated!.client_name).toBe("SCI Les Tilleuls");
    expect(updated!.matter).toBe("Contentieux fiscal immobilier");
    expect(updated!.jurisdiction_id).toBe("FR");
  });

  it("returns null for an unknown id", async () => {
    const updated = await store.update({
      id: "nope",
      cabinet_id: "cab-1",
      reference: "x",
      client_name: "y",
      matter: "z",
      jurisdiction_id: null,
    });
    expect(updated).toBeNull();
  });

  it("cross-cabinet isolation: update with wrong cabinet_id returns null and leaves original intact", async () => {
    const list = await store.list({ cabinet_id: "cab-1", user_id: 42, isAdmin: true, limit: 50 });
    const id = list.data[0]!.id;
    const original = await store.get({ id, cabinet_id: "cab-1" });
    expect(original).not.toBeNull();

    // Attempt update from a different cabinet
    const updated = await store.update({
      id,
      cabinet_id: "cab-2",
      reference: "HACKED",
      client_name: "Hacker",
      matter: "Breach",
      jurisdiction_id: null,
    });
    expect(updated).toBeNull();

    // Original is unchanged
    const after = await store.get({ id, cabinet_id: "cab-1" });
    expect(after).not.toBeNull();
    expect(after!.reference).toBe(original!.reference);
    expect(after!.client_name).toBe(original!.client_name);
  });
});

describe("SqlCipherCaseStore.update — représentation", () => {
  it("met à jour puis conserve/efface rôle, adverse et juridiction", async () => {
    const id = (await store.list({ cabinet_id: "cab-1", user_id: 42, isAdmin: true, limit: 50 })).data[0]!.id;
    const base = { id, cabinet_id: "cab-1", reference: "R", client_name: "C", matter: "", jurisdiction_id: null };
    const set = await store.update({ ...base, client_role: "defendeur", opposing_party: "Adv", court: "TJ Paris" });
    expect(set).toMatchObject({ client_role: "defendeur", opposing_party: "Adv", court: "TJ Paris", matter: "" });
    const kept = await store.update(base);
    expect(kept).toMatchObject({ client_role: "defendeur", opposing_party: "Adv", court: "TJ Paris" });
    const cleared = await store.update({ ...base, opposing_party: null });
    expect(cleared).toMatchObject({ client_role: "defendeur", opposing_party: null, court: "TJ Paris" });
  });
});

describe("SqlCipherCaseStore.update — avocat adverse", () => {
  it("met à jour, conserve puis efface opposing_counsel", async () => {
    const id = (await store.list({ cabinet_id: "cab-1", user_id: 42, isAdmin: true, limit: 50 })).data[0]!.id;
    const base = { id, cabinet_id: "cab-1", reference: "R", client_name: "C", matter: "", jurisdiction_id: null };
    expect((await store.update({ ...base, opposing_counsel: "Me Martin" }))?.opposing_counsel).toBe("Me Martin");
    expect((await store.update(base))?.opposing_counsel).toBe("Me Martin");
    expect((await store.update({ ...base, opposing_counsel: null }))?.opposing_counsel).toBeNull();
  });
});

describe("SqlCipherCaseStore.updateWorkflowStatus — clôture", () => {
  const today = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  })();

  it("clôture : motif et date de conservation stockés, closed_at = jour ; réouverture : remis à NULL", async () => {
    const list = await store.list({ cabinet_id: "cab-1", user_id: 42, isAdmin: true, limit: 50 });
    const id = list.data[0]!.id;
    const closed = await store.updateWorkflowStatus({
      id,
      cabinet_id: "cab-1",
      workflow_status: "closed",
      closure_reason: "Jugement rendu",
      retain_until: "2031-11-14",
    });
    expect(closed!.workflow_status).toBe("closed");
    expect(closed!.closure_reason).toBe("Jugement rendu");
    expect(closed!.retain_until).toBe("2031-11-14");
    expect(closed!.closed_at).toBe(today);

    const reopened = await store.updateWorkflowStatus({
      id,
      cabinet_id: "cab-1",
      workflow_status: "active",
    });
    expect(reopened!.workflow_status).toBe("active");
    expect(reopened!.closed_at).toBeNull();
    expect(reopened!.closure_reason).toBeNull();
    expect(reopened!.retain_until).toBeNull();
  });
});
