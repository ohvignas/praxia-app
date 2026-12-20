// Envoi en ligne : les noms de sociétés ne sont plus masqués (décision du propriétaire, 06/12/2026) ; les personnes
// et toutes les autres catégories le restent, même quand GLiNER étiquette une personne « société ».
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detect, pseudonymizeMessages, rehydrate, setGlinerDetector, type PiiEntity, type PiiType } from "../src/index.js";
import type { GlinerDetectOptions } from "../src/index.js";
import { greedyFlat, type DecodedSpan } from "../src/gliner-span.js";
import { personsAmongOrganizations } from "../src/name-rules.js";

type Found = string | [string, PiiType];
const entities = (text: string, found: readonly Found[]): PiiEntity[] =>
  found.flatMap((f): PiiEntity[] => {
    const [value, type] = typeof f === "string" ? ([f, "organization"] as const) : f;
    const out: PiiEntity[] = [];
    for (let i = text.indexOf(value); i >= 0; i = text.indexOf(value, i + 1)) {
      out.push({ type, method: "gliner", start: i, end: i + value.length, value, confidence: 0.8 });
    }
    return out;
  });
const model = (...found: Found[]) => setGlinerDetector({ detect: (text) => Promise.resolve(entities(text, found)) });
const mask = async (texts: string[], requireGliner = true) =>
  (await pseudonymizeMessages(texts, { requireGliner })).masked.map((s) => s.replace(/⟦[^⟧]*⟧/gu, "#"));

