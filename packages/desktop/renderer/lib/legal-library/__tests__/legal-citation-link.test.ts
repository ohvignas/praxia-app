import { describe, it, expect } from "vitest";
import {
  buildPraxiaLegalHref,
  buildLegalCitationSearchQuery,
  normalizeArticleRef,
  parseArticleQuery,
  parseOfficialCitation,
  parsePraxiaLegalHref,
  isCitedArticle,
  resolveCodeTitleCandidates,
  KNOWN_CODE_TITLES,
} from "../legal-citation-link";
import { readLegalCitations } from "../legal-citation-reader";
import { libraryArticleFromParam, libraryArticlePath, officialArticleLink, parseArticleLink } from "../remark-legal-citations";

/** Premier article que la phrase permet d'ouvrir, ou `null`. */
const article = (text: string) => readLegalCitations(text).find((r) => r.article)?.article ?? null;
const ref = (text: string) => article(text)?.articleRef ?? null;
const query = (text: string) => {
  const a = article(text);
  return a && buildLegalCitationSearchQuery(a.codeTitle, a.articleRef);
};
const statuses = (text: string, context = "") => readLegalCitations(text, context).map((r) => r.status);

describe("legal-citation-link", () => {
  it("parse une citation « Code de commerce, art. L145-46-1 »", () => {
    expect(readLegalCitations("Code de commerce, art. L145-46-1")).toEqual([
      { start: 0, end: 32, status: "open", article: { codeTitle: "Code de commerce", articleRef: "L145-46-1" } },
    ]);
  });

  it("parse une citation avec point médian (format pack)", () => {
    expect(article("Code de commerce · Article L145-9")).toEqual({ codeTitle: "Code de commerce", articleRef: "L145-9" });
  });

  it("normalise les espaces et points dans le numéro d'article", () => {
    expect(normalizeArticleRef("L. 1234-1")).toBe("L1234-1");
    expect(normalizeArticleRef("R254-7")).toBe("R254-7");
  });

  it("round-trip href praxia-legal", () => {
    const href = buildPraxiaLegalHref("Code de commerce", "L641-12");
    expect(href.startsWith("#praxia-legal/")).toBe(true);
    expect(parsePraxiaLegalHref(href)).toEqual({
      codeTitle: "Code de commerce",
      articleRef: "L641-12",
    });
    expect(buildLegalCitationSearchQuery("Code de commerce", "L641-12")).toBe(
      "article L641-12 du Code de commerce",
    );
  });

  it("alias baux commerciaux → Code de commerce", () => {
    expect(resolveCodeTitleCandidates("Code des baux commerciaux")).toEqual([
      "Code des baux commerciaux",
      "Code de commerce",
    ]);
  });
});

describe("références d'articles : liste fermée des codes (revue #629)", () => {
  it("phrase avec un nom : rien n'est reconnu, aucun texte libre ne devient une référence", () => {
    expect(readLegalCitations("Le Code du travail protège Monsieur Durand contre ce licenciement article L1235-3")).toEqual([]);
  });

  it("« loi » au milieu d'un mot (« emploi ») n'ouvre jamais une référence", () => {
    expect(readLegalCitations("l'emploi du salarié Martin art. L1235-3")).toEqual([]);
  });

  it("titre hors de la liste fermée : pas de référence", () => {
    expect(article("Code Durand et Martin, art. L1235-3")).toBeNull();
    expect(article("Loi Durand, art. 3")).toBeNull();
  });

  it("titre précédé d'un mot collé (« xCode du travail ») : pas de référence", () => {
    expect(article("CodeCode du travail, art. L1235-3")).toBeNull();
  });

  it("le titre est rendu sous sa forme officielle, la casse et l'apostrophe du texte ne comptent pas", () => {
    expect(article("code du travail, art. L1235-3")?.codeTitle).toBe("Code du travail");
    expect(article("Code de l’environnement, art. L110-1")?.codeTitle).toBe("Code de l'environnement");
  });
});

