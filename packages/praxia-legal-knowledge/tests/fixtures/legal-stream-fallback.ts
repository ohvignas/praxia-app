// Fixture synthétique du repli streaming (chunks.jsonl SANS search.sqlite).
// Reproduit le cas réel : les bons articles du Code du travail ont un score
// lexical FAIBLE (peu de mots de la requête), alors que des arrêtés, annexes de
// décret et un article d'un autre code sont lexicalement plus riches.

export interface StreamFixtureChunk {
  readonly id: string;
  readonly documentId: string;
  readonly title: string;
  readonly sourceId: string;
  readonly sourceKind: "statute" | "regulation";
  readonly jurisdictionId: "FR";
  readonly citation: string;
  readonly url: string;
  readonly codeTitle: string | null;
  readonly effectiveDate: string | null;
  readonly articleNumber: string | null;
  readonly text: string;
}

function chunk(c: Omit<StreamFixtureChunk, "sourceId" | "jurisdictionId" | "url" | "documentId">): StreamFixtureChunk {
  return {
    ...c,
    documentId: c.id.replace(/-0001$/, ""),
    sourceId: "legifrance",
    jurisdictionId: "FR",
    url: `https://www.legifrance.gouv.fr/test/${c.id}`,
  };
}

export const STREAM_FALLBACK_CHUNKS: readonly StreamFixtureChunk[] = [
  // Leurres lexicalement riches (arrêtés / annexes) — sourceKind regulation.
  chunk({
    id: "fr-arrete-bareme-2017-0001",
    title: "Arrêté relatif au barème du licenciement sans cause réelle et sérieuse",
    sourceKind: "regulation",
    citation: "Arrêté du 22 septembre 2017 relatif au barème licenciement sans cause réelle sérieuse",
    codeTitle: null,
    effectiveDate: "2017-09-24",
    articleNumber: "1",
    text: "Le barème du licenciement sans cause réelle et sérieuse prévu par le code du travail est applicable. Licenciement, cause réelle, sérieuse, barème.",
  }),
  chunk({
    id: "fr-decret-annexe-bareme-0001",
    title: "Décret portant annexe : barème licenciement sans cause réelle et sérieuse",
    sourceKind: "regulation",
    citation: "Décret n° 2017-1398, annexe — barème licenciement code du travail",
    codeTitle: null,
    effectiveDate: "2017-09-26",
    articleNumber: "Annexe",
    text: "Annexe au barème : licenciement sans cause réelle et sérieuse, indemnité, code du travail, barème des montants.",
  }),
  chunk({
    id: "fr-code-monetaire-l1235-0001",
    title: "Code monétaire et financier - Article L612-1 (licenciement, barème, cause réelle et sérieuse)",
    sourceKind: "statute",
    citation: "Code monétaire et financier, art. L612-1",
    codeTitle: "Code monétaire et financier",
    effectiveDate: "2019-01-01",
    articleNumber: "L612-1",
    text: "Le barème de licenciement sans cause réelle et sérieuse ne s'applique pas aux dirigeants des établissements de crédit. Licenciement, barème.",
  }),
  chunk({
    id: "fr-arrete-heures-sup-0001",
    title: "Arrêté fixant la majoration des heures supplémentaires",
    sourceKind: "regulation",
    citation: "Arrêté du 3 mai 2002 heures supplémentaires majoration",
    codeTitle: null,
    effectiveDate: "2002-05-03",
    articleNumber: "2",
    text: "Heures supplémentaires : majoration des heures supplémentaires des agents. Majoration, heures, supplémentaires.",
  }),
  chunk({
    id: "fr-arrete-cdd-0001",
    title: "Arrêté relatif au CDD : poursuite après le terme et requalification",
    sourceKind: "regulation",
    citation: "Arrêté du 1er juin 2010 CDD poursuite terme requalification",
    codeTitle: null,
    effectiveDate: "2010-06-01",
    articleNumber: "4",
    text: "CDD : poursuite de la relation après le terme, requalification du CDD. Poursuite, terme, requalification.",
  }),
  // Les bons articles : score lexical faible (peu de mots de la requête).
  chunk({
    id: "fr-code-travail-l1235-3-0001",
    title: "Code du travail - Article L1235-3",
    sourceKind: "statute",
    citation: "Code du travail, art. L1235-3",
    codeTitle: "Code du travail",
    effectiveDate: "2017-09-24",
    articleNumber: "L1235-3",
    text: "Le juge octroie au salarié une indemnité à la charge de l'employeur, dont le montant est compris entre les montants minimaux et maximaux fixés dans le tableau ci-dessous.",
  }),
  chunk({
    id: "fr-code-travail-l3121-36-0001",
    title: "Code du travail - Article L3121-36",
    sourceKind: "statute",
    citation: "Code du travail, art. L3121-36",
    codeTitle: "Code du travail",
    effectiveDate: "2016-08-10",
    articleNumber: "L3121-36",
    text: "A défaut d'accord, les heures supplémentaires accomplies au-delà de la durée légale donnent lieu à une majoration de salaire de 25 % pour chacune des huit premières.",
  }),
  chunk({
    id: "fr-code-travail-l1243-11-0001",
    title: "Code du travail - Article L1243-11",
    sourceKind: "statute",
    citation: "Code du travail, art. L1243-11",
    codeTitle: "Code du travail",
    effectiveDate: "2008-05-01",
    articleNumber: "L1243-11",
    text: "Lorsque la relation contractuelle de travail se poursuit après l'échéance du terme du contrat à durée déterminée, celui-ci devient un contrat à durée indéterminée.",
  }),
];

export function toJsonl(values: readonly unknown[]): string {
  return values.map((value) => JSON.stringify(value)).join("\n") + "\n";
}
