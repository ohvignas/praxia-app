import { describe, expect, it } from "vitest";

import { ApiErrorV1, DEFAULT_LIMITS, LegalApiLimitsSchema, SEARCH_BATCH_BODY_BYTES, SEARCH_BATCH_MAX, SearchBatchRequestV1, SearchBatchResponseV1 } from "../src/index.js";

const q = { jurisdiction: "FR", query: "préavis" };

describe("POST /v1/search:batch — contrat", () => {
  it("lot de 1 à 20 requêtes ; vide, 21 ou clé inconnue : refusé", () => {
    expect(SEARCH_BATCH_MAX).toBe(20);
    expect(SearchBatchRequestV1.safeParse({ queries: [q] }).success).toBe(true);
    expect(SearchBatchRequestV1.safeParse({ queries: Array(20).fill(q) }).success).toBe(true);
    expect(SearchBatchRequestV1.safeParse({ queries: [] }).success).toBe(false);
    expect(SearchBatchRequestV1.safeParse({ queries: Array(21).fill(q) }).success).toBe(false);
    expect(SearchBatchRequestV1.safeParse({ queries: [q], k: 3 }).success).toBe(false);
  });

  it("enveloppe seule validée : une requête mal formée n'invalide pas le lot (gardée pour une réponse à part)", () => {
    expect(SearchBatchRequestV1.safeParse({ queries: [q, { query: 42 }] }).success).toBe(true);
  });

  it("corps du lot : 20 fois le corps d'une recherche", () => {
    expect(SEARCH_BATCH_BODY_BYTES).toBe(SEARCH_BATCH_MAX * DEFAULT_LIMITS.bodyBytes);
  });

  it("réponse : une entrée par requête, 200 avec sa réponse, ou un statut d'erreur avec son code (et retryAfterSec)", () => {
    const ok = { status: 200, response: { baseVersion: "v", semantic: "fts-only", hits: [] } };
    const limited = { status: 429, error: "rate_limited", retryAfterSec: 12 };
    expect(SearchBatchResponseV1.safeParse({ results: [ok, { status: 400, error: "invalid_request" }, limited] }).success).toBe(true);
    expect(SearchBatchResponseV1.safeParse({ results: [{ status: 200, error: "internal" }] }).success).toBe(false);
    expect(SearchBatchResponseV1.safeParse({ results: [{ status: 400, error: "oups" }] }).success).toBe(false);
    expect(SearchBatchResponseV1.safeParse({ results: [{ ...ok, extra: 1 }] }).success).toBe(false);
  });

  it("somme des k d'un lot bornée à 100, réglable à la baisse seulement ; refus qui donne la borne, jamais un message libre", () => {
    expect(DEFAULT_LIMITS.searchBatchKSum).toBe(100);
    expect(LegalApiLimitsSchema.safeParse({ searchBatchKSum: 101 }).success).toBe(false);
    expect(LegalApiLimitsSchema.parse({ searchBatchKSum: 40 }).searchBatchKSum).toBe(40);
    expect(ApiErrorV1.safeParse({ error: "invalid_request", limit: { name: "searchBatchKSum", max: 100 } }).success).toBe(true);
    expect(ApiErrorV1.safeParse({ error: "invalid_request", limit: { name: "autre", max: 100 } }).success).toBe(false);
    expect(ApiErrorV1.safeParse({ error: "invalid_request", message: "somme des k > 100" }).success).toBe(false);
  });
});
