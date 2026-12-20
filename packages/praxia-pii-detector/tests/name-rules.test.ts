import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { detect, setGlinerDetector } from "../src/detector.js";
import { civiliteSpans } from "../src/name-rules.js";
import type { GlinerDetector, PiiEntity } from "../src/index.js";

// Petite liste écrite à la main pour les tests (aucune donnée INSEE).
const FIXTURE = fileURLToPath(new URL("./fixtures/surnames-fixture.txt", import.meta.url));
const SAVED_SURNAMES = process.env["PRAXIA_PII_SURNAMES_PATH"];
afterEach(() => {
  setGlinerDetector(null);
  if (SAVED_SURNAMES === undefined) delete process.env["PRAXIA_PII_SURNAMES_PATH"];
  else process.env["PRAXIA_PII_SURNAMES_PATH"] = SAVED_SURNAMES;
  vi.restoreAllMocks();
});

/** Faux runtime GLiNER : un `person_name` (score 0,9) pour la 1re occurrence de chaque chaîne. */
function fakeGliner(spans: readonly string[]): GlinerDetector {
  return {
    detect(text: string): Promise<PiiEntity[]> {
      const out: PiiEntity[] = [];
      for (const s of spans) {
        const start = text.indexOf(s);
        if (start === -1) continue;
        out.push({
          type: "person_name",
          method: "gliner",
          start,
          end: start + s.length,
          value: s,
          confidence: 0.9,
        });
      }
      return Promise.resolve(out);
    },
  };
}

const persons = (entities: readonly PiiEntity[]) =>
  entities.filter((e) => e.type === "person_name").map((e) => e.value);

const civ = (text: string) => civiliteSpans(text).map((s) => text.slice(s.start, s.end));

describe("S6b — règle de civilité", () => {
  it.each([
    ["Selon M. Lebrun, le véhicule n'aurait jamais été livré.", ["Lebrun"]],
    ["Madame Marchand conteste le décompte.", ["Marchand"]],
    ["Les conclusions de M. Le Gall font valoir que la clause est abusive.", ["Le Gall"]],
    ["Mme Tiphaine de Kerlorec a déposé requête en divorce.", ["Tiphaine de Kerlorec"]],
    ["Me Oliveira plaide, M. Costa est absent.", ["Oliveira", "Costa"]],
    ["Maître Sophie Armand-Lefèvre assiste Mme Julie Garnier.", ["Sophie Armand-Lefèvre", "Julie Garnier"]],
    ["Mlle d'Aubigny et MM. Van der Berg sont cités.", ["d'Aubigny", "Van der Berg"]],
  ])("trouve le nom après la civilité : %s", (text, want) => {
    expect(civ(text)).toEqual(want);
  });

  it.each([
    "Madame la Présidente, je vous remercie.",
    "M. le Bâtonnier a été saisi.",
    "Monsieur le Juge, je sollicite un renvoi.",
    "Me voici devant vous.",
    "Me semble-t-il, la clause est claire.",
    "Me référant à votre courrier du 3 mars.",
    "Veuillez agréer, Maître, l'expression de mes salutations.",
    "Bonjour Maître, pouvez-vous me rappeler ?",
    "La Mme de service.",
  ])("ne déclenche pas sans mot capitalisé juste après : %s", (text) => {
    expect(civ(text)).toEqual([]);
  });

  it("chemin strict : la civilité rattrape un nom que GLiNER n'a pas vu", async () => {
    setGlinerDetector(fakeGliner([]));
    const { entities } = await detect("Selon M. Lebrun, le véhicule n'aurait jamais été livré.", {
      requireGliner: true,
    });
    expect(persons(entities)).toEqual(["Lebrun"]);
    expect(entities.find((e) => e.value === "Lebrun")?.method).toBe("rule");
  });

  it("chemin non strict (défaut) : aucune règle, comportement inchangé", async () => {
    setGlinerDetector(fakeGliner([]));
    const { entities } = await detect("Selon M. Lebrun, le véhicule n'aurait jamais été livré.");
    expect(persons(entities)).toEqual([]);
  });

  it("chemin strict : un span règle qui chevauche un span GLiNER est fusionné (un seul span)", async () => {
    setGlinerDetector(fakeGliner(["Hélène"]));
    const text = "Mme Hélène de La Tour a signé.";
    const { entities, redactedText } = await detect(text, { requireGliner: true });
    expect(persons(entities)).toEqual(["Hélène de La Tour"]);
    expect(entities.find((e) => e.type === "person_name")?.method).toBe("gliner");
    expect(redactedText).toBe("Mme [personne 1] a signé.");
  });

  it("chemin strict : `types` sans person_name ⇒ aucune règle de nom", async () => {
    setGlinerDetector(fakeGliner([]));
    const { entities } = await detect("Selon M. Lebrun, mail a@b.io.", {
      requireGliner: true,
      types: ["email"],
    });
    expect(persons(entities)).toEqual([]);
  });
});

