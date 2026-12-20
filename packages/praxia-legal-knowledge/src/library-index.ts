import { createReadStream } from "node:fs";
import { open, rename, stat, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { iterateJsonlLines } from "./jsonl-lines.js";

import { z } from "zod";

import {
  JurisdictionIdSchema,
  LegalSourceKindSchema,
  type JurisdictionId,
  type LegalLibraryDocument,
  type LegalSourceKind,
} from "./types.js";

export interface LegalSourceLabelInput {
  jurisdictionId: JurisdictionId;
  sourceId: string;
  sourceKind: LegalSourceKind;
  codeTitle: string | null;
  articleNumber: string | null;
  decisionNumber: string | null;
}

export function buildLegalSourceLabel(source: LegalSourceLabelInput): string {
  if (source.codeTitle !== null && source.articleNumber !== null) {
    return `${source.codeTitle}, art. ${source.articleNumber}`;
  }

  if (source.sourceId === "judilibre" && source.decisionNumber !== null) {
    return `Cour de cassation, decision ${source.decisionNumber}`;
  }

  if (source.decisionNumber !== null) {
    return `decision ${source.decisionNumber}`;
  }

  return source.sourceId;
}

export interface LegalLibraryTocEntry {
  id: string;
  jurisdictionId: JurisdictionId;
  sourceId: string;
  sourceKind: LegalSourceKind;
  title: string;
  path: string[];
  parentPath: string[];
  depth: number;
  /** Present on leaf (article-level) entries; null/absent on containers. */
  articleNumber?: string | null;
}

export interface LegalLibraryDocumentLookupInput {
  packDir: string;
  documentId: string;
}

export interface LegalLibraryDocumentIndexStats {
  path: string;
  entryCount: number;
  size: number;
  mtimeMs: number;
}

interface LegalLibraryDocumentIndex {
  fingerprint: LegalLibraryDocumentIndexFingerprint;
  entries: Map<string, LegalLibraryDocumentIndexEntry>;
}

interface LegalLibraryDocumentIndexEntry {
  offset: number;
  length: number;
}

interface LegalLibraryDocumentIndexFingerprint {
  path: string;
  size: number;
  mtimeMs: number;
}

const documentIndexCache = new Map<string, LegalLibraryDocumentIndex>();

const LegalLibraryTocEntrySchema = z.object({
  id: z.string().min(1),
  jurisdictionId: JurisdictionIdSchema,
  sourceId: z.string().min(1),
  sourceKind: LegalSourceKindSchema,
  title: z.string().min(1),
  path: z.array(z.string()),
  parentPath: z.array(z.string()),
  depth: z.number().int().nonnegative(),
  articleNumber: z.string().min(1).nullable().default(null),
});

const LegalLibraryDocumentSchema = z.object({
  id: z.string().min(1),
  jurisdictionId: JurisdictionIdSchema,
  sourceId: z.string().min(1),
  sourceKind: LegalSourceKindSchema,
  title: z.string().min(1),
  citation: z.string().min(1),
  url: z.string().url(),
  effectiveDate: z.string().min(1).nullable(),
  updatedAt: z.string().min(1),
  codeTitle: z.string().min(1).nullable(),
  articleNumber: z.string().min(1).nullable(),
  decisionNumber: z.string().min(1).nullable(),
  parentPath: z.array(z.string()),
  metadata: z.record(z.string(), z.string()),
  text: z.string().min(1),
});

export async function readLegalLibraryToc(packDir: string): Promise<LegalLibraryTocEntry[]> {
  const path = join(packDir, "toc.jsonl");
  if (!(await fileExists(path))) return [];

  const entries: LegalLibraryTocEntry[] = [];
  for await (const row of readJsonl(path)) {
    entries.push(LegalLibraryTocEntrySchema.parse(row));
  }
  return entries;
}

export async function findLegalLibraryDocument(
  input: LegalLibraryDocumentLookupInput,
): Promise<LegalLibraryDocument | null> {
  const path = join(input.packDir, "documents.jsonl");
  const fingerprint = await documentIndexFingerprint(path);
  if (fingerprint === null) return null;

  const index = await getOrBuildDocumentIndex(fingerprint);
  const entry = index.entries.get(input.documentId);
  if (entry === undefined) return null;

  return LegalLibraryDocumentSchema.parse(JSON.parse(await readFileSlice(path, entry)));
}

export async function getLegalLibraryDocumentIndexStats(
  packDir: string,
): Promise<LegalLibraryDocumentIndexStats | null> {
  const path = join(packDir, "documents.jsonl");
  const fingerprint = await documentIndexFingerprint(path);
  if (fingerprint === null) {
    documentIndexCache.delete(path);
    return null;
  }

  const cached = documentIndexCache.get(path);
  if (cached === undefined || !sameFingerprint(cached.fingerprint, fingerprint)) {
    documentIndexCache.delete(path);
    return null;
  }

  return {
    path,
    entryCount: cached.entries.size,
    size: cached.fingerprint.size,
    mtimeMs: cached.fingerprint.mtimeMs,
  };
}

export interface TocLiteEntry {
  id: string;
  title: string;
  depth: number;
  sourceId: string;
  sourceKind: LegalSourceKind;
  articleNumber: string | null;
  pathKey: string;
  hasChildren: boolean;
}

interface LegalLibraryTocIndex {
  fingerprint: LegalLibraryDocumentIndexFingerprint;
  childrenByParent: Map<string, TocLiteEntry[]>;
}

const tocIndexCache = new Map<string, LegalLibraryTocIndex>();

// NUL separator: cannot occur in a title → no path collision (["A B"] vs ["A","B"]).
const SEP = String.fromCharCode(0);
const pathKeyOf = (segments: string[]): string => segments.join(SEP);

// ── Virtual source sections ───────────────────────────────────────────────
// The raw TOC roots are intermingled flat with no grouping. We insert virtual
// section roots (one per sourceKind present) so the rail is organized by source
// and deterministically ordered, instead of following file order. Sections are
// synthetic containers: their pathKey is namespaced ("sec:<kind>") so it can never
// collide with a real title-derived pathKey, and the real roots are re-parented
// under their section. Real subtrees still resolve by their own (unchanged) pathKey.
const SECTION_PREFIX = "sec:";

// A library section groups the TOC roots of one logical SOURCE. France ships 5
// sources, distinguished by sourceId — NOT sourceKind, which would merge the three
// case-law sources (Cassation/judilibre, Conseil d'État/jade, Conseil
// constitutionnel/constit) into a single "Jurisprudence" and mix the LEGI
// règlements with the KALI conventions collectives. Each def matches on sourceId
// (+ sourceKind to split LEGI into codes vs règlements).
interface SectionDef {
  key: string;
  label: string;
  match: (root: TocLiteEntry) => boolean;
}

const SECTION_ORDER: SectionDef[] = [
  { key: "codes", label: "Codes & lois", match: (r) => r.sourceId === "dila-legifrance-open-data" && r.sourceKind === "statute" },
  { key: "reglements", label: "Règlements", match: (r) => r.sourceId === "dila-legifrance-open-data" && r.sourceKind === "regulation" },
  { key: "kali", label: "Conventions collectives", match: (r) => r.sourceId === "kali" },
  { key: "judilibre", label: "Jurisprudence judiciaire", match: (r) => r.sourceId === "judilibre" },
  { key: "jade", label: "Jurisprudence administrative", match: (r) => r.sourceId === "jade" },
  { key: "constit", label: "Conseil constitutionnel", match: (r) => r.sourceId === "constit" },
];

// Roots from an unknown/future source fall back to a section keyed by sourceKind
// (so nothing is ever dropped), in this canonical order.
const FALLBACK_ORDER: { kind: LegalSourceKind; label: string }[] = [
  { kind: "statute", label: "Codes & lois" },
  { kind: "case_law", label: "Jurisprudence" },
  { kind: "regulation", label: "Règlements" },
  { kind: "convention", label: "Conventions collectives" },
  { kind: "constit", label: "Conseil constitutionnel" },
  { kind: "administrative_guidance", label: "Doctrine administrative" },
];
const FALLBACK_LABEL = new Map(FALLBACK_ORDER.map((f) => [f.kind, f.label]));
const FALLBACK_RANK = new Map(FALLBACK_ORDER.map((f, i) => [f.kind as string, i]));

const sectionPathKey = (key: string): string => `${SECTION_PREFIX}${key}`;

function sectionEntry(key: string, label: string): TocLiteEntry {
  return {
    id: sectionPathKey(key),
    title: label,
    depth: 0,
    sourceId: "",
    sourceKind: "statute", // synthetic container; sourceKind unused for sections
    articleNumber: null,
    pathKey: sectionPathKey(key),
    hasChildren: true,
  };
}

function sectionForRoot(root: TocLiteEntry): { key: string; label: string } {
  const def = SECTION_ORDER.find((s) => s.match(root));
  if (def) return { key: def.key, label: def.label };
  return { key: root.sourceKind, label: FALLBACK_LABEL.get(root.sourceKind) ?? "Autres" };
}

// Locale-aware, case-insensitive title sort (handles accents: Arrêt before Zèbre).
const titleCollator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });
const byTitle = (a: TocLiteEntry, b: TocLiteEntry): number =>
  titleCollator.compare(a.title, b.title);

