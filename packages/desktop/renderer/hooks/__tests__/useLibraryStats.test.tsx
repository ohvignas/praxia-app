import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useLibraryStats } from "../useLibraryStats";

afterEach(() => vi.restoreAllMocks());

describe("useLibraryStats", () => {
  it("charge les stats et les expose", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          data: {
            pack_version: "2026.06.12",
            computed_at: "2026-06-13T00:00:00Z",
            total_documents: 1399189,
            documents_by_source_kind: { case_law: 716872, statute: 195434, regulation: 486883 },
          },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      ),
    );
    const { result } = renderHook(() => useLibraryStats("FR"));
    await waitFor(() => expect(result.current.stats).not.toBeNull());
    expect(result.current.stats?.totalDocuments).toBe(1399189);
    expect(result.current.stats?.bySourceKind.case_law).toBe(716872);
  });

  it("stats=null sans erreur si le backend répond 404 (sidecar en cours)", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(new Response("{}", { status: 404 }));
    const { result } = renderHook(() => useLibraryStats("FR"));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.stats).toBeNull();
  });
});
