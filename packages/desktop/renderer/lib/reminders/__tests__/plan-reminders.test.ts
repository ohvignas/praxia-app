import { describe, expect, it } from "vitest";
import { planReminders } from "../plan-reminders";
import type { AgendaDeadline } from "@/lib/api/caseDeadlines";

// 14 novembre 2026, 23 h 30 locale : la date UTC peut déjà être le 15.
const NOW = new Date(2026, 10, 14, 23, 30);

function dl(over: Partial<AgendaDeadline>): AgendaDeadline {
  return {
    id: "d1",
    cabinet_id: "cab",
    case_id: "c1",
    label: "Audience de jugement",
    due_date: "2026-11-15",
    created_at: "2026-01-01T00:00:00.000Z",
    kind: "audience",
    source_document_id: null,
    source_excerpt: null,
    done_at: null,
    case_reference: "AFF-2026-0003",
    client_name: "Client fictif",
    ...over,
  };
}

describe("planReminders", () => {
  it("J-1 : « Demain : <libellé> (<référence>) », même à 23 h 30", () => {
    const out = planReminders([dl({})], NOW, new Set());
    expect(out).toHaveLength(1);
    expect(out[0]!.key).toBe("d1:1");
    expect(out[0]!.title).toBe("Demain : Audience de jugement (AFF-2026-0003)");
    expect(out[0]!.body).toBe("dimanche 15 novembre 2026 · Audience");
  });

  it("J0 et J-7 ont leurs propres textes et clés", () => {
    const out = planReminders(
      [dl({ id: "a", due_date: "2026-11-14", kind: "echeance" }), dl({ id: "b", due_date: "2026-11-21", kind: "rdv" })],
      NOW,
      new Set(),
    );
    expect(out.map((r) => r.key)).toEqual(["a:0", "b:7"]);
    expect(out[0]!.title).toBe("Aujourd'hui : Audience de jugement (AFF-2026-0003)");
    expect(out[0]!.body).toBe("samedi 14 novembre 2026 · Échéance");
    expect(out[1]!.title).toBe("Dans 7 jours : Audience de jugement (AFF-2026-0003)");
    expect(out[1]!.body).toBe("samedi 21 novembre 2026 · Rendez-vous");
  });

  it("déjà envoyé : aucun rappel", () => {
    expect(planReminders([dl({})], NOW, new Set(["d1:1"]))).toEqual([]);
  });

  it("échéance faite : aucun rappel", () => {
    expect(planReminders([dl({ done_at: "2026-11-14T10:00:00.000Z" })], NOW, new Set())).toEqual([]);
  });

  it("hors seuils (J-3, J-2, J-8) : aucun rappel", () => {
    const out = planReminders(
      ["2026-11-17", "2026-11-16", "2026-11-22"].map((due_date, i) => dl({ id: `x${i}`, due_date })),
      NOW,
      new Set(),
    );
    expect(out).toEqual([]);
  });

  it("échéance en retard (non faite) : un rappel « En retard », une seule fois", () => {
    const out = planReminders([dl({ id: "r", due_date: "2026-11-13" })], NOW, new Set());
    expect(out).toHaveLength(1);
    expect(out[0]!.key).toBe("r:retard");
    expect(out[0]!.title).toBe("En retard : Audience de jugement (AFF-2026-0003)");
    expect(out[0]!.body).toBe("Échéance du vendredi 13 novembre 2026 · Audience");
    expect(planReminders([dl({ id: "r", due_date: "2026-11-13" })], NOW, new Set(["r:retard"]))).toEqual([]);
  });

  it("échéance passée mais faite : aucun rappel « En retard »", () => {
    const out = planReminders([dl({ due_date: "2026-11-01", done_at: "2026-11-01T10:00:00.000Z" })], NOW, new Set());
    expect(out).toEqual([]);
  });

  it("affaire clôturée : aucun rappel, ni « En retard » ni à venir", () => {
    const out = planReminders(
      [dl({ id: "r", due_date: "2026-11-13", case_closed_at: "2026-11-01T10:00:00.000Z" }), dl({ case_closed_at: "2026-11-01T10:00:00.000Z" })],
      NOW,
      new Set(),
    );
    expect(out).toEqual([]);
  });

  it("deux retards : deux rappels séparés", () => {
    const out = planReminders([dl({ id: "a", due_date: "2026-11-13" }), dl({ id: "b", due_date: "2026-11-12" })], NOW, new Set());
    expect(out.map((r) => r.key)).toEqual(["a:retard", "b:retard"]);
  });

  it("plus de deux retards : une seule notification groupée, qui vaut pour chacun", () => {
    const late = ["2026-11-13", "2026-11-12", "2026-11-10"].map((due_date, i) => dl({ id: `l${i}`, due_date }));
    const out = planReminders([...late, dl({})], NOW, new Set());
    expect(out.map((r) => r.title)).toEqual(["3 échéances en retard", "Demain : Audience de jugement (AFF-2026-0003)"]);
    expect(out[0]!.body).toBe("Ouvrez l'agenda de Praxia pour les voir.");
    expect(out[0]!.keys).toEqual(["l0:retard", "l1:retard", "l2:retard"]);
    // Déjà annoncés : plus rien au passage suivant.
    expect(planReminders(late, NOW, new Set(out[0]!.keys))).toEqual([]);
  });

  it("jamais le nom du client dans une notification : libellé et référence de l'affaire seulement", () => {
    const many = ["2026-11-14", "2026-11-15", "2026-11-21", "2026-11-13", "2026-11-12", "2026-11-11", "2026-11-10"];
    const out = [
      ...planReminders(many.map((due_date, i) => dl({ id: `c${i}`, due_date, client_name: "Martine Secret" })), NOW, new Set()),
      ...planReminders([dl({ id: "s", due_date: "2026-11-13", client_name: "Martine Secret" })], NOW, new Set()),
    ];
    expect(out.length).toBeGreaterThan(3);
    for (const r of out) expect(`${r.title} ${r.body}`).not.toContain("Martine");
  });

  it("le J-1 manqué ne se rattrape pas : le jour J, seul le J0 part", () => {
    const out = planReminders([dl({ due_date: "2026-11-14" })], NOW, new Set());
    expect(out.map((r) => r.key)).toEqual(["d1:0"]);
  });

  it("le 1er du mois s'écrit « 1er » en français, pas les autres jours", () => {
    const first = planReminders([dl({ id: "p", due_date: "2026-12-01" })], new Date(2026, 11, 0, 9, 0), new Set());
    expect(first[0]!.body).toBe("mardi 1er décembre 2026 · Audience");
    const second = planReminders([dl({ id: "q", due_date: "2026-12-02" })], new Date(2026, 11, 1, 9, 0), new Set());
    expect(second[0]!.body).toBe("mercredi 2 décembre 2026 · Audience");
  });
});