/**
 * Re-key the raw roots (bucket "") into virtual source sections:
 *   - childrenByParent[""]            → sorted virtual section roots (canonical order)
 *   - childrenByParent["sec:<kind>"]  → that kind's real roots, sorted alphabetically
 * Real entries keep depth+1 (children of a section), and every other bucket is
 * untouched so deep subtrees still resolve by their original pathKey.
 */
function groupRootsBySource(childrenByParent: Map<string, TocLiteEntry[]>): void {
  const rawRoots = childrenByParent.get("") ?? [];
  if (rawRoots.length === 0) return;

  const buckets = new Map<string, TocLiteEntry[]>();
  const labelByKey = new Map<string, string>();
  for (const root of rawRoots) {
    const { key, label } = sectionForRoot(root);
    labelByKey.set(key, label);
    const reparented: TocLiteEntry = { ...root, depth: 1 };
    const bucket = buckets.get(key);
    if (bucket) bucket.push(reparented);
    else buckets.set(key, [reparented]);
  }

  // Named source sections first (canonical SECTION_ORDER), then any fallback
  // sections (keyed by sourceKind) in their own canonical order.
  const namedKeys = SECTION_ORDER.map((s) => s.key);
  const present = [...buckets.keys()];
  const fallbackKeys = present
    .filter((k) => !namedKeys.includes(k))
    .sort((a, b) => (FALLBACK_RANK.get(a) ?? 99) - (FALLBACK_RANK.get(b) ?? 99));
  const orderedKeys = [...namedKeys.filter((k) => buckets.has(k)), ...fallbackKeys];

  const sections: TocLiteEntry[] = [];
  for (const key of orderedKeys) {
    const roots = buckets.get(key);
    if (roots === undefined) continue;
    roots.sort(byTitle);
    childrenByParent.set(sectionPathKey(key), roots);
    sections.push(sectionEntry(key, labelByKey.get(key) ?? key));
  }

  childrenByParent.set("", sections);
}

