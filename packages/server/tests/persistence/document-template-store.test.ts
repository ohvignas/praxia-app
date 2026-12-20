import { describe, expect, it } from "vitest";
import Database from "better-sqlite3-multiple-ciphers";

import { SqlCipherDocumentTemplateStore } from "../../src/persistence/document-template-store.js";
import { SCHEMA_SQL } from "../../src/persistence/schema.js";
import { BUILTIN_TEMPLATES } from "../../src/api/v1/praxia/templates/builtins.js";

function setup() {
  const db = new Database(":memory:");
  db.exec(SCHEMA_SQL);
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-1','T',0,'2026-01-01')").run();
  db.prepare("INSERT INTO cabinet (id, name, is_seed, created_at) VALUES ('cab-2','U',0,'2026-01-01')").run();
  return { db, store: new SqlCipherDocumentTemplateStore(db) };
}

describe("SqlCipherDocumentTemplateStore", () => {
  it("le premier list insère les modèles intégrés ; le second n'ajoute aucun doublon", () => {
    const { db, store } = setup();
    const first = store.list({ cabinet_id: "cab-1" });
    expect(first).toHaveLength(BUILTIN_TEMPLATES.length);
    expect(first.every((t) => t.is_builtin)).toBe(true);
    const second = store.list({ cabinet_id: "cab-1" });
    expect(second.map((t) => t.id)).toEqual(first.map((t) => t.id));
    expect(db.prepare("SELECT COUNT(*) AS n FROM document_template").get()).toEqual({ n: BUILTIN_TEMPLATES.length });
  });

  it("chaque cabinet a ses propres modèles intégrés", () => {
    const { store } = setup();
    const a = store.list({ cabinet_id: "cab-1" });
    const b = store.list({ cabinet_id: "cab-2" });
    expect(a).toHaveLength(BUILTIN_TEMPLATES.length);
    expect(b).toHaveLength(BUILTIN_TEMPLATES.length);
    expect(new Set([...a, ...b].map((t) => t.id)).size).toBe(BUILTIN_TEMPLATES.length * 2);
  });

  it("intégrés d'abord, puis les modèles du cabinet", () => {
    const { store } = setup();
    store.create({ cabinet_id: "cab-1", name: "Aaa", kind: "acte", body: "x" });
    const list = store.list({ cabinet_id: "cab-1" });
    expect(list.slice(0, BUILTIN_TEMPLATES.length).every((t) => t.is_builtin)).toBe(true);
    expect(list[list.length - 1]?.name).toBe("Aaa");
  });

  it("create / update / delete sur un modèle du cabinet", () => {
    const { store } = setup();
    const t = store.create({ cabinet_id: "cab-1", name: "Perso", kind: "courrier", body: "corps" });
    expect(t.is_builtin).toBe(false);
    const u = store.update({ id: t.id, cabinet_id: "cab-1", name: "Perso 2", kind: "acte" });
    expect(u).toMatchObject({ name: "Perso 2", kind: "acte", body: "corps" });
    expect(store.delete({ id: t.id, cabinet_id: "cab-1" })).toBe(true);
    expect(store.get({ id: t.id, cabinet_id: "cab-1" })).toBeNull();
  });

  it("un intégré n'est ni modifié ni supprimé par le store", () => {
    const { store } = setup();
    const builtin = store.list({ cabinet_id: "cab-1" })[0]!;
    expect(store.update({ id: builtin.id, cabinet_id: "cab-1", body: "écrasé" })).toBeNull();
    expect(store.delete({ id: builtin.id, cabinet_id: "cab-1" })).toBe(false);
    expect(store.get({ id: builtin.id, cabinet_id: "cab-1" })?.body).toBe(builtin.body);
  });

  it("un modèle d'un autre cabinet est invisible, intouchable", () => {
    const { store } = setup();
    const t = store.create({ cabinet_id: "cab-2", name: "Autre", kind: "courrier", body: "secret" });
    expect(store.get({ id: t.id, cabinet_id: "cab-1" })).toBeNull();
    expect(store.update({ id: t.id, cabinet_id: "cab-1", body: "x" })).toBeNull();
    expect(store.delete({ id: t.id, cabinet_id: "cab-1" })).toBe(false);
    expect(store.get({ id: t.id, cabinet_id: "cab-2" })?.body).toBe("secret");
  });

  it("refuse un type inconnu (contrainte CHECK)", () => {
    const { store } = setup();
    expect(() => store.create({ cabinet_id: "cab-1", name: "X", kind: "autre" as never, body: "" })).toThrow();
  });
});

