import { describe, expect, it } from "vitest";

import { getJurisdictionProfile, listJurisdictionProfiles } from "../src/index.js";

describe("jurisdiction profiles", () => {
  it("lists the first supported legal jurisdictions for onboarding", () => {
    const ids = listJurisdictionProfiles().map((profile) => profile.id);
    expect(ids).toEqual(["FR", "CA-FED", "CA-QC", "US-FED", "US-CA", "US-NY"]);
  });

  it("exposes official source domains for France", () => {
    const profile = getJurisdictionProfile("FR");
    expect(profile.country).toBe("FR");
    expect(profile.defaultLanguage).toBe("fr");
    expect(profile.sources.map((source) => source.id)).toContain("dila-legifrance-open-data");
    expect(profile.sources.map((source) => source.id)).toContain("legifrance");
    expect(profile.sources.map((source) => source.domain)).toContain("api.piste.gouv.fr");
  });

  it("does not label third-party legal aggregators as official sources", () => {
    const sources = listJurisdictionProfiles().flatMap((profile) => profile.sources);
    expect(sources.map((source) => source.id)).not.toContain("courtlistener");
    expect(sources.map((source) => source.id)).not.toContain("canlii");
    expect(sources.every((source) => source.trust === "official")).toBe(true);
  });
});