async function buildTocIndex(
  fingerprint: LegalLibraryDocumentIndexFingerprint,
): Promise<LegalLibraryTocIndex> {
  // 1er passage : bucketer les entrées par parent (champs légers uniquement).
  const childrenByParent = new Map<string, TocLiteEntry[]>();
  const parentKeysSeen = new Set<string>(); // tout pathKey utilisé comme parent => a des enfants
  const rawByPath = new Map<
    string,
    {
      id: string;
      title: string;
      depth: number;
      sourceId: string;
      sourceKind: LegalSourceKind;
      articleNumber: string | null;
      parentKey: string;
    }
  >();
  for await (const row of readJsonl(fingerprint.path)) {
    const r = row as Record<string, unknown>;
    const path = Array.isArray(r.path) ? (r.path as string[]) : [];
    const parentPath = Array.isArray(r.parentPath) ? (r.parentPath as string[]) : [];
    const parentKey = pathKeyOf(parentPath);
    parentKeysSeen.add(parentKey);
    rawByPath.set(pathKeyOf(path), {
      id: typeof r.id === "string" ? r.id : "",
      title: typeof r.title === "string" ? r.title : "",
      depth: typeof r.depth === "number" ? r.depth : parentPath.length + 1,
      sourceId: typeof r.sourceId === "string" ? r.sourceId : "",
      sourceKind: r.sourceKind as LegalSourceKind,
      articleNumber: typeof r.articleNumber === "string" ? r.articleNumber : null,
      parentKey,
    });
  }
  // 2e passage : matérialiser, en marquant hasChildren depuis parentKeysSeen.
  for (const [myPathKey, e] of rawByPath) {
    const entry: TocLiteEntry = {
      id: e.id,
      title: e.title,
      depth: e.depth,
      sourceId: e.sourceId,
      sourceKind: e.sourceKind,
      articleNumber: e.articleNumber,
      pathKey: myPathKey,
      hasChildren: parentKeysSeen.has(myPathKey),
    };
    const bucket = childrenByParent.get(e.parentKey);
    if (bucket) bucket.push(entry);
    else childrenByParent.set(e.parentKey, [entry]);
  }
  // 3e passage : grouper les racines plates par source (sections virtuelles) + tri déterministe.
  groupRootsBySource(childrenByParent);
  // Persistance best-effort : le sommaire reconstruit est sauvegardé en sidecar
  // pour que le prochain démarrage de l'app n'ait pas à relire toc.jsonl (745 Mo).
  await writeTocIndexSidecar(fingerprint, childrenByParent);
  return { fingerprint, childrenByParent };
}

