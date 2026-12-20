import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import * as memory from "@/lib/generation-memory";
import { useGenerationSave } from "../useGenerationSave";
import type { CaseGenerationKind } from "@/lib/api/caseGenerations";

const entry = (content: string): memory.StoredGeneration =>
  ({ content, sources: [], generatedAt: 1_700_000_000_000 });

afterEach(() => vi.restoreAllMocks());

describe("useGenerationSave — changement d'affaire", () => {
  it("« Réessayer » n'écrit jamais le texte de l'affaire A sous l'affaire B", async () => {
    const spy = vi.spyOn(memory, "saveGeneration").mockResolvedValue(false);
    const { result, rerender } = renderHook(
      ({ caseId, kind }: { caseId: string; kind: CaseGenerationKind }) => useGenerationSave(caseId, kind),
      { initialProps: { caseId: "case-A", kind: "synthesis" as CaseGenerationKind } },
    );
    act(() => result.current.save(entry("Texte de A")));
    await waitFor(() => expect(result.current.saveFailed).toBe(true));

    rerender({ caseId: "case-B", kind: "synthesis" as CaseGenerationKind });
    expect(result.current.saveFailed).toBe(false);
    spy.mockClear();
    act(() => result.current.retrySave());
    expect(spy).not.toHaveBeenCalled();
  });

  it("changement de type de génération : l'échec précédent est oublié", async () => {
    vi.spyOn(memory, "saveGeneration").mockResolvedValue(false);
    const { result, rerender } = renderHook(
      ({ kind }: { kind: CaseGenerationKind }) => useGenerationSave("case-A", kind),
      { initialProps: { kind: "synthesis" as CaseGenerationKind } },
    );
    act(() => result.current.save(entry("Synthèse")));
    await waitFor(() => expect(result.current.saveFailed).toBe(true));
    rerender({ kind: "conclusions" as CaseGenerationKind });
    expect(result.current.saveFailed).toBe(false);
  });

  it("une réponse tardive de l'affaire A ne marque pas l'affaire B en échec", async () => {
    let resolveA: (ok: boolean) => void = () => {};
    vi.spyOn(memory, "saveGeneration").mockReturnValue(new Promise<boolean>((r) => (resolveA = r)));
    const { result, rerender } = renderHook(({ caseId }: { caseId: string }) => useGenerationSave(caseId, "synthesis"), {
      initialProps: { caseId: "case-A" },
    });
    act(() => result.current.save(entry("Texte de A")));
    rerender({ caseId: "case-B" });
    await act(async () => {
      resolveA(false);
      await Promise.resolve();
    });
    expect(result.current.saveFailed).toBe(false);
  });
});