describe("S6b — un span règle ne fait jamais fuiter un nom à côté d'une regex (I1)", () => {
  const run = async (text: string, gliner: readonly string[], strict: boolean) => {
    setGlinerDetector(fakeGliner(gliner));
    return detect(text, strict ? { requireGliner: true } : {});
  };
  const noOverlap = (entities: readonly PiiEntity[]) => {
    const s = [...entities].sort((a, b) => a.start - b.start);
    for (let i = 1; i < s.length; i++) expect(s[i]!.start).toBeGreaterThanOrEqual(s[i - 1]!.end);
  };

  it.each([
    ["Affaire M. Jean Dupont\nRG 23/01234", ["Jean Dupont"]],
    ["Titulaire : Monsieur Jean Dupont\nFR76 3000 6000 0112 3456 7890 189", ["Jean Dupont"]],
    ["Titulaire : Monsieur Jean Dupont FR76 3000 6000 0112 3456 7890 189", ["Jean Dupont"]],
    ["M. Dupont RG 23/01234", ["Dupont"]],
    ["Écrire à M. Dupont Jean.Dupont@exemple.fr", ["Dupont"]],
  ])("masqué comme sans S6b : %j", async (text, gliner) => {
    const before = await run(text, gliner, false);
    expect(before.redactedText).not.toMatch(/Dupont/u);
    const after = await run(text, gliner, true);
    expect(after.redactedText).not.toMatch(/Dupont/u);
    noOverlap(after.entities);
  });

  it.each([
    ["M. Dupont RG 23/01234", "M. [personne 1] [n° de rôle 1]"],
    ["Écrire à M. Dupont Jean.Dupont@exemple.fr", "Écrire à M. [personne 1] [email 1]"],
  ])("sans GLiNER, la civilité masque le nom et s'arrête avant la regex : %j", async (text, want) => {
    const { redactedText } = await run(text, [], true);
    expect(redactedText).toBe(want);
  });

  it("la chaîne de civilité ne passe pas les sauts de ligne", () => {
    expect(civ("Me Dupont\nCrédit agricole Centre-Est")).toEqual(["Dupont"]);
    expect(civ("M. Jean\tDupont\nRG 23/01234")).toEqual(["Jean\tDupont"]);
  });

  it("la chaîne de civilité s'arrête sur une frontière de mot (pas le « FR » de FR76)", () => {
    expect(civ("Monsieur Jean Dupont FR76 3000")).toEqual(["Jean Dupont"]);
  });

  it("un span règle qui chevauche une autre entité GLiNER est coupé avant elle", async () => {
    const text = "Me Dupont Crédit agricole Centre-Est a payé.";
    setGlinerDetector({
      detect: () =>
        Promise.resolve<PiiEntity[]>([
          { type: "organization", method: "gliner", start: 10, end: 36, value: "Crédit agricole Centre-Est", confidence: 0.9 },
        ]),
    });
    const { entities, redactedText } = await detect(text, { requireGliner: true });
    noOverlap(entities);
    expect(redactedText).toBe("Me [personne 1] [organisation 1] a payé.");
  });

  it("un span règle qui chevauche un person_name GLiNER dont la valeur diffère est écarté", async () => {
    const text = "Me Du­pont plaide.";
    setGlinerDetector({
      detect: () =>
        Promise.resolve<PiiEntity[]>([
          { type: "person_name", method: "gliner", start: 3, end: 10, value: "Dupont", confidence: 0.9 },
        ]),
    });
    const { entities, redactedText } = await detect(text, { requireGliner: true });
    noOverlap(entities);
    expect(entities.filter((e) => e.type === "person_name").map((e) => e.value)).toEqual(["Dupont"]);
    expect(redactedText).toBe("Me [personne 1] plaide.");
  });
});

