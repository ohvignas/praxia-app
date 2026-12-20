import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { refreshCaseDetail, useCaseDetail } from "../useCaseDetail";
import { act } from "@testing-library/react";
import type { CaseDto } from "@/lib/api/cases";

afterEach(() => {
  vi.restoreAllMocks();
});

const CASE: CaseDto = {
  id: "uuid-1",
  reference: "TST-001",
  client_name: "Dupont, Pierre",
  matter: "Civil · Test",
  sensitivity: "high",
  jurisdiction_id: "fr-tgi-paris",
  created_at: "2026-05-01T10:00:00Z",
  pieces_count: 0,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("useCaseDetail", () => {
  it("returns loading=true on initial render", () => {
    vi.spyOn(global, "fetch").mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useCaseDetail("uuid-1"));
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toBeNull();
    expect(result.current.error).toBeNull();
    expect(result.current.notFound).toBe(false);
  });

  it("resolves the case and transitions loading→loaded", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(jsonResponse(CASE));
    const { result } = renderHook(() => useCaseDetail("uuid-1"));

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toEqual(CASE);
    expect(result.current.error).toBeNull();
    expect(result.current.notFound).toBe(false);
  });

  it("sets notFound=true on a 404 without surfacing an error", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(jsonResponse({}, 404));
    const { result } = renderHook(() => useCaseDetail("missing"));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.notFound).toBe(true);
    expect(result.current.data).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("surfaces an error on a non-404 failure", async () => {
    vi.spyOn(global, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    const { result } = renderHook(() => useCaseDetail("uuid-1"));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.data).toBeNull();
    expect(result.current.notFound).toBe(false);
  });

  it("does not fetch and reports notFound when id is undefined", () => {
    const fetchSpy = vi.spyOn(global, "fetch");
    const { result } = renderHook(() => useCaseDetail(undefined));
    expect(result.current.loading).toBe(false);
    expect(result.current.notFound).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refreshCaseDetail relit l'affaire sans repasser en chargement ni recharger la fenêtre", async () => {
    let current: CaseDto = CASE;
    vi.spyOn(global, "fetch").mockImplementation(() => Promise.resolve(jsonResponse(current)));
    const { result } = renderHook(() => useCaseDetail("uuid-1"));
    await waitFor(() => expect(result.current.data?.client_name).toBe("Dupont, Pierre"));
    current = { ...CASE, client_name: "Durand, Marc" };
    act(() => refreshCaseDetail("uuid-1"));
    expect(result.current.loading).toBe(false);
    expect(result.current.data?.client_name).toBe("Dupont, Pierre");
    await waitFor(() => expect(result.current.data?.client_name).toBe("Durand, Marc"));
  });
});
