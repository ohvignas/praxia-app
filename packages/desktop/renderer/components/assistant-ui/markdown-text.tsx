import type { ComponentPropsWithoutRef } from "react";
import "@assistant-ui/react-markdown/styles/dot.css";
import { memo } from "react";
import {
  MarkdownTextPrimitive,
  unstable_memoizeMarkdownComponents as memoizeMarkdownComponents,
} from "@assistant-ui/react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/cn";
import { useAgentScopeCaseId } from "@/components/agent/PraxiaAgentRuntime";
import { remarkPieceCitations } from "@/lib/citations/remark-piece-citations";
import { remarkLegalCitations } from "@/lib/legal-library/remark-legal-citations";
import { stripPseudoToolCalls } from "@/lib/agent/strip-pseudo-tool-calls";
import { CitationAnchor, citationUrlTransform, isCitationHref } from "@/components/citations/CitationLink";
import { LienExterne } from "@/components/liens/LienExterne";

// Citations [Pièce: …] de l'assistant → pastilles ; autres liens inchangés (texte seul au banc : LienExterne).
export function MarkdownAnchor({ className, href, children, ...props }: ComponentPropsWithoutRef<"a">) {
  const caseId = useAgentScopeCaseId();
  if (isCitationHref(href)) {
    return (
      <CitationAnchor href={href as string} caseId={caseId}>
        {children}
      </CitationAnchor>
    );
  }
  return (
    <LienExterne className={cn("aui-md-a", className)} href={href} target="_blank" rel="noreferrer" {...props}>
      {children}
    </LienExterne>
  );
}

// Rendu Markdown officiel assistant-ui (curseur de stream + styles aui-md-*).
const defaultComponents = memoizeMarkdownComponents({
  h1: ({ className, ...props }) => <h1 className={cn("aui-md-h1", className)} {...props} />,
  h2: ({ className, ...props }) => <h2 className={cn("aui-md-h2", className)} {...props} />,
  h3: ({ className, ...props }) => <h3 className={cn("aui-md-h3", className)} {...props} />,
  p: ({ className, ...props }) => <p className={cn("aui-md-p", className)} {...props} />,
  ul: ({ className, ...props }) => <ul className={cn("aui-md-ul", className)} {...props} />,
  ol: ({ className, ...props }) => <ol className={cn("aui-md-ol", className)} {...props} />,
  li: ({ className, ...props }) => <li className={cn("aui-md-li", className)} {...props} />,
  strong: ({ className, ...props }) => (
    <strong className={cn("aui-md-strong", className)} {...props} />
  ),
  a: MarkdownAnchor,
  blockquote: ({ className, ...props }) => (
    <blockquote className={cn("aui-md-blockquote", className)} {...props} />
  ),
  code: ({ className, ...props }) => (
    <code className={cn("aui-md-inline-code", className)} {...props} />
  ),
  pre: ({ className, ...props }) => <pre className={cn("aui-md-pre", className)} {...props} />,
  // Tables GFM : sans ces composants, react-markdown rendait du <table> nu
  // (colonnes en vrac sans bordures, illisible — vu en réel). Bordées + en-tête
  // contrasté, scroll horizontal si trop large.
  table: ({ className, ...props }) => (
    <div className="my-3 overflow-x-auto">
      <table
        className={cn(
          "w-full border-collapse text-sm border border-border",
          className,
        )}
        {...props}
      />
    </div>
  ),
  thead: ({ className, ...props }) => <thead className={cn("bg-muted/60", className)} {...props} />,
  tr: ({ className, ...props }) => (
    <tr className={cn("border-b border-border last:border-0", className)} {...props} />
  ),
  th: ({ className, ...props }) => (
    <th
      className={cn(
        "border border-border px-3 py-1.5 text-left font-semibold align-top",
        className,
      )}
      {...props}
    />
  ),
  td: ({ className, ...props }) => (
    <td className={cn("border border-border px-3 py-1.5 align-top", className)} {...props} />
  ),
  hr: ({ className, ...props }) => <hr className={cn("my-4 border-border", className)} {...props} />,
});

/** Chaîne remark des réponses de l'assistant (citations de pièces et références d'articles). */
export const ASSISTANT_REMARK_PLUGINS = [remarkGfm, remarkPieceCitations, remarkLegalCitations];

// `smooth={false}` : on désactive le lissage char-par-char d'assistant-ui.
// Avec smooth=true (défaut), `useSmooth` remet le texte affiché à "" dès que
// l'identité de la part change OU que le texte n'étend pas le précédent — or le
// modèle local de reasoning (qwen3.5, pensée entrelacée) via l'AI SDK recrée la
// part à chaque chunk → reset en boucle = la réponse s'efface puis se réécrit
// entièrement en continu (signalé en usage réel). Sans lissage, le texte brut
// ne fait que croître : rendu stable, plus de clignotement.
const MarkdownTextImpl = () => (
  <MarkdownTextPrimitive
    smooth={false}
    preprocess={stripPseudoToolCalls}
    remarkPlugins={ASSISTANT_REMARK_PLUGINS}
    urlTransform={citationUrlTransform}
    className="aui-md"
    components={defaultComponents}
  />
);

export const MarkdownText = memo(MarkdownTextImpl);