describe("S6b — liste de noms de famille (PRAXIA_PII_SURNAMES_PATH)", () => {
  const strictPersons = async (text: string, gliner: readonly string[] = []) => {
    setGlinerDetector(fakeGliner(gliner));
    return persons((await detect(text, { requireGliner: true })).entities);
  };

  it("un nom de la liste en milieu de phrase est détecté (même hors GLiNER)", async () => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = FIXTURE;
    expect(await strictPersons("Le bail a été résilié par Garnier sans préavis.")).toEqual(["Garnier"]);
    expect(await strictPersons("Signé par Marie-Lebrun hier.")).toEqual(["Marie-Lebrun"]);
  });

  it.each([
    "Garnier a résilié le bail.",
    "Le bail est résilié. Garnier refuse de partir.",
    "Bail résilié ! Garnier refuse.",
  ])("jamais en début de phrase : %s", async (text) => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = FIXTURE;
    expect(await strictPersons(text)).toEqual([]);
  });

  it("un mot tout en capitales est pris même en début de phrase", async () => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = FIXTURE;
    expect(await strictPersons("GARNIER a résilié le bail.")).toEqual(["GARNIER"]);
  });

  it("jamais un mot du lexique des mots courants (Le, Conseil, Cour, Paris, Lyon)", async () => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = FIXTURE;
    expect(
      await strictPersons("Vu que Le Conseil a statué à Paris, puis la Cour à Lyon, rien ne change."),
    ).toEqual([]);
  });

  it("un nom en minuscules n'est pas pris par la liste (majuscule exigée)", async () => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = FIXTURE;
    expect(await strictPersons("le bail a été résilié par garnier.")).toEqual([]);
  });

  it("liste absente : la règle liste est désactivée, la civilité continue", async () => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = join(dirname(FIXTURE), "absent-surnames.txt");
    expect(await strictPersons("Le bail a été résilié par Garnier sans préavis.")).toEqual([]);
    expect(await strictPersons("Selon M. Lebrun, le bail est résilié.")).toEqual(["Lebrun"]);
  });

  it("variable non définie : règle liste désactivée", async () => {
    delete process.env["PRAXIA_PII_SURNAMES_PATH"];
    expect(await strictPersons("Le bail a été résilié par Garnier sans préavis.")).toEqual([]);
  });

  it("chemin non strict : la liste n'est jamais utilisée", async () => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = FIXTURE;
    setGlinerDetector(fakeGliner([]));
    const { entities } = await detect("Le bail a été résilié par Garnier sans préavis.");
    expect(persons(entities)).toEqual([]);
  });
});

