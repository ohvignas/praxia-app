import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useCases } from "../useCases";
import type { CasesListResponse } from "@/lib/api/cases";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useCases", () => {
  it("returns loading=true on initial render", () => {
    // Never-resolving fetch so we can observe the initial state
    vi.spyOn(global, "fetch").mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useCases());
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toHaveLength(0);
    expect(result.current.error).toBeNull();
  });

  it("returns mapped data when fetch resolves successfully", async () => {
    const mockResponse: CasesListResponse = {
      data: [
        {
          id: "uuid-1",
          reference: "TST-001",
          client_name: "Dupont, Pierre",
          matter: "Civil · Test",
          sensitivity: "medium",
          jurisdiction_id: "fr-tgi-paris",
          created_at: new Date(Date.now() - 3_600_000).toISOString(), // 1 hour ago
          pieces_count: 3,
        },
        {
          id: "uuid-2",
          reference: "TST-002",
          client_name: "Martin SAS",
          matter: "Affaires · Test",
          sensitivity: "low",
          jurisdiction_id: null,
          created_at: new Date(Date.now() - 86_400_000).toISOString(), // 1 day ago
          pieces_count: 0,
        },
      ],
      next_cursor: null,
    };

    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify(mockResponse), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { result } = renderHook(() => useCases());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toHaveLength(2);
    expect(result.current.error).toBeNull();

    // Verify mapping: id = stable dto.id (route param), ref = human reference.
    expect(result.current.data[0]?.id).toBe("uuid-1");
    expect(result.current.data[0]?.ref).toBe("TST-001");
    expect(result.current.data[0]?.client).toBe("Dupont, Pierre");
    expect(result.current.data[0]?.initials).toBe("DP");
    expect(result.current.data[1]?.initials).toBe("MS");
    expect(result.current.data[0]?.pieces).toBe(3);
  });

  it("returns an empty list (NO mock) and sets error when fetch fails", async () => {
    vi.spyOn(global, "fetch").mockRejectedValue(
      new TypeError("Failed to fetch"),
    );

    const { result } = renderHook(() => useCases());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toHaveLength(0);
    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.error?.message).toBe("Failed to fetch");
  });
});