describe("requête de la bibliothèque : seulement le code reconnu et le numéro", () => {
  it("noms autour d'une vraie référence : la requête ne garde que le code et l'article", () => {
    expect(query("Monsieur Durand invoque le Code du travail, art. L1235-3 contre son employeur Martin")).toBe(
      "article L1235-3 du Code du travail",
    );
  });

  it("référence illisible : aucune requête (jamais le texte brut)", () => {
    expect(query("Le Code du travail protège Monsieur Durand contre ce licenciement article L1235-3")).toBeNull();
    expect(query("l'emploi du salarié Martin art. L1235-3")).toBeNull();
    expect(libraryArticleFromParam("Monsieur Durand, Code du travail, art. L1235-3")).toBeUndefined();
    expect(libraryArticlePath("l'emploi du salarié Martin art. L1235-3")).toBeNull();
  });

  it("la requête ne dépasse jamais 120 caractères", () => {
    for (const title of KNOWN_CODE_TITLES) {
      const q = query(`${title}, art. L1234-56-78-90`);
      expect(q).not.toBeNull();
      expect(q!.length).toBeLessThanOrEqual(120);
    }
  });

  it("ancienne forme « Code du travail L1235-3 » (adresse déjà enregistrée) : encore lue, envoyée sous la nouvelle", () => {
    expect(libraryArticleFromParam("Code du travail L1235-3")).toBe("article L1235-3 du Code du travail");
  });
});

describe("formats de références", () => {
  it("« article 1240 du code civil » et « Code civil, art. 1240 » (numéro sans lettre)", () => {
    expect(query("Selon l'article 1240 du code civil, tout fait")).toBe("article 1240 du Code civil");
    expect(query("Code civil, art. 1240")).toBe("article 1240 du Code civil");
    expect(query("l'art. L1235-3 du Code du travail")).toBe("article L1235-3 du Code du travail");
  });

  it("« L1235-3 2° » : le 2° n'est pas collé au numéro", () => {
    expect(ref("Code du travail, art. L1235-3 2°")).toBe("L1235-3");
  });

  it("L145-9, L145-90 et L145-9-1 restent distincts", () => {
    expect(ref("Code de commerce, art. L145-9")).toBe("L145-9");
    expect(ref("Code de commerce, art. L145-90")).toBe("L145-90");
    expect(ref("Code de commerce, art. L145-9-1")).toBe("L145-9-1");
  });

  it.each([
    "Code du travail, art. L1235-3 à L1235-5",
    "Code du travail, art. L1235-3 et L1235-5",
    "Code du travail, art. L1235-3, L1235-4 et L1235-5",
    "articles L1235-3 à L1235-5 du Code du travail",
    "articles L1235-3 et L1235-5 du Code du travail",
    "articles L1235-3 et suivants du Code du travail",
    "Code du travail, art. L1235-3 et s.",
  ])("plusieurs articles « %s » : le premier s'ouvre, et c'est signalé", (text) => {
    expect(readLegalCitations(text)).toMatchObject([{ status: "open", article: { articleRef: "L1235-3" }, first: true }]);
  });

  it.each([
    ["Les vices cachés relèvent des articles 1641 et suivants du Code civil.", "1641"],
    ["Le Code des assurances (art. L113-1) exclut la garantie.", "L113-1"],
    ["Code civil — art. 544 : la propriété", "544"],
    ["Aujourd'hui, l'article 1240 du Code civil fixe la règle.", "1240"],
    ["Ouvrez l'article 1217 du Code civil : il liste les remèdes.", "1217"],
  ])("tournure courante « %s » → %s", (text, want) => expect(ref(text)).toBe(want));

  it("les deux ordres : « article N du Code X » l'emporte sur « Code Y, article N »", () => {
    expect(query("Vu le Code civil, article 700 du Code de procédure civile")).toBe("article 700 du Code de procédure civile");
    expect(readLegalCitations("Code civil, article 3 de la loi du 6 juillet 1989").some((r) => r.article)).toBe(false);
    // Le code suit l'article : « Code du travail, art. 9 » n'est écrit nulle part.
    expect(readLegalCitations("art. L1235-3, Code du travail, art. 9, Code civil").some((r) => r.article)).toBe(false);
  });

  it.each([
    ["Code général des impôts, art. 39-1-5°", "39"],
    ["Code général des impôts, art. 209 I", "209"],
    ["Code général des impôts, art. 209 V", "209"],
    ["Code général des impôts, art. 209 VI", "209"],
    ["Code du travail, art. L1235-3-1, 2°", "L1235-3-1"],
  ])("subdivision « %s » → %s", (text, want) => expect(ref(text)).toBe(want));
});