beforeEach(() => {
  vi.stubEnv("PRAXIA_PII_SURNAMES_PATH", "");
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
});
afterEach(() => {
  setGlinerDetector(null);
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("sociétés en clair, tout le reste masqué", () => {
  it("la question d'origine part intacte", async () => {
    model("sas", "sarl");
    const text = "peut tu me dire quelle est la difference entre un sas et sarl";
    expect(await pseudonymizeMessages([text], { requireGliner: true })).toEqual({ masked: [text], map: {} });
  });

  it.each([true, false])("société lisible, personne, adresse et identifiants masqués (strict : %s)", async (strict) => {
    model("SARL Verrinox", ["Luc Colin", "person_name"], ["2 rue des Lilas", "address"]);
    expect(
      await mask(["La SARL Verrinox doit 3 euros à Luc Colin, 2 rue des Lilas", '{"a":"Verrinox","b":"luc@colin.fr 06 12 34 56 78"}', "SIRET 73282932000074"], strict),
    ).toEqual(["La SARL Verrinox doit 3 euros à #, #", '{"a":"Verrinox","b":"# #"}', "SIRET #"]);
  });

  it("une personne à l'intérieur d'une société reste masquée", async () => {
    model("cabinet Durand", ["Durand", "person_name"]);
    expect(await mask(["le cabinet Durand répond"])).toEqual(["le cabinet # répond"]);
    // La règle de civilité n'est plus coupée par la société.
    model("Cabinet de M. Durand");
    expect(await mask(["Cabinet de M. Durand"])).toEqual(["Cabinet de M. #"]);
  });

  it("le détecteur reçoit la consigne « la société cède », sauf pour une détection complète", async () => {
    const seen: (GlinerDetectOptions | undefined)[] = [];
    setGlinerDetector({ detect: (_t, _s, o) => (seen.push(o), Promise.resolve([])) });
    await pseudonymizeMessages(["Bonjour Luc"], { requireGliner: true });
    await detect("Bonjour Luc", { requireGliner: true });
    expect(seen).toEqual([{ organizationsYield: true }, { organizationsYield: false }]);
  });

  it("detect() sans filtre rend toujours les sociétés (recherche juridique)", async () => {
    model("les consorts Colin");
    expect((await detect("les consorts Colin", { requireGliner: true })).entities.map((e) => e.type)).toEqual(["organization"]);
  });

  it("un ancien jeton de société redonne le vrai nom", () => {
    expect(rehydrate("⟦E1_0a1b2c3d⟧ doit payer", { "⟦E1_0a1b2c3d⟧": "SARL Verrinox" })).toBe("SARL Verrinox doit payer");
  });
});

describe("greedyFlat : un label qui cède n'écarte personne", () => {
  const span = (label: string, startWord: number, endWord: number, score: number): DecodedSpan => ({ text: "", start: startWord, end: endWord + 1, label, score, startWord, endWord });
  const spans = [span("company", 0, 2, 0.9), span("person", 1, 2, 0.6), span("person", 2, 2, 0.7), span("company", 4, 4, 0.6)];
  const labels = (yielding?: ReadonlySet<string>) => greedyFlat(spans, yielding).map((s) => [s.label, s.startWord]);
  it("par défaut, le meilleur score gagne", () => {
    expect(labels()).toEqual([["company", 0], ["company", 4]]);
  });
  it("la société cède, et garde la place libre", () => {
    expect(labels(new Set(["company"]))).toEqual([["person", 2], ["company", 4]]);
  });
});

describe("personne étiquetée « société » par GLiNER", () => {
  const names = (text: string, ...found: Found[]) => personsAmongOrganizations(text, entities(text, found)).map((e) => e.value);

  it.each<[string, Found[], string[]]>([
    ["les consorts garcia vendent", ["les consorts garcia"], ["garcia"]],
    ["les consorts GARCIA vendent", ["GARCIA"], ["GARCIA"]],
    ["la famille Nguyen réclame", ["la famille Nguyen"], ["Nguyen"]],
    ["la succession El Amrani", ["El Amrani"], ["El Amrani"]],
    ["mme banque conteste", ["banque"], ["banque"]],
    ["m. banque conteste", ["m. banque"], ["banque"]],
    ["le goff c/ banque, lundi", ["le goff c/ banque"], ["le goff", "banque"]],
    ["cabinet de Me traore", ["cabinet de Me traore"], ["traore"]],
    ["l'affaire Perrin / Marchand", ["Perrin / Marchand"], ["Perrin", "Marchand"]],
    ["le dossier Perrin contre Marchand", ["Marchand"], ["Marchand"]],
    ["le dossier Perrin contre Marchand", ["Perrin"], ["Perrin"]],
    ["PERRIN C/ MARCHAND", ["MARCHAND"], ["MARCHAND"]],
    ["perrin contre marchand", [["perrin", "person_name"], "marchand"], ["marchand"]],
    ["Syntra contre SAS Verrinox", ["Syntra", "SAS Verrinox"], ["Syntra"]],
    ["Client : Nguyen, associé de Kim Lê.", ["Kim Lê"], ["Kim Lê"]],
    ["les associées d'Aubry", ["Aubry"], ["Aubry"]],
    // Nom étiqueté « société » sans forme sociale ni mot de société autour : masqué, comme sur main.
    ["LE GOFF nous a assignés", ["LE GOFF"], ["LE GOFF"]],
    ["embauché par Boulanger", ["Boulanger"], ["Boulanger"]],
    ["embauché par Michelin", ["Michelin"], ["Michelin"]],
    ["litige avec El Amrani", ["El Amrani"], ["El Amrani"]],
    ["litige avec LEMAISTRE", ["LEMAISTRE"], ["LEMAISTRE"]],
    ["plainte contre Boulanger", ["Boulanger"], ["Boulanger"]],
    ["le dossier Michelin", ["Michelin"], ["Michelin"]],
    ['{"adverse":"El Amrani"}', ["El Amrani"], ["El Amrani"]],
    ['{"client":"Lemaistre"}', ["Lemaistre"], ["Lemaistre"]],
    ["Verrinox nous assigne", ["Verrinox"], ["Verrinox"]],
    ["Verrinox/Syntra", ["Verrinox/Syntra"], ["Verrinox/Syntra"]],
    ["la famille vend à Verrinox", ["Verrinox"], ["Verrinox"]],
    ["associé à Verrinox", ["Verrinox"], ["Verrinox"]],
    // Forme sociale autour, mais civilité, « associé de » ou autre nom en face : la personne l'emporte.
    ["M. Durand SARL", ["M. Durand"], ["Durand"]],
    ["Mme Garnier SAS", ["Garnier"], ["Garnier"]],
    ["associée d'Aubry SAS", ["Aubry"], ["Aubry"]],
    ["le dossier Perrin contre Garnier SAS", ["Garnier"], ["Garnier"]],
    ["PERRIN contre Garnier SAS", ["Garnier"], ["Garnier"]],
    ["la société Garnier contre Perrin", ["Garnier"], ["Garnier"]],
    ["la société Garnier contre dupont", [["dupont", "person_name"], "Garnier"], ["Garnier"]],
  ])("masquée : %s", (text, found, out) => {
    expect(names(text, ...found)).toEqual(out);
  });

  it.each<[string, Found[]]>([
    ["SAS / SARL", ["SAS", "SARL"]],
    ["la famille de SARL Verrinox", ["famille de SARL Verrinox"]],
    ["le dossier Perrin contre Verrinox & Fils", ["Verrinox & Fils"]],
    ["les consorts Garcia", [["Garcia", "person_name"]]],
    ["associé de la SNC Horizon", ["SNC Horizon"]],
    // Forme sociale ou mot de société juste autour du nom.
    ["la société Kervella nous assigne", ["Kervella"]],
    ["l'entreprise Michelin embauche", ["Michelin"]],
    ["Établissements Boulanger", ["Boulanger"]],
    ["Garnier SAS a perdu", ["Garnier"]],
    ["Verrinox & Fils a perdu", ["Verrinox"]],
    ['la SCI "Les Glycines"', ["Les Glycines"]],
    ["Perrin contre Garnier SAS", ["Garnier"]],
    ["le bailleur contre Garnier SAS", ["Garnier"]],
    ["la société Garnier contre le bailleur", ["Garnier"]],
  ])("société, en clair : %s", (text, found) => {
    expect(names(text, ...found)).toEqual([]);
  });

  it("valeur qui n'est pas le texte à ses positions : ignorée", () => {
    expect(personsAmongOrganizations("les consorts Garcia", [{ type: "organization", method: "gliner", start: 0, end: 3, value: "famille Garcia", confidence: 1 }])).toEqual([]);
  });

  it("masquée partout, dans les autres messages aussi", async () => {
    model("les consorts Garcia");
    expect(await mask(["les consorts Garcia vendent", "Garcia a signé, famille unie"])).toEqual(["les consorts # vendent", "# a signé, famille unie"]);
  });
});
