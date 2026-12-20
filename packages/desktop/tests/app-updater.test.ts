import { describe, expect, it, vi } from "vitest";

vi.mock("electron", () => ({ app: { isPackaged: false } }));
vi.mock("electron-updater", () => ({ autoUpdater: { on: vi.fn() } }));

import { mapUpdaterEventToState } from "../electron/app-updater";

describe("mapUpdaterEventToState", () => {
  it("mappe chaque événement electron-updater vers l'état du bandeau", () => {
    expect(mapUpdaterEventToState("checking-for-update", undefined)).toEqual({ status: "checking" });
    expect(mapUpdaterEventToState("update-available", { version: "0.1.2" })).toEqual({
      status: "available",
      version: "0.1.2",
    });
    expect(mapUpdaterEventToState("update-not-available", undefined)).toEqual({ status: "none" });
    expect(mapUpdaterEventToState("download-progress", { percent: 42.7 })).toEqual({
      status: "downloading",
      percent: 43,
    });
    expect(mapUpdaterEventToState("update-downloaded", { version: "0.1.2" })).toEqual({
      status: "downloaded",
      version: "0.1.2",
    });
    expect(mapUpdaterEventToState("error", undefined)).toEqual({ status: "error" });
  });

  describe("propagation des notes de release", () => {
    it("update-downloaded avec releaseNotes string multi-ligne → notes tableau filtré", () => {
      const state = mapUpdaterEventToState("update-downloaded", {
        version: "0.2.0",
        releaseNotes: "Amélioration des performances\n\nNouveau moteur de recherche\n",
      });
      expect(state).toEqual({
        status: "downloaded",
        version: "0.2.0",
        notes: ["Amélioration des performances", "Nouveau moteur de recherche"],
      });
    });

    it("update-downloaded avec releaseNotes tableau [{version,note}] → notes mappées", () => {
      const state = mapUpdaterEventToState("update-downloaded", {
        version: "0.2.0",
        releaseNotes: [
          { version: "0.2.0", note: "Chiffrement bout-en-bout" },
          { version: "0.1.9", note: "Correction d'un crash" },
          { version: "0.1.8", note: null },
        ],
      });
      expect(state).toEqual({
        status: "downloaded",
        version: "0.2.0",
        notes: ["Chiffrement bout-en-bout", "Correction d'un crash"],
      });
    });

    it("update-downloaded sans releaseNotes → notes absent (undefined)", () => {
      const state = mapUpdaterEventToState("update-downloaded", { version: "0.2.0" });
      expect(state).toEqual({ status: "downloaded", version: "0.2.0" });
      expect(state.notes).toBeUndefined();
    });

    it("update-downloaded avec releaseNotes string vide → notes absent", () => {
      const state = mapUpdaterEventToState("update-downloaded", {
        version: "0.2.0",
        releaseNotes: "\n  \n",
      });
      expect(state.notes).toBeUndefined();
    });

    it("update-available avec releaseNotes string → notes propagées", () => {
      const state = mapUpdaterEventToState("update-available", {
        version: "0.2.0",
        releaseNotes: "Support hors-ligne amélioré",
      });
      expect(state).toEqual({
        status: "available",
        version: "0.2.0",
        notes: ["Support hors-ligne amélioré"],
      });
    });
  });
});
