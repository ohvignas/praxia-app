import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useLegalLibraryDocument } from "../useLegalLibraryDocument";

afterEach(() => {
  vi.restoreAllMocks();
});

const DOCUMENT_RESPONSE = {
  document: {
    id: "doc-1",
    jurisdiction_id: "FR",
    source_id: "legifrance",
    source_kind: "code",
    title: "Vice du consentement",
    citation: "Code civil · Article 1130",
    url: "https://legifrance.fr/art-1130",
    effective_date: "2016-10-01",
    updated_at: "2026-01-01T00:00:00Z",
    code_title: "Code civil",
    article_number: "1130",
    decision_number: null,
    parent_path: ["Code civil", "Livre III"],
    text: "L'erreur, le dol et la violence...",
  },
};

describe("useLegalLibraryDocument", () => {
  it("returns loading=true, document=null on first render when params are set", () => {
    vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() =>
      useLegalLibraryDocument({ jurisdictionId: "FR", documentId: "doc-1" }),
    );
    expect(result.current.loading).toBe(true);
    expect(result.current.document).toBeNull();
    expect(result.current.fallbackToFixture).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("resolves document when fetch succeeds", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(DOCUMENT_RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { result } = renderHook(() =>
      useLegalLibraryDocument({ jurisdictionId: "FR", documentId: "doc-1" }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.document).not.toBeNull();
    expect(result.current.document!.id).toBe("doc-1");
    expect(result.current.document!.title).toBe("Vice du consentement");
    expect(result.current.fallbackToFixture).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("sets document=null, fallbackToFixture=true, error set when fetch fails", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    const { result } = renderHook(() =>
      useLegalLibraryDocument({ jurisdictionId: "FR", documentId: "doc-1" }),
    );

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.document).toBeNull();
    expect(result.current.fallbackToFixture).toBe(true);
    expect(result.current.error).toBeInstanceOf(Error);
  });
});