const TOC_INDEX_SIDECAR = "toc-index.v1";

function tocSidecarPathFor(tocPath: string): string {
  return join(dirname(tocPath), TOC_INDEX_SIDECAR);
}

async function loadTocIndexSidecar(
  fingerprint: LegalLibraryDocumentIndexFingerprint,
): Promise<Map<string, TocLiteEntry[]> | null> {
  const sidecarPath = tocSidecarPathFor(fingerprint.path);
  if (!(await fileExists(sidecarPath))) return null;

  try {
    const childrenByParent = new Map<string, TocLiteEntry[]>();
    let header: { v?: number; size?: number; mtimeMs?: number } | null = null;
    for await (const line of readLines(sidecarPath)) {
      if (header === null) {
        header = JSON.parse(line) as { v?: number; size?: number; mtimeMs?: number };
        if (header.size !== fingerprint.size || header.mtimeMs !== fingerprint.mtimeMs) {
          return null; // stale → rebuild
        }
        continue;
      }
      const bucket = JSON.parse(line) as { parentKey: string; entries: TocLiteEntry[] };
      childrenByParent.set(bucket.parentKey, bucket.entries);
    }
    if (header === null) return null;
    return childrenByParent;
  } catch {
    return null; // any read/parse error → rebuild
  }
}

