import { describe, it, expect, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useRecents } from "../useRecents";
import { pushRecentSearch } from "@/lib/legal-library/recent-store";

beforeEach(() => localStorage.clear());

describe("useRecents", () => {
  it("expose les récents et se met à jour après recordSearch", () => {
    const { result } = renderHook(() => useRecents());
    expect(result.current.searches).toEqual([]);
    act(() => result.current.recordSearch("bail commercial"));
    expect(result.current.searches[0]).toBe("bail commercial");
  });

  it("recordArticle ajoute un article consulté en tête", () => {
    const { result } = renderHook(() => useRecents());
    act(() => result.current.recordArticle({ id: "doc-1", title: "T", citation: "C" }));
    expect(result.current.articles[0]?.id).toBe("doc-1");
  });

  it("lit l'état initial du localStorage au montage", () => {
    pushRecentSearch("préexistant");
    const { result } = renderHook(() => useRecents());
    expect(result.current.searches).toContain("préexistant");
  });
});
