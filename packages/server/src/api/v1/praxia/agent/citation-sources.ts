/**
 * Sources de vérification des citations pour UN tour : sorties d'outils de lecture, messages de
 * l'avocat et sorties d'outils de tout l'historique du fil. Les outils d'ÉCRITURE (créer un
 * dossier ou un document, envoyer un e-mail) n'en font jamais partie : leurs arguments et leurs
 * aperçus sont écrits par le modèle, ils ne prouvent rien. Leurs arguments de texte sont masqués
 * avant exécution (le contenu rédigé par le modèle ne peut pas contenir de citation non vérifiée).
 */
import type { ToolSet } from "ai";
import { articleKeysOf, buildSourceIndex, maskCitations, type SourceIndex, type SourceText } from "./citation-guard";
import { keyedSpans, norm } from "./citation-extract";

/** Clés d'arguments contenant du texte rédigé par le modèle. */
const TEXT_ARG_KEYS = new Set(["body", "text", "content", "message", "subject", "title", "clientName"]);

/** Outils d'écriture connus (en plus de tout outil soumis à approbation). */
export const WRITE_TOOL_NAMES = new Set(["creer_dossier", "creer_document", "envoyer_email"]);

/**
 * Outils de lecture du serveur dont la sortie compte comme source. Tout autre outil (MCP, frontend,
 * inconnu) est traité comme « inconnu » : sortie hors sources.
 */
export const READ_TOOL_NAMES = new Set([
  "chercher_bibliotheque_juridique", "lire_article", "resoudre_reference", "chercher_lot_juridique", "lire_documents",
  "citations_article", "consulter_affaire", "chercher_dans_ce_dossier", "lire_piece", "chercher_dossier",
  "chercher_emails", "lire_fil_email", "rechercher_web", "recherche_approfondie",
]);

/**
 * Retire des outils frontend et MCP ceux dont le nom est réservé au serveur (lecture ou écriture
 * connue). Sans cela, un outil externe nommé comme un outil de lecture absent du backend
 * (`rechercher_web` quand le toggle est coupé) verrait sa sortie comptée comme source vérifiée.
 */
export function withoutReservedNames(tools: ToolSet): ToolSet {
  return Object.fromEntries(Object.entries(tools).filter(([name]) => !READ_TOOL_NAMES.has(name) && !WRITE_TOOL_NAMES.has(name)));
}

