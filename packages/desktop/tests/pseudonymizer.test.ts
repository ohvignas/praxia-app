import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { GlinerUnavailableError, PseudonymizationTimeoutError, setGlinerDetector } from "@praxia/pii-detector";
import type { GlinerDetector, PiiEntity } from "@praxia/pii-detector";
import { PortalProxyLlmClient } from "../electron/portal-llm-client";
import {
  PseudonymizationLeakError,
  pseudonymize,
  pseudonymizeMessages,
  rehydrate,
} from "../electron/pseudonymizer";

// Reset the injected detector after every test so the regex-only default is
// restored (the GLiNER singleton is process-global inside @praxia/pii-detector),
// and the strict-mode flag (strict is the default when it is unset).
const ORIGINAL_STRICT_FLAG = process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"];
afterEach(() => {
  setGlinerDetector(null);
  if (ORIGINAL_STRICT_FLAG === undefined) delete process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"];
  else process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"] = ORIGINAL_STRICT_FLAG;
});

/** GLiNER présent qui ne trouve rien : le mode strict (défaut) tourne alors sur les regex. */
const EMPTY_GLINER: GlinerDetector = { detect: () => Promise.resolve([]) };

/** Fake GLiNER that returns a `person_name` entity for every exact `name` occurrence. */
function fakePersonDetector(name: string): GlinerDetector {
  return {
    detect(text: string): Promise<PiiEntity[]> {
      const start = text.indexOf(name);
      if (start === -1) return Promise.resolve([]);
      const entity: PiiEntity = {
        type: "person_name",
        method: "gliner",
        start,
        end: start + name.length,
        value: name,
        confidence: 0.99,
      };
      return Promise.resolve([entity]);
    },
  };
}

/** Fake GLiNER qui renvoie TOUJOURS ces `person_name` (positions sans importance, seules les valeurs servent). */
function fakeStaticDetector(values: readonly string[]): GlinerDetector {
  return {
    detect(): Promise<PiiEntity[]> {
      return Promise.resolve(
        values.map((value) => ({
          type: "person_name" as const,
          method: "gliner" as const,
          start: 0,
          end: value.length,
          value,
          confidence: 0.99,
        })),
      );
    },
  };
}

/** Les codes ⟦E…⟧ d'un texte masqué, dans l'ordre. */
function codesIn(masked: string): string[] {
  return masked.match(/⟦E\d+_[0-9a-f]+⟧/gu) ?? [];
}

describe("pseudonymizer", () => {
  beforeEach(() => setGlinerDetector(EMPTY_GLINER));
  it("round-trips: rehydrate(pseudonymize(t).masked, map) === t", async () => {
    const t = "Jean Dupont habite 12 rue de Paris, email jean.dupont@cabinet.fr, tel 0612345678.";
    const { masked, map } = await pseudonymize(t);
    expect(rehydrate(masked, map)).toBe(t);
  });
  it("masked text does not contain the detected sensitive entities", async () => {
    const t = "Le client jean.dupont@cabinet.fr conteste la décision.";
    const { masked } = await pseudonymize(t);
    // email is reliably detected by regex (confidence 1) — assert unconditionally
    expect(masked).not.toContain("jean.dupont@cabinet.fr");
  });
  it("repeated entity → same placeholder, still round-trips", async () => {
    const t = "jean.dupont@cabinet.fr puis encore jean.dupont@cabinet.fr";
    const { masked, map } = await pseudonymize(t);
    expect(rehydrate(masked, map)).toBe(t);
  });
  it("no-entity text unchanged, empty map", async () => {
    const { masked, map } = await pseudonymize("texte neutre sans donnée personnelle");
    expect(masked).toBe("texte neutre sans donnée personnelle");
    expect(Object.keys(map)).toHaveLength(0);
  });
  it("rehydrate is a no-op with an empty map", () => {
    expect(rehydrate("⟦E1⟧ texte", {})).toBe("⟦E1⟧ texte");
  });
  it("does not corrupt input that literally contains a placeholder-like token", async () => {
    const t = "Réf ⟦E1⟧ déjà présente, et email jean.dupont@cabinet.fr.";
    const { masked, map } = await pseudonymize(t);
    // the literal ⟦E1⟧ from the input must survive the round-trip intact
    expect(rehydrate(masked, map)).toBe(t);
  });

  it("masks a person name detected by the injected GLiNER detector", async () => {
    // A bare name has NO structured PII regex would catch → only GLiNER can mask it.
    setGlinerDetector(fakePersonDetector("Jean Dupont"));
    const t = "Le dossier de Jean Dupont est prêt.";
    const { masked, map } = await pseudonymize(t);
    // The clear name must be gone from what would leave the machine…
    expect(masked).not.toContain("Jean Dupont");
    // …and present in the map for local rehydration.
    expect(Object.values(map)).toContain("Jean Dupont");
    // Round-trip still holds.
    expect(rehydrate(masked, map)).toBe(t);
  });

  it("non strict (flag = \"0\") : falls back to regex when the GLiNER detector throws (never blocks egress)", async () => {
    process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"] = "0";
    setGlinerDetector({
      detect(): Promise<PiiEntity[]> {
        return Promise.reject(new Error("model load failed"));
      },
    });
    const t = "Contact jean.dupont@cabinet.fr pour le dossier de Jean Dupont.";
    // Must NOT throw despite the GLiNER failure.
    const { masked, map } = await pseudonymize(t);
    // Structured PII still masked by the regex fallback.
    expect(masked).not.toContain("jean.dupont@cabinet.fr");
    expect(Object.values(map)).toContain("jean.dupont@cabinet.fr");
    // Round-trip holds.
    expect(rehydrate(masked, map)).toBe(t);
  });
});

