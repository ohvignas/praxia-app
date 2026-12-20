import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";

import {
  isJurisdictionId,
  loadLegalSettings,
  saveDismissedBannerVersion,
  saveLegalJurisdiction,
  saveLegalNotifiedVersion,
  saveLegalUpdateCheck,
  saveNotifyPreference,
} from "../electron/legal-settings";

describe("legal-settings", () => {
  it("starts without a selected jurisdiction", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-legal-settings-"));

    expect(loadLegalSettings(configDir)).toMatchObject({
      version: 1,
      selectedJurisdictionId: null,
      lastUpdateCheckAt: null,
    });
  });

  it("persists the selected jurisdiction and update check time", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-legal-settings-"));

    saveLegalJurisdiction(configDir, "FR");
    saveLegalUpdateCheck(configDir, "2026-05-21T10:00:00.000Z");

    expect(loadLegalSettings(configDir)).toMatchObject({
      selectedJurisdictionId: "FR",
      lastUpdateCheckAt: "2026-05-21T10:00:00.000Z",
    });
  });

  it("defaults notification fields and persists them", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-legal-settings-"));

    expect(loadLegalSettings(configDir)).toMatchObject({
      lastNotifiedVersion: null,
      dismissedBannerVersion: null,
      notifyOnLibraryUpdate: true,
    });

    saveLegalNotifiedVersion(configDir, "2026.06.13");
    saveDismissedBannerVersion(configDir, "2026.06.12");
    saveNotifyPreference(configDir, false);

    expect(loadLegalSettings(configDir)).toMatchObject({
      lastNotifiedVersion: "2026.06.13",
      dismissedBannerVersion: "2026.06.12",
      notifyOnLibraryUpdate: false,
    });
  });

  it("fails closed on malformed notification fields", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-legal-settings-"));
    writeFileSync(
      path.join(configDir, "legal-settings.json"),
      JSON.stringify({ version: 1, lastNotifiedVersion: 42, notifyOnLibraryUpdate: "yes" }),
      "utf8",
    );

    expect(loadLegalSettings(configDir)).toMatchObject({
      lastNotifiedVersion: null,
      notifyOnLibraryUpdate: true,
    });
  });

  it("fails closed on invalid persisted jurisdiction ids", () => {
    const configDir = mkdtempSync(path.join(tmpdir(), "praxia-legal-settings-"));
    writeFileSync(
      path.join(configDir, "legal-settings.json"),
      JSON.stringify({ version: 1, selectedJurisdictionId: "../FR" }),
      "utf8",
    );

    expect(loadLegalSettings(configDir).selectedJurisdictionId).toBeNull();
    expect(isJurisdictionId("../FR")).toBe(false);
  });
});
