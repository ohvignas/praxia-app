import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useDashboardData } from "../useDashboardData";
import type { ScoreDto } from "@/lib/api/score";
import type { CasesListResponse } from "@/lib/api/cases";

afterEach(() => {
  vi.restoreAllMocks();
});

const SCORE_RESPONSE: ScoreDto = {
  score: 87,
  computed_at: "2026-05-28T00:00:00.000Z",
  period: "month",
  breakdown: {},
};

const CASES_RESPONSE: CasesListResponse = {
  data: [
    {
      id: "uuid-1",
      reference: "DOSS-1",
      client_name: "X",
      matter: "Y",
      sensitivity: "low",
      jurisdiction_id: null,
      created_at: "2026-05-01T00:00:00.000Z",
      pieces_count: 0,
    },
    {
      id: "uuid-2",
      reference: "DOSS-2",
      client_name: "A",
      matter: "B",
      sensitivity: "medium",
      jurisdiction_id: null,
      created_at: "2026-05-02T00:00:00.000Z",
      pieces_count: 0,
    },
    {
      id: "uuid-3",
      reference: "DOSS-3",
      client_name: "C",
      matter: "D",
      sensitivity: "high",
      jurisdiction_id: null,
      created_at: "2026-05-03T00:00:00.000Z",
      pieces_count: 0,
    },
    {
      id: "uuid-4",
      reference: "DOSS-4",
      client_name: "E",
      matter: "F",
      sensitivity: "low",
      jurisdiction_id: null,
      created_at: "2026-05-04T00:00:00.000Z",
      pieces_count: 0,
    },
  ],
  next_cursor: null,
};

describe("useDashboardData", () => {
  it("returns loading=true on first render", () => {
    vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useDashboardData());
    expect(result.current.loading).toBe(true);
    expect(result.current.data.score).toBeNull();
    expect(result.current.data.activeCasesCount).toBeNull();
    expect(result.current.hadFailures).toBe(false);
  });

  it("resolves data.score and data.activeCasesCount when both fetches succeed", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input).url;
      if (url.includes("/v1/score")) {
        return Promise.resolve(
          new Response(JSON.stringify(SCORE_RESPONSE), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }),
        );
      }
      // /v1/cases
      return Promise.resolve(
        new Response(JSON.stringify(CASES_RESPONSE), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });

    const { result } = renderHook(() => useDashboardData());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data.score).toBe(87);
    expect(result.current.data.activeCasesCount).toBe(4);
    expect(result.current.hadFailures).toBe(false);
    expect(result.current.errors.score).toBeNull();
    expect(result.current.errors.cases).toBeNull();
  });

  it("sets score=null and hadFailures=true when score fetch fails but cases succeeds", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : (input).url;
      if (url.includes("/v1/score")) {
        return Promise.reject(new TypeError("Failed to fetch"));
      }
      return Promise.resolve(
        new Response(JSON.stringify(CASES_RESPONSE), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    });

    const { result } = renderHook(() => useDashboardData());

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data.score).toBeNull();
    expect(result.current.data.activeCasesCount).toBe(4);
    expect(result.current.hadFailures).toBe(true);
    expect(result.current.errors.score).toBeInstanceOf(Error);
    expect(result.current.errors.cases).toBeNull();
  });

  it("affaires actives : sans les clôturées ; les 5 plus récentes ouvertes, de la plus récente à la plus ancienne", async () => {
    const mk = (n: number, status?: string) => ({
      id: `id-${n}`,
      reference: `AFF-${n}`,
      client_name: `Client ${n}`,
      matter: "M",
      sensitivity: "low",
      jurisdiction_id: null,
      created_at: `2026-05-${String(n).padStart(2, "0")}T00:00:00.000Z`,
      pieces_count: 0,
      ...(status ? { workflow_status: status } : {}),
    });
    const data = [mk(1), mk(2, "closed"), mk(3), mk(4), mk(5), mk(6), mk(7), mk(8, "closed")];
    vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
      const url = input instanceof Request ? input.url : input.toString();
      if (url.includes("/v1/score")) return Promise.resolve(new Response(JSON.stringify(SCORE_RESPONSE), { status: 200 }));
      return Promise.resolve(new Response(JSON.stringify({ data, next_cursor: null }), { status: 200 }));
    });
    const { result } = renderHook(() => useDashboardData());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.data.activeCasesCount).toBe(6);
    expect(result.current.data.recentCases.map((c) => c.ref)).toEqual(["AFF-7", "AFF-6", "AFF-5", "AFF-4", "AFF-3"]);
  });
});