async function writeTocIndexSidecar(
  fingerprint: LegalLibraryDocumentIndexFingerprint,
  childrenByParent: Map<string, TocLiteEntry[]>,
): Promise<void> {
  const sidecarPath = tocSidecarPathFor(fingerprint.path);
  const tmpPath = `${sidecarPath}.tmp`;
  // ÉCRITURE PAR STREAM, ligne par ligne : concaténer tous les buckets en UNE
  // string (`parts.join`) dépasse la limite de longueur de string de V8
  // (~512 Mo) sur le vrai TOC (toc.jsonl 745 Mo) → RangeError « Invalid string
  // length », le sidecar n'était jamais écrit (vu en réel). On flush chaque
  // ligne au lieu de matérialiser le fichier entier en mémoire.
  let handle: Awaited<ReturnType<typeof open>> | null = null;
  try {
    handle = await open(tmpPath, "w");
    await handle.write(
      JSON.stringify({ v: 1, size: fingerprint.size, mtimeMs: fingerprint.mtimeMs }) + "\n",
    );
    for (const [parentKey, entries] of childrenByParent) {
      await handle.write(JSON.stringify({ parentKey, entries }) + "\n");
    }
    await handle.close();
    handle = null;
    await rename(tmpPath, sidecarPath);
  } catch (error) {
    // Best-effort persistence: the in-memory index stays valid either way.
    if (handle !== null) await handle.close().catch(() => {});
    console.warn(`[legal-knowledge] failed to write toc index sidecar: ${String(error)}`);
  }
}

async function getOrBuildTocIndex(packDir: string): Promise<LegalLibraryTocIndex | null> {
  const path = join(packDir, "toc.jsonl");
  const fingerprint = await documentIndexFingerprint(path);
  if (fingerprint === null) return null;
  const cached = tocIndexCache.get(path);
  if (cached !== undefined && sameFingerprint(cached.fingerprint, fingerprint)) return cached;

  const fromSidecar = await loadTocIndexSidecar(fingerprint);
  if (fromSidecar !== null) {
    const index: LegalLibraryTocIndex = { fingerprint, childrenByParent: fromSidecar };
    tocIndexCache.set(path, index);
    return index;
  }

  const index = await buildTocIndex(fingerprint);
  tocIndexCache.set(path, index);
  return index;
}

/**
 * Force la construction + la persistance de l'index TOC d'un pack (toc.jsonl).
 * Appelé à l'installation pour réchauffer le sidecar afin que le premier accès
 * au sommaire de la bibliothèque soit rapide. No-op (rechargement sidecar) si
 * déjà à jour.
 */
export async function ensureLegalLibraryTocIndex(packDir: string): Promise<void> {
  await getOrBuildTocIndex(packDir);
}

export interface TocPage {
  entries: TocLiteEntry[];
  nextCursor: string | null;
}

function paginate(all: TocLiteEntry[], limit: number, cursor?: string): TocPage {
  const start = cursor ? Math.max(0, parseInt(cursor, 10) || 0) : 0;
  const slice = all.slice(start, start + limit);
  const end = start + slice.length;
  return { entries: slice, nextCursor: end < all.length ? String(end) : null };
}

export async function readLegalLibraryTocRoots(
  packDir: string,
  opts: { limit: number; cursor?: string },
): Promise<TocPage> {
  const index = await getOrBuildTocIndex(packDir);
  if (index === null) return { entries: [], nextCursor: null };
  return paginate(index.childrenByParent.get("") ?? [], opts.limit, opts.cursor);
}

export async function readLegalLibraryTocChildren(
  packDir: string,
  opts: { parentKey: string; limit: number; cursor?: string },
): Promise<TocPage> {
  const index = await getOrBuildTocIndex(packDir);
  if (index === null) return { entries: [], nextCursor: null };
  return paginate(index.childrenByParent.get(opts.parentKey) ?? [], opts.limit, opts.cursor);
}

async function* readJsonl(path: string): AsyncIterable<unknown> {
  const lines = iterateJsonlLines(createReadStream(path, { encoding: "utf8" }));

  for await (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    yield JSON.parse(trimmed);
  }
}