describe("aller-retour de la requête (adresse de la bibliothèque)", () => {
  it("toute requête construite se relit à l'identique, numéro sans lettre compris", () => {
    for (const citation of ["Code civil, art. 1240", "Code du travail, art. L1235-3", "article 9 du Code de procédure civile"]) {
      const q = query(citation)!;
      expect(libraryArticleFromParam(q)).toBe(q);
    }
  });

  it("dans le texte d'une réponse, un code suivi d'un nombre n'est pas une référence (« Code du travail 2016 »)", () => {
    expect(readLegalCitations("La réforme du Code du travail 2016 a changé la règle.")).toEqual([]);
  });
});

describe("numéro d'article borné (revue #629)", () => {
  it("50 chiffres : aucune référence reconnue, aucune requête", () => {
    const fifty = "1".repeat(50);
    expect(article(`Code civil, art. ${fifty}`)).toBeNull();
    expect(statuses(`Voir Code civil, art. ${fifty}.`)).toEqual(["check"]);
    expect(libraryArticleFromParam(`Code civil ${fifty}`)).toBeUndefined();
    expect(libraryArticlePath(`Code civil, art. L${fifty}`)).toBeNull();
  });

  it("groupes trop longs ou trop nombreux : refusés ; formes réelles acceptées (préfixe L, R, D ou A)", () => {
    expect(article("Code civil, art. 123456")).toBeNull();
    expect(article("Code du travail, art. L1234-12345")).toBeNull();
    expect(article("Code du travail, art. L1-2-3-4-5-6")).toBeNull();
    expect(ref("Code du travail, art. L1-2-3-4-5")).toBe("L1-2-3-4-5");
    expect(ref("Code civil, art. 1240")).toBe("1240");
    expect(ref("Code de commerce, art. A. 123-4")).toBe("A123-4");
  });
});

describe("numéros à suffixe : jamais tronqués (« 289 A » n'est pas « 289 »)", () => {
  it.each([
    ["Code général des impôts, art. 289 A", "289 A"],
    ["article 199 undecies B du Code général des impôts", "199 undecies B"],
    ["Code général des impôts, art. 244 quater X", "244 quater X"],
    ["Code général des impôts, art. 1649 quater-0 B bis", "1649 quater-0 B bis"],
    ["article 150 VI du Code général des impôts", "150 VI"],
    ["Livre des procédures fiscales, art. L. 16 B", "L16 B"],
    ["Code de l'urbanisme, art. R.* 600-2", "R600-2"],
  ])("« %s » → %s", (citation, want) => {
    expect(ref(citation)).toBe(want);
    const q = query(citation)!;
    expect(libraryArticleFromParam(q)).toBe(q);
  });

  it("le texte qui suit le numéro n'est pas un suffixe", () => {
    expect(ref("Code civil, art. 9 a été modifié")).toBeNull();
    expect(ref("Code civil, art. 1240 C'est la règle")).toBeNull();
    // Hors codes fiscaux, un chiffre romain désigne un paragraphe de l'article.
    expect(ref("Code de commerce, art. L441-10 II")).toBe("L441-10");
  });

  it("annexe ou texte voisin : pas de référence au code principal", () => {
    expect(article("article 38 du Code général des impôts, annexe III")).toBeNull();
    expect(article("article L122-4 du Code du travail ancien")).toBeNull();
    expect(article("article 5 du Code du travail maritime")).toBeNull();
  });

  it("fin de phrase après le code : l'article suivant ne lui est pas rattaché", () => {
    expect(article("Voir le Code du travail. Article 9 du contrat.")).toBeNull();
  });
});

