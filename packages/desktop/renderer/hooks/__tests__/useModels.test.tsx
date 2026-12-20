import { describe, it, expect, vi, afterEach } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { useModels } from "../useModels";
import * as modelsApi from "@/lib/api/models";

// Sans `globals: true`, Testing Library ne démonte rien tout seul : un hook relancé
// (retryMs) continuerait à poser des minuteurs après la fin du fichier, jusqu'au
// démontage de jsdom (« window is not defined »). On démonte donc après chaque test.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const model = { id: "gemma4:e2b", object: "model" as const, created: 0, owned_by: "ollama" };

describe("useModels — relance", () => {
  it("relit la liste après une erreur quand retryMs est posé", async () => {
    const list = vi
      .spyOn(modelsApi, "listModels")
      .mockRejectedValueOnce(new Error("503"))
      .mockResolvedValue({ object: "list", data: [model] });
    const { result } = renderHook(() => useModels({ retryMs: 10 }));
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    expect(result.current.error).toBeNull();
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("ne relit pas sans retryMs", async () => {
    const list = vi.spyOn(modelsApi, "listModels").mockRejectedValue(new Error("503"));
    const { result } = renderHook(() => useModels());
    await waitFor(() => expect(result.current.error).not.toBeNull());
    await new Promise((r) => setTimeout(r, 50));
    expect(list).toHaveBeenCalledTimes(1);
  });

  it("retryWhile : relit tant que le prédicat est vrai, même avec une liste non vide", async () => {
    const bge = { ...model, id: "bge-m3:latest" };
    const list = vi
      .spyOn(modelsApi, "listModels")
      .mockResolvedValueOnce({ object: "list", data: [bge] })
      .mockResolvedValue({ object: "list", data: [bge, model] });
    const { result } = renderHook(() =>
      useModels({ retryMs: 10, retryWhile: (data) => !data.some((m) => m.id === model.id) }),
    );
    await waitFor(() => expect(result.current.data).toHaveLength(2));
    await new Promise((r) => setTimeout(r, 50));
    expect(list).toHaveBeenCalledTimes(2);
  });

  it("n'avertit qu'une fois pendant une série d'échecs relancés", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const list = vi.spyOn(modelsApi, "listModels").mockRejectedValue(new Error("503"));
    renderHook(() => useModels({ retryMs: 5 }));
    await waitFor(() => expect(list.mock.calls.length).toBeGreaterThanOrEqual(3));
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it("ne relance plus après le démontage", async () => {
    vi.useFakeTimers();
    try {
      const list = vi.spyOn(modelsApi, "listModels").mockRejectedValue(new Error("503"));
      const { result, unmount } = renderHook(() => useModels({ retryMs: 1_000 }));
      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(result.current.error).not.toBeNull();
      expect(list).toHaveBeenCalledTimes(1);
      // La relance est posée pour 1 000 ms : on démonte juste avant l'échéance.
      await act(() => vi.advanceTimersByTimeAsync(999));
      expect(list).toHaveBeenCalledTimes(1);
      // React ignore sans bruit un setState après démontage : seul le compte des minuteurs
      // montre que la relance en attente est bien annulée.
      const pending = vi.getTimerCount();
      unmount();
      expect(vi.getTimerCount()).toBe(pending - 1);
      await vi.advanceTimersByTimeAsync(5_000);
      expect(list).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});
