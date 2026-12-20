import { describe, expect, it } from "vitest";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";

import { escapeMarkdownText, plainText } from "../../src/exports/markdown-escape.js";

/** Types des nœuds de bloc produits par remark, pour vérifier qu'il ne reste que des paragraphes. */
function blockTypes(markdown: string): string[] {
  const tree = unified().use(remarkParse).use(remarkGfm).parse(markdown) as { children: Array<{ type: string }> };
  return tree.children.map((c) => c.type);
}

describe("escapeMarkdownText", () => {
  it.each([
    "# Titre",
    "- tiret",
    "+ plus",
    "* étoile",
    "3. Les faits",
    "3) Les faits",
    "> citation",
    "Texte\n===",
    "Texte\n---",
    "| a | b |\n| - | - |",
  ])("%j reste un simple paragraphe", (input) => {
    expect(blockTypes(escapeMarkdownText(input)).every((t) => t === "paragraph")).toBe(true);
  });

  it("garde chaque ligne et les sauts de ligne forcés", () => {
    expect(escapeMarkdownText("12 rue des Lilas  \n69003 Lyon")).toBe("12 rue des Lilas  \n69003 Lyon");
  });
});

describe("plainText", () => {
  it("fusionne les lignes et échappe la mise en forme", () => {
    expect(plainText(" faute *grave*\n# x ")).toBe("faute \\*grave\\* \\# x");
  });
});