describe("isCitedArticle : même code et même numéro, sinon non", () => {
  it.each([
    ["Code du travail, art. L1234-1", "Code du travail, art. L1234-1"],
    ["Code de commerce, art. L145-9", "Code de commerce · Article L145-9 (abrogé à compter du 2020-01-01)"],
    // Intitulés réels du serveur juridique.
    ["Code de la route, art. L121-3", "Code de la route., art. L121-3"],
    ["Code général des impôts, art. 289 A", "Code général des impôts, CGI., art. 289 A (abrogé à compter du 2222-02-22)"],
    ["Code forestier, art. L121-1", "Code forestier (nouveau), art. L121-1"],
    ["Code de l'urbanisme, art. R600-2", "Code de l'urbanisme, art. R*600-2"],
  ])("%s ↔ %s", (cited, hit) => expect(isCitedArticle(hit, article(cited)!)).toBe(true));

  it.each([
    ["Code du travail, art. L1234-1", "Code du travail, art. L1234-10"],
    ["Code du travail, art. L1234-1", "Code du travail, art. L1234-1-1"],
    ["Code du travail, art. L1234-1", "Code du travail, art. R1234-1"],
    ["Code du travail, art. L2123-1", "Code de la santé publique, art. L2123-1"],
    ["Code civil, art. 123-4", "Code civil, art. L123-4"],
    ["Code du travail, art. 5", "Code du travail maritime, art. 5"],
    ["Code général des impôts, art. 289", "Code général des impôts, CGI., art. 289 A"],
    ["Code général des impôts, art. 38", "Code général des impôts, annexe III, art. 38"],
    ["Code de commerce, art. L441-10", "Code de commerce, art. L441-10 II"],
    ["Code civil, art. 1382", "Code civil, art. 1382 ancien"],
    ["Code civil, art. 1382", "ancien Code civil, art. 1382"],
    ["Code civil, art. 1240", "cc, civ2, 2022-01-20, 20-14.537 (Code civil, art. 1240)"],
  ])("%s ≠ %s", (cited, hit) => expect(isCitedArticle(hit, article(cited)!)).toBe(false));
});

// Relecture indépendante de #704 : en cas de doute, rien ne s'ouvre ; un bout de numéro n'est jamais abandonné.
describe("tirets typographiques : le numéro entier", () => {
  it.each(["\u2010", "\u2011", "\u2013", "\u2212"])("« 1231%s1 » → 1231-1", (dash) => {
    expect(query(`Code civil, art. 1231${dash}1`)).toBe("article 1231-1 du Code civil");
    expect(query(`article L. 1235${dash}3${dash}1 du Code du travail`)).toBe("article L1235-3-1 du Code du travail");
    expect(query(`Code général des impôts, art. 1649 quater${dash}0 B bis`)).toBe("article 1649 quater-0 B bis du Code général des impôts");
    expect(isCitedArticle(`Code civil, art. 1231${dash}1`, { codeTitle: "Code civil", articleRef: "1231" })).toBe(false);
  });

  it.each(["1231 - 1", "1231- 1", "1231.1", "1231/1", "1231\u2060-1", "1231\u00ad-1", "1231-1 2", "L1235-3\u2013L1235-5"])(
    "« %s » : numéro douteux, rien",
    (num) => expect(query(`Code civil, art. ${num}`)).toBeNull(),
  );

  it("un tiret de ponctuation n'est pas un numéro", () => {
    expect(query("Code civil, art. 1240 \u2013 responsabilité")).toBe("article 1240 du Code civil");
  });
});

describe("suffixes longs et espaces typographiques", () => {
  it.each([
    ["235 ter ZD", "235 ter ZD"],
    ["289\u2009A", "289 A"],
    ["289\u00a0A", "289 A"],
    ["235\u202fter\u2009ZD", "235 ter ZD"],
    ["235 TER ZD", "235 ter ZD"],
    ["150 VB", "150 VB"],
    ["235 ter ZD. Le taux", "235 ter ZD"],
    ["289 A.", "289 A"],
  ])("CGI « %s » → %s", (num, want) => {
    const q = query(`Code général des impôts, art. ${num}`);
    expect(q).toBe(`article ${want} du Code général des impôts`);
    expect(libraryArticleFromParam(q)).toBe(q);
  });

  it("article abrogé, hors de la liste officielle (« 235 ter ZCA ») : rien, surtout pas 235 ter", () => {
    expect(article("Code général des impôts, art. 235 ter ZCA")).toBeNull();
  });

  it("« 235 ter ZCA » n'est pas accepté pour 235 ter, ni l'inverse", () => {
    const cgi = "Code général des impôts";
    expect(isCitedArticle(`${cgi}, CGI., art. 235 ter ZCA`, { codeTitle: cgi, articleRef: "235 ter" })).toBe(false);
    expect(isCitedArticle(`${cgi}, CGI., art. 235 ter`, { codeTitle: cgi, articleRef: "235 ter ZCA" })).toBe(false);
    expect(isCitedArticle(`${cgi}, CGI., art. 235 ter ZCA`, { codeTitle: cgi, articleRef: "235 ter ZCA" })).toBe(true);
  });

  it.each(["289 ABC", "289 quadragies", "289\nA", "289 A/B", "289 A-B", "244 quater M. Le crédit", "235 ter ABC", "1649 quater B/C"])("suite non comprise « %s » : rien", (num) =>
    expect(query(`Code général des impôts, art. ${num}`)).toBeNull(),
  );

  it("annexe du code : un autre texte", () => {
    expect(query("Code général des impôts, art. 38 quinquies, annexe III")).toBeNull();
    expect(query("annexe III au Code général des impôts, art. 38")).toBeNull();
  });
});

