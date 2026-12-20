import { describe, it, expect } from "vitest";
import { getAffaire, searchAffaires } from "../src/affaires.js";
import { openTestCabinetDb } from "./helpers/test-db.js";

describe("affaires", () => {
  it("searchAffaires filtre par référence", () => {
    const { db, cabinetId, clients } = openTestCabinetDb();
    const client = clients.create({ cabinet_id: cabinetId, name: "Dupont", contact: null });
    db.prepare(
      `INSERT INTO case_file (id, cabinet_id, client_id, reference, client_name, matter, sensitivity, jurisdiction_id, created_by_id, is_seed, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run("c1", cabinetId, client.id, "2024/ABC", client.name, "Contentieux", "medium", null, 1, 0, "2026-07-08");

    const hits = searchAffaires(db, { cabinetId, query: "ABC" });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.reference).toBe("2024/ABC");
  });

  it("getAffaire inclut le client parent", () => {
    const { db, cabinetId, clients } = openTestCabinetDb();
    const client = clients.create({
      cabinet_id: cabinetId,
      name: "Parent",
      contact: null,
      emails: ["parent@x.fr"],
    });
    db.prepare(
      `INSERT INTO case_file (id, cabinet_id, client_id, reference, client_name, matter, sensitivity, jurisdiction_id, created_by_id, is_seed, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run("c2", cabinetId, client.id, "REF", client.name, "Matière", "medium", null, 1, 0, "2026-07-08");

    const detail = getAffaire(db, { cabinetId, affaireId: "c2" });
    expect(detail?.affaire.reference).toBe("REF");
    expect(detail?.client).toEqual({
      id: client.id,
      name: "Parent",
      emails: ["parent@x.fr"],
    });
  });
});
