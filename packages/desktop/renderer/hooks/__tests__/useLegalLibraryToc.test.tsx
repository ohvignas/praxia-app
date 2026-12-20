import { describe, it, expect, vi, afterEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { useLegalLibraryToc } from "../useLegalLibraryToc";

afterEach(() => {
  vi.restoreAllMocks();
});

const TOC_RESPONSE = {
  data: [
    {
      id: "entry-1",
      jurisdiction_id: "FR",
      source_id: "legifrance",
      source_kind: "code",
      title: "Article 1",
      path: ["Article 1"],
      parent_path: [],
      depth: 1,
    },
  ],
};

describe("useLegalLibraryToc", () => {
  it("returns loading=true, entries=null on first render when jurisdictionId is set", () => {
    vi.spyOn(globalThis, "fetch").mockReturnValue(new Promise(() => {}));
    const { result } = renderHook(() => useLegalLibraryToc("FR"));
    expect(result.current.loading).toBe(true);
    expect(result.current.entries).toBeNull();
    expect(result.current.fallbackToFixture).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("resolves entries when fetch succeeds", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(TOC_RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );

    const { result } = renderHook(() => useLegalLibraryToc("FR"));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.entries).not.toBeNull();
    expect(result.current.entries!.length).toBe(1);
    const firstEntry = result.current.entries![0];
    expect(firstEntry).toBeDefined();
    expect(firstEntry!.id).toBe("entry-1");
    expect(result.current.fallbackToFixture).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("sets entries=null, fallbackToFixture=true, error set when fetch fails", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));

    const { result } = renderHook(() => useLegalLibraryToc("FR"));

    await waitFor(() => expect(result.current.loading).toBe(false));

    expect(result.current.entries).toBeNull();
    expect(result.current.fallbackToFixture).toBe(true);
    expect(result.current.error).toBeInstanceOf(Error);
  });
});
