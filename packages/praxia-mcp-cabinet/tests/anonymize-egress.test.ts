import { describe, expect, it } from "vitest";
import { anonymizeCabinetPayload } from "../src/anonymize-egress.js";

describe("anonymizeCabinetPayload", () => {
  it("redacte les emails et noms dans un objet client", () => {
    const out = anonymizeCabinetPayload({
      name: "Société Bernard SARL",
      contact: "contact@bernard-sarl.fr",
      emails: ["contact@bernard-sarl.fr"],
    }) as { name: string; contact: string; emails: string[] };

    expect(out.contact).toContain("[email");
    expect(out.emails[0]).toContain("[email");
    expect(out.contact).not.toContain("bernard-sarl.fr");
  });

  it("traverse les tableaux et objets imbriqués", () => {
    const out = anonymizeCabinetPayload({
      affaires: [{ client_name: "M. Dupont", matter: "Litige avec M. Dupont" }],
    }) as { affaires: Array<{ client_name: string; matter: string }> };

    expect(out.affaires[0]!.client_name).toContain("[personne");
    expect(out.affaires[0]!.matter).toContain("[personne");
    expect(out.affaires[0]!.matter).not.toContain("Dupont");
  });

  it("laisse les nombres et booléens inchangés", () => {
    expect(anonymizeCabinetPayload(42)).toBe(42);
    expect(anonymizeCabinetPayload(true)).toBe(true);
  });

  it("redacte un nom titré Me. / Me", () => {
    const me = anonymizeCabinetPayload("Me Dupont a comparu.") as string;
    const meDot = anonymizeCabinetPayload("Me. Dupont a comparu.") as string;

    expect(me).toContain("[personne");
    expect(me).not.toContain("Dupont");
    expect(meDot).toContain("[personne");
    expect(meDot).not.toContain("Dupont");
  });

  it("redacte un nom titré Maître (prénom composé + particule)", () => {
    const out = anonymizeCabinetPayload("Maître Jean-Pierre de La Tour.") as string;

    expect(out).toContain("[personne");
    expect(out).not.toContain("Jean-Pierre");
    expect(out).not.toContain("Maître");
  });
});