describe("SqlCipherDocumentTemplateStore : rafraîchissement des intégrés", () => {
  it("un intégré dont le corps a changé est mis à jour, sans doublon ni changement d'id", () => {
    const { db, store } = setup();
    const first = store.list({ cabinet_id: "cab-1" });
    const target = first.find((t) => t.name === BUILTIN_TEMPLATES[3]!.name)!;
    db.prepare("UPDATE document_template SET body = 'ancienne trame', kind = 'acte' WHERE id = ?").run(target.id);

    const after = store.list({ cabinet_id: "cab-1" });
    expect(after).toHaveLength(BUILTIN_TEMPLATES.length);
    const refreshed = after.find((t) => t.id === target.id)!;
    expect(refreshed.body).toBe(BUILTIN_TEMPLATES[3]!.body);
    expect(refreshed.kind).toBe(BUILTIN_TEMPLATES[3]!.kind);
    expect(refreshed.is_builtin).toBe(true);
  });

  it("un intégré à jour n'est pas réécrit (updated_at inchangé)", () => {
    const { store } = setup();
    const first = store.list({ cabinet_id: "cab-1" });
    const second = store.list({ cabinet_id: "cab-1" });
    expect(second.map((t) => t.updated_at)).toEqual(first.map((t) => t.updated_at));
  });

  it("le rafraîchissement reste dans le cabinet et ne touche pas un modèle du cabinet de même nom", () => {
    const { db, store } = setup();
    const name = BUILTIN_TEMPLATES[3]!.name;
    store.list({ cabinet_id: "cab-1" });
    store.list({ cabinet_id: "cab-2" });
    const mine = store.create({ cabinet_id: "cab-1", name, kind: "convention", body: "ma convention" });
    db.prepare("UPDATE document_template SET body = 'vieux' WHERE cabinet_id = 'cab-2' AND is_builtin = 1 AND name = ?").run(name);

    store.list({ cabinet_id: "cab-1" });
    expect(store.get({ id: mine.id, cabinet_id: "cab-1" })?.body).toBe("ma convention");
    expect(db.prepare("SELECT body FROM document_template WHERE cabinet_id = 'cab-2' AND is_builtin = 1 AND name = ?").get(name)).toEqual({ body: "vieux" });
    expect(store.list({ cabinet_id: "cab-2" }).find((t) => t.name === name)?.body).toBe(BUILTIN_TEMPLATES[3]!.body);
  });
});

describe("Lettre à un confrère : pas de « Maître » en dur (M-7)", () => {
  it("le modèle intégré n'écrit pas « Maître » devant {{avocat_adverse}}", () => {
    const letter = BUILTIN_TEMPLATES.find((t) => t.name === "Lettre à un confrère")!;
    expect(letter.body).toContain("À l'attention de {{avocat_adverse}}");
    expect(letter.body).not.toContain("Maître {{avocat_adverse}}");
  });

  it("une base existante avec l'ancienne trame reçoit la nouvelle, sur place", () => {
    const { db, store } = setup();
    const first = store.list({ cabinet_id: "cab-1" });
    const letter = first.find((t) => t.name === "Lettre à un confrère")!;
    const oldBody = letter.body.replace("À l'attention de {{avocat_adverse}}", "À l'attention de Maître {{avocat_adverse}}");
    db.prepare("UPDATE document_template SET body = ? WHERE id = ?").run(oldBody, letter.id);

    const after = store.list({ cabinet_id: "cab-1" });
    const refreshed = after.find((t) => t.id === letter.id)!;
    expect(refreshed.body).not.toContain("Maître {{avocat_adverse}}");
    expect(refreshed.body).toContain("À l'attention de {{avocat_adverse}}");
    expect(after).toHaveLength(BUILTIN_TEMPLATES.length);
  });
});
