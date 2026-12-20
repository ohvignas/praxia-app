import { describe, expect, it } from "vitest";

import {
  listLegalSourceCatalog,
  listLegalSourceCatalogForJurisdiction,
} from "../src/index.js";

describe("legal source catalog", () => {
  it("marks France LEGI and Judilibre as available official builder sources", () => {
    const france = listLegalSourceCatalogForJurisdiction("FR");

    expect(france).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          sourceId: "dila-legifrance-open-data",
          availability: "available_now",
          updateCadence: "daily",
          packStrategy: "signed_delta_pack",
          trust: "official",
        }),
        expect.objectContaining({
          sourceId: "judilibre",
          availability: "available_now",
          packStrategy: "signed_delta_pack",
        }),
      ]),
    );
  });

  it("does not mark Canada, Quebec, or US packs as available before adapters exist", () => {
    const unavailable = listLegalSourceCatalog().filter((entry) => entry.jurisdictionId !== "FR");

    expect(unavailable).not.toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          availability: "available_now",
        }),
      ]),
    );
  });

  it("keeps Quebec behind an explicit license gate", () => {
    expect(listLegalSourceCatalogForJurisdiction("CA-QC")).toEqual([
      expect.objectContaining({
        sourceId: "legisquebec",
        availability: "requires_license",
      }),
    ]);
  });
});
