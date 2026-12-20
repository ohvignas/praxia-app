import type { MdNode } from "./mdast-text";

const WORD_CHAR = /[\p{L}\p{N}]/u;
const MARK = /\p{M}/u;

/**
 * Minuscules et sans diacritiques (NFD puis retrait des marques : NFC et NFD s'équivalent),
 * tout ce qui n'est ni lettre ni chiffre (ponctuation, `#`, `*`, `_`, retours à la ligne…)
 * devient un espace unique. `starts`/`ends` rendent, pour chaque caractère normalisé,
 * les offsets `[début, fin)` du caractère d'origine dans le source.
 */
function normalize(text: string): { norm: string; starts: number[]; ends: number[] } {
  let norm = "";
  const starts: number[] = [];
  const ends: number[] = [];
  let prevSpace = true; // ignore les espaces de tête
  let i = 0;
  for (const ch of text) {
    const len = ch.length;
    let produced = false;
    for (const part of ch.normalize("NFD").toLowerCase()) {
      if (MARK.test(part)) continue;
      if (WORD_CHAR.test(part)) {
        norm += part;
        starts.push(i);
        ends.push(i + len);
        prevSpace = false;
        produced = true;
      } else if (!prevSpace) {
        norm += " ";
        starts.push(i);
        ends.push(i + len);
        prevSpace = true;
        produced = true;
      }
    }
    // Marque combinante isolée (contenu NFD) : prolonge le caractère qui précède.
    if (!produced && MARK.test(ch) && !prevSpace && ends.length > 0) ends[ends.length - 1] = i + len;
    i += len;
  }
  return { norm, starts, ends };
}

const MAX_PASSAGE_CHARS = 80;
const MAX_PASSAGE_WORDS = 12;

/**
 * Extrait de chat/recherche -> passage cherchable : sans Markdown ni retours à la ligne,
 * sans mot coupé (début après « … », fin à 80 caractères), 12 mots au plus.
 */
export function cleanPassage(snippet: string): string {
  const cutAtStart = /^\s*…/.test(snippet);
  let text = snippet.replace(/[#*_>|…`]/g, " ").replace(/\s+/g, " ").trim();
  let words: string[];
  if (text.length > MAX_PASSAGE_CHARS) {
    const midWord = text.charAt(MAX_PASSAGE_CHARS) !== " ";
    text = text.slice(0, MAX_PASSAGE_CHARS);
    words = text.split(" ");
    if (midWord) words.pop();
  } else {
    words = text === "" ? [] : text.split(" ");
  }
  if (cutAtStart) words.shift();
  return words.slice(0, MAX_PASSAGE_WORDS).join(" ");
}

function occurrences(haystack: string, needle: string, wholeWords: boolean): number[] {
  const found: number[] = [];
  let at = haystack.indexOf(needle);
  while (at !== -1) {
    const before = at === 0 || haystack.charAt(at - 1) === " ";
    const after = at + needle.length === haystack.length || haystack.charAt(at + needle.length) === " ";
    if (!wholeWords || (before && after)) found.push(at);
    at = haystack.indexOf(needle, at + 1);
  }
  return found;
}

/**
 * Plage `[start, end)` de `passage` dans le source Markdown `content`, à la casse, aux
 * accents (NFC/NFD), à la ponctuation et au Markdown près. L'extrait entier (4 mots ou plus,
 * mot coupé en tête accepté) est pris à sa première occurrence ; ses 8 puis 5 premiers mots
 * ne sont acceptés que s'ils n'apparaissent qu'une fois ; moins de 4 mots : mots entiers, une seule fois.
 */
export function findPassage(content: string, passage: string): { start: number; end: number } | null {
  const words = normalize(passage).norm.trim().split(" ").filter(Boolean);
  if (words.length === 0) return null;
  const { norm, starts, ends } = normalize(content);
  const range = (at: number, needle: string) => {
    const start = starts[at];
    const last = ends[at + needle.length - 1];
    return start === undefined || last === undefined ? null : { start, end: last };
  };
  if (words.length < 4) {
    const needle = words.join(" ");
    const hits = occurrences(norm, needle, true);
    return hits.length === 1 ? range(hits[0]!, needle) : null;
  }
  const full = words.join(" ");
  const first = norm.indexOf(full);
  if (first !== -1) return range(first, full);
  for (const n of [8, 5]) {
    if (words.length <= n) continue;
    const needle = words.slice(0, n).join(" ");
    const hits = occurrences(norm, needle, false);
    if (hits.length === 1) return range(hits[0]!, needle);
  }
  return null;
}

/**
 * Enveloppe la plage `[start, end)` du source Markdown dans un `<mark>` : les noeuds
 * texte qui la recoupent sont découpés (ou entièrement marqués si leur valeur ne
 * correspond pas caractère pour caractère au source, ex. entités).
 */
export function remarkHighlightRange(range: { start: number; end: number } | null) {
  return () => (tree: unknown): void => {
    if (range) walk(tree as MdNode, range);
  };
}

function mark(text: string): MdNode {
  return {
    type: "emphasis",
    data: { hName: "mark", hProperties: { className: ["bg-warning/20", "text-foreground"] } },
    children: [{ type: "text", value: text }],
  };
}

function walk(node: MdNode, range: { start: number; end: number }): void {
  const children = node.children;
  if (!children) return;
  const next: MdNode[] = [];
  for (const child of children) {
    const s = child.position?.start.offset;
    const e = child.position?.end.offset;
    if (child.type !== "text" || typeof child.value !== "string" || s === undefined || e === undefined) {
      walk(child, range);
      next.push(child);
      continue;
    }
    if (e <= range.start || s >= range.end) {
      next.push(child);
    } else if (child.value.length !== e - s) {
      next.push(mark(child.value));
    } else {
      const from = Math.max(range.start, s) - s;
      const to = Math.min(range.end, e) - s;
      if (from > 0) next.push({ type: "text", value: child.value.slice(0, from) });
      next.push(mark(child.value.slice(from, to)));
      if (to < child.value.length) next.push({ type: "text", value: child.value.slice(to) });
    }
  }
  node.children = next;
}
