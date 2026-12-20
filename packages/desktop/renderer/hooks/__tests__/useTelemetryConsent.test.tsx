import { afterEach, describe, expect, it } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useTelemetryConsent } from "../useTelemetryConsent";
import { isTelemetryEnabled, __resetTelemetry } from "@/lib/telemetry";

afterEach(() => {
  localStorage.clear();
  __resetTelemetry();
});

describe("useTelemetryConsent", () => {
  it("default consent is false when localStorage is empty", () => {
    const { result } = renderHook(() => useTelemetryConsent());
    expect(result.current.consent).toBe(false);
  });

  it("setConsent(true) persists to localStorage and enables telemetry", () => {
    const { result } = renderHook(() => useTelemetryConsent());
    act(() => {
      result.current.setConsent(true);
    });
    expect(result.current.consent).toBe(true);
    expect(localStorage.getItem("praxia-telemetry-consent")).toBe("true");
    expect(isTelemetryEnabled()).toBe(true);
  });

  it("setConsent(false) persists to localStorage and disables telemetry", () => {
    localStorage.setItem("praxia-telemetry-consent", "true");
    const { result } = renderHook(() => useTelemetryConsent());
    act(() => {
      result.current.setConsent(false);
    });
    expect(result.current.consent).toBe(false);
    expect(localStorage.getItem("praxia-telemetry-consent")).toBe("false");
    expect(isTelemetryEnabled()).toBe(false);
  });
});
