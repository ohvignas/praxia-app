import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { buildLegalSearchSqliteFromChunks } from "./search-sqlite.js";
import { buildAndMatchQuery, searchLegalLibrary } from "./legal-search.js";
import { encryptLegalPackDbInPlace } from "./legal-pack-db.js";

const TEST_DB_KEY = "e".repeat(64);

// Régression du désalignement RAG↔IA réel : une requête conceptuelle multi-termes
// (« licenciement pour faute grave ») doit pouvoir faire remonter l'article qui
// contient TOUS les termes-cœur. Sous un MATCH purement OR + BM25 sur un index de
// 871k chunks, ces articles sont noyés (prouvé empiriquement contre le pack FR :
// L1234-1 absent du top-100 en OR, présent en AND). On force donc les candidats
// AND (précis) dans la fenêtre, puis l'OR comble pour le recall.

describe("buildAndMatchQuery (termes-cœur en AND, mots-outils retirés)", () => {
  it("joint les termes de contenu en AND et retire les mots-outils (« pour »)", () => {
    // Termes quotés pour la sûreté FTS5 (un terme à tiret/`:` casserait sinon).
    expect(buildAndMatchQuery(["licenciement", "pour", "faute", "grave"])).toBe(
      '"licenciement"* AND "faute"* AND "grave"*',
    );
  });

  it("retourne null avec moins de deux termes de contenu (l'AND n'a pas de sens)", () => {
    expect(buildAndMatchQuery(["preavis"])).toBeNull();
    // « pour » + « par » = 0 terme de contenu → null (on retombera sur l'OR).
    expect(buildAndMatchQuery(["pour", "par"])).toBeNull();
  });

  it("retire les mots-outils mais garde les termes métier", () => {
    expect(buildAndMatchQuery(["bail", "sur", "loyer"])).toBe('"bail"* AND "loyer"*');
  });
});

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "and-recall-"));
  process.env.PRAXIA_DB_KEY = TEST_DB_KEY;
});
afterEach(async () => {
  delete process.env.PRAXIA_DB_KEY;
  await rm(dir, { recursive: true, force: true });
});

const row = (id: string, citation: string, text: string): string =>
  JSON.stringify({
    id,
    documentId: `doc-${id}`,
    title: `T ${id}`,
    sourceId: "test",
    sourceKind: "statute",
    jurisdictionId: "FR",
    citation,
    url: `https://example.test/${id}`,
    language: "fr",
    effectiveDate: null,
    updatedAt: "2026-01-01T00:00:00.000Z",
    codeTitle: null,
    articleNumber: null,
    decisionNumber: null,
    text,
  });

async function buildPack(rows: string[]): Promise<string> {
  const chunks = join(dir, "chunks.jsonl");
  await writeFile(chunks, rows.join("\n") + "\n");
  await buildLegalSearchSqliteFromChunks(chunks, join(dir, "search.sqlite"));
  encryptLegalPackDbInPlace(join(dir, "search.sqlite"), TEST_DB_KEY);
  return dir;
}

describe("recall : merge AND-puis-OR (anti-noyade, sans perte de recall)", () => {
  it("retombe sur le recall OR quand l'AND des termes-cœur ne donne aucun hit", async () => {
    // Aucun doc ne contient les deux termes ensemble → AND = 0 → fallback OR.
    const a = row("a", "Doc A", "le bail commercial et le loyer du local.");
    const b = row("b", "Doc B", "la prescription quinquennale de l'action.");
    const packDir = await buildPack([a, b]);

    const hits = await searchLegalLibrary({ packDir, query: "bail prescription", limit: 5 });

    // AND(bail AND prescription) = 0 hit, mais l'OR doit ramener les deux docs.
    expect(hits.map((h) => h.id).sort()).toEqual(["a", "b"]);
  });

  it("inclut le doc contenant TOUS les termes-cœur (membre garanti de la fenêtre AND)", async () => {
    const target = row(
      "target",
      "Code du travail, art. L1234-1",
      "Lorsque le licenciement n'est pas motive par une faute grave, le salarie a droit a un preavis.",
    );
    const noise = Array.from({ length: 8 }, (_, i) =>
      row(`noise-${i}`, `Bruit ${i}`, "licenciement economique collectif licenciement."),
    );
    const packDir = await buildPack([target, ...noise]);

    const hits = await searchLegalLibrary({ packDir, query: "licenciement faute grave", limit: 5 });
    expect(hits.map((h) => h.id)).toContain("target");
  });

  it("garde le mono-terme fonctionnel (un seul terme-cœur → OR direct)", async () => {
    const a = row("a", "Doc A", "obligation de delivrance conforme du vendeur.");
    const packDir = await buildPack([a]);

    const hits = await searchLegalLibrary({ packDir, query: "delivrance", limit: 5 });
    expect(hits.map((h) => h.id)).toContain("a");
  });
});

