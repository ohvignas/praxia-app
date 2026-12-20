import { afterEach, describe, expect, it } from "vitest";
import {
  __getTelemetryBuffer,
  __resetTelemetry,
  isTelemetryEnabled,
  setTelemetryConsent,
  track,
} from "../telemetry";

afterEach(() => {
  __resetTelemetry();
});

describe("telemetry", () => {
  it("track is a no-op when consent not granted", () => {
    track("screen_viewed", { routePattern: "/cases" });
    expect(__getTelemetryBuffer()).toHaveLength(0);
  });

  it("records an entry after consent is granted", () => {
    setTelemetryConsent(true);
    track("screen_viewed", { routePattern: "/cases" });
    const buf = __getTelemetryBuffer();
    expect(buf).toHaveLength(1);
    const entry = buf[0];
    expect(entry?.event).toBe("screen_viewed");
    expect(entry?.params?.routePattern).toBe("/cases");
    expect(typeof entry?.at).toBe("number");
  });

  it("caps buffer at MAX_BUFFER (100)", () => {
    setTelemetryConsent(true);
    for (let i = 0; i < 150; i++) {
      track("app_opened");
    }
    expect(__getTelemetryBuffer()).toHaveLength(100);
  });

  it("__resetTelemetry clears consent and buffer", () => {
    setTelemetryConsent(true);
    track("app_opened");
    expect(isTelemetryEnabled()).toBe(true);

    __resetTelemetry();

    expect(isTelemetryEnabled()).toBe(false);
    expect(__getTelemetryBuffer()).toHaveLength(0);
  });
});
