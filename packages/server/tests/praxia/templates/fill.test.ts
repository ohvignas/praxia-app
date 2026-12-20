import { describe, expect, it } from "vitest";

import { BUILTIN_TEMPLATES } from "../../../src/api/v1/praxia/templates/builtins.js";
import { fillTemplate, TEMPLATE_FIELDS } from "../../../src/api/v1/praxia/templates/fill.js";

describe("fillTemplate", () => {
  it("remplace le champ connu et signale le champ vide", () => {
    expect(fillTemplate("Madame {{client.nom}}, {{partie_adverse}}", { "client.nom": "Durand" })).toEqual({
      text: "Madame Durand, [à compléter : partie adverse]",
      missing: ["partie_adverse"],
    });
  });

  it("une valeur vide ou faite d'espaces compte comme manquante", () => {
    const r = fillTemplate("{{client.nom}}|{{cabinet.nom}}", { "client.nom": "   ", "cabinet.nom": "" });
    expect(r.text).toBe("[à compléter : nom du client]|[à compléter : nom du cabinet]");
    expect(r.missing).toEqual(["client.nom", "cabinet.nom"]);
  });

  it("un champ répété n'est listé qu'une fois, dans l'ordre de première apparition", () => {
    const r = fillTemplate("{{partie_adverse}} {{avocat_adverse}} {{partie_adverse}}", {});
    expect(r.missing).toEqual(["partie_adverse", "avocat_adverse"]);
    expect(r.text.match(/\[à compléter : partie adverse\]/g)).toHaveLength(2);
  });

  it("laisse un {{inconnu}} tel quel, sans le lister", () => {
    const r = fillTemplate("A {{inconnu}} B {{client.nom}}", { "client.nom": "Durand" });
    expect(r).toEqual({ text: "A {{inconnu}} B Durand", missing: [] });
  });

  it("tolère des espaces dans les accolades", () => {
    expect(fillTemplate("{{ client.nom }}", { "client.nom": "Durand" }).text).toBe("Durand");
  });

  it("ne réinterprète pas une valeur qui contient des accolades ni des $", () => {
    const r = fillTemplate("{{client.nom}} / {{partie_adverse}}", { "client.nom": "{{partie_adverse}} $& $1", partie_adverse: "Martin" });
    expect(r.text).toBe("{{partie_adverse}} $& $1 / Martin");
    expect(r.missing).toEqual([]);
  });

  it("un texte sans champ reste identique", () => {
    expect(fillTemplate("Bonjour.", {})).toEqual({ text: "Bonjour.", missing: [] });
  });
});

describe("modèles intégrés", () => {
  const names = BUILTIN_TEMPLATES.map((t) => t.name);

  it("quatre modèles, dont le nom est celui du brief", () => {
    expect(names).toEqual([
      "Courrier au client",
      "Mise en demeure (trame)",
      "Lettre à un confrère",
      "Convention d'honoraires (trame)",
    ]);
  });

  it("la trame de convention utilise les champs d'honoraires, sans titre dupliqué", () => {
    const convention = BUILTIN_TEMPLATES.find((t) => t.name === "Convention d'honoraires (trame)")!;
    for (const f of ["honoraires.mode", "honoraires.taux_horaire", "honoraires.forfait", "honoraires.resultat"]) {
      expect(TEMPLATE_FIELDS as readonly string[]).toContain(f);
      expect(convention.body).toContain(`{{${f}}}`);
    }
    expect(convention.body).not.toContain("CONVENTION D'HONORAIRES");
  });

  it("n'utilisent que des champs connus", () => {
    for (const t of BUILTIN_TEMPLATES) {
      for (const m of t.body.matchAll(/\{\{\s*([^{}]*?)\s*\}\}/g)) {
        expect(TEMPLATE_FIELDS as readonly string[]).toContain(m[1]);
      }
    }
  });

  it("structure seule : ni chiffre, ni montant, ni référence à un article ou à un code", () => {
    for (const t of BUILTIN_TEMPLATES) {
      const withoutFields = t.body.replace(/\{\{[^{}]*\}\}/g, "");
      expect(withoutFields, t.name).not.toMatch(/\d/);
      expect(withoutFields, t.name).not.toMatch(/€|euros?|\barticle\b|\bcode\b/i);
    }
  });

  it("lot 2 : le repère nomme le champ en français, jamais par son nom technique", () => {
    const all = fillTemplate(TEMPLATE_FIELDS.map((f) => `{{${f}}}`).join("|"), {});
    expect(all.text).toBe(
      [
        "date du jour",
        "nom du cabinet",
        "nom du client",
        "adresse du client",
        "référence de l'affaire",
        "objet de l'affaire",
        "juridiction",
        "partie adverse",
        "avocat adverse",
        "mode d'honoraires",
        "taux horaire",
        "forfait",
        "honoraire de résultat",
      ]
        .map((label) => `[à compléter : ${label}]`)
        .join("|"),
    );
    expect(all.text).not.toMatch(/[._]/);
  });
});
