import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useElapsedSeconds } from "../useElapsedSeconds";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("useElapsedSeconds", () => {
  it("démarre à 0 et incrémente chaque seconde tant que actif", () => {
    const { result } = renderHook(() => useElapsedSeconds(true));
    expect(result.current).toBe(0);
    act(() => { vi.advanceTimersByTime(3000); });
    expect(result.current).toBe(3);
  });

  it("reste à 0 quand inactif", () => {
    const { result } = renderHook(() => useElapsedSeconds(false));
    act(() => { vi.advanceTimersByTime(5000); });
    expect(result.current).toBe(0);
  });
});
