// Recherche juridique : formes sociales, CDI et CDD gardés en emploi générique ; tout le reste est retiré comme avant.
import { describe, expect, it } from "vitest";
import type { DetectionResult, PiiEntity, PiiType } from "@praxia/pii-detector";
import { LEGAL_FORM_WORDS, readableFormSpans } from "../../src/legal-remote/legal-forms.js";
import { prepareLegalQuery } from "../../src/legal-remote/prepare-query.js";

type Found = string | [string, PiiType];
const prepare = async (text: string, ...found: Found[]): Promise<string> => {
  const entities = found.flatMap((f): PiiEntity[] => {
    const [value, type] = typeof f === "string" ? ([f, "organization"] as const) : f;
    const starts: number[] = [];
    for (let i = text.indexOf(value); i >= 0; i = text.indexOf(value, i + value.length)) starts.push(i);
    return starts.map((start) => ({ type, method: "gliner", start, end: start + value.length, value, confidence: 0.8 }));
  });
  const result: DetectionResult = { entities, redactedText: "", glinerRan: true };
  const r = await prepareLegalQuery(text, { detect: () => Promise.resolve(result) });
  return r.ok ? r.query : r.reason;
};

describe("formes sociales dans la recherche juridique", () => {
  it.each<[string, Found[]]>([
    ["peut tu me dire quelle est la difference entre un sas et sarl", ["sas", "sarl"]],
    ["Quelle est la différence entre une SAS et une SARL?", ["SAS", "SARL"]],
    ["abus de majorité dans une SAS", []],
    ["SAS ou SARL?", []],
    ["SAS ou SARL?", ["SAS ou SARL"]],
    // Détection qui prend l'article : elle reste lisible.
    ["peut tu me dire quelle est la difference entre un sas et sarl", ["un sas et sarl"]],
    ["une SAS ou une SARL?", ["une SAS ou une SARL"]],
  ])("intacte : %s", async (text, found) => {
    expect(await prepare(text, ...found)).toBe(text);
  });

  it.each<[string, Found[], string]>([
    ["la SARL CTT ne paie plus", ["SARL CTT"], "la ne paie plus"],
    ["la SAS SAS ne paie plus", ["SAS"], "la ne paie plus"],
    ["passer de SARL à SAS", [], "passer de à"],
    ["facture de SAS impayée", [], "facture de impayée"],
    ["SARL doit payer", [], "possible_name"],
    ["une SAS licencie M. SAS hier", [], "possible_name"],
    ["la SARL Verrinox face à une SARL", ["SARL Verrinox"], "la face à une"],
    ["une sas doit payer", [["sas", "person_name"]], "une doit payer"],
    ["SCI ou SNC doivent payer", [["SCI ou SNC", "person_name"]], "doivent payer"],
    // « une », reste de la personne retirée, fait refuser l'envoi, comme sur main.
    ["le gérant d'une sarl paie une sarl", [["gérant d'une sarl", "person_name"]], "residual_pii"],
    // « SA » de « SA Verrinox » est retiré, donc « une SA » aussi.
    ["la SA Verrinox face à une SA", ["SA Verrinox", "SA"], "la face à une"],
    // « SARL » tombe à cause de Verrinox, l'énumération avec elle, donc « SAS » aussi.
    ["la SARL Verrinox hésite. SAS ou SARL? puis une SAS", ["SARL Verrinox", "SAS"], "la hésite. ou? puis une"],
    ["SAS ou SARL pour Luc SARL", [["Luc SARL", "person_name"]], "possible_name"],
    // Une détection qui déborde de « SAS et SARL » est retirée en entier, et l'énumération avec elle.
    ["différence entre SAS et SARL pour Paul", ["SARL pour Paul"], "différence entre et"],
  ])("comme avant : %s", async (text, found, out) => {
    expect(await prepare(text, ...found)).toBe(out);
  });

  it("le contrôle final refuse toujours une valeur retirée qui subsiste", async () => {
    expect(await prepare("créance de Verrinox sur verrinox", "Verrinox")).toBe("residual_pii");
    expect(await prepare("Maître SAS connaît sas depuis hier")).toBe("residual_pii");
  });
});

