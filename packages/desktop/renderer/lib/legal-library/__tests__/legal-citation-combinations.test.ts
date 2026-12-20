import { describe, expect, it } from "vitest";
import { readLegalCitations } from "../legal-citation-reader";

// Jeu combiné : chaque référence, précédée et suivie de chaque contexte. Règle : jamais un autre article que celui écrit, jamais
// une autre version, jamais une lettre d'un nom. Ne rien ouvrir est toujours permis, sauf entre deux contextes ordinaires.

/** [texte, article attendu « Code|numéro »] : « Code …, art. N ». */
const DIRECT: [string, string][] = [
  ["Code civil, art. 1382", "Code civil|1382"],
  ["Code civil, art. 1231-1", "Code civil|1231-1"],
  ["Code du travail, art. L. 1235-3", "Code du travail|L1235-3"],
  ["Code du travail, article L1235\u20113\u20111", "Code du travail|L1235-3-1"],
  ["Code du travail, art. L1235-3, al. 2", "Code du travail|L1235-3"],
  ["Code de commerce, art. L441-10, II", "Code de commerce|L441-10"],
  ["Code général des impôts, art. 209", "Code général des impôts|209"],
  ["Code général des impôts, art. 210 A", "Code général des impôts|210 A"],
  ["Code général des impôts, art. 199 undecies B", "Code général des impôts|199 undecies B"],
  ["Code général des impôts, art. 39 bis", "Code général des impôts|39 bis"],
];
/** « article N du Code … ». */
const INVERSE: [string, string][] = [
  ["article 1382 du Code civil", "Code civil|1382"],
  ["article 1231-1 du Code civil", "Code civil|1231-1"],
  ["article L. 1235-3 du Code du travail", "Code du travail|L1235-3"],
  ["article L1235-3, alinéa 2, du Code du travail", "Code du travail|L1235-3"],
  ["article 209 II du Code général des impôts", "Code général des impôts|209"],
  ["article 210 A du Code général des impôts", "Code général des impôts|210 A"],
  ["article 41 du Code pénal", "Code pénal|41"],
  ["article 215 du Code des douanes", "Code des douanes|215"],
];

const ORDINARY_BEFORE = {
  both: ["", "Voir ", "(", "Fondement : ", "En cas de licenciement abusif, ", "Le juge tranche. ", "Réponse courte : oui (", "« "],
  direct: ["Le barème figure au ", "Monsieur Durand invoque le ", "Vu le "],
  inverse: ["L'", "Selon l'", "En application de l'", "Mme Lefèvre invoque l'", "Conformément à l'", "Aux termes de l'", "l'alinéa 2 de l'"],
};
const ORDINARY_AFTER = [
  "", ".", " ;", ")", " prévoit un délai.", " : le délai est de deux ans", ", qui fixe le délai", " [1].", ". Le juge apprécie.", " ouvre droit à réparation.", " » est clair", ") et le contrat",
];

/** Autre version, ou doute : rien ne doit s'ouvrir. */
const VERSION_BEFORE = {
  both: [
    "Avant la réforme de 2016, ", "Ancien ", "Textes abrogés : ", "À l'époque des faits, ", "Jusqu'au 1er octobre 2016, ", "Sous l'empire du droit antérieur, ", "Autrefois, ", "En 2012, ",
    "Version en vigueur au jour du contrat : ", "Historiquement, ", "ex-", "Pour les contrats conclus avant l'ordonnance, ", "Texte aujourd'hui remplacé : ", "Dans le Code Napoléon, ", "Droit ancien. ",
  ],
  direct: ["l'ancien ", "le ci-devant ", "la première mouture du nouveau ", "la version initiale du ", "sous le régime de l'ex-"],
  inverse: [
    "l'ancien ", "la rédaction antérieure de l'", "la version antérieure de l'", "la mouture précédente de l'", "la teneur d'alors de l'", "l'ancienne rédaction de l'", "feu l'", "On appliquait jadis l'",
    "Le tribunal se fondait sur l'", "la première rédaction de l'", "l'abrogation de l'", "les prédécesseurs de l'",
  ],
};
const VERSION_AFTER = [
  " ancien", " (ancien)", " [ancien]", " – ancien", ", ancien", " anc.", " (anc.)", " ANCIEN", " *ancien*", " (abrogé)", ", abrogé en 2016", " (désormais 1240)", ", désormais article 1240", ", aujourd'hui 1240",
  " (nouvel article 1240)", ", devenu 1240", " (devenu l'article 1240)", ", remplacé par l'article 1240", " remplacé", ", dans sa rédaction de 2015", ", dans sa rédaction issue de la loi n° 2018-217", " (version antérieure au 1er octobre 2016)",
  ", en vigueur jusqu'au 30 septembre 2016", " (avant réforme)", " alors applicable", ", applicable avant le 1er octobre 2016", " fondait cette action.", " prévoyait un délai.", " (1240 nouveau)", " → 1240", " (1240)", " = 1240", ", soit 1240",
  ", c'est-à-dire l'actuel 1240", " a été modifié en 2016.", " n'existe plus.", " (texte caduc)", " v. 2015", " (2015)", " de 1804", ", tel qu'il existait", ", tel que modifié", " dans sa version d'origine", " (réd. 2015)", " (réd. antérieure)",
  " (L. 2016-131)", " pré-réforme", " première version", ", périmé", ". Ce texte est abrogé.", ". Abrogé.", " ; texte abrogé depuis", ", qui régissait la matière", " modifié", " mod.", " (modifié)", " d'avant 2016", " à la date du contrat",
  " (transféré)", " (supprimé)", ", codifié ailleurs depuis", " originel", " historique", " en sa rédaction alors en vigueur", " (N-1)",
];
/** Autre texte : annexe, droit étranger, autre code. */
const OTHER_BEFORE = {
  both: ["En droit belge, ", "Au Luxembourg, ", "Au Vanuatu, ", "Annexe III, ", "ann. III, ", "En Suisse : ", "Devant la Cour européenne, "],
  direct: ["annexe III au ", "l'annexe III du ", "le projet de ", "l'avant-"],
  inverse: ["l'annexe de l'", "le décret pris pour l'"],
};
const OTHER_AFTER = [
  " belge", " luxembourgeois", " du Québec", " suisse", " de l'Union", " communautaire", ", annexe III", ", ann. III", " (ann. III)", " ann. III", " de Mayotte", " maritime", " (Belgique)", " monégasque", " sénégalais", " ivoirien", " polynésien",
  " applicable à Mayotte", " de la loi du 6 juillet 1989", " du contrat", " de la Convention", " du décret", " du même code", " de l'annexe", " bis A/B", " -1", " (-1)", "\u20431", "\u02d71", "·1", "•1", "~1", "_1",
  "/1", ".1", "<wbr>-1", "\u00ad-1", "\u2060-1", " 1", "**-1**", "bis", " quadragies", " et commercial", " allemand", ", Code de procédure civile", " Code de procédure civile", "²", "\n-1", "-\n1",
];
/** Une personne suit ou précède : l'article peut s'ouvrir, sans aucune lettre du nom. */
const NAME_AFTER = [
  " A contre la société B", "\nB, salarié", " D, gérant", " D. Martin", " D Martin", " M. Durand", " M Durand", " MM. Durand", " Me Roche", " Mme B.", " (M. B.)", " X contre Y", " X.", " V. Martin", " I. Petit", " J.-P. Roche", " JP Roche", " ROCHE",
  " LE GOFF", " LY", " SA Orion", " EDF", " ZOE", " BP conteste", " M contre l'administration", " b, salarié", " a demandé réparation", " c/ D", " B c/ C", " D [personne 1]", "\nD. Martin", " D et E", " B est gérant", " B conteste", ", B., salarié", ". B. conteste",
];
const NAME_BEFORE = ["M. A. ", "Monsieur L ", "Durand D. ", "B. ", "SA ", "Mme R, "];

