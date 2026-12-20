import { describe, expect, it } from "vitest";

import { parsePlan, runDeepResearch } from "../../src/api/v1/praxia/research/research-orchestrator.js";
import type { PraxiaEvidenceHit } from "../../src/api/v1/praxia/cases/document-model.js";

const docHit = (chunkId: string): PraxiaEvidenceHit => ({
  chunkId,
  documentId: "d1",
  sourceLabel: "contrat.pdf",
  pageRange: "p. 3",
  headingPath: [],
  snippet: "clause",
  score: 1,
  retrievalMode: "hybrid",
});

describe("parsePlan", () => {
  it("lit le JSON {query}", () => expect(parsePlan('{"query":"prescription"}')).toEqual({ query: "prescription" }));
  it("lit le JSON {stop}", () => expect(parsePlan('{"stop":true}')).toEqual({ stop: true }));
  it("fallback : sortie brute = requête", () => expect(parsePlan("prescription quinquennale").query).toBe("prescription quinquennale"));
  it("fallback : vide → stop", () => expect(parsePlan("")).toEqual({ stop: true }));
});

describe("runDeepResearch", () => {
  it("planifie, retrouve, dédup, renumérote, s'arrête sur STOP", async () => {
    const plans = ['{"query":"prescription"}', '{"query":"prescription"}', '{"stop":true}'];
    let i = 0;
    const llm = {
      chat: () => Promise.resolve({ message: { role: "assistant" as const, content: plans[i++] ?? '{"stop":true}' } }),
    };
    const steps: string[] = [];
    const res = await runDeepResearch({
      question: "Q",
      caseFile: { jurisdiction_id: "fr" },
      llm,
      retrieveDocs: () => Promise.resolve([docHit("c1")]), // même chunk → dédup
      retrieveLegal: () => Promise.resolve([]),
      maxIters: 4,
      onStep: (s) => steps.push(s.label),
    });
    expect(res.sources).toHaveLength(1); // c1 dédupliqué
    expect(res.sources[0]!.n).toBe(1);
    expect(res.sources[0]!.type).toBe("document");
    expect(steps.length).toBeGreaterThan(0);
  });

  it("respecte le cap d'itérations", async () => {
    let calls = 0;
    const llm = {
      chat: () => {
        calls++;
        return Promise.resolve({ message: { role: "assistant" as const, content: `{"query":"q${calls}"}` } });
      },
    };
    let n = 0;
    const res = await runDeepResearch({
      question: "Q",
      caseFile: null,
      llm,
      retrieveDocs: () => Promise.resolve([docHit(`c${n++}`)]), // toujours un nouveau hit → ne convergerait jamais
      retrieveLegal: () => Promise.resolve([]),
      maxIters: 2,
    });
    expect(calls).toBe(2); // jamais plus que le cap
    expect(res.sources).toHaveLength(2);
  });
});
