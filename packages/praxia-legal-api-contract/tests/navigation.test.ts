import { describe, expect, it } from "vitest";

import {
  CitationsRequestV1,
  CitationsResponseV1,
  NeighborsResponseV1,
  TocRequestV1,
  TocResponseV1,
  buildV1Schemas,
} from "../src/v1.js";

describe("navigation : citations, sommaire, voisins (plan 02 t2, PR 4)", () => {
  it("citations : direction in|out (défaut out), types connus seulement, limit ≤ linksMax", () => {
    expect(CitationsRequestV1.parse({})).toEqual({ direction: "out", limit: 20 });
    expect(CitationsRequestV1.parse({ direction: "in", types: ["vise", "applique"], limit: 50 })).toMatchObject({ direction: "in", limit: 50 });
    expect(CitationsRequestV1.safeParse({ direction: "both" }).success).toBe(false);
    expect(CitationsRequestV1.safeParse({ types: ["inconnu"] }).success).toBe(false);
    expect(CitationsRequestV1.safeParse({ limit: 51 }).success).toBe(false);
    expect(CitationsRequestV1.safeParse({ extra: 1 }).success).toBe(false);
    expect(buildV1Schemas({ linksMax: 10 }).CitationsRequestV1.safeParse({ limit: 11 }).success).toBe(false);
  });

  it("sommaire : code de 1 à 200 caractères, depth 1 à 5 (défaut 2), refDate datée", () => {
    expect(TocRequestV1.parse({ code: "code du travail" })).toEqual({ code: "code du travail", depth: 2 });
    for (const bad of [{ code: "" }, { code: " " }, { code: "x".repeat(201) }, { code: "c", depth: 0 }, { code: "c", depth: 6 }, { code: "c", refDate: "hier" }]) {
      expect(TocRequestV1.safeParse(bad).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("réponses strictes : cible résolue ou référence brute ; sommaire récursif ; voisins nuls permis", () => {
    expect(
      CitationsResponseV1.safeParse({
        baseVersion: "2026.11.23", id: "legi:LEGIARTI000006900848", direction: "out", truncated: false,
        links: [
          { type: "vise", origin: "producer", confidence: 1, target: { id: "legi:LEGIARTI000006900847", workId: "legi:X/L1", citation: "C. trav., art. L1" } },
          { type: "cite", origin: "extraction", confidence: 0.5, target: { raw: "article 9 du code imaginaire" } },
        ],
      }).success,
    ).toBe(true);
    expect(
      CitationsResponseV1.safeParse({ baseVersion: "b", id: "a", direction: "out", truncated: false, links: [{ type: "vise", origin: "producer", confidence: 1, target: { raw: "x", id: "y" } }] }).success,
    ).toBe(false);
    const leaf = { title: "Titre III", articleCount: 3, first: "L1234-1", last: "L1234-10", children: [] };
    expect(TocResponseV1.safeParse({ baseVersion: "b", code: "code du travail", truncated: false, nodes: [{ ...leaf, title: "Code du travail", children: [leaf] }] }).success).toBe(true);
    expect(NeighborsResponseV1.safeParse({ baseVersion: "b", id: "a", previous: null, next: { id: "n", num: "L2", citation: "C" }, section: ["Code du travail"] }).success).toBe(true);
  });
});
