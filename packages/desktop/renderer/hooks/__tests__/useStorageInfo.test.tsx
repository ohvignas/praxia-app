import { describe, it, expect, vi, afterEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { notifyStorageInfoChanged, useStorageInfo } from "../useStorageInfo";

afterEach(() => {
  delete (window as { praxia?: unknown }).praxia;
});

describe("useStorageInfo — relecture après un changement côté main (B9)", () => {
  it("notifyStorageInfoChanged : le contexte affiché suit le nouveau réglage", async () => {
    let contextLength = 16384;
    const getStorageInfo = vi.fn(() => Promise.resolve({ contextLength }));
    (window as { praxia?: unknown }).praxia = { getStorageInfo };
    const { result } = renderHook(() => useStorageInfo());
    await waitFor(() => expect(result.current.info?.contextLength).toBe(16384));
    contextLength = 32768;
    act(() => notifyStorageInfoChanged());
    await waitFor(() => expect(result.current.info?.contextLength).toBe(32768));
    expect(getStorageInfo).toHaveBeenCalledTimes(2);
  });
});
