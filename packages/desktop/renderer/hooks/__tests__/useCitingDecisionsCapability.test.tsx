import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";

// « Décisions qui citent cet article » : visible seulement si le serveur juridique l'annonce. Inconnu, erreur, hors
// ligne ⇒ false (bouton masqué). Fonction simple plutôt que `vi.fn` : la promesse rejetée reste gérée par le hook seul.
const cap = vi.hoisted(() => ({
  calls: [] as string[],
  impl: (_jur: string): Promise<{ data: { citingDecisions: boolean } }> => Promise.resolve({ data: { citingDecisions: false } }),
}));
vi.mock("@/lib/api/legal-library", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getLegalLibraryCapabilities: (jur: string) => {
    cap.calls.push(jur);
    return cap.impl(jur);
  },
}));

import { useCitingDecisionsCapability } from "../useCitingDecisionsCapability";

afterEach(() => cleanup());
beforeEach(() => {
  cap.calls = [];
});
const settle = () => new Promise((r) => setTimeout(r, 10));

describe("useCitingDecisionsCapability", () => {
  it("capacité annoncée ⇒ true, après la réponse seulement (false tant qu'inconnue)", async () => {
    cap.impl = () => Promise.resolve({ data: { citingDecisions: true } });
    const { result } = renderHook(() => useCitingDecisionsCapability("FR"));
    expect(result.current).toBe(false);
    await waitFor(() => expect(result.current).toBe(true));
    expect(cap.calls).toEqual(["FR"]);
  });

  it("capacité non annoncée ⇒ false", async () => {
    cap.impl = () => Promise.resolve({ data: { citingDecisions: false } });
    const { result } = renderHook(() => useCitingDecisionsCapability("FR"));
    await waitFor(() => expect(cap.calls).toHaveLength(1));
    await settle();
    expect(result.current).toBe(false);
  });

  it("erreur de lecture ⇒ false, sans exception", async () => {
    cap.impl = () => Promise.reject(new Error("réseau"));
    const { result } = renderHook(() => useCitingDecisionsCapability("FR"));
    await waitFor(() => expect(cap.calls).toHaveLength(1));
    await settle();
    expect(result.current).toBe(false);
  });

  it("sans juridiction en ligne (null) ⇒ false, aucun appel", () => {
    const { result } = renderHook(() => useCitingDecisionsCapability(null));
    expect(result.current).toBe(false);
    expect(cap.calls).toEqual([]);
  });
});

describe("useCitingDecisionsCapability — relecture", () => {
  afterEach(() => vi.useRealTimers());

  it("serveur en chargement puis prêt : relu toutes les 60 s, le bouton apparaît sans changer de page", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    cap.impl = () => Promise.resolve({ data: { citingDecisions: false } });
    const { result } = renderHook(() => useCitingDecisionsCapability("FR"));
    await waitFor(() => expect(cap.calls).toHaveLength(1));
    expect(result.current).toBe(false);
    cap.impl = () => Promise.resolve({ data: { citingDecisions: true } });
    await vi.advanceTimersByTimeAsync(60_000);
    await waitFor(() => expect(result.current).toBe(true));
    expect(cap.calls).toHaveLength(2);
  });

  it("démonté : plus aucune relecture", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    cap.impl = () => Promise.resolve({ data: { citingDecisions: false } });
    const { unmount } = renderHook(() => useCitingDecisionsCapability("FR"));
    await waitFor(() => expect(cap.calls).toHaveLength(1));
    unmount();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(cap.calls).toHaveLength(1);
  });
});
