// Plan 03 (b) 2/2 : `documents:batchGet` lit aussi par clé d'œuvre ou de version (`{ id }`), pour les décisions sans
// identifiant officiel non ambigu (TA et CAA : numéro de requête propre à chaque tribunal). Forme de clé bornée
// (`WorkOrVersionKey`), jamais un texte libre ; un élément est soit `{ scheme, value }`, soit `{ id }`, jamais les deux.
import { describe, expect, it } from "vitest";
import { GetRequestV1 } from "../src/index.js";

const get = (ids: unknown[]) => GetRequestV1.safeParse({ jurisdiction: "FR", ids });

describe("GetRequestV1 : clé d'œuvre ou de version", () => {
  it("accepte une clé de version, une clé d'œuvre, mêlées à des identifiants officiels", () => {
    const r = get([
      { id: "ja:DTA_2621601_20261101" },
      { id: "dec:ta95:2621601:2026-11-01" },
      { scheme: "legiarti", value: "LEGIARTI000006900848" },
    ]);
    expect(r.success).toBe(true);
    expect(r.success && r.data.ids).toEqual([
      { id: "ja:DTA_2621601_20261101" },
      { id: "dec:ta95:2621601:2026-11-01" },
      { scheme: "legiarti", value: "LEGIARTI000006900848" },
    ]);
  });

  it("refuse un texte libre, une clé sans chiffre, un élément qui mêle les deux formes, un champ inconnu", () => {
    for (const ref of [
      { id: "Jean Dupont" },
      { id: "dossier:Dupont" },
      { id: "" },
      { id: "ja:DTA_2621601_20261101", scheme: "requete", value: "2621601" },
      { id: "ja:DTA_2621601_20261101", extra: 1 },
    ]) {
      expect(get([ref]).success, JSON.stringify(ref)).toBe(false);
    }
  });
});
