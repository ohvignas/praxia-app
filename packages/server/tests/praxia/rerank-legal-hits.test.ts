import { describe, expect, it, vi } from "vitest";

import { rerankLegalHits } from "../../src/api/v1/praxia/legal-library/rerank-legal-hits.js";
import type { TextReranker } from "../../src/api/v1/praxia/rerank/text-reranker.js";

const hits = (ids: string[]) => ids.map((id) => ({ id, text: `texte-${id}` }));

describe("rerankLegalHits", () => {
  it("réordonne les hits selon le reranker puis tronque à limit", async () => {
    // Reranker factice : inverse l'ordre reçu.
    const reranker: TextReranker = {
      rank: (_q, candidates) =>
        Promise.resolve([...candidates].reverse().map((c, i) => ({ id: c.id, score: candidates.length - i }))),
    };
    const out = await rerankLegalHits(reranker, "faute grave", hits(["a", "b", "c"]), 2);
    expect(out.map((h) => h.id)).toEqual(["c", "b"]);
  });

  it("sans reranker → ordre BM25 conservé, tronqué à limit", async () => {
    const out = await rerankLegalHits(undefined, "q", hits(["a", "b", "c"]), 2);
    expect(out.map((h) => h.id)).toEqual(["a", "b"]);
  });

  it("un seul hit → renvoyé tel quel (pas d'appel reranker)", async () => {
    const reranker: TextReranker = { rank: () => Promise.reject(new Error("ne doit pas être appelé")) };
    const out = await rerankLegalHits(reranker, "q", hits(["a"]), 5);
    expect(out.map((h) => h.id)).toEqual(["a"]);
  });

  it("reranker qui rejette → ordre BM25 conservé (fail-safe, un seul warn)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const reranker: TextReranker = { rank: () => Promise.reject(new Error("onnx indisponible")) };
    const out = await rerankLegalHits(reranker, "q", hits(["a", "b", "c"]), 3);
    expect(out.map((h) => h.id)).toEqual(["a", "b", "c"]);
    warn.mockRestore();
  });

  it("un candidat ignoré par le reranker reste servi en queue", async () => {
    // Le reranker ne note que le 1er candidat ; les autres doivent rester servis.
    const reranker: TextReranker = {
      rank: (_q, candidates) => Promise.resolve([{ id: candidates[0]!.id, score: 1 }]),
    };
    const out = await rerankLegalHits(reranker, "q", hits(["a", "b", "c"]), 3);
    expect(out.map((h) => h.id)).toEqual(["a", "b", "c"]);
  });
});
