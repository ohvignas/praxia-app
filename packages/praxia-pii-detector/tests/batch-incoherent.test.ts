// Lots GLiNER : une entité dont la valeur ne correspond pas au texte à ses offsets
// (« incohérente ») ne doit jamais être perdue en la ramenant à une feuille. Hors lot, elle
// est masquée par sa valeur ; dans un lot, elle doit l'être aussi. Données fictives.
import { afterEach, describe, expect, it } from "vitest";
import {
  detect,
  entitiesForRange,
  packBatches,
  pseudonymizeMessages,
  setGlinerDetector,
  type GlinerDetector,
  type PiiEntity,
} from "../src/index.js";

afterEach(() => setGlinerDetector(null));

/** Faux GLiNER : renvoie ces noms avec des offsets faux (toujours 0 → longueur). */
function wrongOffsets(values: readonly string[]): GlinerDetector {
  return {
    detect: () =>
      Promise.resolve(
        values.map((value) => ({
          type: "person_name" as const,
          method: "gliner" as const,
          start: 0,
          end: value.length,
          value,
          confidence: 0.99,
        })),
      ),
  };
}

describe("lot GLiNER : entité incohérente", () => {
  it("entitiesForRange garde la valeur d'origine pour chaque feuille du lot", () => {
    const leaves = [
      { index: 0, text: "Réunion avec Zedabc Qorabc." },
      { index: 1, text: "Qorabc a répondu." },
    ];
    const [batch] = packBatches(leaves, 1000);
    const e: PiiEntity = { type: "person_name", method: "gliner", start: 0, end: 13, value: "Zedabc Qorabc", confidence: 1 };
    for (const r of batch!.ranges) {
      const leaf = leaves[r.index]!.text;
      expect(entitiesForRange([e], leaf, r, batch!.text).map((x) => x.value)).toContain("Zedabc Qorabc");
    }
  });

  it("entité cohérente : comportement inchangé (offsets ramenés, valeur reprise dans la feuille)", () => {
    const leaves = [
      { index: 0, text: "Jean" },
      { index: 1, text: "Dupont habite ici" },
    ];
    const [batch] = packBatches(leaves, 1000);
    const e: PiiEntity = { type: "person_name", method: "gliner", start: 0, end: 12, value: batch!.text.slice(0, 12), confidence: 1 };
    expect(entitiesForRange([e], "Jean", batch!.ranges[0]!, batch!.text)).toMatchObject([{ start: 0, end: 4, value: "Jean" }]);
    expect(entitiesForRange([e], "Dupont habite ici", batch!.ranges[1]!, batch!.text)).toMatchObject([
      { start: 0, end: 6, value: "Dupont" },
    ]);
  });

  it("mode strict, deux messages dans un lot, offsets faux : aucun nom ne part en clair", async () => {
    setGlinerDetector(wrongOffsets(["Zedabc Qorabc-Velabc", "Zedxyz Qorxyz"]));
    const { masked } = await pseudonymizeMessages(
      ["Réunion avec Zedabc Qorabc-Velabc et Zedxyz Qorxyz.", "Qorabc a répondu ; Zedxyz aussi."],
      { requireGliner: true },
    );
    for (const m of masked) expect(m).not.toMatch(/Zed|Qor|Vel/u);
    expect(masked[0]).toMatch(/^Réunion avec /u);
  });

  it("offsets faux qui chevauchent un téléphone (regex) : le nom reste masqué, hors lot", async () => {
    setGlinerDetector(wrongOffsets(["Zedabc Qorabc"]));
    const { masked } = await pseudonymizeMessages(["06 12 34 56 78 : rappeler Zedabc Qorabc."], {
      requireGliner: true,
    });
    expect(masked[0]).not.toMatch(/Zed|Qor|06 12/u);
  });

  it("offsets faux qui chevauchent un téléphone (regex) : le nom reste masqué, dans un lot", async () => {
    setGlinerDetector(wrongOffsets(["Zedabc Qorabc", "Zedxyz Qorxyz"]));
    const { masked } = await pseudonymizeMessages(
      ["06 12 34 56 78 : rappeler Zedabc Qorabc.", "07 98 76 54 32 pour Zedxyz Qorxyz."],
      { requireGliner: true },
    );
    for (const m of masked) expect(m).not.toMatch(/Zed|Qor|06 12|07 98/u);
  });

  it("detect() non strict : une entité incohérente ne tronque jamais la rédaction d'un téléphone", async () => {
    // Offsets faux : 0 → 13, ils chevauchent le début du téléphone et finissent dedans.
    setGlinerDetector(wrongOffsets(["Zedabc Qorabc"]));
    const text = "Tél 06 12 34 56 78, Zedabc Qorabc.";
    const d = await detect(text);
    expect(d.redactedText).not.toMatch(/\d{2} \d{2}|78/u);
    expect(d.entities.map((e) => e.value)).toContain("Zedabc Qorabc");
  });
});
