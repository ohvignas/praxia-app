import { describe, it, expect } from "vitest";
import { findClientsByEmail, getClient, searchClients } from "../src/clients.js";
import { openTestCabinetDb } from "./helpers/test-db.js";

describe("clients", () => {
  it("findClientsByEmail retourne le client unique", () => {
    const { db, cabinetId, clients } = openTestCabinetDb();
    const client = clients.create({
      cabinet_id: cabinetId,
      name: "Dupont",
      contact: null,
      emails: ["dupont@x.fr"],
    });

    const hits = findClientsByEmail(db, { cabinetId, email: "dupont@x.fr" });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.id).toBe(client.id);
  });

  it("searchClients filtre par nom", () => {
    const { db, cabinetId, clients } = openTestCabinetDb();
    clients.create({ cabinet_id: cabinetId, name: "Bernard SA", contact: null });
    clients.create({ cabinet_id: cabinetId, name: "Autre", contact: null });

    const hits = searchClients(db, { cabinetId, query: "Bernard" });
    expect(hits).toHaveLength(1);
    expect(hits[0]?.name).toBe("Bernard SA");
  });

  it("getClient inclut les affaires", () => {
    const { db, cabinetId, clients } = openTestCabinetDb();
    const client = clients.create({ cabinet_id: cabinetId, name: "Client", contact: null });
    db.prepare(
      `INSERT INTO case_file (id, cabinet_id, client_id, reference, client_name, matter, sensitivity, jurisdiction_id, created_by_id, is_seed, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    ).run(
      "case-1",
      cabinetId,
      client.id,
      "2024/001",
      client.name,
      "Litige",
      "medium",
      null,
      1,
      0,
      "2026-07-08T00:00:00.000Z",
    );

    const detail = getClient(db, { cabinetId, clientId: client.id });
    expect(detail?.client.name).toBe("Client");
    expect(detail?.affaires).toHaveLength(1);
    expect(detail?.affaires[0]?.reference).toBe("2024/001");
  });
});
