import { useMemo } from "react";
import { LienExterne } from "@/components/liens/LienExterne";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { PraxiaSource } from "@/lib/api/chat";
import { remarkPieceCitations } from "@/lib/citations/remark-piece-citations";
import { remarkSourceRefs } from "@/lib/citations/remark-source-refs";
import { remarkLegalCitations } from "@/lib/legal-library/remark-legal-citations";
import { stripPseudoToolCalls } from "@/lib/agent/strip-pseudo-tool-calls";
import { CitationAnchor, citationUrlTransform, isCitationHref } from "./CitationLink";

/** Titres, listes et gras : mêmes réglages que le lecteur de pièces (sans eux, les listes n'ont pas de puces). */
export const MARKDOWN_BLOCK_CLASSES =
  "[&_h1]:text-[18px] [&_h1]:font-semibold [&_h1]:mt-4 [&_h1]:mb-2 [&_h2]:text-[16px] [&_h2]:font-semibold [&_h2]:mt-3 [&_h2]:mb-1.5 [&_h3]:text-[14px] [&_h3]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 [&_strong]:font-semibold";

interface SourcedMarkdownProps {
  text: string;
  sources: PraxiaSource[];
  caseId: string | undefined;
}

/**
 * Markdown d'une génération : `[n]` et `[Pièce: …]` deviennent des pastilles cliquables. Pendant le flux, un gras
 * pas encore fermé (« **I. RAPPEL… ») et les appels d'outil écrits en texte ne s'affichent pas.
 */
export function SourcedMarkdown({ text, sources, caseId }: SourcedMarkdownProps) {
  const plugins = useMemo(() => [remarkGfm, remarkPieceCitations, remarkSourceRefs(sources), remarkLegalCitations], [sources]);
  return (
    <div className={MARKDOWN_BLOCK_CLASSES}>
      <ReactMarkdown
        remarkPlugins={plugins}
        urlTransform={citationUrlTransform}
        components={{
          a: ({ href, children, node: _node, ...rest }) =>
            isCitationHref(href) ? (
              <CitationAnchor href={href as string} caseId={caseId} sources={sources}>
                {children}
              </CitationAnchor>
            ) : (
              <LienExterne href={href} {...rest}>
                {children}
              </LienExterne>
            ),
        }}
      >
        {stripPseudoToolCalls(text)}
      </ReactMarkdown>
    </div>
  );
}