describe("S6b — filtre « déterminant » sur les spans GLiNER", () => {
  beforeEach(() => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = FIXTURE;
  });
  const strictPersons = async (text: string, gliner: readonly string[]) => {
    setGlinerDetector(fakeGliner(gliner));
    return persons((await detect(text, { requireGliner: true })).entities);
  };

  it.each([
    ["Le président a ouvert l'audience.", ["Le président"]],
    ["Madame la Présidente, je vous remercie.", ["Madame la Présidente"]],
    ["M. le Bâtonnier a été saisi.", ["M. le Bâtonnier"]],
    ["Le juge de l'exécution a ordonné la mainlevée.", ["Le juge de l'exécution"]],
    ["Un charpentier est intervenu.", ["Un charpentier"]],
    ["Il a vu son avocat hier.", ["son avocat"]],
    ["Hier je suis allé au greffe.", ["je"]],
    ["Me semble-t-il, la clause est claire.", ["Me"]],
    ["Son avocat a plaidé.", ["Son avocat"]],
    ["Le greffier a enregistré la requête.", ["Le greffier"]],
    ["Le témoin a prêté serment.", ["Le témoin"]],
    ["Il a saisi le juge hier.", ["le juge"]],
    ["Il a écrit à m. le bâtonnier.", ["le bâtonnier"]],
    ["Monsieur le Juge, je sollicite un renvoi.", ["Monsieur le Juge"]],
    ["Le Garde des Sceaux a répondu.", ["Le Garde des Sceaux"]],
  ])("écarte un rôle sans nom : %s", async (text, gliner) => {
    expect(await strictPersons(text, gliner)).toEqual([]);
  });

  it.each([
    ["J'ai croisé le Gall devant le tribunal.", ["le Gall"]],
    ["Le sieur Garcia n'a jamais reçu le congé.", ["Le sieur Garcia"]],
    ["LAMBERT Paul, dit « le Boiteux », est connu.", ["LAMBERT Paul", "le Boiteux"]],
    ["le bail a été résilié par garnier.", ["garnier"]],
    ["Le juge Dupont a statué.", ["Le juge Dupont"]],
    // I2 : noms à article tapés en minuscules, ou article + mot du lexique capitalisé.
    ["J'ai vu m. le gall hier.", ["le gall"]],
    ["Le contrat est signé par le gall hier.", ["le gall"]],
    ["Selon mme du plessis, la clause est nulle.", ["mme du plessis"]],
    ["Le roux et blanc ont signé.", ["roux"]],
    ["J'ai vu le roux et blanc hier.", ["le roux"]],
    ["Le bail est signé par Le Roi hier.", ["Le Roi"]],
    ["Il a croisé La Garde au tribunal.", ["La Garde"]],
  ])("garde un span avec un nom, ou sans déterminant : %s", async (text, gliner) => {
    expect(await strictPersons(text, gliner)).toEqual(gliner);
  });

  it("chemin non strict : les spans GLiNER sont rendus tels quels", async () => {
    setGlinerDetector(fakeGliner(["Le président"]));
    const { entities } = await detect("Le président a ouvert l'audience.");
    expect(persons(entities)).toEqual(["Le président"]);
  });

  it("les autres types GLiNER ne sont pas filtrés", async () => {
    const text = "La Cour de cassation rejette le pourvoi.";
    setGlinerDetector({
      detect: () =>
        Promise.resolve<PiiEntity[]>([
          { type: "organization", method: "gliner", start: 0, end: 20, value: "La Cour de cassation", confidence: 0.9 },
        ]),
    });
    const { entities } = await detect(text, { requireGliner: true });
    expect(entities.map((e) => e.value)).toEqual(["La Cour de cassation"]);
  });
});