async function* readLines(path: string): AsyncIterable<string> {
  const lines = iterateJsonlLines(createReadStream(path, { encoding: "utf8" }));

  for await (const line of lines) {
    if (line.length === 0) continue;
    yield line;
  }
}

async function fileExists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null)) !== null;
}

async function documentIndexFingerprint(
  path: string,
): Promise<LegalLibraryDocumentIndexFingerprint | null> {
  const stats = await stat(path).catch(() => null);
  if (stats === null || !stats.isFile()) return null;
  return { path, size: stats.size, mtimeMs: stats.mtimeMs };
}

const OFFSET_INDEX_SIDECAR = "documents.offset-index.v1";

function sidecarPathFor(documentsPath: string): string {
  return join(dirname(documentsPath), OFFSET_INDEX_SIDECAR);
}

async function getOrBuildDocumentIndex(
  fingerprint: LegalLibraryDocumentIndexFingerprint,
): Promise<LegalLibraryDocumentIndex> {
  const cached = documentIndexCache.get(fingerprint.path);
  if (cached !== undefined && sameFingerprint(cached.fingerprint, fingerprint)) return cached;

  const fromSidecar = await loadDocumentIndexSidecar(fingerprint);
  const entries = fromSidecar ?? (await buildDocumentIndex(fingerprint.path));
  const index: LegalLibraryDocumentIndex = { fingerprint, entries };
  documentIndexCache.set(fingerprint.path, index);
  return index;
}

/**
 * Force construction + persistence of the offset index for a pack's
 * documents.jsonl. Called at install time to warm the sidecar so the first
 * document open is fast. No-op (cheap sidecar reload) if already fresh.
 */
export async function ensureLegalDocumentOffsetIndex(packDir: string): Promise<void> {
  const path = join(packDir, "documents.jsonl");
  const fingerprint = await documentIndexFingerprint(path);
  if (fingerprint === null) return;
  await getOrBuildDocumentIndex(fingerprint);
}

async function loadDocumentIndexSidecar(
  fingerprint: LegalLibraryDocumentIndexFingerprint,
): Promise<Map<string, LegalLibraryDocumentIndexEntry> | null> {
  const sidecarPath = sidecarPathFor(fingerprint.path);
  if (!(await fileExists(sidecarPath))) return null;

  try {
    const entries = new Map<string, LegalLibraryDocumentIndexEntry>();
    let header: { v?: number; size?: number; mtimeMs?: number } | null = null;
    for await (const line of readLines(sidecarPath)) {
      if (header === null) {
        header = JSON.parse(line) as { v?: number; size?: number; mtimeMs?: number };
        if (header.size !== fingerprint.size || header.mtimeMs !== fingerprint.mtimeMs) {
          return null; // stale → rebuild
        }
        continue;
      }
      const tab1 = line.indexOf("\t");
      const tab2 = line.indexOf("\t", tab1 + 1);
      if (tab1 < 0 || tab2 < 0) continue;
      const id = line.slice(0, tab1);
      const offset = Number(line.slice(tab1 + 1, tab2));
      const length = Number(line.slice(tab2 + 1));
      entries.set(id, { offset, length });
    }
    if (header === null) return null;
    return entries;
  } catch {
    return null; // any read/parse error → rebuild
  }
}

async function writeDocumentIndexSidecar(
  fingerprint: LegalLibraryDocumentIndexFingerprint,
  entries: Map<string, LegalLibraryDocumentIndexEntry>,
): Promise<void> {
  const sidecarPath = sidecarPathFor(fingerprint.path);
  const tmpPath = `${sidecarPath}.tmp`;
  try {
    const parts: string[] = [
      JSON.stringify({ v: 1, size: fingerprint.size, mtimeMs: fingerprint.mtimeMs }),
    ];
    for (const [id, entry] of entries) {
      parts.push(`${id}\t${entry.offset}\t${entry.length}`);
    }
    await writeFile(tmpPath, parts.join("\n") + "\n", "utf8");
    await rename(tmpPath, sidecarPath);
  } catch (error) {
    // Best-effort persistence: the in-memory index stays valid either way.
    console.warn(`[legal-knowledge] failed to write offset index sidecar: ${String(error)}`);
  }
}

