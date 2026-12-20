import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { deriveKey, generateSalt } from "@praxia/storage";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { CabinetStore } from "../../src/persistence/cabinet-store.js";
import { ProfileStore } from "../../src/persistence/profile-store.js";

function db() {
  const key = deriveKey("k", generateSalt());
  return openPraxiaDb({ path: join(mkdtempSync(join(tmpdir(), "praxia-profile-")), "praxia.db"), key });
}

describe("ProfileStore", () => {
  it("returns an empty profile (never null) when none exists", () => {
    const conn = db();
    const cab = new CabinetStore(conn).create({ name: "Cab", jurisdiction_id: null });
    const profiles = new ProfileStore(conn);
    const p = profiles.get({ cabinet_id: cab.id });
    expect(p.cabinet_id).toBe(cab.id);
    expect(p.display_name).toBe("");
    expect(p.specialties).toEqual([]);
    expect(p.updated_at).toBeNull();
  });

  it("upserts then reads back, round-tripping specialties[]", () => {
    const conn = db();
    const cab = new CabinetStore(conn).create({ name: "Cab", jurisdiction_id: null });
    const profiles = new ProfileStore(conn);
    profiles.upsert({
      cabinet_id: cab.id,
      display_name: "Me Dupont",
      barreau: "Paris",
      toque: "C123",
      specialties: ["Pénal", "Famille"],
      phone: "+33100000000",
      email: "dupont@cabinet.fr",
    });
    const p = profiles.get({ cabinet_id: cab.id });
    expect(p.display_name).toBe("Me Dupont");
    expect(p.barreau).toBe("Paris");
    expect(p.specialties).toEqual(["Pénal", "Famille"]);
    expect(p.email).toBe("dupont@cabinet.fr");
    expect(p.updated_at).not.toBeNull();
  });

  it("upsert is idempotent on cabinet_id (updates, does not duplicate)", () => {
    const conn = db();
    const cab = new CabinetStore(conn).create({ name: "Cab", jurisdiction_id: null });
    const profiles = new ProfileStore(conn);
    profiles.upsert({ cabinet_id: cab.id, display_name: "A", barreau: "", toque: "", specialties: [], phone: "", email: "" });
    profiles.upsert({ cabinet_id: cab.id, display_name: "B", barreau: "", toque: "", specialties: [], phone: "", email: "" });
    expect(profiles.get({ cabinet_id: cab.id }).display_name).toBe("B");
  });

  it("does not leak profiles across cabinets", () => {
    const conn = db();
    const cabinets = new CabinetStore(conn);
    const a = cabinets.create({ name: "A", jurisdiction_id: null });
    const b = cabinets.create({ name: "B", jurisdiction_id: null });
    const profiles = new ProfileStore(conn);
    profiles.upsert({ cabinet_id: a.id, display_name: "Avocat A", barreau: "", toque: "", specialties: [], phone: "", email: "" });
    expect(profiles.get({ cabinet_id: b.id }).display_name).toBe("");
  });
});