describe("suffixe en minuscule : jamais perdu", () => {
  it.each(["210 b prévoit un régime", "787 b ouvre droit", "199 undecies b ouvre droit"])("CGI « %s » : jamais l'article sans sa lettre", (num) => {
    const base = num.startsWith("199") ? "199 undecies" : num.split(" ")[0]!;
    for (const text of [`Code général des impôts, art. ${num}`, `article ${num.split(/ (?:prévoit|ouvre)/)[0]!} du Code général des impôts ouvre droit`]) {
      expect([`${base} B`, null]).toContain(ref(text));
    }
  });
});

describe("autre version : rien ne s'ouvre, et la mention ne dit que ce qui est sûr", () => {
  it.each([
    "Code civil, art. 1382 ancien",
    "Code civil, art. 1382 (ancien)",
    "Code civil, art. 1382 [ancien]",
    "Code civil, art. 1382 anc.",
    "l'ancien article 1382 du Code civil",
    "l'Ancien article 1382 du Code civil",
    "l'ex-article 1382 du Code civil",
    "l'ancienne rédaction de l'article 1382 du Code civil",
    "la rédaction antérieure de l'article 1382 du Code civil",
    "l'article 1382 du Code civil ancien",
    "l'article 1382 (ancien) du Code civil",
    "ancien Code du travail, art. L122-4",
    "Code civil, art. 1382, devenu 1240",
    "Code civil, art. 1382 dans l'ancienne rédaction",
    "Code civil, art. 1382, version ancienne",
    "Code civil, art. 1147, dans sa rédaction antérieure à l'ordonnance du 10 février 2016",
  ])("le texte se dit ancien « %s »", (text) => expect(statuses(text)).toEqual(["former"]));

  it.each([
    "Avant la réforme de 2016, l'article 1382 du Code civil fondait cette action",
    "Code civil, art. 1382 (désormais 1240)",
    "Code civil, art. 1382 (nouvel article 1240)",
    "Code civil, art. 1382, remplacé par l'article 1240",
    "Code civil, art. 1382 (abrogé)",
    "Code civil, art. 1382, en vigueur jusqu'au 30 septembre 2016",
    "l'article 1147 du Code civil, dans sa version applicable au litige",
    "l'article 1147 du Code civil alors en vigueur",
    "article L1235-3 du Code du travail, dans sa rédaction issue de la loi n° 2018-217",
    "Code civil, art. 1382. Ce texte est abrogé.",
  ])("version à vérifier « %s »", (text) => expect(statuses(text)).toEqual(["version"]));

  it.each(["Code du travail (ancien), art. L122-4", "Code civil, ancien art. 1382", "l'article 1382 de l'ancien Code civil"])("« %s » : rien ne s'ouvre", (text) =>
    expect(article(text)).toBeNull(),
  );

  it("le titre ou la phrase qui introduit le bloc compte aussi", () => {
    expect(statuses("Code civil, art. 1382", "Textes abrogés")).toEqual(["version"]);
    expect(statuses("Code civil, art. 1382", "Droit belge")).toEqual(["check"]);
    expect(statuses("Code civil, art. 1382", "Textes utiles")).toEqual(["open"]);
  });

  it.each([
    ["Code civil, art. 1240 (ancien 1382)", "1240"],
    ["Code civil, art. 1240, ancien article 1382", "1240"],
    ["l'article 1240 du Code civil (ancien article 1382)", "1240"],
    ["selon l'ancienneté, Code civil, art. 1240", "1240"],
    ["Code civil, art. 1240", "1240"],
    ["Code civil, art. 1240, dans sa rédaction actuelle", "1240"],
  ])("numéro actuel : « %s » → %s", (text, want) => expect(ref(text)).toBe(want));
});

