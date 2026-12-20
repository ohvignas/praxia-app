import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { ConflictTrace, conflictTraceText } from "../ConflictTrace";

afterEach(cleanup);

describe("conflictTraceText (trace du contrôle des conflits sur l'affaire)", () => {
  it("aucun contrôle enregistré (créée sans contrôle, ou contrôle en échec)", () => {
    expect(conflictTraceText({ conflict_checked_at: null, conflict_hits: null })).toBe(
      "Aucun contrôle des conflits enregistré à la création de l'affaire.",
    );
    expect(conflictTraceText({})).toBe("Aucun contrôle des conflits enregistré à la création de l'affaire.");
  });

  it("contrôle sans conflit : date en français", () => {
    expect(conflictTraceText({ conflict_checked_at: "2026-11-14T10:00:00.000Z", conflict_hits: [] })).toBe(
      "Contrôle fait à la création, le 14 novembre 2026 : aucun conflit trouvé.",
    );
  });

  it("créée malgré des conflits signalés : nombre au singulier ou au pluriel", () => {
    const hit = { kind: "client" as const, label: "Jean Roux", caseId: null, caseReference: null };
    expect(conflictTraceText({ conflict_checked_at: "2026-12-01T10:00:00.000Z", conflict_hits: [hit] })).toBe(
      "Contrôle fait à la création, le 1er décembre 2026 : affaire créée malgré 1 conflit possible signalé.",
    );
    expect(conflictTraceText({ conflict_checked_at: "2026-12-01T10:00:00.000Z", conflict_hits: [hit, { ...hit, label: "SAS Delta" }] })).toBe(
      "Contrôle fait à la création, le 1er décembre 2026 : affaire créée malgré 2 conflits possibles signalés.",
    );
  });

  it("le composant affiche la trace sous l'intitulé « Conflits d'intérêts »", () => {
    render(<dl><ConflictTrace case_={{ conflict_checked_at: null, conflict_hits: null }} /></dl>);
    expect(screen.getByText("Conflits d'intérêts")).toBeTruthy();
    expect(screen.getByText("Aucun contrôle des conflits enregistré à la création de l'affaire.")).toBeTruthy();
  });

  it("même comptage que le panneau : un nom trouvé dans deux affaires compte une fois", () => {
    const a = { kind: "partie_adverse" as const, label: "SAS Delta", caseId: "c1", caseReference: "AFF-1" };
    expect(conflictTraceText({ conflict_checked_at: "2026-11-14T10:00:00.000Z", conflict_hits: [a, { ...a, caseId: "c2", caseReference: "AFF-2" }] })).toBe(
      "Contrôle fait à la création, le 14 novembre 2026 : affaire créée malgré 1 conflit possible signalé.",
    );
  });

  it("liste gardée pleine (20) : la trace dit que le contrôle en avait peut-être davantage", () => {
    const hits = Array.from({ length: 20 }, (_, i) => ({ kind: "piece" as const, label: `Pièce ${i}`, caseId: `c${i}`, caseReference: `AFF-${i}` }));
    expect(conflictTraceText({ conflict_checked_at: "2026-11-14T10:00:00.000Z", conflict_hits: hits })).toBe(
      "Contrôle fait à la création, le 14 novembre 2026 : affaire créée malgré au moins 20 conflits possibles signalés (seuls les 20 plus forts sont gardés).",
    );
  });

  it("liste pleine d'un seul nom (20 affaires) : « au moins 1 conflit possible signalé », au singulier", () => {
    const hits = Array.from({ length: 20 }, (_, i) => ({ kind: "partie_adverse" as const, label: "SARL Martin", caseId: `c${i}`, caseReference: `AFF-${i}` }));
    expect(conflictTraceText({ conflict_checked_at: "2026-11-14T10:00:00.000Z", conflict_hits: hits })).toBe(
      "Contrôle fait à la création, le 14 novembre 2026 : affaire créée malgré au moins 1 conflit possible signalé (seuls les 20 plus forts sont gardés).",
    );
  });
});
