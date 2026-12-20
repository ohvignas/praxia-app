import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useCaseDocuments } from "../useCaseDocuments";
import type { CaseDocumentDto } from "@/lib/api/cases";

afterEach(() => {
  vi.restoreAllMocks();
});

const DOC: CaseDocumentDto = {
  id: "doc-1",
  case_id: "uuid-1",
  name: "assignation.pdf",
  size_bytes: 1_258_291,
  sha256: "abc",
  status: "indexed",
  created_at: "2026-05-01T10:00:00Z",
  source_root_name: "root",
  source_relative_path: "assignation.pdf",
  normalized_path: null,
  normalization_engine: null,
  metadata_path: null,
  error: null,
  indexed_at: null,
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("useCaseDocuments", () => {
  it("returns loading=true with empty data on initial render", () => {
    vi.spyOn(global, "fetch").mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useCaseDocuments("uuid-1"));
    expect(result.current.loading).toBe(true);
    expect(result.current.data).toHaveLength(0);
    expect(result.current.error).toBeNull();
  });

  it("maps documents to pieces and transitions loading→loaded", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(jsonResponse({ data: [DOC] }));
    const { result } = renderHook(() => useCaseDocuments("uuid-1"));

    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toHaveLength(1);
    expect(result.current.data[0]?.docId).toBe("doc-1");
    expect(result.current.data[0]?.name).toBe("assignation.pdf");
    expect(result.current.data[0]?.type).toBe("PDF");
    expect(result.current.data[0]?.volume).toBe("1,2\u00a0Mo");
    expect(result.current.data[0]?.category.label).toBe("Prête");
    expect(result.current.error).toBeNull();
  });

  it("returns an empty list when the case has no documents", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(jsonResponse({ data: [] }));
    const { result } = renderHook(() => useCaseDocuments("uuid-1"));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.data).toHaveLength(0);
    expect(result.current.error).toBeNull();
  });

  it("surfaces an error when the fetch fails", async () => {
    vi.spyOn(global, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    const { result } = renderHook(() => useCaseDocuments("uuid-1"));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.error).toBeInstanceOf(Error);
    expect(result.current.data).toHaveLength(0);
  });
});