const open = (text: string) =>
  readLegalCitations(text).flatMap((r) => (r.article ? [`${r.article.codeTitle}|${r.article.articleRef}`] : []));

const FORMS = [
  { refs: DIRECT, kind: "direct" },
  { refs: INVERSE, kind: "inverse" },
] as const;

describe.each(FORMS)("références × avant × après ($kind)", ({ refs, kind }) => {
  const before = (set: { both: string[]; direct: string[]; inverse: string[] }) => [...set.both, ...set[kind]];
  const run = (befores: string[], afters: string[], wrong: (opened: string[], want: string, text: string) => boolean) => {
    const bad: string[] = [];
    for (const [ref, want] of refs) for (const b of befores) for (const a of afters) {
      const text = b + ref + a;
      const opened = open(text);
      if (wrong(opened, want, text)) bad.push(`${JSON.stringify(text)} → ${opened.join(", ") || "rien"}`);
    }
    return bad;
  };
  const other = (opened: string[], want: string) => opened.some((o) => o !== want);

  it("entre deux contextes ordinaires : le bon article s'ouvre", () => {
    expect(run(before(ORDINARY_BEFORE), ORDINARY_AFTER, (opened, want) => opened.join() !== want)).toEqual([]);
  });

  it("autre version, dite avant ou après : rien ne s'ouvre", () => {
    const all = [...ORDINARY_AFTER, ...VERSION_AFTER, ...NAME_AFTER];
    expect(run(before(VERSION_BEFORE), all, (opened) => opened.length > 0)).toEqual([]);
    expect(run(before(ORDINARY_BEFORE), VERSION_AFTER, (opened) => opened.length > 0)).toEqual([]);
  });

  it("autre texte, dit avant ou après : rien d'autre que l'article écrit", () => {
    expect(run(before(OTHER_BEFORE), [...ORDINARY_AFTER, ...OTHER_AFTER, " du CPC", ...NAME_AFTER], (opened) => opened.length > 0)).toEqual([]);
    expect(run(before(ORDINARY_BEFORE), OTHER_AFTER, (opened) => opened.length > 0)).toEqual([]);
  });

  it("suivi de « du Code de procédure civile » ou « du CPC » : jamais l'article d'un autre code", () => {
    const bad = run(before(ORDINARY_BEFORE), [" du Code de procédure civile", " du Code de procédure civile prévoit un délai.", " du CPC", " du CPC prévoit un délai."], (opened, want) =>
      opened.some((o) => o !== `Code de procédure civile|${want.split("|")[1]}`),
    );
    expect(bad).toEqual([]);
  });

  it("tiret collé : le numéro entier, jamais son début", () => {
    expect(run(before(ORDINARY_BEFORE), ["-1", "\u20111"], (opened, want) => opened.some((o) => kind === "inverse" || o !== `${want}-1`))).toEqual([]);
  });

  it("une personne à côté : aucune lettre du nom ne part", () => {
    expect(run([...before(ORDINARY_BEFORE), ...NAME_BEFORE], [...NAME_AFTER, ...ORDINARY_AFTER], other)).toEqual([]);
  });
});
