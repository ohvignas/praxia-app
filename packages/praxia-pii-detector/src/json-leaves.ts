// Textes contenant du JSON sérialisé (sorties d'outils, arguments, résultats MCP) : la
// détection doit porter sur les valeurs DÉCODÉES. Sur la forme sérialisée, un vrai saut de
// ligne devient les deux caractères `\n` ; le `n` se colle à la valeur suivante
// (« n06 12 34 56 78 », « nJean Dupont ») et les motifs ne la reconnaissent plus.
//
// `decodeJsonTexts` remplace chaque texte JSON (objet, tableau ou chaîne) par ses feuilles
// chaîne décodées, récursivement (une feuille peut elle-même contenir du JSON) : les VALEURS
// et les CLÉS d'objet (une clé peut porter un courriel ou un nom). Il rend de quoi
// reconstruire les textes à partir des feuilles masquées (objets refaits clé par clé).
//
// Échec ouvert fermé (I4) : un texte qui commence comme du JSON mais ne se parse pas
// (sortie MCP tronquée, NDJSON, JSON suivi de texte), ou une imbrication de JSON-dans-chaîne
// au-delà de MAX_DEPTH, devient une feuille DÉCODÉE (`\n`, `\t`, `\uXXXX`, `\"` décodés) :
// c'est cette version qui est masquée et envoyée, jamais la forme brute (« Fran\u00e7ois »
// échapperait à la détection et partirait lisible pour le modèle). De même pour un texte
// libre qui porte des échappements typiques du JSON (`\uXXXX`, `\"`).
// Un texte libre qui n'a que des échappements simples (`\n`, `\t`, `\\`… : chemins Windows,
// code) part tel quel ; sa version décodée est rendue dans `checks`, analysée à part, et ce
// qui y est trouvé doit avoir disparu de ce qui part (voir `pseudonymizeMessages`).

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

/** Imbrication max de JSON dans une chaîne JSON (au-delà : feuille brute + contrôle décodé). */
export const MAX_JSON_DEPTH = 8;

type Tree =
  | { k: "s"; n: Node }
  | { k: "a"; items: Tree[] }
  | { k: "o"; entries: Array<[Node, Tree, string]> }
  | { k: "p"; v: number | boolean | null };

type Node = { kind: "leaf"; text: string; decoded?: string } | { kind: "json"; tree: Tree };

const looksJson = (text: string): boolean => {
  const c = text.trimStart()[0];
  return c === "{" || c === "[" || c === '"';
};