describe("lookup direct par référence d'article", () => {
  it("remonte l'article exact en tête quand la requête le cite", async () => {
    const a = JSON.stringify({
      id: "exact", documentId: "doc-exact", title: "T", sourceId: "s", sourceKind: "statute",
      jurisdictionId: "FR", citation: "Code du travail, art. L1234-1", url: "https://x.test/exact",
      language: "fr", effectiveDate: null, updatedAt: "2026-01-01T00:00:00.000Z",
      codeTitle: "Code du travail", articleNumber: "L1234-1", decisionNumber: null,
      text: "Lorsque le licenciement n'est pas motive par une faute grave, preavis.",
    });
    // Le doc bruit répète les termes-cœur de la requête plusieurs fois, ce qui lui
    // donne un fort score BM25 — sans lookupByArticleRef, le bruit passerait devant
    // "exact". Le test ne peut réussir QUE si le lookup article a promu "exact".
    const noise = JSON.stringify({
      id: "noise", documentId: "doc-noise", title: "T", sourceId: "s", sourceKind: "statute",
      jurisdictionId: "FR", citation: "Code civil, art. 1240", url: "https://x.test/noise",
      language: "fr", effectiveDate: null, updatedAt: "2026-01-01T00:00:00.000Z",
      codeTitle: "Code civil", articleNumber: "1240", decisionNumber: null,
      text: "article licenciement faute grave article licenciement faute grave article licenciement faute grave article licenciement faute grave.",
    });
    const packDir = await buildPack([noise, a]);
    const hits = await searchLegalLibrary({ packDir, query: "que dit l'article L1234-1 ?", limit: 5 });
    expect(hits[0]?.id).toBe("exact");
    // Le score sentinelle prouve que le résultat vient de lookupByArticleRef,
    // pas de FTS : aucun score BM25 n'atteint 1_000_000.
    expect(hits[0]?.score).toBe(1_000_000);
  });
});

describe("prior d'autorité (loi avant décret)", () => {
  it("classe un article de Code avant un décret qui matche les mêmes termes", async () => {
    const decret = JSON.stringify({
      id: "d", documentId: "doc-d", title: "T d", sourceId: "s", sourceKind: "regulation",
      jurisdictionId: "FR", citation: "Décret n°60-425, art. 38", url: "https://x.test/d",
      language: "fr", effectiveDate: null, updatedAt: "2026-01-01T00:00:00.000Z",
      codeTitle: null, articleNumber: "38", decisionNumber: null,
      text: "licenciement faute grave licenciement faute grave barème disciplinaire.",
    });
    const code = JSON.stringify({
      id: "c", documentId: "doc-c", title: "T c", sourceId: "s", sourceKind: "statute",
      jurisdictionId: "FR", citation: "Code du travail, art. L1234-1", url: "https://x.test/c",
      language: "fr", effectiveDate: null, updatedAt: "2026-01-01T00:00:00.000Z",
      codeTitle: "Code du travail", articleNumber: "L1234-1", decisionNumber: null,
      text: "Lorsque le licenciement n'est pas motive par une faute grave, le salarie a droit a un preavis.",
    });
    const packDir = await buildPack([decret, code]);
    const hits = await searchLegalLibrary({ packDir, query: "licenciement faute grave", limit: 2 });
    // Sans prior, le décret (terme répété, fort TF) passerait devant. Le prior le rétrograde.
    expect(hits[0]?.id).toBe("c");
  });
});