describe("legal-forms : positions gardées", () => {
  const readable = (text: string) => readableFormSpans(text).map((s) => text.slice(s.start, s.end));

  it("la liste est fermée", () => {
    expect(LEGAL_FORM_WORDS).toEqual(["SA", "SAS", "SASU", "SARL", "EURL", "EIRL", "SCI", "SNC", "SELARL", "CDI", "CDD"]);
  });

  it.each([
    ["une SAS peut-elle", ["SAS"]], ["le gérant d'une SARL", ["SARL"]], ["parts d’une sci", ["sci"]], ["l'EURL est", ["EURL"]],
    ["les SCI et l'impôt", ["SCI"]], ["les SARLs", ["SARLs"]], ["créer une Sarl", ["Sarl"]], ["La SARL est-elle", ["SARL"]], ["Oui. Une SAS", ["SAS"]],
    ["rompre le CDI", ["CDI"]], ["fin du cdd", ["cdd"]], ["QUI DIRIGE LA SAS ?", ["SAS"]], ["une société par actions simplifiée", ["société par actions simplifiée"]],
    ["une societe a responsabilite limitee", ["societe a responsabilite limitee"]], ["un contrat à durée indéterminée", ["contrat à durée indéterminée"]],
    ["les sociétés civiles immobilières", ["sociétés civiles immobilières"]], ["Une Société anonyme", ["Société anonyme"]],
  ])("après un déterminant : %s", (text, out) => {
    expect(readable(text)).toEqual(out);
  });

  it.each([
    ["SAS ou SARL ?", "SAS ou SARL"], ["SARL vs SAS", "SARL vs SAS"], ["différence entre Sas et Sarl", "Sas et Sarl"], ["sas/sarl : que choisir", "sas/sarl"],
    ["choisir SASU, EURL ou SARL", "SASU, EURL ou SARL"], ["difference sarl sas ? SCI versus SNC", "SCI versus SNC"], ["passer en CDI ou CDD", "CDI ou CDD"],
    ["Bonjour,\nSAS ou SARL", "SAS ou SARL"], ["entre société anonyme et SARL", "société anonyme et SARL"],
  ])("énumération : %s", (text, out) => {
    expect(readable(text)).toEqual([out]);
  });

  it.each([
    "SAS nous a assignés", "facture de SARL", "SARL : révocation", "passer de SARL à SAS", "la SAS Martin", "la sas sas doit", "la SAS SAS", "la SARL CTT",
    "la SAS & Fils", "la SAS « Tilleul »", "la SAS 1001 Nuits", "la SAS-Nord", "Martin-SAS", "la SAS.fr", "les Sas divorcent", "la Sarl ferme", "chez La SAS hier",
    "le restaurant la SAS ferme", "une boîte nommée la SCI", "elle s'appelle la SNC", "le SAS ferme", "du SAS", "M. Sas et Sarl", "Durand SAS et SARL",
    "SAS et SAS", "SAS et SARL ont signé", "SAS et SCI nous assignent", "SAS et SNC contre Colin", "SAS et SARL Dupont", "litige entre SAS et SCI", "SAS et Dupont",
    "SAS\nSARL", "les sass", "une sarll", "une SCOP", "un EPIC", "une SCP", "CDI", "Cdd a signé", "la Société Anonyme", "une sarlette",
    "au SARL", "villa SAS", "la saSu ferme",
  ])("rien : %s", (text) => {
    expect(readable(text)).toEqual([]);
  });

  it("long texte : temps proportionnel à la taille", () => {
    const t0 = performance.now();
    expect(readableFormSpans("une SAS ou une SARL, la SCI Martin et SNC. ".repeat(5_000)).length).toBeGreaterThan(5_000);
    expect(performance.now() - t0).toBeLessThan(3_000);
  });
});
