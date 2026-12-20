import type { ReactNode } from "react";
import { defaultUrlTransform } from "react-markdown";
import type { PraxiaSource } from "@/lib/api/chat";
import { parsePieceHref, PIECE_LINK_PREFIX } from "@/lib/citations/remark-piece-citations";
import { SOURCE_LINK_PREFIX } from "@/lib/citations/remark-source-refs";
import { ARTICLE_LINK_PREFIX, parseArticleLink } from "@/lib/legal-library/remark-legal-citations";
import { PieceCitationButton } from "./PieceCitationButton";
import { OfficialArticleButton, OpenArticleButton } from "./OpenArticleButton";

const INTERNAL_PREFIXES = [PIECE_LINK_PREFIX, SOURCE_LINK_PREFIX, ARTICLE_LINK_PREFIX];

/** Laisse passer nos schémas internes (react-markdown les vide sinon). */
export function citationUrlTransform(url: string): string {
  return INTERNAL_PREFIXES.some((p) => url.startsWith(p)) ? url : defaultUrlTransform(url);
}

export function isCitationHref(href: string | undefined): boolean {
  return !!href && INTERNAL_PREFIXES.some((p) => href.startsWith(p));
}

interface CitationAnchorProps {
  href: string;
  caseId: string | undefined;
  sources?: PraxiaSource[];
  children?: ReactNode;
}

/** Lien interne `praxia-piece:` / `praxia-source:` rendu en pastille (texte brut si non citable). */
export function CitationAnchor({ href, caseId, sources = [], children }: CitationAnchorProps) {
  if (href.startsWith(ARTICLE_LINK_PREFIX)) {
    const link = parseArticleLink(href);
    return (
      <>
        {children}
        {link && <OpenArticleButton link={link} />}
      </>
    );
  }
  const piece = parsePieceHref(href);
  if (piece) {
    return <PieceCitationButton caseId={caseId} label={piece.label} {...(piece.page ? { page: piece.page } : {})} />;
  }
  const src = sources.find((s) => s.n === Number(href.slice(SOURCE_LINK_PREFIX.length)));
  // Source juridique : le renvoi reste lisible et l'article s'ouvre dans la bibliothèque.
  if (src?.type === "legal") {
    return (
      <>
        {children}
        <OfficialArticleButton citation={src.label} />
      </>
    );
  }
  // Liste « Pièces non lues » (aucune pièce à ouvrir) : le renvoi reste du texte.
  if (!src || src.type !== "document" || !src.documentId) return <>{children}</>;
  return (
    <PieceCitationButton
      caseId={caseId}
      label={src.label}
      {...(src.page ? { page: src.page } : {})}
      documentId={src.documentId}
      passage={src.snippet}
    />
  );
}