export function collectText(value: unknown, out: string[], depth = 0): void {
  if (depth > 12 || out.length > 5000) return;
  if (typeof value === "string") out.push(value);
  else if (typeof value === "number" || typeof value === "bigint") out.push(String(value));
  else if (Array.isArray(value)) for (const v of value) collectText(v, out, depth + 1);
  else if (value !== null && typeof value === "object") for (const v of Object.values(value)) collectText(v, out, depth + 1);
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Forme de comparaison : `norm` (NBSP, tirets) puis tous les blancs compactés en une espace. */
const canon = (s: string) => norm(s).replace(/\s+/g, " ");

/** Champs de sortie qui recopient la requête du modèle (`sanitizedQuery` de rechercher_web…) : jamais des sources. */
const ECHO_KEYS = new Set(["sanitizedQuery", "query", "question", "prompt", "input"]);

/**
 * Outils de synthèse libre : leur sortie peut reformuler la requête. Chaque élément (article, chiffre,
 * pourvoi, date, année) présent dans l'entrée est retiré de leur sortie. Jamais appliqué à la
 * bibliothèque juridique : une recherche « L. 1235-3 » qui renvoie l'article L. 1235-3 reste une source.
 */
export const FREE_SYNTHESIS_TOOLS = new Set(["rechercher_web", "recherche_approfondie"]);

/**
 * Sortie d'outil sans recopie de son entrée (une recopie ne prouve rien) :
 *  - les champs ECHO_KEYS sont retirés ;
 *  - toute chaîne de l'entrée est retirée des chaînes de la sortie, en comparant les formes
 *    normalisées (`canon`, sans tenir compte de la casse) ;
 *  - pour un outil de synthèse libre (FREE_SYNTHESIS_TOOLS), chaque élément de la sortie dont une
 *    clé figure dans l'entrée est retiré.
 * Les chaînes renvoyées sont normalisées : elles ne servent qu'à l'index des sources.
 */
export function stripEcho(output: unknown, input: unknown, toolName?: string): unknown {
  const parts: string[] = [];
  collectStrings(input, parts);
  const echoes = [...new Set(parts.map((x) => canon(x).trim()).filter((x) => x !== ""))].sort((a, b) => b.length - a.length);
  // eslint-disable-next-line security/detect-non-literal-regexp
  const re = echoes.length > 0 ? new RegExp(echoes.map(escapeRe).join("|"), "giu") : null;
  const inputKeys = new Set<string>();
  if (toolName !== undefined && FREE_SYNTHESIS_TOOLS.has(toolName)) {
    for (const p of parts) for (const k of keyedSpans(canon(p))) for (const key of k.keys) inputKeys.add(key);
  }
  const clean = (v: string): string => {
    let t = canon(v);
    if (re) t = t.replace(re, " ");
    if (inputKeys.size === 0) return t;
    let out = t;
    for (const sp of keyedSpans(t)) {
      // Même longueur : les positions des éléments suivants restent valides.
      if (sp.keys.some((k) => inputKeys.has(k))) out = out.slice(0, sp.start) + " ".repeat(sp.end - sp.start) + out.slice(sp.end);
    }
    return out;
  };
  const strip = (v: unknown, depth: number): unknown => {
    if (typeof v === "string") return clean(v);
    if (depth > 12 || v === null || typeof v !== "object") return v;
    if (Array.isArray(v)) return v.map((x) => strip(x, depth + 1));
    return Object.fromEntries(
      Object.entries(v)
        .filter(([k]) => !ECHO_KEYS.has(k))
        .map(([k, x]) => [k, strip(x, depth + 1)]),
    );
  };
  return strip(output, 0);
}

/** Outils de la bibliothèque juridique : seuls `citation`, `title` et le texte (`snippet`, `text`) prouvent. */
export const LEGAL_LIBRARY_TOOLS = new Set([
  "chercher_bibliotheque_juridique", "lire_article", "resoudre_reference", "chercher_lot_juridique", "lire_documents", "citations_article",
]);
const PROOF_KEYS = new Set(["citation", "title", "snippet", "text"]);
// `content` : enveloppe MCP (`{ content: [{ type: "text", text: "<json>" }] }`).
const CONTAINER_KEYS = new Set(["results", "hits", "documents", "content"]);

/** Texte MCP qui contient du JSON : filtré comme une sortie structurée ; sinon gardé tel quel. */
function proofString(v: string, depth: number): unknown {
  const t = v.trimStart();
  if (t.startsWith("{") || t.startsWith("[")) {
    try {
      return legalProof(JSON.parse(v) as unknown, depth + 1);
    } catch {
      // pas du JSON : texte libre
    }
  }
  return v;
}

/**
 * Ne garde que les champs probants d'une sortie de la bibliothèque juridique. Les métadonnées (`id`,
 * `legifranceId`, `versionDate`, `url`, `notice`, `articleNumber`, `error`…) ne sont jamais des sources :
 * une date de version « 2008-05-01 » ne doit pas prouver « Cass. soc., 1er mai 2008 ».
 */
function legalProof(value: unknown, depth = 0): unknown {
  if (depth > 6 || value === null || typeof value !== "object") return undefined;
  if (Array.isArray(value)) return value.map((v) => legalProof(v, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (PROOF_KEYS.has(k) && typeof v === "string") out[k] = proofString(v, depth);
    else if (CONTAINER_KEYS.has(k)) out[k] = legalProof(v, depth + 1);
  }
  return out;
}

/**
 * Sources tirées de la sortie d'un outil de lecture, sans la recopie de son entrée :
 *  - `lire_article` : le texte lu est rattaché à l'article lu (sa citation et son titre), jamais au tour ;
 *  - `lire_documents` : de même, le texte de chaque document n'est rattaché qu'à ce document ;
 *  - `chercher_bibliotheque_juridique` (et les autres outils de la bibliothèque) : citation, titre et extrait seulement ;
 *  - autres outils de lecture : toute la sortie, comme avant.
 */
export function toolProof(output: unknown, input: unknown, toolName?: string): SourceText[] {
  // lire_documents : seules les valeurs d'identifiant sont un écho possible ; les noms de schéma (« nor », « boi »…)
  // retireraient ces lettres de tout le texte lu (« honoraires »).
  const ids = toolName === "lire_documents" ? ((input ?? {}) as { ids?: unknown }).ids : undefined;
  // Valeur courte (IDCC « 16 ») : la retirer mutilerait le texte lu (« L. 1235-16 ») ; elle n'est pas un écho utile.
  const echoInput =
    toolName !== "lire_documents"
      ? input
      : Array.isArray(ids)
        ? ids.map((i) => ((i ?? {}) as { value?: unknown }).value).filter((v) => typeof v === "string" && v.trim().length >= 8)
        : [];
  const clean = stripEcho(output, echoInput, toolName);
  if (toolName === "lire_article") {
    const o = (clean ?? {}) as Record<string, unknown>;
    if (typeof o.text !== "string" || o.text.trim() === "") return [];
    const head = [o.citation, o.title].filter((x): x is string => typeof x === "string").join(" ");
    const scope = articleKeysOf(head);
    return scope.length > 0 ? [{ scope, text: o.text }] : [];
  }
  if (toolName === "lire_documents") {
    const docs = ((clean ?? {}) as { documents?: unknown }).documents;
    if (!Array.isArray(docs)) return [];
    return docs.flatMap((d): SourceText[] => {
      const o = (d ?? {}) as Record<string, unknown>;
      if (typeof o.text !== "string" || o.text.trim() === "") return [];
      const scope = articleKeysOf([o.citation, o.title].filter((x): x is string => typeof x === "string").join(" "));
      return scope.length > 0 ? [{ scope, text: o.text }] : [];
    });
  }
  const parts: string[] = [];
  collectText(toolName !== undefined && LEGAL_LIBRARY_TOOLS.has(toolName) ? legalProof(clean) : clean, parts);
  return [parts.join("\n")];
}

function collectStrings(value: unknown, out: string[], depth = 0): void {
  if (depth > 12 || out.length > 5000) return;
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const v of value) collectStrings(v, out, depth + 1);
  else if (value !== null && typeof value === "object") for (const v of Object.values(value)) collectStrings(v, out, depth + 1);
}

export interface CitationSources {
  /** Ajoute la sortie d'un outil de lecture (texte libre). */
  add(output: unknown): void;
  /** Ajoute des sources déjà préparées par `toolProof` (libres ou rattachées à un article). */
  addProof(items: readonly SourceText[]): void;
  index(): SourceIndex;
}

export function createCitationSources(question: string, seed: readonly SourceText[] = []): CitationSources {
  const texts: SourceText[] = [...seed];
  let idx: SourceIndex | null = null;
  return {
    addProof(items) {
      texts.push(...items);
      idx = null;
    },
    add(output) {
      try {
        const parts: string[] = [];
        collectText(output, parts);
        texts.push(parts.join("\n"));
        idx = null;
      } catch {
        // sortie illisible : ignorée (le contrôle reste conservateur)
      }
    },
    index: () => (idx ??= buildSourceIndex(texts, question)),
  };
}

/**
 * Textes à compter comme sources dans l'historique : messages de l'avocat et sorties des outils de
 * lecture connus (READ_TOOL_NAMES), sans la recopie de leur entrée.
 */
export function historySources(
  messages: ReadonlyArray<{ role?: unknown; parts?: unknown }>,
  writeTools: ReadonlySet<string> = WRITE_TOOL_NAMES,
  readTools: ReadonlySet<string> = READ_TOOL_NAMES,
): SourceText[] {
  const out: SourceText[] = [];
  for (const m of messages) {
    if (!Array.isArray(m.parts)) continue;
    for (const p of m.parts as Array<Record<string, unknown>>) {
      const type = typeof p.type === "string" ? p.type : "";
      if (m.role === "user" && type === "text") {
        const parts: string[] = [];
        collectText(p.text, parts);
        out.push(...parts);
      }
      else if (m.role === "assistant" && (type.startsWith("tool-") || type === "dynamic-tool") && p.output !== undefined) {
        const name = type === "dynamic-tool" ? (typeof p.toolName === "string" ? p.toolName : "") : type.slice(5);
        if (readTools.has(name) && !writeTools.has(name) && !WRITE_TOOL_NAMES.has(name)) out.push(...toolProof(p.output, p.input, name));
      }
    }
  }
  return out;
}

/** toolCallId -> nom d'outil, d'après les parties d'outil de l'historique (appels déjà approuvés, etc.). */
export function historyToolNames(messages: ReadonlyArray<{ parts?: unknown }>): Map<string, string> {
  const names = new Map<string, string>();
  for (const m of messages) {
    if (!Array.isArray(m.parts)) continue;
    for (const p of m.parts as Array<Record<string, unknown>>) {
      const type = typeof p.type === "string" ? p.type : "";
      if (typeof p.toolCallId !== "string") continue;
      if (type.startsWith("tool-")) names.set(p.toolCallId, type.slice(5));
      else if (type === "dynamic-tool" && typeof p.toolName === "string") names.set(p.toolCallId, p.toolName);
    }
  }
  return names;
}

/** Masque les citations non vérifiées dans les arguments de texte (récursif, clés de texte seulement). */
export function maskTextArgs(input: unknown, idx: SourceIndex, depth = 0): unknown {
  if (depth > 8 || input === null || typeof input !== "object") return input;
  if (Array.isArray(input)) return input.map((v) => maskTextArgs(v, idx, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
    out[k] = typeof v === "string" && TEXT_ARG_KEYS.has(k) ? maskCitations(v, idx).text : maskTextArgs(v, idx, depth + 1);
  }
  return out;
}

/** Masque toutes les chaînes d'une valeur (sorties d'outils d'écriture : aperçus rédigés par le modèle). */
export function maskDeep(value: unknown, idx: SourceIndex, depth = 0): unknown {
  if (typeof value === "string") return maskCitations(value, idx).text;
  if (depth > 8 || value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((v) => maskDeep(v, idx, depth + 1));
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskDeep(v, idx, depth + 1)]));
}

