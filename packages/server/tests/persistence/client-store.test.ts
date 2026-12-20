import { beforeEach, describe, expect, it } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";
import type { Database as DatabaseType } from "better-sqlite3-multiple-ciphers";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { ClientStore } from "../../src/persistence/client-store.js";

let db: DatabaseType;
let store: ClientStore;

beforeEach(() => {
  db = new Database(":memory:");
  db.pragma("foreign_keys = ON");
  db.exec(SCHEMA_SQL);
  for (const id of ["cab-1", "cab-2"]) {
    db.prepare("INSERT INTO cabinet(id,name,is_seed,created_at) VALUES (?,?,?,?)").run(id, id, 0, "2026-11-14");
  }
  store = new ClientStore(db);
});

describe("ClientStore : fiche d'identification (LCB-FT)", () => {
  it("un client neuf n'a aucune identification renseignée", () => {
    const c = store.create({ cabinet_id: "cab-1", name: "Martin, Claire", contact: null });
    expect(c.kyc_id_type).toBeNull();
    expect(c.kyc_id_reference).toBeNull();
    expect(c.kyc_verified_at).toBeNull();
    expect(c.kyc_verified_by).toBeNull();
    expect(c.kyc_beneficial_owner).toBeNull();
    expect(c.kyc_risk).toBeNull();
    expect(c.kyc_notes).toBeNull();
  });

  it("enregistre type de pièce, référence, date et risque, relus à l'identique", () => {
    const c = store.create({ cabinet_id: "cab-1", name: "Martin, Claire", contact: null });
    store.update({
      id: c.id,
      cabinet_id: "cab-1",
      patch: {
        kyc_id_type: "Carte nationale d'identité",
        kyc_id_reference: "XX-0000-TEST",
        kyc_verified_at: "2026-11-14",
        kyc_verified_by: "Me Exemple",
        kyc_risk: "normal",
      },
    });
    const read = store.get({ id: c.id, cabinet_id: "cab-1" });
    expect(read).toMatchObject({
      kyc_id_type: "Carte nationale d'identité",
      kyc_id_reference: "XX-0000-TEST",
      kyc_verified_at: "2026-11-14",
      kyc_verified_by: "Me Exemple",
      kyc_risk: "normal",
    });
    expect(store.list({ cabinet_id: "cab-1" })[0]).toMatchObject({ kyc_risk: "normal" });
  });

  it("modification partielle : les champs absents du patch restent intacts, null efface", () => {
    const c = store.create({ cabinet_id: "cab-1", name: "SAS Exemple", kind: "company", contact: null });
    store.update({
      id: c.id,
      cabinet_id: "cab-1",
      patch: { kyc_beneficial_owner: "Jeanne Test (60 %)", kyc_notes: "Statuts reçus", kyc_risk: "eleve" },
    });
    store.update({ id: c.id, cabinet_id: "cab-1", patch: { kyc_notes: null } });
    const read = store.get({ id: c.id, cabinet_id: "cab-1" });
    expect(read?.kyc_notes).toBeNull();
    expect(read?.kyc_beneficial_owner).toBe("Jeanne Test (60 %)");
    expect(read?.kyc_risk).toBe("eleve");
  });

  it("ne modifie pas le client d'un autre cabinet", () => {
    const c = store.create({ cabinet_id: "cab-1", name: "Martin, Claire", contact: null });
    const res = store.update({ id: c.id, cabinet_id: "cab-2", patch: { kyc_risk: "faible" } });
    expect(res).toBeNull();
    expect(store.get({ id: c.id, cabinet_id: "cab-1" })?.kyc_risk).toBeNull();
    expect(store.get({ id: c.id, cabinet_id: "cab-2" })).toBeNull();
  });

  it("le schéma refuse un niveau de risque hors liste", () => {
    const c = store.create({ cabinet_id: "cab-1", name: "Martin, Claire", contact: null });
    expect(() => db.prepare("UPDATE client SET kyc_risk = 'inconnu' WHERE id = ?").run(c.id)).toThrow();
  });
});
