import { describe, expect, it } from "vitest";

import {
  parseReleaseNotes,
  releaseNotesUrl,
  shouldNotifyNewVersion,
} from "../electron/legal-release-notes";

describe("releaseNotesUrl", () => {
  it("builds the public per-version path and trims trailing slashes", () => {
    expect(releaseNotesUrl("https://praxia.illith.com/", "FR", "2026.06.13")).toBe(
      "https://praxia.illith.com/packs/FR/release-notes/2026.06.13.json",
    );
  });
});

describe("shouldNotifyNewVersion", () => {
  it("notifies once per new version when enabled", () => {
    expect(
      shouldNotifyNewVersion({ targetVersion: "2026.06.13", lastNotifiedVersion: null, notifyEnabled: true }),
    ).toBe(true);
    expect(
      shouldNotifyNewVersion({
        targetVersion: "2026.06.13",
        lastNotifiedVersion: "2026.06.12",
        notifyEnabled: true,
      }),
    ).toBe(true);
  });

  it("does not re-notify the same version (handles app-closed relaunch)", () => {
    expect(
      shouldNotifyNewVersion({
        targetVersion: "2026.06.13",
        lastNotifiedVersion: "2026.06.13",
        notifyEnabled: true,
      }),
    ).toBe(false);
  });

  it("respects the preference and empty versions", () => {
    expect(
      shouldNotifyNewVersion({ targetVersion: "2026.06.13", lastNotifiedVersion: null, notifyEnabled: false }),
    ).toBe(false);
    expect(
      shouldNotifyNewVersion({ targetVersion: "", lastNotifiedVersion: null, notifyEnabled: true }),
    ).toBe(false);
  });
});

describe("parseReleaseNotes", () => {
  const valid = {
    packId: "fr-official",
    jurisdictionId: "FR",
    version: "2026.06.13",
    fromVersion: "2026.06.12",
    generatedAt: "2026-06-13T04:02:00.000Z",
    totals: { added: 1, updated: 0, removed: 0 },
    sources: [],
  };

  it("parses a valid payload", () => {
    expect(parseReleaseNotes(valid)?.version).toBe("2026.06.13");
  });

  it("returns null on malformed payloads (fail-closed)", () => {
    expect(parseReleaseNotes(null)).toBeNull();
    expect(parseReleaseNotes({ ...valid, totals: { added: -1, updated: 0, removed: 0 } })).toBeNull();
    expect(parseReleaseNotes({ ...valid, version: "nope" })).toBeNull();
  });
});
