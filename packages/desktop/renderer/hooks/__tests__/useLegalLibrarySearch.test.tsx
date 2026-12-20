import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderHook, waitFor, act } from "@testing-library/react";
import { ApiError } from "@/lib/api/client";

const search = vi.hoisted(() => ({ fn: vi.fn() }));
vi.mock("@/lib/api/legal-library", () => ({ searchLegalLibrary: (...args: unknown[]) => search.fn(...args) }));

import { useLegalLibrarySearch } from "../useLegalLibrarySearch";

beforeEach(() => {
  search.fn = vi.fn();
});

describe("useLegalLibrarySearch : chargement", () => {
  it("recherche déjà remplie à l'ouverture : en cours dès le premier affichage", () => {
    search.fn.mockReturnValue(new Promise(() => {}));
    const seen: boolean[] = [];
    renderHook(() => seen.push(useLegalLibrarySearch("FR", "article 1240 du Code civil").loading));
    expect(seen[0]).toBe(true);
    const empty: boolean[] = [];
    renderHook(() => empty.push(useLegalLibrarySearch("FR", "").loading));
    expect(empty[0]).toBe(false);
  });
});

describe("useLegalLibrarySearch : une panne n'est jamais « aucun résultat »", () => {
  it("service indisponible sans message du serveur : un message d'erreur et Réessayer", async () => {
    search.fn.mockRejectedValue(new ApiError(503, "503 Service Unavailable for /v1/legal-library/FR/search"));
    const { result } = renderHook(() => useLegalLibrarySearch("FR", "bail commercial"));

    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.hits).toEqual([]);
    expect(result.current.error).toContain("Recherche non effectuée");
    expect(result.current.retryable).toBe(true);
  });

  it("Réessayer relance la même recherche", async () => {
    search.fn.mockRejectedValueOnce(new TypeError("Failed to fetch")).mockResolvedValueOnce({
      data: [{ id: "a1", title: "Article L145-9", citation: "Code de commerce", text: "" }],
    });
    const { result } = renderHook(() => useLegalLibrarySearch("FR", "bail commercial"));
    await waitFor(() => expect(result.current.error).not.toBeNull());

    act(() => result.current.retry());

    await waitFor(() => expect(result.current.hits).toHaveLength(1));
    expect(result.current.error).toBeNull();
    expect(search.fn).toHaveBeenCalledTimes(2);
  });

  it.each([{}, null, { data: null }, { data: "x" }])("réponse sans liste (%j) : une erreur, pas « aucun résultat » ni un plantage", async (body) => {
    search.fn.mockResolvedValue(body);
    const { result } = renderHook(() => useLegalLibrarySearch("FR", "bail commercial"));
    await waitFor(() => expect(result.current.error).toBe("Recherche non effectuée : une erreur inattendue s'est produite. Réessayez."));
    expect(result.current.hits).toEqual([]);
  });

  it("résultat sans citation : gardé, avec une citation vide", async () => {
    search.fn.mockResolvedValue({ data: [{ id: "a", title: "T", citation: null, text: "" }, { id: "b", title: "U", citation: "Code civil, art. 1", text: "" }] });
    const { result } = renderHook(() => useLegalLibrarySearch("FR", "bail commercial"));
    await waitFor(() => expect(result.current.hits.map((h) => h.citation)).toEqual(["", "Code civil, art. 1"]));
  });

  it("réponse arrivée après une nouvelle saisie : ignorée", async () => {
    let late!: (v: unknown) => void;
    search.fn.mockReturnValueOnce(new Promise((resolve) => (late = resolve))).mockResolvedValueOnce({ data: [{ id: "new", title: "N", citation: "", text: "" }] });
    const { result, rerender } = renderHook(({ q }) => useLegalLibrarySearch("FR", q), { initialProps: { q: "bail commercial" } });
    await waitFor(() => expect(search.fn).toHaveBeenCalledTimes(1));
    rerender({ q: "bail rural" });
    await waitFor(() => expect(result.current.hits.map((h) => h.id)).toEqual(["new"]));
    await act(async () => late({ data: [{ id: "old", title: "O", citation: "", text: "" }] }));
    expect(result.current.hits.map((h) => h.id)).toEqual(["new"]);
  });

  it("requête refusée avant l'envoi : le motif, sans Réessayer", async () => {
    search.fn.mockRejectedValue(new ApiError(400, "400", "Cette recherche n'a pas été envoyée : elle contient un nom ou une donnée personnelle."));
    const { result } = renderHook(() => useLegalLibrarySearch("FR", "Monsieur Dupont licenciement"));

    await waitFor(() => expect(result.current.error).toBe("Cette recherche n'a pas été envoyée : elle contient un nom ou une donnée personnelle."));
    expect(result.current.retryable).toBe(false);
  });

  it("offre gratuite : la phrase, sans Réessayer, et le lien vers l'abonnement", async () => {
    search.fn.mockRejectedValue(new ApiError(403, "403", "Votre compte est en offre gratuite : la bibliothèque juridique demande un abonnement.", undefined, "legal_library_plan_free"));
    const { result } = renderHook(() => useLegalLibrarySearch("FR", "bail commercial"));

    await waitFor(() => expect(result.current.error).toBe("Votre compte est en offre gratuite : la bibliothèque juridique demande un abonnement."));
    expect(result.current.retryable).toBe(false);
    expect(result.current.subscribe).toBe(true);
  });

  it("une nouvelle saisie annule la recherche précédente (pas de recherches en parallèle sur le quota)", async () => {
    search.fn.mockReturnValue(new Promise(() => {}));
    const { rerender } = renderHook(({ q }) => useLegalLibrarySearch("FR", q), { initialProps: { q: "bail commercial" } });
    await waitFor(() => expect(search.fn).toHaveBeenCalledTimes(1));
    const first = (search.fn.mock.calls[0]![4] as RequestInit).signal!;
    expect(first.aborted).toBe(false);

    rerender({ q: "bail commercial résiliation" });

    expect(first.aborted).toBe(true);
  });

  it("borne la recherche à 30 s : passé ce délai, elle est annulée et le message le dit", async () => {
    vi.useFakeTimers();
    try {
      search.fn.mockImplementation(
        (_j: unknown, _q: unknown, _l: unknown, _f: unknown, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            // Comme `fetch` : rejette avec la raison de l'annulation (DOMException « TimeoutError »).
            init.signal!.addEventListener("abort", () => reject(init.signal!.reason as DOMException));
          }),
      );
      const { result } = renderHook(() => useLegalLibrarySearch("FR", "bail commercial"));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(250);
      });
      expect(search.fn).toHaveBeenCalledTimes(1);
      const signal = (search.fn.mock.calls[0]![4] as RequestInit).signal!;

      await act(async () => {
        await vi.advanceTimersByTimeAsync(29_999);
      });
      expect(signal.aborted).toBe(false);
      expect(result.current.error).toBeNull();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(1);
      });
      expect(signal.aborted).toBe(true);
      expect((signal.reason as DOMException).name).toBe("TimeoutError");
      expect(result.current.error).toBe(
        "Recherche non effectuée : la bibliothèque juridique n'a pas répondu à temps. Réessayez dans un instant.",
      );
      expect(result.current.retryable).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("bibliothèque installée : la source est transmise au message d'erreur (pas de « internet »)", async () => {
    vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
    search.fn.mockRejectedValue(new ApiError(500, "500"));
    const { result } = renderHook(() => useLegalLibrarySearch("FR", "bail commercial", [], undefined, "local"));
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.error).not.toContain("internet");
    vi.restoreAllMocks();
  });
});
