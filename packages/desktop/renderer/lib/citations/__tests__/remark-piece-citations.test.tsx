import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import ReactMarkdown from "react-markdown";
import { remarkPieceCitations } from "../remark-piece-citations";
import { citationUrlTransform } from "@/components/citations/CitationLink";

const renderMd = (md: string) =>
  renderToStaticMarkup(
    <ReactMarkdown remarkPlugins={[remarkPieceCitations]} urlTransform={citationUrlTransform}>
      {md}
    </ReactMarkdown>,
  );

describe("remarkPieceCitations", () => {
  it("transforme [Pièce: lettre-licenciement.txt — p. 2] en lien praxia-piece", () => {
    const html = renderMd("Voir [Pièce: lettre-licenciement.txt — p. 2].");
    expect(html).toContain('href="praxia-piece:lettre-licenciement.txt?page=2"');
  });

  it("sans page : pas de ?page=", () => {
    expect(renderMd("[Pièce: contrat.pdf]")).toContain('href="praxia-piece:contrat.pdf"');
  });

  it("encode les espaces et accents du nom", () => {
    expect(renderMd("[Pièce: Lettre de licenciement é.pdf]")).toContain(
      `praxia-piece:${encodeURIComponent("Lettre de licenciement é.pdf")}`,
    );
  });

  it("ne touche pas au code", () => {
    expect(renderMd("`[Pièce: a.pdf]`")).not.toContain("praxia-piece");
  });
});