describe("S6b — sans liste de noms chargée (I3)", () => {
  const strict = async (text: string, gliner: readonly string[]) => {
    setGlinerDetector(fakeGliner(gliner));
    return detect(text, { requireGliner: true });
  };
  let dir = "";
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), "praxia-surnames-"));
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });
  const file = (name: string, content: string) => {
    const p = join(dir, name);
    writeFileSync(p, content);
    return p;
  };

  it("liste chargée : le résultat le dit et le filtre « déterminant » tourne", async () => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = FIXTURE;
    const r = await strict("Le président a ouvert l'audience.", ["Le président"]);
    expect(r.nameRules).toEqual({ surnamesLoaded: true });
    expect(persons(r.entities)).toEqual([]);
  });

  it("sans liste : filtre « déterminant » désactivé, civilité active, indicateur à false", async () => {
    delete process.env["PRAXIA_PII_SURNAMES_PATH"];
    const r = await strict("Le président a reçu M. Lebrun.", ["Le président"]);
    expect(r.nameRules).toEqual({ surnamesLoaded: false });
    expect(persons(r.entities).sort()).toEqual(["Le président", "Lebrun"]);
  });

  it("chemin non strict : pas d'indicateur", async () => {
    setGlinerDetector(fakeGliner([]));
    const r = await detect("Selon M. Lebrun, rien.");
    expect(r.nameRules).toBeUndefined();
  });

  it.each([
    ["vide", "\n\n"],
    ["format invalide (pas une colonne de lettres)", "MARTIN;12\nDURAND;8\n"],
    ["format invalide (chiffres)", "MARTIN\n1234\n"],
  ])("liste %s : traitée comme absente", async (_label, content) => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = file("noms.txt", content);
    const r = await strict("Le bail a été résilié par Martin sans préavis.", []);
    expect(r.nameRules).toEqual({ surnamesLoaded: false });
    expect(persons(r.entities)).toEqual([]);
  });

  it("liste de plus de 5 Mo : traitée comme absente, sans être lue", async () => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = file("gros.txt", "MARTIN\n".repeat(800_000));
    const r = await strict("Le bail a été résilié par Martin.", []);
    expect(r.nameRules).toEqual({ surnamesLoaded: false });
  });

  it("un seul avertissement par cause, sans chemin ni texte", async () => {
    const missing = join(dir, "absent.txt");
    process.env["PRAXIA_PII_SURNAMES_PATH"] = missing;
    await strict("Selon M. Lebrun, rien.", []);
    await strict("Selon M. Lebrun, rien.", []);
    const calls = vi.mocked(console.warn).mock.calls.map((c) => String(c[0]));
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatch(/surnames_list_unavailable reason=unreadable/u);
    expect(calls[0]).not.toContain(dir);
    expect(calls[0]).not.toContain("Lebrun");
  });

  it("après un échec de lecture, la liste est relue au prochain appel", async () => {
    const later = join(dir, "plus-tard.txt");
    process.env["PRAXIA_PII_SURNAMES_PATH"] = later;
    expect((await strict("Signé par Martin hier.", [])).nameRules).toEqual({ surnamesLoaded: false });
    writeFileSync(later, "MARTIN\n");
    const r = await strict("Signé par Martin hier.", []);
    expect(r.nameRules).toEqual({ surnamesLoaded: true });
    expect(persons(r.entities)).toEqual(["Martin"]);
  });
});

describe("S6b — coût linéaire de la fusion", () => {
  /** Texte de `size` octets de « vu M. Martin, » + un faux GLiNER qui trouve chaque « Martin ». */
  async function fusionMs(size: number): Promise<{ ms: number; persons: number; spans: number }> {
    const unit = "vu M. Martin, ";
    const text = unit.repeat(Math.ceil(size / unit.length));
    const spans: PiiEntity[] = [];
    for (let i = text.indexOf("Martin"); i !== -1; i = text.indexOf("Martin", i + 1)) {
      spans.push({ type: "person_name", method: "gliner", start: i, end: i + 6, value: "Martin", confidence: 0.9 });
    }
    setGlinerDetector({ detect: () => Promise.resolve(spans) });
    const t0 = performance.now();
    const { entities } = await detect(text, { requireGliner: true });
    return { ms: performance.now() - t0, persons: entities.filter((e) => e.type === "person_name").length, spans: spans.length };
  }
  const median = (xs: number[]): number => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

  // Borne RELATIVE, pas absolue : le rapport des temps (200 Ko / 20 Ko, mêmes conditions de charge, médiane de
  // 7 mesures) vaut ≈ 10 si la fusion est linéaire et ≈ 100 si elle est quadratique. Le seuil 40 laisse une
  // marge 4× au bruit d'ordonnancement et sépare nettement du quadratique ; il ne dépend pas de la vitesse de la machine.
  it("200 Ko de « vu M. Martin, » (≈ 14 000 spans règle + 14 000 spans GLiNER) : temps proportionnel à la taille", async () => {
    process.env["PRAXIA_PII_SURNAMES_PATH"] = FIXTURE;
    await fusionMs(20_000); // échauffement (JIT, chargement de la liste)
    const small: number[] = [];
    const big: number[] = [];
    let last = { persons: 0, spans: 0 };
    for (let i = 0; i < 7; i++) {
      small.push((await fusionMs(20_000)).ms);
      const r = await fusionMs(200_000);
      big.push(r.ms);
      last = r;
    }
    // Résultat correct : chaque « Martin » ressort une fois (ni doublon ni perte à la fusion).
    expect(last.persons).toBe(last.spans);
    expect(median(big) / Math.max(median(small), 0.05)).toBeLessThan(40);
  }, 60_000);
});