async function buildDocumentIndex(
  path: string,
): Promise<Map<string, LegalLibraryDocumentIndexEntry>> {
  const entries = await scanDocumentIndex(path);
  const fingerprint = await documentIndexFingerprint(path);
  if (fingerprint !== null) {
    await writeDocumentIndexSidecar(fingerprint, entries);
  }
  return entries;
}

async function scanDocumentIndex(
  path: string,
): Promise<Map<string, LegalLibraryDocumentIndexEntry>> {
  const entries = new Map<string, LegalLibraryDocumentIndexEntry>();
  let offset = 0;
  let lineStart = 0;
  let pending: Buffer = Buffer.alloc(0);

  for await (const chunk of createReadStream(path) as AsyncIterable<Buffer>) {
    const buffer: Buffer = chunk;
    let searchStart = 0;
    for (let index = 0; index < buffer.length; index += 1) {
      if (buffer.at(index) !== 10) continue;

      const linePart = Buffer.from(buffer.subarray(searchStart, index));
      const line = pending.length === 0 ? linePart : Buffer.concat([pending, linePart]);
      addDocumentIndexEntry(entries, lineStart, line);
      pending = Buffer.alloc(0);
      offset += index - searchStart + 1;
      lineStart = offset;
      searchStart = index + 1;
    }

    if (searchStart < buffer.length) {
      const rest = Buffer.from(buffer.subarray(searchStart));
      pending = pending.length === 0 ? rest : Buffer.concat([pending, rest]);
      offset += rest.length;
    }
  }

  addDocumentIndexEntry(entries, lineStart, pending);
  return entries;
}

/**
 * Cheap id extraction from the START of a JSONL line. Real lines are shaped
 * `{"id":"…",…}` with `id` always first, so we only decode the first ~200 bytes
 * (enough for the id, never the multi-KB `text` field) and match the leading
 * `{"id":"…"` pattern. Returns null when the fast path does not apply, letting
 * the caller fall back to a full JSON.parse so no entry is ever lost.
 */
export function extractLeadingId(line: Buffer): string | null {
  const head = line.subarray(0, 200).toString("utf8");
  const match = head.match(/^\s*\{"id":"((?:[^"\\]|\\.)*)"/);
  if (match === null) return null;
  try {
    return JSON.parse(`"${match[1]}"`) as string;
  } catch {
    return null;
  }
}

function addDocumentIndexEntry(
  entries: Map<string, LegalLibraryDocumentIndexEntry>,
  offset: number,
  line: Buffer,
): void {
  const length = line.at(-1) === 13 ? line.length - 1 : line.length;
  if (length === 0) return;
  const slice = line.subarray(0, length);
  const fastId = extractLeadingId(slice);
  if (fastId !== null) {
    entries.set(fastId, { offset, length });
    return;
  }
  const parsed = z
    .object({ id: z.string().min(1) })
    .parse(JSON.parse(slice.toString("utf8")));
  entries.set(parsed.id, { offset, length });
}

async function readFileSlice(path: string, entry: LegalLibraryDocumentIndexEntry): Promise<string> {
  const file = await open(path, "r");
  try {
    const buffer = Buffer.alloc(entry.length);
    const { bytesRead } = await file.read(buffer, 0, entry.length, entry.offset);
    return buffer.subarray(0, bytesRead).toString("utf8");
  } finally {
    await file.close();
  }
}

function sameFingerprint(
  left: LegalLibraryDocumentIndexFingerprint,
  right: LegalLibraryDocumentIndexFingerprint,
): boolean {
  return left.path === right.path && left.size === right.size && left.mtimeMs === right.mtimeMs;
}
