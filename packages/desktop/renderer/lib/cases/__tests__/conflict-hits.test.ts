import { describe, it, expect } from "vitest";
import { MAX_CONFLICT_HITS, countConflicts, keepConflictHits } from "../conflict-hits";
import type { ConflictHit } from "@/lib/api/conflicts";

const piece = (i: number): ConflictHit => ({ kind: "piece", label: `Pièce ${i}`, caseId: `c${i}`, caseReference: `AFF-${i}` });

describe("conflict-hits (ce que l'affaire garde du contrôle)", () => {
  it("le plafond est celui que le serveur accepte", () => {
    expect(MAX_CONFLICT_HITS).toBe(20);
  });

  it("dédoublonne puis plafonne à 20, les conflits les plus forts d'abord", () => {
    const hits: ConflictHit[] = [
      ...Array.from({ length: 20 }, (_, i) => piece(i)),
      piece(3), // doublon exact
      { kind: "client", label: "Jean ROUX", caseId: null, caseReference: null },
      { kind: "partie_adverse", label: "SAS Delta", caseId: "c9", caseReference: "AFF-9" },
    ];
    const kept = keepConflictHits(hits);
    expect(kept.hits).toHaveLength(20);
    expect(kept.hits[0]!.kind).toBe("client");
    expect(kept.hits[1]!.kind).toBe("partie_adverse");
    expect(kept.total).toBe(22);
    expect(kept.dropped).toBe(2);
  });

  it("compte comme le panneau : un même nom dans plusieurs affaires compte une fois", () => {
    const hits: ConflictHit[] = [
      { kind: "partie_adverse", label: "SAS Delta", caseId: "c1", caseReference: "AFF-1" },
      { kind: "partie_adverse", label: "SAS Delta", caseId: "c2", caseReference: "AFF-2" },
      piece(1),
    ];
    expect(countConflicts(hits)).toBe(2);
  });

  it("deux clients homonymes (identifiants distincts) comptent pour deux ; le même client deux fois, pour un", () => {
    const a = { kind: "client" as const, label: "Durand, Marc", caseId: null, caseReference: null, clientId: "cli-1" };
    const b = { ...a, clientId: "cli-2" };
    expect(countConflicts([a, b])).toBe(2);
    expect(countConflicts([a, { ...a }])).toBe(1);
  });
});
