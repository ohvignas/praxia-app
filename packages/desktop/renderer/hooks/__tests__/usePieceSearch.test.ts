import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";

const searchPieces = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api/search", () => ({ searchPieces }));

import { usePieceSearch } from "../usePieceSearch";

beforeEach(() => { vi.useFakeTimers(); searchPieces.mockReset(); searchPieces.mockResolvedValue([]); });
afterEach(() => { vi.useRealTimers(); });

describe("usePieceSearch", () => {
  it("moins de 3 caractères : aucune requête", async () => {
    renderHook(() => usePieceSearch(" ab "));
    await act(async () => { await vi.advanceTimersByTimeAsync(500); });
    expect(searchPieces).not.toHaveBeenCalled();
  });

  it("3 caractères ou plus : une seule requête après 250 ms", async () => {
    const { rerender } = renderHook(({ q }) => usePieceSearch(q), { initialProps: { q: "Ser" } });
    rerender({ q: "Servient" });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(searchPieces).toHaveBeenCalledTimes(1);
    expect(searchPieces).toHaveBeenCalledWith("Servient");
  });

  it("échec : unavailable, pas une liste vide silencieuse", async () => {
    searchPieces.mockRejectedValue(new Error("503"));
    const { result } = renderHook(() => usePieceSearch("Servient"));
    expect(result.current.loading).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(result.current).toMatchObject({ unavailable: true, loading: false, hits: [] });
  });

  it("les résultats d'une ancienne saisie ne sont pas renvoyés pendant la nouvelle recherche", async () => {
    searchPieces.mockResolvedValueOnce([{ documentId: "d1" }]);
    const { result, rerender } = renderHook(({ q }) => usePieceSearch(q), { initialProps: { q: "Servient" } });
    await act(async () => { await vi.advanceTimersByTimeAsync(300); });
    expect(result.current.hits).toHaveLength(1);
    rerender({ q: "Servient SA" });
    expect(result.current).toMatchObject({ hits: [], loading: true });
  });
});