describe("pseudonymizer — mode strict GLiNER (PRAXIA_PREMIUM_REQUIRE_GLINER)", () => {
  const SECRET = "Hortense Vaillancourt-Bérard";
  const original = process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"];

  afterEach(() => {
    if (original === undefined) delete process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"];
    else process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"] = original;
    vi.restoreAllMocks();
  });

  function clientWithSpy() {
    const fetchSpy = vi.fn<typeof fetch>();
    const client = new PortalProxyLlmClient({
      portalUrl: "https://portal.example.com",
      licenseKey: "k",
      localEmbed: () => Promise.resolve({ embedding: [] }),
      fetchImpl: fetchSpy,
    });
    return { client, fetchSpy };
  }

  it("option requireGliner + GLiNER absent ⇒ rejet typé, aucun repli regex", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(
      pseudonymizeMessages([`Email a@b.io pour ${SECRET}`], { requireGliner: true }),
    ).rejects.toBeInstanceOf(GlinerUnavailableError);
  });

  it("flag de config + GLiNER absent ⇒ envoi cloud refusé, rien n'est transmis", async () => {
    process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"] = "1";
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { client, fetchSpy } = clientWithSpy();
    await expect(
      client.chat({ model: "praxia-cloud", messages: [{ role: "user", content: `Lettre pour ${SECRET}` }] }),
    ).rejects.toBeInstanceOf(GlinerUnavailableError);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain("Hortense");
  });

  it("flag de config + GLiNER qui plante ⇒ envoi refusé, rien n'est transmis", async () => {
    process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"] = "1";
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    setGlinerDetector({ detect: () => Promise.reject(new Error("model load failed")) });
    const { client, fetchSpy } = clientWithSpy();
    await expect(
      client.chat({ model: "praxia-cloud", messages: [{ role: "user", content: `Lettre pour ${SECRET}` }] }),
    ).rejects.toBeInstanceOf(GlinerUnavailableError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("flag de config + GLiNER OK ⇒ masquage normal", async () => {
    process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"] = "1";
    setGlinerDetector(fakePersonDetector(SECRET));
    const { masked, map } = await pseudonymize(`Lettre pour ${SECRET}.`);
    expect(masked).not.toContain("Hortense");
    expect(Object.values(map)).toContain(SECRET);
  });

  it("DÉFAUT = STRICT : sans flag, GLiNER absent ⇒ rejet typé, aucun repli regex", async () => {
    delete process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"];
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(pseudonymize(`Email a@b.io pour ${SECRET}`)).rejects.toBeInstanceOf(
      GlinerUnavailableError,
    );
    await expect(pseudonymizeMessages([`Pour ${SECRET}`])).rejects.toBeInstanceOf(
      GlinerUnavailableError,
    );
  });

  it("DÉFAUT = STRICT : sans flag, GLiNER absent ⇒ envoi cloud refusé, rien n'est transmis", async () => {
    delete process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"];
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const { client, fetchSpy } = clientWithSpy();
    await expect(
      client.chat({ model: "praxia-cloud", messages: [{ role: "user", content: `Lettre pour ${SECRET}` }] }),
    ).rejects.toBeInstanceOf(GlinerUnavailableError);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(["", "1", "true", "yes", "off"])("flag %j (autre que \"0\") ⇒ strict", async (v) => {
    process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"] = v;
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    await expect(pseudonymize(`Pour ${SECRET}`)).rejects.toBeInstanceOf(GlinerUnavailableError);
  });

  it("désactivation explicite (flag = \"0\") : GLiNER absent ⇒ regex seules, pas d'erreur", async () => {
    process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"] = "0";
    const { masked } = await pseudonymize(`Email a@b.io pour ${SECRET}`);
    expect(masked).not.toContain("a@b.io");
    expect(masked).toContain("Hortense"); // limite connue du mode non strict
  });
});

describe("pseudonymizeMessages", () => {
  beforeEach(() => setGlinerDetector(EMPTY_GLINER));
  afterEach(() => {
    setGlinerDetector(null);
    vi.restoreAllMocks();
  });

  it("no cross-message salt collision: codes are globally unique (structural proof)", async () => {
    // Prove the uniqueness guarantee structurally: two messages each carrying a
    // distinct email must produce two DIFFERENT codes even if the salt happened
    // to be identical (the continuous counter makes codes unique regardless of salt).
    // We test this by calling pseudonymizeMessages with two messages that each
    // contain a unique email, then asserting the two codes are different.
    const msg1 = "L'email du client est alice@cabinet.fr — informez-la.";
    const msg2 = "L'email de la partie adverse est bob@avocat.fr — répondez-lui.";

    const { masked, map } = await pseudonymizeMessages([msg1, msg2]);

    // All placeholder codes in the map must be unique (no key appears twice)
    const codes = Object.keys(map);
    expect(codes.length).toBe(new Set(codes).size);

    // The two distinct emails must map to distinct codes
    const aliceCode = Object.entries(map).find(([, v]) => v === "alice@cabinet.fr")?.[0];
    const bobCode = Object.entries(map).find(([, v]) => v === "bob@avocat.fr")?.[0];
    expect(aliceCode).toBeDefined();
    expect(bobCode).toBeDefined();
    expect(aliceCode).not.toBe(bobCode);

    // Full rehydration correctness: both masked strings round-trip properly
    expect(rehydrate(masked[0], map)).toBe(msg1);
    expect(rehydrate(masked[1], map)).toBe(msg2);
  });

  it("same entity in two messages → exactly ONE code in the map (dedup)", async () => {
    const sharedEmail = "shared@cabinet.fr";
    const msg1 = `Message un: ${sharedEmail} a écrit.`;
    const msg2 = `Message deux: ${sharedEmail} a répondu.`;

    const { masked, map } = await pseudonymizeMessages([msg1, msg2]);

    // The shared email must appear exactly once as a map value
    const values = Object.values(map);
    const occurrences = values.filter((v) => v === sharedEmail).length;
    expect(occurrences).toBe(1);

    // The single code for sharedEmail must appear in both masked texts
    const code = Object.entries(map).find(([, v]) => v === sharedEmail)?.[0];
    expect(code).toBeDefined();
    expect(masked[0]).toContain(code!);
    expect(masked[1]).toContain(code!);

    // Full round-trip
    expect(rehydrate(masked[0], map)).toBe(msg1);
    expect(rehydrate(masked[1], map)).toBe(msg2);
  });

  it("single-text delegate: pseudonymize() round-trips via pseudonymizeMessages", async () => {
    // pseudonymize() now delegates to pseudonymizeMessages — verify its contract is unchanged
    const t = "Mon email est test@example.fr, mon tel 0612345678.";
    const { masked, map } = await pseudonymize(t);
    expect(masked).not.toContain("test@example.fr");
    expect(rehydrate(masked, map)).toBe(t);
  });

  it("empty list returns empty arrays and empty map", async () => {
    const { masked, map } = await pseudonymizeMessages([]);
    expect(masked).toEqual([]);
    expect(map).toEqual({});
  });

  it("no-entity texts produce empty map and unchanged masked texts", async () => {
    const texts = ["texte neutre", "autre texte sans pii"];
    const { masked, map } = await pseudonymizeMessages(texts);
    expect(masked).toEqual(texts);
    expect(map).toEqual({});
  });
});

// I1 (revue r1) : en mode strict, un nom vu UNE fois (message 1) doit être
// masqué partout — autres mentions, autres messages, nom de famille seul.
describe("pseudonymizeMessages — mode strict : propagation des noms (I1)", () => {
  const FULL = "Maître Hortense Vaillancourt-Bérard";
  afterEach(() => {
    setGlinerDetector(null);
    vi.restoreAllMocks();
  });

  it("masque les composants du nom dans tous les messages, y compris là où GLiNER ne trouve rien", async () => {
    setGlinerDetector(fakePersonDetector(FULL));
    const texts = [
      `Rédige une lettre pour ${FULL} concernant le bail. Mme Vaillancourt a payé.`,
      "Et pour Vaillancourt, que conseilles-tu ? Écris aussi à Hortense et à Bérard.",
    ];
    const { masked, map } = await pseudonymizeMessages(texts, { requireGliner: true });
    for (const m of masked) {
      expect(m).not.toContain("Hortense");
      expect(m).not.toContain("Vaillancourt");
      expect(m).not.toContain("Bérard");
    }
    // civilités non masquées seules (elles ne sont pas des composants du nom)
    expect(masked[0]).toContain("Mme ");
    expect(Object.values(map)).not.toContain("Maître");
    expect(rehydrate(masked[0]!, map)).toBe(texts[0]);
    expect(rehydrate(masked[1]!, map)).toBe(texts[1]);
  });

  it("respecte les bornes de mot (un composant ne masque pas l'intérieur d'un autre mot)", async () => {
    setGlinerDetector(fakePersonDetector(FULL));
    const texts = [`Lettre pour ${FULL}.`, "Le quartier vaillancourtois et les Bérardines."];
    const { masked } = await pseudonymizeMessages(texts, { requireGliner: true });
    expect(masked[1]).toBe(texts[1]);
  });

  it("une même valeur garde un code unique dans toute la conversation", async () => {
    setGlinerDetector(fakePersonDetector(FULL));
    const { map } = await pseudonymizeMessages([`Pour ${FULL}.`, "Vaillancourt ?", "Vaillancourt !"], {
      requireGliner: true,
    });
    expect(Object.values(map).filter((v) => v === "Vaillancourt")).toHaveLength(1);
  });

  it("non strict (flag = \"0\") : pas de propagation inter-messages", async () => {
    process.env["PRAXIA_PREMIUM_REQUIRE_GLINER"] = "0";
    setGlinerDetector(fakePersonDetector(FULL));
    const second = "Et pour Vaillancourt, que conseilles-tu ?";
    const { masked } = await pseudonymizeMessages([`Lettre pour ${FULL}.`, second]);
    expect(masked[0]).not.toContain("Hortense");
    expect(masked[1]).toBe(second);
  });
});

// Ronde 2 : casse, forme Unicode, noms courts.
describe("pseudonymizeMessages — mode strict : casse, NFC, noms courts (R1, R4)", () => {
  afterEach(() => {
    setGlinerDetector(null);
    vi.restoreAllMocks();
  });

  it("R1 — un nom vu en MAJUSCULES est masqué aussi en Capitalisé ailleurs, sans masquer le mot commun en minuscules", async () => {
    setGlinerDetector(fakePersonDetector("Me Pierre VAILLANCOURT"));
    const texts = [
      "Courrier de Me Pierre VAILLANCOURT reçu ce matin.",
      "Mme Vaillancourt et Pierre ont répondu ; la pierre angulaire du dossier reste le bail.",
    ];
    const { masked, map } = await pseudonymizeMessages(texts, { requireGliner: true });
    for (const m of masked) {
      expect(m).not.toContain("VAILLANCOURT");
      expect(m).not.toContain("Vaillancourt");
      expect(m).not.toContain("Pierre");
    }
    expect(masked[1]).toContain("la pierre angulaire"); // pas de flag i
    expect(rehydrate(masked[1]!, map)).toBe(texts[1]);
  });

  it("R1 — un nom détecté en NFC est masqué dans un message écrit en NFD (et inversement)", async () => {
    const nfc = "Hortense Vaillancourt-Bérard".normalize("NFC");
    setGlinerDetector(fakePersonDetector(nfc));
    const texts = [`Lettre pour ${nfc}.`, `Réponse de Mme ${"Bérard".normalize("NFD")} attendue.`];
    expect(texts[1]).not.toBe(texts[1]!.normalize("NFC")); // garde-fou : le message 2 est bien en NFD
    const { masked } = await pseudonymizeMessages(texts, { requireGliner: true });
    for (const m of masked) {
      expect(m.normalize("NFC")).not.toContain("Bérard");
      expect(m.normalize("NFC")).not.toContain("Hortense");
    }
  });

  it("R4 — les composants capitalisés de 2 lettres (Li, Ng, Wu) sont propagés, pas les civilités ni les particules", async () => {
    setGlinerDetector(fakePersonDetector("Me Li Ng"));
    const texts = [
      "Rendez-vous avec Me Li Ng demain.",
      "Li a confirmé. Ng aussi. Le dossier De la Tour est clos, Me Dupont plaide.",
    ];
    const { masked } = await pseudonymizeMessages(texts, { requireGliner: true });
    expect(masked[1]).not.toMatch(/\bLi\b/u);
    expect(masked[1]).not.toMatch(/\bNg\b/u);
    expect(masked[1]).toContain("Le dossier De la Tour");
    // « Me » n'est pas propagé ; « Dupont » est masqué par la règle de civilité (S6b).
    expect(masked[1]).toMatch(/, Me ⟦E\d+_[0-9a-f]+⟧ plaide\.$/u);
  });

  it("R4 — une particule de 2 lettres dans un nom (« Le », « De ») n'est pas propagée seule", async () => {
    setGlinerDetector(fakePersonDetector("Jean Le Roux"));
    const texts = ["Lettre pour Jean Le Roux.", "Le bail est signé. Roux a payé."];
    const { masked } = await pseudonymizeMessages(texts, { requireGliner: true });
    expect(masked[1]).toMatch(/^Le bail est signé\./u);
    expect(masked[1]).not.toContain("Roux");
  });
});

describe("pseudonymizeMessages — mode strict : caractères de format (R5)", () => {
  afterEach(() => setGlinerDetector(null));

  it("« Hor\\u00ADtense Vaillancourt » détecté ⇒ « Hortense » masqué ailleurs, Cf hors noms conservés", async () => {
    setGlinerDetector(fakePersonDetector("Hor\u00ADtense Vaillancourt"));
    const texts = ["Lettre pour Hor\u00ADtense Vaillancourt.", "Hortense a\u200B répondu."];
    const { masked, map } = await pseudonymizeMessages(texts, { requireGliner: true });
    for (const m of masked) {
      expect(m.replace(/\p{Cf}/gu, "")).not.toContain("Hortense");
    }
    expect(masked[1]).toContain(" a\u200B répondu.");
    expect(rehydrate(masked[0]!, map)).toBe(texts[0]);
  });
});

// Ronde 3 (re-revue r2).
describe("pseudonymizeMessages — mode strict : ronde 3", () => {
  afterEach(() => setGlinerDetector(null));

  it("sur-masquage documenté : « Ma Lin » masque « Ma demande », « DE LA TOUR » masque « Tour »", async () => {
    setGlinerDetector(fakePersonDetector("Ma Lin"));
    let { masked } = await pseudonymizeMessages(["Pour Ma Lin.", "Ma demande est simple."], {
      requireGliner: true,
    });
    expect(masked[1]).not.toMatch(/^Ma /u);
    setGlinerDetector(fakePersonDetector("Paul DE LA TOUR"));
    ({ masked } = await pseudonymizeMessages(["Pour Paul DE LA TOUR.", "Vue sur La Tour Eiffel."], {
      requireGliner: true,
    }));
    expect(masked[1]).toMatch(/^Vue sur La ⟦E\d+_[0-9a-f]+⟧ Eiffel\.$/u);
  });

  it("suggestion — la passe 1 (détection) voit le texte en NFC : un nom écrit en NFD est détecté et masqué", async () => {
    const nfc = "Hortense Bérard".normalize("NFC");
    setGlinerDetector(fakePersonDetector(nfc)); // ne reconnaît que la forme NFC
    const text = `Lettre pour ${nfc.normalize("NFD")} demain.`;
    expect(text.includes(nfc)).toBe(false); // garde-fou : texte bien en NFD
    const { masked, map } = await pseudonymizeMessages([text], { requireGliner: true });
    expect(masked[0]!.normalize("NFC")).not.toContain("Bérard");
    expect(rehydrate(masked[0]!, map)).toBe(text); // octets d'origine (NFD) rendus
  });

  it("mineur — forme NFKC : un nom détecté avec ligatures (« Gri\uFB03n Du\uFB00y ») est masqué écrit sans", async () => {
    setGlinerDetector(fakePersonDetector("Gri\uFB03n Du\uFB00y"));
    const texts = ["Pour Gri\uFB03n Du\uFB00y.", "Griffin Duffy a appelé ; Duffy rappellera."];
    const { masked } = await pseudonymizeMessages(texts, { requireGliner: true });
    expect(masked[1]).not.toContain("Griffin");
    expect(masked[1]).not.toContain("Duffy");
  });

  it("mineur — les variantes de casse d'un même composant reçoivent le MÊME code (rehydrate : première forme)", async () => {
    setGlinerDetector(fakePersonDetector("Pierre VAILLANCOURT"));
    const texts = [
      "Courrier de Pierre VAILLANCOURT. Signé : VAILLANCOURT, Pierre.",
      "Mme Vaillancourt et PIERRE ont répondu.",
    ];
    const { masked, map } = await pseudonymizeMessages(texts, { requireGliner: true });
    const formsOf = (lower: string) =>
      Object.values(map).filter((v) => v.toLocaleLowerCase("fr") === lower);
    expect(formsOf("vaillancourt")).toEqual(["VAILLANCOURT"]);
    expect(formsOf("pierre")).toEqual(["Pierre"]);
    expect(rehydrate(masked[1]!, map)).toBe("Mme VAILLANCOURT et Pierre ont répondu.");
  });

  it("B1 — un nom détecté en minuscules est propagé en Capitalisé et MAJUSCULES, jamais en minuscules", async () => {
    setGlinerDetector(fakePersonDetector("pierre dupont"));
    const texts = [
      "note : pierre dupont a appelé.",
      "M. Dupont a signé. DUPONT confirme, Pierre aussi ; la pierre angulaire reste le bail.",
    ];
    const { masked } = await pseudonymizeMessages(texts, { requireGliner: true });
    expect(masked[0]).not.toContain("pierre dupont");
    expect(masked[1]).not.toContain("Dupont");
    expect(masked[1]).not.toContain("DUPONT");
    expect(masked[1]).not.toMatch(/Pierre/u);
    expect(masked[1]).toContain("la pierre angulaire");
  });

  it("I1 — Do, Ben, Al, Van, Da (vrais composants de nom) sont propagés seuls", async () => {
    for (const [full, short] of [
      ["Minh Do", "Do"],
      ["Ahmed Ben Salah", "Ben"],
      ["Omar Al Hassan", "Al"],
      ["Pieter Van Damme", "Van"],
      ["Rui Da Silva", "Da"],
    ] as const) {
      setGlinerDetector(fakePersonDetector(full));
      const texts = [`Dossier de ${full}.`, `Rappeler ${short} demain.`];
      const { masked } = await pseudonymizeMessages(texts, { requireGliner: true });
      expect(masked[1], short).not.toMatch(new RegExp(`\\b${short}\\b`, "u"));
    }
  });

  it("I1 — les mots-outils français (le, la, de, du, des, et…) restent exclus", async () => {
    setGlinerDetector(fakePersonDetector("Marie De La Fontaine Du Pont"));
    const texts = ["Pour Marie De La Fontaine Du Pont.", "De plus, la date et le lieu du rendez-vous."];
    const { masked } = await pseudonymizeMessages(texts, { requireGliner: true });
    expect(masked[1]).toBe(texts[1]);
  });

  it("B2 — U+200B séparateur : « M.\\u200BDupont et Jean\\u200BDupont » masqué dans un autre message", async () => {
    setGlinerDetector(fakePersonDetector("Hortense Dupont"));
    const texts = ["Pour Hortense Dupont.", "Vu M.\u200BDupont et Jean\u200BDupont hier."];
    const { masked } = await pseudonymizeMessages(texts, { requireGliner: true });
    expect(masked[1]).not.toContain("Dupont");
    expect(masked[1]).toMatch(/^Vu M\.\u200B⟦E\d+_[0-9a-f]+⟧ et Jean\u200B⟦E\d+_[0-9a-f]+⟧ hier\.$/u);
  });

  it("B2 — une valeur détectée qui contient U+200B propage ses composants dans un AUTRE message", async () => {
    setGlinerDetector(fakePersonDetector("Hortense\u200BVaillancourt"));
    const texts = ["Pour Hortense\u200BVaillancourt.", "Vaillancourt a répondu, Hortense aussi."];
    const { masked } = await pseudonymizeMessages(texts, { requireGliner: true });
    expect(masked[0]).not.toContain("Vaillancourt");
    expect(masked[1]).not.toContain("Vaillancourt");
    expect(masked[1]).not.toContain("Hortense");
  });

  it("Cf transparents : emoji composé, ZWNJ, LRM, RLM restent intacts ; nom coupé par un Cf masqué ; aller-retour exact", async () => {
    setGlinerDetector(fakePersonDetector("Hortense Vaillancourt"));
    const texts = [
      "Pour Hortense Vaillancourt.",
      "Bravo 👩\u200D⚖\uFE0F ! Hor\u00ADtense\u200C a\u200E répondu \u200Fà Vaillan\u2060court.",
    ];
    const { masked, map } = await pseudonymizeMessages(texts, { requireGliner: true });
    const m = masked[1]!;
    expect(m.replace(/\p{Cf}/gu, "")).not.toContain("Hortense");
    expect(m.replace(/\p{Cf}/gu, "")).not.toContain("Vaillancourt");
    expect(m).toContain("👩\u200D⚖\uFE0F");
    expect(m).toContain("\u200C a\u200E répondu \u200Fà ");
    expect(rehydrate(masked[0]!, map)).toBe(texts[0]);
  });
});

// Ronde 4 (re-revue r3).
describe("pseudonymizeMessages — mode strict : ronde 4", () => {
  afterEach(() => setGlinerDetector(null));

  it("mineur — ignorables hors Cf (U+034F CGJ, U+FE00 sélecteur de variante) transparents", async () => {
    setGlinerDetector(fakeStaticDetector(["Hortense Dupont"]));
    const { masked } = await pseudonymizeMessages(["Vu Du\u034Fpont et Dupon\uFE00t."], {
      requireGliner: true,
    });
    expect(masked[0]).toMatch(/^Vu ⟦E\d+_[0-9a-f]+⟧ et ⟦E\d+_[0-9a-f]+⟧\.$/u);
  });

  it("mineur — une marque combinante parasite après un nom ne fait pas rejeter la correspondance", async () => {
    setGlinerDetector(fakeStaticDetector(["Hortense Dupont"]));
    const { masked } = await pseudonymizeMessages(["Signé Dupont\u0301 hier, Dupontés non."], {
      requireGliner: true,
    });
    expect(masked[0]).toMatch(/^Signé ⟦E\d+_[0-9a-f]+⟧\u0301 hier, Dupontés non\.$/u);
  });

  it("mineur — codeKey en NFKC : « Gri\uFB03n » et « Griffin » reçoivent un seul code", async () => {
    setGlinerDetector(fakeStaticDetector(["Gri\uFB03n Duffy"]));
    const { masked } = await pseudonymizeMessages(["Note : Gri\uFB03n.", "Note : Griffin."], {
      requireGliner: true,
    });
    expect(codesIn(masked[0]!)).toHaveLength(1);
    expect(codesIn(masked[1]!)).toEqual(codesIn(masked[0]!));
  });

  it("mineur — bornes de mot sur un caractère astral (premier et dernier point de code)", async () => {
    const A = String.fromCodePoint(0x1d400); // 𝐀, lettre astrale (deux unités UTF-16)
    setGlinerDetector(fakeStaticDetector([`${A}lix Mart${A}`]));
    const text = `Vu ${A}lix et Mart${A}, pas Z${A}lix ni Mart${A}z.`;
    const { masked } = await pseudonymizeMessages([text], { requireGliner: true });
    expect(masked[0]).toMatch(
      new RegExp(`^Vu ⟦E\\d+_[0-9a-f]+⟧ et ⟦E\\d+_[0-9a-f]+⟧, pas Z${A}lix ni Mart${A}z\\.$`, "u"),
    );
  });

  it("I1 — texte ni NFC ni NFD (ê précomposé + U+0303) : garde-fou, remasquage en NFC, aucune fuite", async () => {
    setGlinerDetector(fakeStaticDetector(["Nguyễn Văn An", "Kim Lê"]));
    const text = "Client : Nguyê\u0303n Văn An, associé de Kim Lê.";
    expect(text).not.toBe(text.normalize("NFC")); // garde-fou : ni NFC…
    expect(text).not.toBe(text.normalize("NFD")); // … ni NFD
    const { masked } = await pseudonymizeMessages([text], { requireGliner: true });
    const out = masked[0]!.normalize("NFC");
    for (const w of ["Nguyễn", "Văn", "An,", "Kim", "Lê"]) expect(out).not.toContain(w);
  });

  it("I1 — singletons canoniques (K U+212A, Å U+212B, Ω U+2126) : aucune fuite", async () => {
    setGlinerDetector(fakeStaticDetector(["Karl Åberg", "Ωmar Nil"]));
    const text = "RDV : \u212Aarl \u212Bberg et \u2126mar Nil.";
    const { masked } = await pseudonymizeMessages([text], { requireGliner: true });
    const out = masked[0]!.normalize("NFC");
    for (const w of ["Karl", "Åberg", "Ωmar"]) expect(out).not.toContain(w);
  });

  it("I1 — PseudonymizationLeakError : l'index du message seulement, jamais le texte", () => {
    // Le cas CGJ qui la déclenchait est désormais remasqué (repli sans ignorables, ronde 5).
    const err = new PseudonymizationLeakError(3);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe("PseudonymizationLeakError");
    expect(err.messageIndex).toBe(3);
    expect(err.message).toMatch(/message 3 /u);
  });

  it("I2 — 500 entités dont 3 présentes : < 200 ms, résultat identique au masquage des seules présentes", async () => {
    const tag = (i: number) =>
      [26 * 26, 26, 1].map((d) => String.fromCharCode(97 + (Math.floor(i / d) % 26))).join("");
    const names = Array.from({ length: 500 }, (_, i) => `Zed${tag(i)} Qor${tag(i)}-Vel${tag(i)}`);
    const present = [names[7]!, names[250]!, names[499]!];
    const texts = [
      `Réunion avec ${present[0]} et ${present[1]}.`,
      `Qor${tag(250)} a répondu ; ${present[2]} aussi. Rien d'autre.`,
    ];
    const normalize = (ms: string[]) => {
      const order = new Map<string, number>();
      return ms.map((m) =>
        m.replace(/⟦E\d+_[0-9a-f]+⟧/gu, (c) => {
          if (!order.has(c)) order.set(c, order.size);
          return `<${order.get(c)}>`;
        }),
      );
    };

    setGlinerDetector(fakeStaticDetector(names));
    const t0 = performance.now();
    const all = await pseudonymizeMessages(texts, { requireGliner: true });
    const elapsed = performance.now() - t0;

    setGlinerDetector(fakeStaticDetector(present));
    const only = await pseudonymizeMessages(texts, { requireGliner: true });

    expect(normalize(all.masked)).toEqual(normalize(only.masked));
    for (const m of all.masked) expect(m).not.toMatch(/Zed|Qor|Vel/u);
    expect(elapsed).toBeLessThan(200);
  });

  it("mineur — casse interne mixte (« DuPont », « MacDonald ») masquée ; minuscules toujours en clair", async () => {
    setGlinerDetector(fakeStaticDetector(["Jean Dupont", "Ian MACDONALD"]));
    const { masked } = await pseudonymizeMessages(
      ["Vu M. DuPont et Mme MacDonald ; le dupont et la macdonald restent."],
      { requireGliner: true },
    );
    expect(masked[0]).toMatch(
      /^Vu M\. ⟦E\d+_[0-9a-f]+⟧ et Mme ⟦E\d+_[0-9a-f]+⟧ ; le dupont et la macdonald restent\.$/u,
    );
  });
});

// Ronde 5 (re-revue r4).
describe("pseudonymizeMessages — mode strict : ronde 5", () => {
  afterEach(() => setGlinerDetector(null));

  it.each([
    [["Paul Jean", "jean dupont"], "rdv avec paul jean dupont demain", ["jean", "dupont"]],
    [["Jean Pierre", "pierre martin"], "rdv avec jean pierre martin demain", ["pierre", "martin"]],
  ])(
    "I1 — une correspondance minuscule rejetée ne cache pas une forme exacte qui commence dedans (%j)",
    async (values, text, leaked) => {
      setGlinerDetector(fakeStaticDetector(values));
      const { masked } = await pseudonymizeMessages([text], { requireGliner: true });
      for (const w of leaked) expect(masked[0]).not.toContain(w);
      expect(masked[0]).toMatch(/^rdv avec \S+ ⟦E\d+_[0-9a-f]+⟧ demain$/u);
    },
  );

  // I2 : une petite regex par valeur, correspondances collectées, triées, sans chevauchement.
  const tag = (i: number) =>
    [26 * 26, 26, 1].map((d) => String.fromCharCode(97 + (Math.floor(i / d) % 26))).join("");
  const FILLER =
    "Le dossier a été transmis au greffe ; la partie adverse conteste les pièces produites. ";
  /** Codes renumérotés par ordre d'apparition (le sel et les numéros importent peu). */
  const renumber = (ms: readonly string[]) => {
    const order = new Map<string, number>();
    return ms.map((m) =>
      m.replace(/⟦E\d+_[0-9a-z]+⟧/gu, (c) => {
        if (!order.has(c)) order.set(c, order.size);
        return `<${order.get(c)}>`;
      }),
    );
  };
  /** Masquage attendu : nom complet d'abord, puis prénom ou nom seul ; un code par valeur. */
  const expected = (texts: readonly string[]) => {
    const codes = new Map<string, string>();
    return texts.map((t) =>
      t.replace(/Zed[a-z]{3} Qor[a-z]{3}|Zed[a-z]{3}|Qor[a-z]{3}/gu, (v) => {
        if (!codes.has(v)) codes.set(v, `⟦E${codes.size + 1}_ref⟧`);
        return codes.get(v)!;
      }),
    );
  };

  it("I2 — 20 messages × 10 noms distincts (200 entités) : < 1 s, résultat identique à l'attendu", async () => {
    const names = Array.from({ length: 200 }, (_, i) => `Zed${tag(i)} Qor${tag(i)}`);
    const texts = Array.from({ length: 20 }, (_, j) => {
      let t = "";
      for (let k = 0; k < 10; k++) {
        const i = j * 10 + k;
        t += `${FILLER}Rendez-vous avec ${names[i]}. ${FILLER.repeat(2)}Qor${tag(i)} confirme. `;
      }
      return t;
    });
    expect(texts[0]!.length).toBeGreaterThan(2500);
    setGlinerDetector(fakeStaticDetector(names));
    const t0 = performance.now();
    const { masked } = await pseudonymizeMessages(texts, { requireGliner: true });
    const elapsed = performance.now() - t0;
    expect(renumber(masked)).toEqual(renumber(expected(texts)));
    expect(elapsed).toBeLessThan(1000);
  }, 10_000);

  /** Un message de `size` caractères qui cite 50 noms, en boucle. */
  const longMessage = (size: number) => {
    const names = Array.from({ length: 50 }, (_, i) => `Zed${tag(i * 7)} Qor${tag(i * 7)}`);
    let text = "";
    for (let r = 0; text.length < size; r++) {
      const i = (r * 7) % 50;
      text += `${FILLER.repeat(4)}${names[i]} ; Zed${tag(i * 7)} et Qor${tag(i * 7)}. `;
    }
    return { names, text };
  };

  // Depuis #376, une estimation GLiNER au-delà du plafond de 120 s est refusée tout de suite :
  // 200 Ko n'est plus masqué mais refusé (rien ne part). Le contrôle de vitesse et d'exactitude
  // porte donc sur un message long qui reste sous le plafond.
  it("I2 — un message de 200 Ko : refusé tout de suite (plafond 120 s), rien ne part", async () => {
    const { names, text } = longMessage(200_000);
    const inner = fakeStaticDetector(names);
    let calls = 0;
    setGlinerDetector({ detect: (t, th) => ((calls += 1), inner.detect(t, th)) });
    const t0 = performance.now();
    await expect(pseudonymizeMessages([text], { requireGliner: true })).rejects.toBeInstanceOf(PseudonymizationTimeoutError);
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(calls).toBe(0);
  });

  // 40 Ko : environ 85 s estimées pour un plafond de 120 s, marge confortable si les constantes bougent.
  it("I2 — un message de 40 Ko avec 50 noms : < 1 s, résultat identique à l'attendu", async () => {
    const { names, text } = longMessage(40_000);
    setGlinerDetector(fakeStaticDetector(names));
    const t0 = performance.now();
    const { masked } = await pseudonymizeMessages([text], { requireGliner: true });
    const elapsed = performance.now() - t0;
    expect(renumber(masked)).toEqual(renumber(expected([text])));
    expect(elapsed).toBeLessThan(1000);
  }, 10_000);

  it.each([
    [["Moses Levi"], "Vu Moſes hier, et MOſES.", /^Vu ⟦E\d+_[0-9a-f]+⟧ hier, et ⟦E\d+_[0-9a-f]+⟧\.$/u],
    [["Μάριος"], "ΜΆΡΙΟΣ.Ε", /^⟦E\d+_[0-9a-f]+⟧\.Ε$/u],
  ])(
    "mineur — préfiltre : le squelette plie la casse comme la regex (ſ, sigma final…) %j",
    async (values, text, want) => {
      setGlinerDetector(fakeStaticDetector(values));
      const { masked } = await pseudonymizeMessages([text], { requireGliner: true });
      expect(masked[0]).toMatch(want);
    },
  );

  it("mineur — repli : ignorables retirés avant NFC (CGJ entre ê et le tilde) ⇒ masqué, pas de rejet", async () => {
    setGlinerDetector(fakeStaticDetector(["Nguyễn Văn An"]));
    // ê précomposé + CGJ + tilde : le CGJ bloque la composition NFC, le texte s'affiche « Nguyễn ».
    const text = "Client : Nguyê\u034F\u0303n.";
    const { masked } = await pseudonymizeMessages([text], { requireGliner: true });
    expect(masked[0]).toMatch(/^Client : ⟦E\d+_[0-9a-f]+⟧\.$/u);
  });

  it("mineur — un essai rejeté par le garde-fou ne réserve aucun code (carte sans trou ni forme non NFC)", async () => {
    setGlinerDetector(fakeStaticDetector(["Nguyễn Văn An", "Kim Lê"]));
    const text = "Client : Nguyê\u0303n Văn An, associé de Kim Lê.";
    const { masked, map } = await pseudonymizeMessages([text], { requireGliner: true });
    const used = [...new Set(codesIn(masked[0]!))];
    expect(Object.keys(map).sort()).toEqual([...used].sort());
    const numbers = Object.keys(map)
      .map((c) => Number(/E(\d+)_/u.exec(c)![1]))
      .sort((x, y) => x - y);
    expect(numbers).toEqual(numbers.map((_, i) => i + 1));
    for (const v of Object.values(map)) expect(v).toBe(v.normalize("NFC"));
    expect(rehydrate(masked[0]!, map)).toBe(text.normalize("NFC"));
  });
});
