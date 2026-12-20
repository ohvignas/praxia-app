import type { MdNode } from "@/lib/citations/mdast-text";
import { ARTICLE_QUERY_MAX_CHARS, type ArticleIdentity, buildLegalCitationSearchQuery, parseArticleQuery, parseOfficialCitation } from "./legal-citation-link";
import { type CitationReading, type CitationStatus, readLegalCitations } from "./legal-citation-reader";

/** Lien interne d'une référence d'article citée dans une réponse (« Code du travail, art. L1235-3 »). */
export const ARTICLE_LINK_PREFIX = "praxia-article:";

/**
 * Recherche à lancer dans la bibliothèque : « article L1235-3 du Code du travail ». Construite UNIQUEMENT à partir du code
 * reconnu (liste fermée) et du numéro normalisé, plafonnée à 120 caractères.
 */
function queryFor(article: ArticleIdentity | null | undefined): string | null {
  const q = article ? buildLegalCitationSearchQuery(article.codeTitle, article.articleRef) : null;
  return q && q.length <= ARTICLE_QUERY_MAX_CHARS ? q : null;
}

/** Adresse de la bibliothèque pour une requête déjà construite ; `null` pour tout autre texte. */
export function libraryArticlePath(query: string): string | null {
  const q = queryFor(parseArticleQuery(query));
  return q ? `/library?article=${encodeURIComponent(q)}` : null;
}

/** Paramètre `?article=` de la bibliothèque, relu strictement : une adresse forgée ne lance rien. */
export function libraryArticleFromParam(param: string | null | undefined): string | undefined {
  return (param && param.length <= 500 && queryFor(parseArticleQuery(param))) || undefined;
}

/** Ce que l'écran montre après une référence : un bouton (`query`), ou la raison pour laquelle rien ne s'ouvre. */
export interface ArticleLink {
  status: CitationStatus;
  /** Référence telle qu'affichée. */
  citation: string;
  query?: string;
  first?: true;
}

/**
 * La décision est prise ici, sur la phrase entière, puis portée par le lien : relue seule, « Code civil, art. 1382 » ne dirait
 * plus que le texte autour parlait d'une version ancienne.
 */
function articleLinkUrl(text: string, r: CitationReading): string {
  const parts = [r.first ? "first" : r.status, text.slice(r.start, r.end), queryFor(r.article) ?? ""];
  return ARTICLE_LINK_PREFIX + parts.map(encodeURIComponent).join("/");
}

/** Relit un lien interne ; `null` s'il n'a pas la forme attendue (lien écrit par le modèle). */
export function parseArticleLink(href: string): ArticleLink | null {
  let parts: string[];
  try {
    parts = href.slice(ARTICLE_LINK_PREFIX.length).split("/").map(decodeURIComponent);
  } catch {
    return null;
  }
  const [kind, citation, query] = parts;
  if (parts.length !== 3 || !citation) return null;
  if (kind === "former" || kind === "version" || kind === "check") return { status: kind, citation };
  if ((kind !== "open" && kind !== "first") || !query || !libraryArticlePath(query)) return null;
  return { status: "open", citation, query, ...(kind === "first" ? { first: true as const } : {}) };
}

/**
 * Source juridique d'une réponse : seule une citation officielle d'article, entière, s'ouvre ; `null` pour une décision. Une
 * version hors vigueur (« (modifié le …) ») n'ouvre pas l'article actuel du même numéro.
 */
export function officialArticleLink(label: string, today = new Date().toISOString().slice(0, 10)): ArticleLink | null {
  const official = parseOfficialCitation(label);
  if (!official) return null;
  const end = official.state && /^abrogé à compter du (\d{4}-\d{2}-\d{2})$/.exec(official.state)?.[1];
  if (official.state && !(end && end > today)) return { status: "version", citation: label };
  const query = queryFor(official);
  return query ? { status: "open", citation: label, query } : null;
}

const INLINE = new Set(["text", "strong", "emphasis", "delete", "link", "linkReference", "inlineCode", "break"]);
const UNTOUCHED = new Set(["link", "linkReference", "code", "inlineCode"]);

