import { describe, it, expect } from "vitest";
import { resolveAutoLinkClientId } from "../src/auto-link.js";
import { openTestCabinetDb } from "./helpers/test-db.js";

describe("resolveAutoLinkClientId", () => {
  it("0 match → null", () => {
    const { db, cabinetId } = openTestCabinetDb();
    expect(
      resolveAutoLinkClientId(db, { cabinetId, fromAddr: "inconnu@x.fr" }),
    ).toBeNull();
  });

  it("1 match → clientId", () => {
    const { db, cabinetId, clients } = openTestCabinetDb();
    const client = clients.create({
      cabinet_id: cabinetId,
      name: "Dupont",
      contact: null,
      emails: ["dupont@x.fr"],
    });
    expect(
      resolveAutoLinkClientId(db, {
        cabinetId,
        fromAddr: "Me Dupont <dupont@x.fr>",
      }),
    ).toBe(client.id);
  });

  it("2 match → null", () => {
    const { db, cabinetId, clients } = openTestCabinetDb();
    clients.create({
      cabinet_id: cabinetId,
      name: "A",
      contact: null,
      emails: ["partage@x.fr"],
    });
    clients.create({
      cabinet_id: cabinetId,
      name: "B",
      contact: null,
      emails: ["partage@x.fr"],
    });
    expect(
      resolveAutoLinkClientId(db, { cabinetId, fromAddr: "partage@x.fr" }),
    ).toBeNull();
  });
});