export function writeToolNames(tools: ToolSet): Set<string> {
  const names = new Set<string>();
  for (const [name, t] of Object.entries(tools)) {
    const needs = (t as { needsApproval?: unknown }).needsApproval;
    if (WRITE_TOOL_NAMES.has(name) || (needs !== undefined && needs !== false)) names.add(name);
  }
  return names;
}

/**
 * Enveloppe `execute` : outils d'écriture = arguments de texte masqués avant exécution, sortie hors
 * sources ; outils de lecture connus = sortie (sans recopie de l'entrée) ajoutée aux sources avant
 * de revenir au modèle (pas de course avec la lecture du flux) ; autres outils (MCP…) = hors sources.
 */
export function guardTools(tools: ToolSet, sources: CitationSources, readTools: ReadonlySet<string> = READ_TOOL_NAMES): ToolSet {
  const writes = writeToolNames(tools);
  const out: ToolSet = {};
  for (const [name, t] of Object.entries(tools)) {
    const exec = (t as { execute?: (input: unknown, options: unknown) => unknown }).execute;
    if (typeof exec !== "function") {
      out[name] = t;
      continue;
    }
    const isWrite = writes.has(name);
    out[name] = {
      ...t,
      execute: async (input: unknown, options: unknown) => {
        const result: unknown = await exec.call(t, isWrite ? maskTextArgs(input, sources.index()) : input, options);
        if (!isWrite && readTools.has(name) && !isAsyncIterable(result)) sources.addProof(toolProof(result, input, name));
        return result;
      },
    } as ToolSet[string];
  }
  return out;
}

function isAsyncIterable(v: unknown): boolean {
  return v !== null && typeof v === "object" && Symbol.asyncIterator in (v);
}