/** Texte d'un bloc, toutes mises en forme confondues ; `at` reçoit la position de chaque noeud texte. */
function flatten(node: MdNode, at: Map<MdNode, number>, before = ""): string {
  if (node.type === "break") return `${before}\n`;
  if (node.type === "text") at.set(node, before.length);
  return (node.children ?? []).reduce((text, child) => flatten(child, at, text), before + (node.value ?? ""));
}

function linkInline(parent: MdNode, text: string, at: Map<MdNode, number>, found: readonly CitationReading[]): void {
  const children = parent.children ?? [];
  const out: MdNode[] = [];
  const articleLink = (f: CitationReading, content: MdNode[]): MdNode => ({
    type: "link",
    url: articleLinkUrl(text, f),
    children: content,
  });
  /** Découpe un noeud texte à partir de `from` ; un noeud sans référence reste tel quel. */
  const pushText = (node: MdNode, from: number): void => {
    const start = at.get(node)!;
    const end = start + (node.value ?? "").length;
    const inside = found.filter((f) => f.start >= from && f.end <= end);
    if (inside.length === 0 && from === start) return void out.push(node);
    let last = from;
    for (const f of inside) {
      if (f.start > last) out.push({ type: "text", value: text.slice(last, f.start) });
      out.push(articleLink(f, [{ type: "text", value: text.slice(f.start, f.end) }]));
      last = f.end;
    }
    if (last < end) out.push({ type: "text", value: text.slice(last, end) });
  };
  for (let i = 0; i < children.length; i++) {
    const child = children[i]!;
    const next = children[i + 1];
    if (child.type === "text") {
      pushText(child, at.get(child)!);
      continue;
    }
    // Code en gras (« **Code du travail**, art. L1235-3 ») : le gras et le début du texte suivant font un seul lien.
    const bold = child.type === "strong" && child.children?.length === 1 ? at.get(child.children[0]!) : undefined;
    if (bold !== undefined && next?.type === "text") {
      const nextStart = at.get(next)!;
      const f = found.find((c) => c.start === bold && c.end > nextStart && c.end <= nextStart + (next.value ?? "").length);
      if (f) {
        out.push(articleLink(f, [child, { type: "text", value: text.slice(nextStart, f.end) }]));
        if (f.end < nextStart + (next.value ?? "").length) pushText(next, f.end);
        i++;
        continue;
      }
    }
    if (!UNTOUCHED.has(child.type)) linkInline(child, text, at, found);
    out.push(child);
  }
  parent.children = out;
}

const textOf = (node: MdNode): string => flatten(node, new Map());

/**
 * Change chaque référence « Code …, art. L… » du texte en lien `praxia-article:` (rendu en bouton « Ouvrir l'article », ou en
 * mention quand rien ne s'ouvre). La lecture porte sur le bloc entier, mise en forme à part, et sur ce qui l'introduit : titre
 * de la section, phrase finissant par « : », en-tête et autres cellules d'un tableau.
 */
export function remarkLegalCitations() {
  const visit = (parent: MdNode, context: string): void => {
    if (parent.children?.some((c) => INLINE.has(c.type))) {
      const positions = new Map<MdNode, number>();
      const text = flatten(parent, positions);
      const found = readLegalCitations(text, context);
      if (found.length > 0) linkInline(parent, text, positions, found);
      return;
    }
    const header = parent.type === "table" && parent.children?.[0] ? textOf(parent.children[0]) : "";
    // Cellules lues avant tout changement : la première, liée, garderait le même texte, mais l'ordre ne doit pas compter.
    const row = parent.type === "tableRow" ? (parent.children ?? []).map(textOf).join(" § ") : "";
    let heading = "";
    let intro = "";
    for (const child of parent.children ?? []) {
      const text = child.type === "heading" || child.type === "paragraph" ? textOf(child).trim() : "";
      if (child.type === "heading") [heading, intro] = [text, ""];
      visit(child, [context, header, row, heading, intro].filter(Boolean).join(" § "));
      if (child.type !== "heading") intro = text.endsWith(":") || parent.type === "listItem" ? text : "";
    }
  };
  return (tree: unknown): void => visit(tree as MdNode, "");
}
