import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { describe, it, expect } from "vitest";

import { readLegalLibraryTocRoots, readLegalLibraryTocChildren } from "../src/index.js";

function fixturePack(): string {
  const dir = mkdtempSync(join(tmpdir(), "toc-lazy-"));
  const rows = [
    { id: "toc-A", jurisdictionId: "FR", sourceId: "s", sourceKind: "regulation", title: "Décret A", path: ["Décret A"], parentPath: [], depth: 1 },
    { id: "toc-A-T1", jurisdictionId: "FR", sourceId: "s", sourceKind: "regulation", title: "Titre I", path: ["Décret A", "Titre I"], parentPath: ["Décret A"], depth: 2 },
    { id: "art-1", jurisdictionId: "FR", sourceId: "s", sourceKind: "regulation", title: "Article 1", path: ["Décret A", "Titre I", "Article 1"], parentPath: ["Décret A", "Titre I"], depth: 3, articleNumber: "1" },
    { id: "toc-B", jurisdictionId: "FR", sourceId: "s", sourceKind: "statute", title: "Loi B", path: ["Loi B"], parentPath: [], depth: 1 },
  ];
  writeFileSync(join(dir, "toc.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return dir;
}

describe("lazy TOC index", () => {
  it("returns virtual section roots (grouped by source, canonical order)", async () => {
    const dir = fixturePack();
    const res = await readLegalLibraryTocRoots(dir, { limit: 50 });
    // statute section before regulation section (canonical order), not file order.
    expect(res.entries.map((e) => e.id)).toEqual(["sec:statute", "sec:regulation"]);
    expect(res.entries.every((e) => e.hasChildren)).toBe(true);
    expect(res.nextCursor).toBeNull();

    // Real roots are reachable as children of their section.
    const regKey = res.entries.find((e) => e.id === "sec:regulation")!.pathKey;
    const regRoots = await readLegalLibraryTocChildren(dir, { parentKey: regKey, limit: 50 });
    expect(regRoots.entries.find((e) => e.id === "toc-A")!.hasChildren).toBe(true);
    const statKey = res.entries.find((e) => e.id === "sec:statute")!.pathKey;
    const statRoots = await readLegalLibraryTocChildren(dir, { parentKey: statKey, limit: 50 });
    expect(statRoots.entries.find((e) => e.id === "toc-B")!.hasChildren).toBe(false);
  });

  it("returns children of a node by pathKey", async () => {
    const dir = fixturePack();
    const kids = await readLegalLibraryTocChildren(dir, { parentKey: "Décret A", limit: 50 });
    expect(kids.entries.map((e) => e.id)).toEqual(["toc-A-T1"]);
    expect(kids.entries[0]!.hasChildren).toBe(true);
    const sep = String.fromCharCode(0);
    const leaves = await readLegalLibraryTocChildren(dir, { parentKey: `Décret A${sep}Titre I`, limit: 50 });
    expect(leaves.entries[0]!.id).toBe("art-1");
    expect(leaves.entries[0]!.hasChildren).toBe(false);
    expect(leaves.entries[0]!.articleNumber).toBe("1");
  });

  it("paginates roots via cursor", async () => {
    const dir = fixturePack();
    const p1 = await readLegalLibraryTocRoots(dir, { limit: 1 });
    expect(p1.entries.map((e) => e.id)).toEqual(["sec:statute"]);
    expect(p1.nextCursor).toBe("1");
    const p2 = await readLegalLibraryTocRoots(dir, { limit: 1, cursor: p1.nextCursor! });
    expect(p2.entries.map((e) => e.id)).toEqual(["sec:regulation"]);
    expect(p2.nextCursor).toBeNull();
  });
});

// Multi-source fixture with the REAL France sourceIds — exercises the 5-source
// grouping (codes, règlements, conventions collectives, and the three DISTINCT
// jurisprudences: Cassation/judilibre, Conseil d'État/jade, Conseil
// constitutionnel/constit — which must NOT be merged into one "Jurisprudence").
function groupedFixturePack(): string {
  const dir = mkdtempSync(join(tmpdir(), "toc-grouped-"));
  // Intermingled flat roots, deliberately out of canonical order.
  const rows = [
    { id: "r-arret-z", jurisdictionId: "FR", sourceId: "judilibre", sourceKind: "case_law", title: "Arrêt Zèbre", path: ["Arrêt Zèbre"], parentPath: [], depth: 1 },
    { id: "r-civil", jurisdictionId: "FR", sourceId: "dila-legifrance-open-data", sourceKind: "statute", title: "Code civil", path: ["Code civil"], parentPath: [], depth: 1 },
    { id: "r-decret", jurisdictionId: "FR", sourceId: "dila-legifrance-open-data", sourceKind: "regulation", title: "Décret 2020", path: ["Décret 2020"], parentPath: [], depth: 1 },
    { id: "r-arret-a", jurisdictionId: "FR", sourceId: "judilibre", sourceKind: "case_law", title: "Arrêt Alpha", path: ["Arrêt Alpha"], parentPath: [], depth: 1 },
    { id: "r-penal", jurisdictionId: "FR", sourceId: "dila-legifrance-open-data", sourceKind: "statute", title: "Code pénal", path: ["Code pénal"], parentPath: [], depth: 1 },
    { id: "r-ccoll", jurisdictionId: "FR", sourceId: "kali", sourceKind: "regulation", title: "Convention Syntec", path: ["Convention Syntec"], parentPath: [], depth: 1 },
    { id: "r-ce", jurisdictionId: "FR", sourceId: "jade", sourceKind: "case_law", title: "CE 2021", path: ["CE 2021"], parentPath: [], depth: 1 },
    { id: "r-cc", jurisdictionId: "FR", sourceId: "constit", sourceKind: "case_law", title: "Décision QPC", path: ["Décision QPC"], parentPath: [], depth: 1 },
    // a child of Code civil, to prove real subtrees still resolve by their real pathKey
    { id: "art-civ-1", jurisdictionId: "FR", sourceId: "dila-legifrance-open-data", sourceKind: "statute", title: "Article 1", path: ["Code civil", "Article 1"], parentPath: ["Code civil"], depth: 2, articleNumber: "1" },
  ];
  writeFileSync(join(dir, "toc.jsonl"), rows.map((r) => JSON.stringify(r)).join("\n") + "\n");
  return dir;
}

describe("lazy TOC index — source grouping + deterministic sort", () => {
  it("returns one section PER SOURCE in canonical order (the 3 jurisprudences stay distinct)", async () => {
    const dir = groupedFixturePack();
    const res = await readLegalLibraryTocRoots(dir, { limit: 50 });
    expect(res.entries.map((e) => e.id)).toEqual([
      "sec:codes",
      "sec:reglements",
      "sec:kali",
      "sec:judilibre",
      "sec:jade",
      "sec:constit",
    ]);
    expect(res.entries.map((e) => e.title)).toEqual([
      "Codes & lois",
      "Règlements",
      "Conventions collectives",
      "Jurisprudence judiciaire",
      "Jurisprudence administrative",
      "Conseil constitutionnel",
    ]);
    for (const sec of res.entries) {
      expect(sec.hasChildren).toBe(true);
      expect(sec.depth).toBe(0);
      expect(sec.articleNumber).toBeNull();
    }
  });

  it("nests the real roots under their section, sorted alphabetically", async () => {
    const dir = groupedFixturePack();
    const roots = await readLegalLibraryTocRoots(dir, { limit: 50 });
    const codesKey = roots.entries.find((e) => e.id === "sec:codes")!.pathKey;

    const kids = await readLegalLibraryTocChildren(dir, { parentKey: codesKey, limit: 50 });
    // Code civil before Code pénal (alphabetical), each now at depth 1 under the section.
    expect(kids.entries.map((e) => e.title)).toEqual(["Code civil", "Code pénal"]);
    expect(kids.entries.map((e) => e.id)).toEqual(["r-civil", "r-penal"]);
    expect(kids.entries[0]!.hasChildren).toBe(true);

    const cassKey = roots.entries.find((e) => e.id === "sec:judilibre")!.pathKey;
    const cass = await readLegalLibraryTocChildren(dir, { parentKey: cassKey, limit: 50 });
    expect(cass.entries.map((e) => e.title)).toEqual(["Arrêt Alpha", "Arrêt Zèbre"]);
  });

  it("still resolves a real subtree by its original pathKey", async () => {
    const dir = groupedFixturePack();
    const kids = await readLegalLibraryTocChildren(dir, { parentKey: "Code civil", limit: 50 });
    expect(kids.entries.map((e) => e.id)).toEqual(["art-civ-1"]);
    expect(kids.entries[0]!.articleNumber).toBe("1");
  });
});
