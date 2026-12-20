import { describe, it, expect, vi, afterEach } from "vitest";
import { updateCase, deleteCase } from "../cases";

const okJson = (body: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);

afterEach(() => vi.restoreAllMocks());

describe("cases API mutations", () => {
  it("updateCase PATCHes the case and returns the DTO", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockReturnValue(
      okJson({ id: "c1", reference: "R2", client_name: "N", matter: "M", sensitivity: "medium", jurisdiction_id: "FR", created_at: "2026-01-01", pieces_count: 0 }),
    );
    const dto = await updateCase("c1", { reference: "R2", client_name: "N", matter: "M", jurisdiction_id: "FR" });
    expect(dto.reference).toBe("R2");
    const [url, opts] = fetchMock.mock.calls[0]!;
    expect(String(url)).toContain("/v1/cases/c1");
    expect((opts as RequestInit).method).toBe("PATCH");
  });

  it("deleteCase DELETEs the case", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockReturnValue(okJson({ removed: true }));
    await deleteCase("c1");
    expect((fetchMock.mock.calls[0]![1] as RequestInit).method).toBe("DELETE");
  });
});
