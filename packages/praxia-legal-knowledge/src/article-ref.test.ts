import { describe, expect, it } from "vitest";
import { parseArticleRefs } from "./article-ref.js";

describe("parseArticleRefs", () => {
  it("extrait et normalise les références d'article (L/R/D)", () => {
    expect(parseArticleRefs("que dit l'article L. 1234-1 du code du travail ?")).toEqual(["L1234-1"]);
    expect(parseArticleRefs("articles R5124-1 et L1234-9")).toEqual(["R5124-1", "L1234-9"]);
  });

  it("ne renvoie rien pour une requête conceptuelle sans référence", () => {
    expect(parseArticleRefs("licenciement pour faute grave")).toEqual([]);
  });

  it("déduplique", () => {
    expect(parseArticleRefs("L1234-1, L. 1234-1")).toEqual(["L1234-1"]);
  });
});