const ESCAPE = /\\(["\\/bfnrt]|u[0-9a-fA-F]{4})/g;
const SIMPLE: Readonly<Record<string, string>> = {
  '"': '"', "\\": "\\", "/": "/", b: "\b", f: "\f", n: "\n", r: "\r", t: "\t",
};

/**
 * Échappements JSON décodés, sans exiger un JSON valide (texte tronqué, trop imbriqué),
 * répétés jusqu'au point fixe (au plus 16 passes) : un JSON imbriqué N fois porte N
 * niveaux d'échappement.
 */
export function unescapeJsonLenient(text: string): string {
  let cur = text;
  for (let pass = 0; pass < 16; pass += 1) {
    const next = cur.replace(ESCAPE, (_, e: string) =>
      e[0] === "u" ? String.fromCharCode(Number.parseInt(e.slice(1), 16)) : (SIMPLE[e] ?? e),
    );
    if (next === cur) break;
    cur = next;
  }
  return cur;
}

/** Feuille JSON non décodable : envoyée sous sa forme décodée. */
function opaque(text: string): Node {
  return { kind: "leaf", text: unescapeJsonLenient(text) };
}

/** Échappements propres au JSON sérialisé (jamais dans un chemin Windows ou du code courant). */
const JSON_ONLY_ESCAPE = /\\(?:u[0-9a-fA-F]{4}|")/u;

/** Texte libre : décodé s'il porte des échappements JSON, sinon contrôlé décodé. */
function plain(text: string): Node {
  const decoded = unescapeJsonLenient(text);
  if (decoded === text) return { kind: "leaf", text };
  if (JSON_ONLY_ESCAPE.test(text)) return { kind: "leaf", text: decoded };
  return { kind: "leaf", text, decoded };
}

function build(text: string, depth: number): Node {
  if (!looksJson(text)) return plain(text);
  if (depth >= MAX_JSON_DEPTH) return opaque(text);
  let parsed: Json;
  try {
    parsed = JSON.parse(text) as Json;
  } catch (err) {
    // Profondeur structurelle excessive : remonte (refus « requête illisible »).
    if (err instanceof RangeError) throw err;
    return opaque(text);
  }
  if (typeof parsed !== "object" && typeof parsed !== "string") return plain(text);
  return { kind: "json", tree: toTree(parsed, depth) };
}

function toTree(v: Json, depth: number): Tree {
  if (typeof v === "string") return { k: "s", n: build(v, depth + 1) };
  if (Array.isArray(v)) return { k: "a", items: v.map((x) => toTree(x, depth)) };
  if (v !== null && typeof v === "object") {
    return {
      k: "o",
      entries: Object.entries(v).map(([key, x]) => [build(key, depth + 1), toTree(x, depth), key]),
    };
  }
  return { k: "p", v };
}

interface Collected {
  leaves: string[];
  checks: Array<{ leaf: number; decoded: string }>;
}

function collect(node: Node, out: Collected): void {
  if (node.kind === "leaf") {
    if (node.decoded !== undefined) out.checks.push({ leaf: out.leaves.length, decoded: node.decoded });
    out.leaves.push(node.text);
    return;
  }
  const walk = (t: Tree): void => {
    if (t.k === "s") collect(t.n, out);
    else if (t.k === "a") t.items.forEach(walk);
    else if (t.k === "o") {
      for (const [key, x] of t.entries) {
        collect(key, out);
        walk(x);
      }
    }
  };
  walk(node.tree);
}

/**
 * Clé d'objet masquée déjà prise par une autre clé du même objet (« Jean » et « JEAN »
 * masquées en un même code) : `original` est la clé d'origine, `masked` sa forme masquée.
 * Rend une clé de remplacement (un code propre, réidentifié exactement en `original`).
 */
export type KeyCollision = (original: string, masked: string) => string;

/**
 * Défaut (appel direct de `rebuild`) : suffixe `⟦K⟧`, qui n'est jamais un code de masquage ;
 * aucun suffixe existant n'est retiré. `pseudonymizeMessages` passe un code propre à la place.
 */
const defaultCollision: KeyCollision = (_original, masked) => `${masked}⟦K⟧`;

type Ctx = { masked: readonly string[]; i: number; collide: KeyCollision };

function rebuildNode(node: Node, ctx: Ctx): string {
  if (node.kind === "leaf") return ctx.masked[ctx.i++] ?? "";
  return JSON.stringify(fromTree(node.tree, ctx));
}

function fromTree(t: Tree, ctx: Ctx): Json {
  if (t.k === "s") return rebuildNode(t.n, ctx);
  if (t.k === "a") return t.items.map((x) => fromTree(x, ctx));
  if (t.k === "p") return t.v;
  const entries: Array<[string, Json]> = [];
  const used = new Set<string>();
  for (const [key, x, original] of t.entries) {
    let k = rebuildNode(key, ctx);
    // Deux clés masquées en un même code : jamais d'écrasement, jamais de suffixe d'origine
    // retiré (« Jean Dupont #3 » reste lui-même).
    if (used.has(k)) k = ctx.collide(original, k);
    while (used.has(k)) k = `${k}⟦K⟧`;
    used.add(k);
    entries.push([k, fromTree(x, ctx)]);
  }
  return Object.fromEntries(entries);
}

export interface DecodedJsonTexts {
  /** Feuilles décodées (valeurs ET clés ; textes non JSON tels quels), dans l'ordre. */
  leaves: string[];
  /**
   * Textes libres envoyés tels quels malgré des échappements simples (`\n` littéral) :
   * `decoded` est leur version aux échappements décodés, à analyser aussi.
   */
  checks: Array<{ leaf: number; decoded: string }>;
  /** Tout ce que le pare-feu doit voir : feuilles + versions décodées des `checks`. */
  scanText(): string;
  /**
   * Textes d'origine reconstruits avec les feuilles masquées (même ordre que `leaves`).
   * `collide` : clé de remplacement en cas de collision (défaut : suffixe réservé `⟦K⟧`).
   */
  rebuild(maskedLeaves: readonly string[], collide?: KeyCollision): string[];
}

/**
 * Décode les textes JSON. Lève `RangeError` si une imbrication structurelle dépasse la
 * pile (l'appelant refuse alors l'envoi : requête illisible).
 */
export function decodeJsonTexts(texts: readonly string[]): DecodedJsonTexts {
  const nodes = texts.map((t) => build(t, 0));
  const out: Collected = { leaves: [], checks: [] };
  for (const n of nodes) collect(n, out);
  return {
    leaves: out.leaves,
    checks: out.checks,
    scanText: () => [...out.leaves, ...out.checks.map((c) => c.decoded)].join("\n"),
    rebuild(masked, collide = defaultCollision) {
      const ctx: Ctx = { masked, i: 0, collide };
      return nodes.map((n) => rebuildNode(n, ctx));
    },
  };
}
