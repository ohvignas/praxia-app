import { describe, expect, it, vi } from "vitest";

import { maybeBuildCaseLegalContext } from "../src/api/v1/openai/legal-context.js";
import { makeCtx } from "./openai/_fixtures.js";

describe("openai legal context", () => {
  const requiredPromptPrefix = [
    "Outil Praxia utilise: searchLegalLibrary.",
    "Base juridique locale installee. Utiliser ces extraits uniquement s'ils sont pertinents.",
    "Citation obligatoire: citation + source officielle.",
    "Si la base installee ne couvre pas la question, le dire clairement.",
  ].join("\n");

  it("builds deterministic legal tool context for a France case question", async () => {
    const buildToolContext = vi.fn(() =>
      Promise.resolve(
        [
          requiredPromptPrefix,
          "[Code civil, art. 1103] Code civil - Article 1103",
          "Source officielle: https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
        ].join("\n"),
      ),
    );
    const search = vi.fn(() => Promise.resolve([]));
    const ctx = makeCtx({
      legalKnowledge: {
        buildToolContext,
        search,
      },
    });

    const context = await maybeBuildCaseLegalContext({
      caseFile: { jurisdiction_id: "FR" },
      userMessage: "Quelle est la force obligatoire du contrat ?",
      ctx,
    });

    expect(context).toContain("searchLegalLibrary");
    expect(context.startsWith(requiredPromptPrefix)).toBe(true);
    expect(context).toContain("Code civil, art. 1103");
    expect(buildToolContext).toHaveBeenCalledWith({
      jurisdictionId: "FR",
      query: "Quelle est la force obligatoire du contrat ?",
      limit: 5,
    });
    expect(search).not.toHaveBeenCalled();
  });

  it("does not fabricate legal context outside installed coverage", async () => {
    const ctx = makeCtx({
      legalKnowledge: {
        buildToolContext: () => Promise.resolve(""),
        search: () => Promise.resolve([
          {
            id: "fake",
            title: "Fake",
            sourceId: "fake",
            jurisdictionId: "FR",
            citation: "Fake",
            url: "https://example.com/fake",
            text: "Fake legal context",
            score: 1,
          },
        ]),
      },
    });

    await expect(
      maybeBuildCaseLegalContext({
        caseFile: { jurisdiction_id: "FR" },
        userMessage: "Question hors couverture installee",
        ctx,
      }),
    ).resolves.toBe("");
  });

  it("does not use the old search fallback when legal tool context is unavailable", async () => {
    const search = vi.fn(() => Promise.resolve([
      {
        id: "fr-code-civil-1103",
        title: "Code civil - Article 1103",
        sourceId: "legifrance",
        jurisdictionId: "FR" as const,
        citation: "Code civil, art. 1103",
        url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
        text: "Les contrats legalement formes tiennent lieu de loi a ceux qui les ont faits.",
        score: 4,
      },
    ]));
    const ctx = makeCtx({
      legalKnowledge: { search },
    });

    await expect(
      maybeBuildCaseLegalContext({
        caseFile: { jurisdiction_id: "FR" },
        userMessage: "Quelle est la force obligatoire du contrat ?",
        ctx,
      }),
    ).resolves.toBe("");
    expect(search).not.toHaveBeenCalled();
  });
});