describe("autre droit", () => {
  it.each([
    "l'article 1382 du Code civil belge",
    "l'article 1382 du Code civil luxembourgeois",
    "l'article 1457 du Code civil du Québec",
    "l'article 41 du Code pénal suisse",
    "l'article 5 du Code des douanes de l'Union",
    "l'article 5 du Code du travail de Mayotte",
    "Au Vanuatu, l'article 5 du Code civil prévoit un délai",
    "En droit burkinabè, l'article 5 du Code civil prévoit un délai",
    "Code général des impôts, art. 38, ann. III",
  ])("« %s » : référence à vérifier", (text) => expect(statuses(text)).toEqual(["check"]));
});

describe("subdivision ou nom de personne après le numéro", () => {
  it.each([
    ["Code général des impôts, art. 209 II", "209"],
    ["Code général des impôts, art. 209-0 B III", "209-0 B"],
    ["Code général des impôts, art. 209 IV bis", "209"],
    ["Code de commerce, art. L441-10 II bis", "L441-10"],
    ["Code de l'énergie, art. L. 100-1 A", "L100-1 A"],
    ["Code des douanes, art. 215 bis", "215 bis"],
    ["article L. 16 B du Livre des procédures fiscales", "L16 B"],
    ["article 999 Z du Code des douanes", "999 Z"],
  ])("« %s » → %s", (text, want) => expect(ref(text)).toBe(want));

  // L'article 209 B existe, 209 D aussi peut-être : la suite doit montrer que la lettre n'est pas une personne.
  it.each([
    "Code du travail, art. L1235-3 A contre la société B",
    "Code du travail, art. L1235-3\nB, salarié",
    "Code du travail, art. L1235-3 B.",
    "Code du travail, art. L1235-3 M. Durand",
    "Code du travail, art. L1235-3 M.\u00a0Durand",
    "Code du travail, art. L1235-3 M DURAND",
    "Code du travail, art. L1235-3 MM. Durand et Roy",
    "Code du travail, art. L1235-3 J.-P. Durand",
    "Code du travail, art. L1235-3 B [personne 1]",
    "Code du travail, art. L1235-3 D, salariée",
    "Code du travail, art. L1235-3 ROY",
    "Code général des impôts, art. 209 B, gérant",
    "Code général des impôts, art. 209 B\nconteste",
    "Code général des impôts, art. 209\nB",
    "Code général des impôts, art. 209 B. Martin",
    "Code général des impôts, art. 209 B conteste",
    "Code général des impôts, art. 209 B, I. Bouchet",
    "Code général des impôts, art. 209 B : gérant",
    "Code général des impôts, art. 209 B – gérant",
    "Code général des impôts, art. 209 B contre C",
    "Code général des impôts, art. 209 D, gérant",
    "Code général des impôts, art. 209 M. Durand",
    "Code général des impôts, art. 209 LY Durand",
    "Code général des impôts, art. 209 ROY",
  ])("« %s » : aucune lettre du nom ne part", (text) => {
    expect([null, "article L1235-3 du Code du travail", "article 209 du Code général des impôts"]).toContain(query(text));
  });

  it("« 1383 I » : article ou paragraphe, rien ne s'ouvre", () => {
    expect(article("Code général des impôts, art. 1383 I")).toBeNull();
    expect(article("article 1383 I du Code général des impôts")).toBeNull();
  });
});

describe("temps de lecture proportionnel au texte", () => {
  it.each([
    ["espaces", " "],
    ["« Code »", "Code "],
    ["« art. 1 »", "art. 1 "],
    ["références", "Code civil, art. 1240, "],
    ["tirets", "1-"],
  ])("100 000 caractères de %s : moins d'une seconde et demie", (_cas, unit) => {
    const text = `Code civil, art. 1 ${unit.repeat(100_000 / unit.length)} x`;
    const start = performance.now();
    readLegalCitations(text);
    expect(performance.now() - start).toBeLessThan(1500);
  });
});

