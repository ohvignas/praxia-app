import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useCaseDeadlines } from "../useCaseDeadlines";
import * as caseDeadlines from "@/lib/api/caseDeadlines";
import type { DeadlineSummary } from "@/lib/api/caseDeadlines";

afterEach(() => {
  vi.restoreAllMocks();
});

const deadline1: DeadlineSummary = {
  id: "d1",
  cabinet_id: "cab1",
  case_id: "c1",
  label: "Dépôt des conclusions",
  due_date: "2026-06-30",
  created_at: "2026-01-01T00:00:00Z",
  kind: "echeance",
  source_document_id: null,
  source_excerpt: null,
  done_at: null,
};

describe("useCaseDeadlines", () => {
  it("loads deadlines on mount", async () => {
    vi.spyOn(caseDeadlines, "listDeadlines").mockResolvedValue({ data: [deadline1] });

    const { result } = renderHook(() => useCaseDeadlines("c1"));
    expect(result.current.loading).toBe(true);

    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.deadlines).toHaveLength(1);
    expect(result.current.deadlines[0]?.label).toBe("Dépôt des conclusions");
    expect(result.current.error).toBeNull();
  });

  it("returns empty deadlines when caseId is undefined", async () => {
    const { result } = renderHook(() => useCaseDeadlines(undefined));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.deadlines).toHaveLength(0);
  });

  it("add: appends and sorts deadline by due_date", async () => {
    vi.spyOn(caseDeadlines, "listDeadlines").mockResolvedValue({ data: [deadline1] });
    const newDeadline: DeadlineSummary = {
      ...deadline1,
      id: "d2",
      label: "Audience",
      due_date: "2026-05-15",
    };
    vi.spyOn(caseDeadlines, "createDeadline").mockResolvedValue(newDeadline);

    const { result } = renderHook(() => useCaseDeadlines("c1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(() => result.current.add("Audience", "2026-05-15"));

    expect(result.current.deadlines).toHaveLength(2);
    // Sorted ascending: 2026-05-15 before 2026-06-30
    expect(result.current.deadlines[0]?.due_date).toBe("2026-05-15");
  });

  it("remove: deletes deadline from list", async () => {
    vi.spyOn(caseDeadlines, "listDeadlines").mockResolvedValue({ data: [deadline1] });
    vi.spyOn(caseDeadlines, "deleteDeadline").mockResolvedValue(undefined);

    const { result } = renderHook(() => useCaseDeadlines("c1"));
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(() => result.current.remove("d1"));
    expect(result.current.deadlines).toHaveLength(0);
  });

  it("add : transmet le type choisi", async () => {
    vi.spyOn(caseDeadlines, "listDeadlines").mockResolvedValue({ data: [] });
    const create = vi.spyOn(caseDeadlines, "createDeadline").mockResolvedValue({ ...deadline1, kind: "audience" });
    const { result } = renderHook(() => useCaseDeadlines("c1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(() => result.current.add("Plaidoirie", "2026-06-30", "audience"));
    expect(create).toHaveBeenCalledWith("c1", "Plaidoirie", "2026-06-30", "audience");
  });

  it("add : transmet la pièce et l'extrait d'une échéance proposée", async () => {
    vi.spyOn(caseDeadlines, "listDeadlines").mockResolvedValue({ data: [] });
    const create = vi.spyOn(caseDeadlines, "createDeadline").mockResolvedValue({ ...deadline1, kind: "audience" });
    const { result } = renderHook(() => useCaseDeadlines("c1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const source = { source_document_id: "doc-1", source_excerpt: "le 19 janvier 2027" };
    await act(() => result.current.add("Audience", "2027-01-19", "audience", source));
    expect(create).toHaveBeenCalledWith("c1", "Audience", "2027-01-19", "audience", source);
  });

  it("update : remplace l'échéance par la version renvoyée (fait)", async () => {
    vi.spyOn(caseDeadlines, "listDeadlines").mockResolvedValue({ data: [deadline1] });
    const patch = vi
      .spyOn(caseDeadlines, "updateDeadline")
      .mockResolvedValue({ ...deadline1, done_at: "2026-06-01T08:00:00Z" });
    const { result } = renderHook(() => useCaseDeadlines("c1"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(() => result.current.update("d1", { done: true }));
    expect(patch).toHaveBeenCalledWith("c1", "d1", { done: true });
    expect(result.current.deadlines[0]?.done_at).toBe("2026-06-01T08:00:00Z");
  });
});
