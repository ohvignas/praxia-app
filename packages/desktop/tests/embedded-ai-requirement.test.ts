import { describe, expect, it } from "vitest";

import {
  EMBEDDED_AI_WARNING_CONTINUE,
  embeddedAiSupport,
  embeddedAiWarningDialog,
} from "../electron/embedded-ai-requirement";

describe("embeddedAiSupport", () => {
  it("refuses macOS 12 and 13", () => {
    expect(embeddedAiSupport({ platform: "darwin", systemVersion: "12.7.6" })).toEqual({ supported: false, systemVersion: "12.7.6", requiredMajor: 14 });
    expect(embeddedAiSupport({ platform: "darwin", systemVersion: "13.6.1" })).toMatchObject({ supported: false });
    expect(embeddedAiSupport({ platform: "darwin", systemVersion: "13" })).toMatchObject({ supported: false });
  });

  it("accepts macOS 14 and later", () => {
    for (const v of ["14.0", "14.7.1", "15.1", "26.0", "27.0.0"]) {
      expect(embeddedAiSupport({ platform: "darwin", systemVersion: v })).toEqual({ supported: true });
    }
  });

  it("never blocks on an unreadable version or another platform", () => {
    for (const v of ["", "  ", "abc", "14.x", null, undefined]) {
      expect(embeddedAiSupport({ platform: "darwin", systemVersion: v })).toEqual({ supported: true });
    }
    expect(embeddedAiSupport({ platform: "win32", systemVersion: "10.0.19045" })).toEqual({ supported: true });
    expect(embeddedAiSupport({ platform: "linux", systemVersion: "6.1" })).toEqual({ supported: true });
  });
});

describe("embeddedAiWarningDialog", () => {
  it("names the installed version, the required one and what to do; quitting is the default", () => {
    const d = embeddedAiWarningDialog("13.6.1");
    expect(d.message).toContain("macOS 13.6.1");
    expect(d.message).toContain("macOS 14 (Sonoma)");
    expect(d.detail).toContain("Mise à jour de logiciels");
    expect(d.detail).toContain("ne sont pas modifiés");
    expect(d.buttons[0]).toBe("Quitter Praxia");
    expect(d.buttons[EMBEDDED_AI_WARNING_CONTINUE]).toBe("Essayer quand même");
    expect(d.defaultId).toBe(0);
    expect(d.cancelId).toBe(0);
  });
});
