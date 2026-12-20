import { describe, it, expect } from "vitest";
import type { LegalApiHealthResult, LegalApiSourceStatus } from "../../../praxia-bridge.d";
import { RELEVE_PRODUCTION_25_11_2026 } from "../../../apercu/pont-simule";
import { libraryRowsOf, libraryTotalsFromRows, readableSourceId } from "../legal-library-rows";

const NOW = new Date("2026-11-25T12:00:00.000Z");

function health(sources: LegalApiSourceStatus[]): LegalApiHealthResult {
  return {
    kind: "ok",
    checkedAt: NOW.toISOString(),
    latencyMs: 1,
    health: { ok: true, phase: "ready", baseVersion: "t", builtAt: null, sourceKind: "t", docCount: null, sources },
  } as LegalApiHealthResult;
}

const releve = () => health(RELEVE_PRODUCTION_25_11_2026.map((s) => ({ ...s })));

describe("libraryRowsOf / libraryTotalsFromRows", () => {
  it("relevé de production : 13 bases, total = somme des décomptes connus, date = la plus récente", () => {
    const rows = libraryRowsOf(releve(), NOW);
    expect(rows).toHaveLength(13);
    const totals = libraryTotalsFromRows(rows)!;
    const known = RELEVE_PRODUCTION_25_11_2026.map((s): number | null => s.documents).filter((d): d is number => d !== null);
    expect(totals.documents).toBe(known.reduce((a, b) => a + b, 0));
    expect(totals.documents).toBe(1_879_148);
    expect(totals.uncounted).toBe(1);
    expect(totals.lastUpdate).toBe("2026-11-24");
  });

  it("documents null : rangée sans décompte, hors du total (jamais 0) ; sans date : null", () => {
    const jade = libraryRowsOf(releve(), NOW).find((r) => r.id === "jade")!;
    expect(jade.documents).toBeNull();
    expect(jade.lastUpdate).toBeNull();
    expect(jade.freshness).toBe("unknown");
  });

  it("date seule et horodatage ISO : même date la plus récente", () => {
    const rows = libraryRowsOf(
      health([
        { id: "kali", lastUpdate: "2026-11-20", documents: 1, coveragePercent: null, served: true },
        { id: "constit", lastUpdate: "2026-11-22T06:30:00.000Z", documents: 2, coveragePercent: null, served: true },
      ]),
      NOW,
    );
    expect(libraryTotalsFromRows(rows)!.lastUpdate).toBe("2026-11-22T06:30:00.000Z");
  });

  it("source servie inconnue du catalogue : affichée avec son identifiant lisible, jamais masquée", () => {
    const rows = libraryRowsOf(
      health([{ id: "nouvelle-base_x", lastUpdate: "2026-11-24", documents: 5, coveragePercent: null, served: true }]),
      NOW,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.title).toBe("Nouvelle base x");
    expect(rows[0]!.family).toBe("autres");
    expect(readableSourceId("dila-foo")).toBe("Dila foo");
  });

  it("source non servie : absente", () => {
    expect(libraryRowsOf(health([{ id: "kali", lastUpdate: null, documents: null, coveragePercent: null, served: false }]), NOW)).toEqual([]);
  });

  it("fraîcheur selon le seuil de la veille : BOFiP du 28/10 en avertissement, KALI du 24/11 à jour", () => {
    const rows = libraryRowsOf(releve(), NOW);
    expect(rows.find((r) => r.id === "bofip")!.freshness).toBe("stale");
    expect(rows.find((r) => r.id === "kali")!.freshness).toBe("fresh");
    expect(rows.find((r) => r.id === "kali")!.ageDays).toBe(1);
  });

  it("Cour de cassation : copie du pack `judilibre` statique (jamais en retard), `judilibre-cc` lue chaque jour (seuil 48 h)", () => {
    const rows = libraryRowsOf(
      health([
        { id: "judilibre", lastUpdate: "2026-11-20", documents: 10, coveragePercent: null, served: true },
        { id: "judilibre-cc", lastUpdate: "2026-11-24T06:30:00.000Z", documents: 2, coveragePercent: null, served: true },
      ]),
      NOW,
    );
    const pack = rows.find((r) => r.id === "judilibre")!;
    expect(pack.maxHours).toBeNull();
    expect(pack.freshness).toBe("unknown");
    const amont = rows.find((r) => r.id === "judilibre-cc")!;
    expect(amont.family).toBe("judiciaire");
    expect(amont.maxHours).toBe(48);
    expect(amont.freshness).toBe("fresh");
    expect(amont.title).not.toBe(pack.title);
  });

  it("hors ligne : aucune rangée, aucun total", () => {
    const offline = { kind: "error", error: "offline" } as unknown as LegalApiHealthResult;
    expect(libraryRowsOf(offline, NOW)).toEqual([]);
    expect(libraryTotalsFromRows([])).toBeNull();
  });
});
