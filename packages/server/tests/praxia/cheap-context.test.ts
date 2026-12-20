import { describe, expect, it } from "vitest";

import {
  applyCheapContext,
  cheapContextPrefix,
} from "../../src/api/v1/praxia/cases/cheap-context.js";
import type { PraxiaDocumentChunk } from "../../src/api/v1/praxia/cases/document-model.js";

function makeChunk(overrides: Partial<PraxiaDocumentChunk> = {}): PraxiaDocumentChunk {
  return {
    id: "chunk-1",
    caseId: "case-1",
    documentId: "doc-1",
    sourceRootName: "piece.pdf",
    sourceRelativePath: "piece.pdf",
    pageStart: 1,
    pageEnd: 2,
    headingPath: ["Section 1"],
    text: "Texte original du chunk.",
    tokenEstimate: 10,
    sha256: "a".repeat(64),
    ...overrides,
  };
}

describe("cheapContextPrefix", () => {
  it("titre + headingPath → [Titre › Section] ", () => {
    const result = cheapContextPrefix({
      docTitle: "Contrat de bail",
      headingPath: ["Préavis"],
    });
    expect(result).toBe("[Contrat de bail › Préavis] ");
  });

  it("titre sans headingPath → [Titre] ", () => {
    const result = cheapContextPrefix({ docTitle: "Contrat de bail" });
    expect(result).toBe("[Contrat de bail] ");
  });

  it("titre avec headingPath vide → [Titre] ", () => {
    const result = cheapContextPrefix({ docTitle: "Contrat de bail", headingPath: [] });
    expect(result).toBe("[Contrat de bail] ");
  });

  it("titre avec plusieurs niveaux de section", () => {
    const result = cheapContextPrefix({
      docTitle: "Bail commercial",
      headingPath: ["Dispositions générales", "Durée du bail"],
    });
    expect(result).toBe("[Bail commercial › Dispositions générales › Durée du bail] ");
  });

  it("filtre les entrées vides dans headingPath", () => {
    const result = cheapContextPrefix({
      docTitle: "Contrat",
      headingPath: ["", "Article 7", ""],
    });
    expect(result).toBe("[Contrat › Article 7] ");
  });

  it("titre vide → chaîne vide (pas de préfixe)", () => {
    const result = cheapContextPrefix({ docTitle: "" });
    expect(result).toBe("");
  });

  it("utilise le séparateur › (U+203A)", () => {
    const result = cheapContextPrefix({ docTitle: "Doc", headingPath: ["Sec"] });
    expect(result).toContain("›");
    expect(result.codePointAt(result.indexOf("›"))).toBe(0x203a);
  });
});

describe("applyCheapContext", () => {
  it("préfixe indexText avec le titre et la section (text inchangé)", () => {
    const chunks = [
      makeChunk({ id: "c1", headingPath: ["Article 1"] }),
      makeChunk({ id: "c2", headingPath: ["Article 2"] }),
    ];
    const result = applyCheapContext("Contrat de bail", chunks);

    expect(result).toHaveLength(2);
    // text affiché INCHANGÉ
    expect(result[0]!.text).toBe(chunks[0]!.text);
    expect(result[1]!.text).toBe(chunks[1]!.text);
    // indexText préfixé
    expect(result[0]!.indexText).toBe(
      `[Contrat de bail › Article 1] ${chunks[0]!.text}`,
    );
    expect(result[1]!.indexText).toBe(
      `[Contrat de bail › Article 2] ${chunks[1]!.text}`,
    );
  });

  it("préfixe par-dessus l'indexText existant (ne remplace pas le text)", () => {
    const chunks = [makeChunk({ indexText: "Texte déjà enrichi." })];
    const result = applyCheapContext("Mon document", chunks);
    expect(result[0]!.indexText).toBe("[Mon document › Section 1] Texte déjà enrichi.");
    expect(result[0]!.text).toBe(chunks[0]!.text);
  });

  it("chunk sans headingPath → [Titre] suivi du text", () => {
    const chunks = [makeChunk({ headingPath: [] })];
    const result = applyCheapContext("Rapport annuel", chunks);
    expect(result[0]!.indexText).toBe("[Rapport annuel] Texte original du chunk.");
  });

  it("docTitle vide → chunks retournés inchangés", () => {
    const chunks = [makeChunk()];
    const result = applyCheapContext("", chunks);
    expect(result[0]).toStrictEqual(chunks[0]);
  });

  it("ne mute pas les chunks originaux", () => {
    const original = makeChunk();
    const frozen = Object.freeze({ ...original });
    // Should not throw even if original is frozen
    const result = applyCheapContext("Doc", [{ ...frozen }]);
    expect(result[0]!.text).toBe(frozen.text);
    // The original chunk object is not mutated
    expect(frozen.indexText).toBeUndefined();
  });
});
