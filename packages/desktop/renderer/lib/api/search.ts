import { apiFetch } from "./client";

// Mirrors packages/server/src/api/v1/praxia/search/handlers.ts → PieceSearchHit.
export interface PieceSearchHit {
  caseId: string;
  caseReference: string;
  clientName: string;
  documentId: string;
  sourceLabel: string;
  excerpt: string;
}

export async function searchPieces(q: string): Promise<PieceSearchHit[]> {
  const params = new URLSearchParams({ q });
  const res = await apiFetch<{ data: PieceSearchHit[] }>(`/v1/search/pieces?${params}`);
  return res.data;
}