describe("requête et lien relus strictement", () => {
  it("seule une requête déjà construite se relit, rien autour", () => {
    expect(parseArticleQuery("article 289 A du Code général des impôts")).toEqual({ codeTitle: "Code général des impôts", articleRef: "289 A" });
    for (const q of ["article 1240 du Code civil belge", "M. Durand article 1240 du Code civil", "article 1240 du Code civil\n", "article 1240 Durand du Code civil"]) {
      expect(parseArticleQuery(q)).toBeNull();
      expect(libraryArticlePath(q)).toBeNull();
    }
  });

  it("requête de plus de 120 caractères : jamais envoyée", () => {
    const long = "article L12345-1234-1234-1234-1234 quaterdecies quaterdecies quaterdecies ZZZ du Code de l'entrée et du séjour des étrangers et du droit d'asile";
    expect(parseArticleQuery(long)).not.toBeNull();
    expect(libraryArticlePath(long)).toBeNull();
    expect(libraryArticleFromParam(long)).toBeUndefined();
    expect(parseArticleLink(`praxia-article:open/x/${encodeURIComponent(long)}`)).toBeNull();
    expect(article(long)).toBeNull();
    expect(statuses(long.replace("ZZZ", "quaterdecies"))).toEqual(["check"]);
  });

  it("lien interne : forme exacte, sinon rien", () => {
    const q = encodeURIComponent("article 1240 du Code civil");
    expect(parseArticleLink(`praxia-article:open/x/${q}`)).toEqual({ status: "open", citation: "x", query: "article 1240 du Code civil" });
    expect(parseArticleLink(`praxia-article:first/x/${q}`)).toEqual({ status: "open", citation: "x", query: "article 1240 du Code civil", first: true });
    expect(parseArticleLink("praxia-article:version/x/")).toEqual({ status: "version", citation: "x" });
    for (const bad of [`open/x/${q}/y`, `open//${q}`, "open/x/", "open/x/Durand", `autre/x/${q}`, "%E0%A4%A", "x"]) {
      expect(parseArticleLink(`praxia-article:${bad}`)).toBeNull();
    }
  });

  it("source d'une réponse : seule la citation officielle d'un article en vigueur s'ouvre", () => {
    const open = (label: string) => officialArticleLink(label, "2026-12-06");
    expect(open("Code du travail, art. L1235-3")?.query).toBe("article L1235-3 du Code du travail");
    expect(open("Code général des impôts, CGI., art. 289 A (abrogé à compter du 2222-02-22)")?.query).toBe("article 289 A du Code général des impôts");
    expect(open("Code du travail, art. L1235-3 (abrogé à compter du 2020-01-01)")?.status).toBe("version");
    expect(open("Code du travail, art. L1235-3 (modifié le 2020-01-01)")?.status).toBe("version");
    expect(open("Cass. soc., 12 mars 2020 (Code du travail, art. L1235-3)")).toBeNull();
    expect(parseOfficialCitation("Code civil, art. 1382 ancien")).toBeNull();
  });
});

describe("chaque contrôle compte à lui seul", () => {
  it.each([
    ["Depuis la réforme du droit des contrats, l'article 1240 du Code civil prévoit une réparation.", "version"],
    ["L'article 1240 du Code civil ne peut plus être invoqué.", "version"],
    ["L'article 1240 du Code civil prévoit une règle propre à Mayotte.", "check"],
    ["En Bavière, l'article 1240 du Code civil prévoit une réparation.", "check"],
    ["« Code civil, art. 1240 »-1", "check"],
  ])("« %s » : %s", (text, status) => expect(statuses(text)).toEqual([status]));

  it.each([
    "Voir art. L1234-1, Code du travail, art. 9.",
    "Code de commerce, art. L441-10-II",
    "L'article 1240 B du Code civil",
    "L'article L1235-3 B du Code du travail",
  ])("« %s » : rien ne s'ouvre", (text) => expect(article(text)).toBeNull());

  it("lettre prise entre le numéro et « du Livre des procédures fiscales » : un suffixe", () =>
    expect(ref("L'article L285 Z du Livre des procédures fiscales")).toBe("L285 Z"));

  it("suffixe en minuscule d'un article de la liste officielle : l'article entier", () =>
    expect(ref("Code général des impôts, art. 787 b ouvre droit à une exonération")).toBe("787 B"));
});

