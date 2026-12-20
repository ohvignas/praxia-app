import { linkNode, replaceTextNodes, type MdNode } from "./mdast-text";

/** `[Pièce: nom.pdf]` ou `[Pièce: nom.pdf — p. 2]` (format serveur formatPieceCitation). */
// Longueurs bornées ({1,200} / {1,20}) : le retour arrière reste limité (polynomial, jamais exponentiel).
// eslint-disable-next-line security/detect-unsafe-regex
export const PIECE_CITATION_PATTERN = /\[Pièce:\s*([^\]—]{1,200}?)(?:\s*—\s*p\.\s*([^\]]{1,20}))?\]/g;

export const PIECE_LINK_PREFIX = "praxia-piece:";

/** Lit un lien `praxia-piece:<label>[?page=<p>]`. */
export function parsePieceHref(href: string): { label: string; page?: string } | null {
  if (!href.startsWith(PIECE_LINK_PREFIX)) return null;
  const rest = href.slice(PIECE_LINK_PREFIX.length);
  const q = rest.indexOf("?page=");
  try {
    const label = decodeURIComponent(q === -1 ? rest : rest.slice(0, q));
    return q === -1 ? { label } : { label, page: decodeURIComponent(rest.slice(q + 6)) };
  } catch {
    return null;
  }
}

/** Change chaque citation de pièce du texte en lien `praxia-piece:`. */
export function remarkPieceCitations() {
  return (tree: unknown): void => {
    replaceTextNodes(tree as MdNode, (node) => {
      const value = node.value ?? "";
      const out: MdNode[] = [];
      let last = 0;
      for (const m of value.matchAll(PIECE_CITATION_PATTERN)) {
        const label = (m[1] ?? "").trim();
        const page = m[2]?.trim();
        const start = m.index ?? 0;
        if (start > last) out.push({ type: "text", value: value.slice(last, start) });
        const url = `${PIECE_LINK_PREFIX}${encodeURIComponent(label)}${page ? `?page=${encodeURIComponent(page)}` : ""}`;
        out.push(linkNode(url, m[0]));
        last = start + m[0].length;
      }
      if (out.length === 0) return null;
      if (last < value.length) out.push({ type: "text", value: value.slice(last) });
      return out;
    });
  };
}
