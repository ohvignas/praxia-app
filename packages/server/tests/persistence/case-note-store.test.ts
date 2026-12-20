import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openPraxiaDb } from "../../src/persistence/db.js";
import { SqlCipherCaseStore } from "../../src/persistence/case-store.js";
import { SqlCipherCaseNoteStore } from "../../src/persistence/case-note-store.js";
import { resetMonotonicClock } from "../../src/persistence/monotonic-clock.js";

let dataDir: string;
const key = randomBytes(32);

beforeEach(() => {
  // Horloge du processus : sans remise à zéro, les tests précédents la laissent en avance sur l'heure figée.
  resetMonotonicClock();
  dataDir = mkdtempSync(join(tmpdir(), "praxia-notes-"));
});
afterEach(() => {
  rmSync(dataDir, { recursive: true, force: true });
});

function openDb() {
  const db = openPraxiaDb({ path: join(dataDir, "praxia.db"), key });
  for (const cab of ["cab-1", "cab-2"]) {
    db.prepare("INSERT OR IGNORE INTO cabinet (id, name, is_seed, created_at) VALUES (?,?,0,'2026-01-01')").run(cab, cab);
  }
  for (const [id, cab] of [["case-a", "cab-1"], ["case-b", "cab-1"], ["case-x", "cab-2"]] as const) {
    db.prepare(
      `INSERT OR IGNORE INTO case_file (id, cabinet_id, reference, client_name, matter, sensitivity, created_by_id, is_seed, created_at)
       VALUES (?,?,?,'Client','Affaire','medium',1,0,'2026-01-01')`,
    ).run(id, cab, `REF-${id}`);
  }
  return db;
}

describe("SqlCipherCaseNoteStore", () => {
  it("crée, relit, modifie et supprime une note", () => {
    const store = new SqlCipherCaseNoteStore(openDb());
    const n = store.create({ cabinet_id: "cab-1", case_id: "case-a", title: "Premier rendez-vous", body: "Le client dit…", met_at: "2026-11-10" });
    expect(n).toMatchObject({ title: "Premier rendez-vous", body: "Le client dit…", met_at: "2026-11-10", case_id: "case-a" });
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" })).toHaveLength(1);

    const u = store.update({ id: n.id, cabinet_id: "cab-1", case_id: "case-a", body: "Corrigé", met_at: null });
    expect(u).toMatchObject({ title: "Premier rendez-vous", body: "Corrigé", met_at: null });
    expect(u!.updated_at >= n.updated_at).toBe(true);

    expect(store.delete({ id: n.id, cabinet_id: "cab-1", case_id: "case-a" })).toBe(true);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" })).toEqual([]);
  });

  it("trie par date d'entretien décroissante, sans date en dernier, puis création décroissante", () => {
    const store = new SqlCipherCaseNoteStore(openDb());
    const mk = (title: string, met_at: string | null) =>
      store.create({ cabinet_id: "cab-1", case_id: "case-a", title, met_at });
    mk("ancienne", "2026-01-05");
    mk("sans date 1", null);
    mk("récente", "2026-11-01");
    mk("sans date 2", null);
    const titles = store.list({ cabinet_id: "cab-1", case_id: "case-a" }).map((n) => n.title);
    expect(titles).toEqual(["récente", "ancienne", "sans date 2", "sans date 1"]);
  });

  it("20 notes sans date créées dans la même ms (horloge figée) : la dernière créée en premier", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-11-25T10:00:00.000Z"));
    try {
      const store = new SqlCipherCaseNoteStore(openDb());
      const created = Array.from({ length: 20 }, (_, i) =>
        store.create({ cabinet_id: "cab-1", case_id: "case-a", title: `n${String(i)}` }).title,
      );
      const titles = store.list({ cabinet_id: "cab-1", case_id: "case-a" }).map((n) => n.title);
      expect(titles).toEqual([...created].reverse());
    } finally {
      vi.useRealTimers();
    }
  });

  it("rafale à horloge figée puis qui recule : updated_at = created_at à la création, ≥ après mise à jour immédiate", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-11-25T12:00:00.000Z"));
      const store = new SqlCipherCaseNoteStore(openDb());
      const notes = Array.from({ length: 15 }, (_, i) =>
        store.create({ cabinet_id: "cab-1", case_id: "case-a", title: `r${String(i)}` }),
      );
      for (const n of notes) expect(n.updated_at).toBe(n.created_at);
      vi.setSystemTime(new Date("2026-11-25T11:59:59.000Z"));
      for (const n of notes) {
        const u = store.update({ id: n.id, cabinet_id: "cab-1", case_id: "case-a", body: "modifié" });
        expect(u!.updated_at >= u!.created_at).toBe(true);
      }
      for (const n of store.list({ cabinet_id: "cab-1", case_id: "case-a" })) {
        expect(n.updated_at >= n.created_at).toBe(true);
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("isole par cabinet et par affaire : update/delete d'une autre affaire ou d'un autre cabinet → null/false", () => {
    const store = new SqlCipherCaseNoteStore(openDb());
    const n = store.create({ cabinet_id: "cab-1", case_id: "case-a", title: "Secret" });
    expect(store.list({ cabinet_id: "cab-2", case_id: "case-a" })).toEqual([]);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-b" })).toEqual([]);
    expect(store.update({ id: n.id, cabinet_id: "cab-2", case_id: "case-a", title: "X" })).toBeNull();
    expect(store.update({ id: n.id, cabinet_id: "cab-1", case_id: "case-b", title: "X" })).toBeNull();
    expect(store.delete({ id: n.id, cabinet_id: "cab-2", case_id: "case-a" })).toBe(false);
    expect(store.delete({ id: n.id, cabinet_id: "cab-1", case_id: "case-b" })).toBe(false);
    expect(store.list({ cabinet_id: "cab-1", case_id: "case-a" })[0]?.title).toBe("Secret");
  });

  it("suppression de l'affaire → notes supprimées (FK ON DELETE CASCADE active)", async () => {
    const db = openDb();
    const notes = new SqlCipherCaseNoteStore(db);
    notes.create({ cabinet_id: "cab-1", case_id: "case-a", title: "À supprimer" });
    notes.create({ cabinet_id: "cab-1", case_id: "case-b", title: "À garder" });
    expect(await new SqlCipherCaseStore(db).delete({ id: "case-a", cabinet_id: "cab-1" })).toBe(true);
    expect(db.prepare("SELECT COUNT(*) AS n FROM case_note WHERE case_id = 'case-a'").get()).toEqual({ n: 0 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM case_note WHERE case_id = 'case-b'").get()).toEqual({ n: 1 });
  });
});