describe("suites de la troisième vérification de #704", () => {
  it.each([
    "Code du travail, art. L. 1235-3°",
    "Voir Code civil, art. 1231-1°.",
    "Code civil, art. 1844-7-5°",
    "l'article 1231-1° du Code civil",
    "C. civ., art. 1231-1°",
  ])("« %s » : numéro ambigu, jamais raccourci, rien ne s'ouvre", (text) => expect(article(text)).toBeNull());

  it.each([
    ["Une mesure d'instruction in futurum peut être demandée (article 145 du Code de procédure civile).", "145"],
    ["Inaptitude d'origine professionnelle : article L. 1226-10 du Code du travail.", "L1226-10"],
    ["Inaptitude d'origine non professionnelle : article L. 1226-2 du Code du travail.", "L1226-2"],
  ])("ni « in futurum » ni « d'origine professionnelle » ne parlent d'une version : « %s » → %s", (text, want) => expect(ref(text)).toBe(want));

  it.each(["Le futur article 1240 du Code civil", "L'article 1240 du Code civil, dans son texte d'origine"])("« %s » : toujours un doute", (text) =>
    expect(article(text)).toBeNull());

  it.each([
    ["L'article 1103 du Code civil (ancien article 1134, alinéa 1er) consacre la force obligatoire.", "1103"],
    ["Vu les articles 1240 du Code civil (anciens articles 1382 et 1383).", "1240"],
    ["Code civil, art. 1103 (anc. art. 1134 al. 1)", "1103"],
  ])("ancien numéro entre parenthèses après l'article actuel : « %s » → %s", (text, want) => expect(ref(text)).toBe(want));

  it("ancien numéro suivi d'autre chose : rien ne s'ouvre, sans dire que l'article cité est ancien", () =>
    expect(statuses("L'article 1103 du Code civil (ancien article 1134, très cité) consacre la force obligatoire.")).toEqual(["version"]));

  it.each([
    ["(C. civ., art. 1231-1)", "article 1231-1 du Code civil"],
    ["Vu l'art. 1240 C. civ. ;", "article 1240 du Code civil"],
    ["l'article 1240 du C.civ.", "article 1240 du Code civil"],
    ["Barème : art. L. 1235-3 C. trav.", "article L1235-3 du Code du travail"],
    ["(C. trav., art. L. 1232-2).", "article L1232-2 du Code du travail"],
    ["sur le fondement de l'article 700 du CPC.", "article 700 du Code de procédure civile"],
    ["La motivation est exigée (CPC, art. 455).", "article 455 du Code de procédure civile"],
    ["Charges déductibles : CGI, art. 39.", "article 39 du Code général des impôts"],
    ["L'article 150 U du CGI prévoit une exonération.", "article 150 U du Code général des impôts"],
  ])("abréviation « %s » → %s", (text, want) => expect(query(text)).toBe(want));

  it.each([
    "anc. art. 1382 C. civ.",
    "l'ex-art. 1134 C. civ. posait la force obligatoire",
    "C. civ., art. 1382 anc.",
    "C. civ., anc. art. 1382",
    "C. civ., art. 1147 (réd. ant. à 2016)",
    "C. civ. belge, art. 544",
    "art. 544 C. civ. belge",
    "art. 1457 C. civ. Québec",
    "CGI, ann. II, art. 242 nonies A",
    "CGI, art. 242 nonies A, ann. II",
    "L'article 242 nonies A de l'annexe II au CGI précise les mentions.",
    "NCPC, art. 700",
    "art. L. 1235-3, C. civ., art. 1240",
    "La société CGI SA, article 12 des statuts",
  ])("abréviation « %s » : rien ne s'ouvre", (text) => expect(article(text)).toBeNull());

  it("l'abréviation n'élargit ni la requête ni la citation officielle", () => {
    expect(parseArticleQuery("article 1240 du C. civ.")).toBeNull();
    expect(parseOfficialCitation("CGI, art. 39")).toBeNull();
  });
});
