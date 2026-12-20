import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";

import { iterateJsonlLines } from "./jsonl-lines.js";

import Database from "better-sqlite3-multiple-ciphers";
import { z } from "zod";

import type { LegalSearchHit } from "./search-index.js";
import { openLegalPackDb } from "./legal-pack-db.js";
import { expandQueryTerms } from "./legal-query-expansion.js";
import { parseArticleRefs } from "./article-ref.js";
import { sourceAuthorityTier } from "./source-authority.js";
import { classifyQueryDomain, codeTitleMatchesDomain } from "./legal-domain.js";
import { reciprocalRankFusion } from "./rrf.js";
import type { DenseHit } from "./legal-vector-search.js";
import { JurisdictionIdSchema, LegalSourceKindSchema, type LegalSourceKind } from "./types.js";

export interface LegalLibrarySearchInput {
  packDir: string;
  query: string;
  limit: number;
  filters?: {
    sourceKinds?: LegalSourceKind[];
    codeTitle?: string;
    fromDate?: string;
    toDate?: string;
  };
  /**
   * Recherche dense optionnelle (vec0 KNN sur le pack chiffré). Injectée par le
   * contexte serveur. `sqlitePath` = chemin du search.sqlite Cœur déjà résolu.
   * - ABSENTE (undefined) → chemin FTS-only STRICTEMENT identique à Phase 1.
   * - Présente mais renvoyant [] (dense KO : bge-m3 absent, Ollama down) → chemin
   *   hybride avec denseHits vide : la RRF dégénère en identité sur le classement
   *   FTS, donc l'ORDRE reste FTS — mais la fenêtre de candidats est élargie
   *   (`hybridCandidateLimit`), donc le résultat n'est PAS byte-identique au cas
   *   `undefined` (recall potentiellement un peu plus large, ordre inchangé).
   */
  denseSearch?: (args: { sqlitePath: string; query: string; k: number }) => Promise<DenseHit[]>;
}

const SearchableLegalChunkSchema = z.object({
  id: z.string().min(1),
  documentId: z.string().min(1).nullable().optional(),
  title: z.string().min(1),
  sourceId: z.string().min(1),
  sourceKind: LegalSourceKindSchema.optional(),
  jurisdictionId: JurisdictionIdSchema,
  citation: z.string().min(1),
  url: z.string().url(),
  codeTitle: z.string().min(1).nullable().optional(),
  effectiveDate: z.string().min(1).nullable().optional(),
  articleNumber: z.string().min(1).nullable().optional(),
  decisionNumber: z.string().min(1).nullable().optional(),
  text: z.string().min(1),
});

type SearchableLegalChunk = z.infer<typeof SearchableLegalChunkSchema>;

// Step-1 ranking row: every displayable column EXCEPT the heavy `text`, plus
// the rowid used to hydrate `text` for the finalists in step 2.
const RankCandidateSchema = SearchableLegalChunkSchema.omit({ text: true }).extend({
  rowid: z.number().int().nonnegative(),
});
type RankCandidate = z.infer<typeof RankCandidateSchema>;

const HydratedTextSchema = z.object({
  rowid: z.number().int().nonnegative(),
  // `text` est TEXT (nullable) dans le schéma SQLite : un body NULL ne doit PAS
  // faire échouer le parse (sinon le finaliste disparaît de la map d'hydratation
  // → drop silencieux sous le `limit` demandé). On le normalise en "" ; la
  // décision d'exclure un hit au texte vide reste portée par querySqliteSearch.
  text: z
    .string()
    .nullable()
    .transform((value) => value ?? ""),
});

interface RankedCandidate {
  readonly chunk: RankCandidate;
  readonly score: number;
  readonly authority: number;
}

type SqliteSearchTable = "legal_chunks_fts" | "chunks_fts";
const MAX_LEGAL_SEARCH_LIMIT = 100;

/** Fenêtres de candidats élargies AVANT fusion quand le dense est actif. */
const HYBRID_CANDIDATE_WINDOW = 200;
function hybridCandidateLimit(limit: number): number {
  return Math.min(Math.max(limit * 4, 50), HYBRID_CANDIDATE_WINDOW);
}

const SqliteTableSchema = z.object({ name: z.string() });

type SqliteDatabase = Database.Database;
type SqliteValue = string | number | null;

/**
 * Ouvre un `search.sqlite` de pack en LECTURE. Le pack est chiffré au repos
 * (clé du coffre, PRAXIA_DB_KEY). `openLegalPackDb` est déjà FAIL-SAFE : il
 * retourne `null` (jamais throw) quand la clé est absente/invalide, le fichier
 * absent, ou l'ouverture chiffrée échoue — le caller dégrade alors en [] (un pack
 * non monté ne doit jamais casser la recherche).
 *
 * NB : réservé au `search.sqlite` CHIFFRÉ. Le `legal.sqlite` LEGACY reste plaintext
 * et garde son open nu dans `searchLegacyLegalSqlite` (cf. Décision transverse §3).
 */
function openPackDbForRead(path: string): SqliteDatabase | null {
  return openLegalPackDb(path, { readonly: true });
}

export interface LegalLibraryCoverage {
  /** sourceKinds whose search index is present and queryable right now. */
  ready: LegalSourceKind[];
  /** sourceKinds whose search index is still being downloaded/built. */
  pending: LegalSourceKind[];
}

/**
 * Returns which sourceKinds are ready (index on disk) vs pending (still downloading).
 * Core sourceKinds (from `coverage.sourceKinds`) are always ready once the pack is
 * installed. Additional tiers (e.g. case_law) are ready only when their
 * `<tierPath>/search.sqlite` exists.
 * Manifest absent / unreadable → `{ ready: [], pending: [] }` (no pack installed).
 */
export async function getLegalLibraryCoverage(packDir: string): Promise<LegalLibraryCoverage> {
  let raw: string;
  try {
    raw = await readFile(join(packDir, "manifest.json"), "utf8");
  } catch {
    return { ready: [], pending: [] };
  }

  let parsed: { coverage?: { sourceKinds?: unknown }; additionalTiers?: unknown };
  try {
    parsed = JSON.parse(raw) as typeof parsed;
  } catch {
    return { ready: [], pending: [] };
  }

  // Core sourceKinds — present in the manifest's coverage section.
  const rawSourceKinds = parsed.coverage?.sourceKinds;
  const coreKinds: LegalSourceKind[] = [];
  if (Array.isArray(rawSourceKinds)) {
    for (const kind of rawSourceKinds) {
      const parse = LegalSourceKindSchema.safeParse(kind);
      if (parse.success) coreKinds.push(parse.data);
    }
  }

  // Additional tiers: ready only when their search.sqlite exists on disk.
  const ready: LegalSourceKind[] = [...coreKinds];
  const pending: LegalSourceKind[] = [];

  if (Array.isArray(parsed.additionalTiers)) {
    for (const entry of parsed.additionalTiers) {
      const tierName = (entry as { tier?: unknown })?.tier;
      const tierPath = (entry as { path?: unknown })?.path;
      if (typeof tierPath !== "string" || !/^[a-z0-9-]{1,80}$/.test(tierPath)) continue;
      // Map tier name to LegalSourceKind — currently "case_law" tier → "case_law" kind.
      const kindParse = LegalSourceKindSchema.safeParse(tierName);
      if (!kindParse.success) continue;
      const kind = kindParse.data;
      const sqlitePath = join(packDir, tierPath, "search.sqlite");
      if (await fileExists(sqlitePath)) {
        ready.push(kind);
      } else {
        pending.push(kind);
      }
    }
  }

  return { ready, pending };
}

export async function searchLegalLibrary(
  input: LegalLibrarySearchInput,
): Promise<LegalSearchHit[]> {
  const limit = normalizeLimit(input.limit);
  validateDateFilter(input.filters?.fromDate, "fromDate");
  validateDateFilter(input.filters?.toDate, "toDate");

  const queryTerms = tokenize(input.query);
  if (queryTerms.length === 0) return [];

  // Domaine juridique de la requête (Code du travail / civil / pénal…), classé UNE
  // fois sur la requête BRUTE (les phrases à apostrophe « période d'essai » se
  // perdraient sur les tokens). Sert à remonter les articles du bon code quand une
  // notion existe dans plusieurs codes (cf. legal-domain.ts). `null` → aucun effet.
  const domain = classifyQueryDomain(input.query);

  // Références d'article (« L. 1235-3 ») : lookup EXACT par articleNumber, sorti
  // en tête quel que soit le score lexical (le tokenizer casse ces numéros).
  const refs = parseArticleRefs(input.query);

  const sqlitePath = join(input.packDir, "search.sqlite");
  if (await fileExists(sqlitePath)) {
    const exact = refs.length > 0 ? lookupByArticleRef({ path: sqlitePath, refs, limit }) : [];
    let sqliteHits: LegalSearchHit[] | null;
    if (input.denseSearch !== undefined) {
      // Chemin hybride : KNN dense (vec0) + FTS, fusionnés par RRF. Toute défaillance
      // du dense (bge-m3 absent, Ollama down) dégrade en [] → FTS-only (Phase 1).
      let denseHits: DenseHit[] = [];
      try {
        denseHits = await input.denseSearch({
          sqlitePath,
          query: input.query,
          k: hybridCandidateLimit(limit),
        });
      } catch {
        denseHits = [];
      }
      sqliteHits = searchSqliteWithDense({
        path: sqlitePath,
        queryTerms,
        limit,
        filters: input.filters,
        denseHits,
        domain,
      });
    } else {
      sqliteHits = searchSqliteIfAvailable({
        path: sqlitePath,
        queryTerms,
        limit,
        filters: input.filters,
        domain,
      });
    }
    if (sqliteHits !== null) {
      // Tiering (plan fast-install Phase 3) : si le pack a des paliers
      // additionnels (jurisprudence), interroger AUSSI leur index et fusionner.
      // Un palier pas encore installé (download en fond) est simplement absent →
      // la recherche reste sur le Cœur. Pack mono = aucun palier → inchangé.
      const tierPaths = await tierSearchIndexPaths(input.packDir);
      let finalHits: LegalSearchHit[];
      if (tierPaths.length === 0) {
        finalHits = sqliteHits;
      } else {
        const merged: LegalSearchHit[] = [...sqliteHits];
        for (const tierPath of tierPaths) {
          if (!(await fileExists(tierPath))) continue;
          const tierHits = searchSqliteIfAvailable({
            path: tierPath,
            queryTerms,
            limit,
            filters: input.filters,
            domain,
          });
          if (tierHits !== null) merged.push(...tierHits);
        }
        finalHits = merged.length === sqliteHits.length ? sqliteHits : mergeTopHits(merged, limit);
      }
      return prependExactHits(exact, finalHits, limit);
    }
  }

  // Legacy monolithic pack (the format actually installed for many users):
  // a single legal.sqlite with a CONTENTLESS FTS5 index + gzip-compressed
  // bodies in legal_chunks.text_gzip. The agent and library share this engine,
  // so handling it here makes the already-installed France pack searchable.
  const legacyPath = join(input.packDir, "legal.sqlite");
  if (await fileExists(legacyPath)) {
    return searchLegacyLegalSqlite({ path: legacyPath, queryTerms, limit, filters: input.filters });
  }

  return streamSearchJsonl({
    path: join(input.packDir, "chunks.jsonl"),
    queryTerms,
    limit,
    filters: input.filters,
    domain,
    refs,
  });
}

/**
 * Chemins des index `search.sqlite` des paliers additionnels (jurisprudence),
 * lus depuis `additionalTiers` du manifeste actif. Le segment de chemin est
 * RE-VALIDÉ (minuscules/chiffres/tiret) avant le join — défense anti-traversal
 * même si le manifeste sur disque a été altéré. Manifeste absent/illisible ou
 * sans paliers → tableau vide (comportement mono inchangé).
 */
async function tierSearchIndexPaths(packDir: string): Promise<string[]> {
  let raw: string;
  try {
    raw = await readFile(join(packDir, "manifest.json"), "utf8");
  } catch {
    return [];
  }
  let parsed: { additionalTiers?: unknown };
  try {
    parsed = JSON.parse(raw) as { additionalTiers?: unknown };
  } catch {
    return [];
  }
  if (!Array.isArray(parsed.additionalTiers)) return [];
  const paths: string[] = [];
  for (const entry of parsed.additionalTiers) {
    const path = (entry as { path?: unknown })?.path;
    if (typeof path === "string" && /^[a-z0-9-]{1,80}$/.test(path)) {
      paths.push(join(packDir, path, "search.sqlite"));
    }
  }
  return paths;
}

/**
 * Fusionne les hits de plusieurs index de paliers : dédoublonne par `id` (garde
 * le meilleur score), trie par score décroissant, tronque à `limit`. Les scores
 * sont produits par le même scorer JS (comparable d'un index à l'autre).
 */
function mergeTopHits(hits: readonly LegalSearchHit[], limit: number): LegalSearchHit[] {
  const byId = new Map<string, LegalSearchHit>();
  for (const hit of hits) {
    const existing = byId.get(hit.id);
    if (existing === undefined || hit.score > existing.score) byId.set(hit.id, hit);
  }
  return [...byId.values()].sort((left, right) => right.score - left.score).slice(0, limit);
}

function lookupByArticleRef(input: {
  path: string;
  refs: readonly string[];
  limit: number;
}): LegalSearchHit[] {
  const db = openPackDbForRead(input.path);
  if (db === null) return [];
  try {
    const norm = (col: string) => `REPLACE(REPLACE(UPPER(${col}), ' ', ''), '.', '')`;
    const placeholders = input.refs.map(() => "?").join(", ");
    const rows = db
      .prepare(
        `SELECT id, documentId, title, sourceId, sourceKind, jurisdictionId, citation, url,
                codeTitle, effectiveDate, articleNumber, decisionNumber, text
         FROM legal_chunks
         WHERE ${norm("articleNumber")} IN (${placeholders})
         LIMIT ?`,
      )
      .all(...input.refs, input.limit);
    const hits: LegalSearchHit[] = [];
    for (const row of rows) {
      const parsed = SearchableLegalChunkSchema.safeParse(row);
      if (parsed.success) hits.push(toSearchHit(parsed.data, [], EXACT_ARTICLE_SCORE));
    }
    return hits;
  } finally {
    db.close();
  }
}

function searchSqliteIfAvailable(input: {
  path: string;
  queryTerms: readonly string[];
  limit: number;
  filters: LegalLibrarySearchInput["filters"];
  domain: string | null;
}): LegalSearchHit[] | null {
  const db = openPackDbForRead(input.path);
  // Clé absente/fausse → pack non monté : dégrade en [] (jamais d'échec pour les
  // 12 lecteurs). `null` ici n'est PAS le même cas que `findSqliteSearchPlan` null
  // (DB ouverte mais sans table FTS) : on renvoie [] (pas null) pour ne pas
  // déclencher le fallback legacy/jsonl plaintext sur un pack censé être chiffré.
  if (db === null) return [];

  try {
    const plan = findSqliteSearchPlan(db);
    if (plan === null) return null;
    try {
      return querySqliteSearch(db, plan, input);
    } catch (error) {
      throw sqliteIndexError("invalid", error);
    }
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("legal search sqlite index"))
      throw error;
    throw sqliteIndexError("invalid", error);
  } finally {
    db.close();
  }
}

/**
 * Chemin hybride dense+FTS. Récupère la fenêtre élargie de candidats FTS
 * (rowid+autorité), fusionne avec les rowids dense (vec0 KNN, fournis par l'appel
 * séparé legalVectorSearch) via RRF (k=60), réordonne par PRIOR D'AUTORITÉ
 * (Phase 1) puis score RRF, tronque à `limit`, hydrate le texte. `denseHits` vide
 * → comportement FTS-only (les candidats FTS sont juste re-tronqués à `limit`).
 * Même opener à clé que `searchSqliteIfAvailable` (search.sqlite CHIFFRÉ). vec0
 * n'est PAS chargé ici : ce chemin ne fait que du FTS + hydratation. `null` (clé/
 * fichier KO) → l'appelant dégrade en FTS-only.
 */
function searchSqliteWithDense(input: {
  path: string;
  queryTerms: readonly string[];
  limit: number;
  filters: LegalLibrarySearchInput["filters"];
  denseHits: readonly DenseHit[];
  domain: string | null;
}): LegalSearchHit[] | null {
  const db = openPackDbForRead(input.path);
  if (db === null) return [];
  try {
    const plan = findSqliteSearchPlan(db);
    if (plan === null) return null;

    const window = hybridCandidateLimit(input.limit);
    const ftsRanked = rankSqliteCandidates(db, plan, {
      queryTerms: input.queryTerms,
      filters: input.filters,
      candidateLimit: window,
      keep: window,
    });

    // Index chunk par rowid (les candidats FTS portent les colonnes affichables ;
    // le dense n'apporte que des rowids).
    const byRowid = new Map<number, RankedCandidate>();
    for (const cand of ftsRanked) byRowid.set(cand.chunk.rowid, cand);

    // Classement FTS (par rowid) et classement dense (par rowid) pour la RRF.
    const ftsRanking = ftsRanked.map((c) => c.chunk.rowid);
    const denseRanking = input.denseHits.map((h) => h.rowid);

    const fused = reciprocalRankFusion<number>(
      [ftsRanking, denseRanking],
      (rowid) => String(rowid),
      60,
    );

    // Hydrater les colonnes affichables des rowids dense ABSENTS des candidats FTS.
    const denseOnlyRowids = fused.map((f) => f.item).filter((rowid) => !byRowid.has(rowid));
    if (denseOnlyRowids.length > 0) {
      for (const cand of fetchRankCandidatesByRowid(db, plan, denseOnlyRowids, input.queryTerms)) {
        byRowid.set(cand.chunk.rowid, cand);
      }
    }

    // Réordonner : prior d'autorité (asc) PUIS score RRF (desc). Tronquer à limit.
    // NB (limitation connue) : les hits gardent leur `.score` LÉGER (scoreChunkWithoutText),
    // PAS le score RRF — volontaire pour que le merge cross-palier (`mergeTopHits`,
    // Cœur dense + jurisprudence FTS) compare sur une échelle homogène. Conséquence :
    // l'ordre RRF dense est tenu tant qu'il n'y a pas de merge palier (Cœur-seul) ;
    // s'il y a fusion avec la jurisprudence, le bénéfice dense se réduit au recall
    // (quels chunks Cœur survivent), le tri final retombant sur le score léger.
    // Départage DOMAINE en clé PRIMAIRE (avant la troncature à limit) : quand la
    // requête a un domaine classé, les articles du bon code remontent — de façon
    // STABLE (l'ordre autorité→RRF est préservé À L'INTÉRIEUR de chaque groupe).
    // Mesuré : +33% de top-3, ZÉRO régression (cf. legal-domain.ts). Domaine null →
    // les deux groupes ont la même clé → tri identique à avant (aucun effet).
    const ordered = fused
      .map((f) => ({ cand: byRowid.get(f.item), rrf: f.score }))
      .filter((e): e is { cand: RankedCandidate; rrf: number } => e.cand !== undefined)
      .sort(
        (a, b) =>
          domainRank(a.cand, input.domain) - domainRank(b.cand, input.domain) ||
          a.cand.authority - b.cand.authority ||
          b.rrf - a.rrf,
      )
      .slice(0, input.limit)
      .map((e) => e.cand);

    return hydrateRankedToHits(db, plan, ordered, input.queryTerms);
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("legal search sqlite index")) throw error;
    throw sqliteIndexError("invalid", error);
  } finally {
    db.close();
  }
}

/**
 * Hydrate les colonnes de classement (sans texte) pour des rowids donnés (les
 * candidats dense-only que le FTS n'a pas remontés). Score léger + autorité comme
 * pour les candidats FTS. rowid bindé en BigInt (piège multiple-ciphers).
 *
 * ⚠️ SPARSE-ROW (MINOR connu) : `RankCandidateSchema` exige `citation` (.min(1))
 * et `url` NON-nullables. Un chunk dense-only dont la ligne a citation OU url
 * NULL/vide échoue `safeParse` → `continue` → le hit dense DISPARAÎT (drop sous le
 * `limit`). Les chunks de loi (Cœur) portent toujours citation+url, donc OK en
 * pratique. Si B-build produit un jour des chunks dense sans citation/url, relâcher
 * ICI le schéma (variante nullable pour le chemin dense-only), PAS dans le FTS.
 */
function fetchRankCandidatesByRowid(
  db: SqliteDatabase,
  plan: SqliteSearchPlan,
  rowids: readonly number[],
  queryTerms: readonly string[],
): RankedCandidate[] {
  if (rowids.length === 0) return [];
  const source = plan.externalContent ? "legal_chunks" : plan.table;
  const placeholders = rowids.map(() => "?").join(", ");
  const rows = db
    .prepare(
      `SELECT rowid AS rowid, id AS id, documentId AS documentId, title AS title, sourceId AS sourceId,
              sourceKind AS sourceKind, jurisdictionId AS jurisdictionId, citation AS citation,
              url AS url, codeTitle AS codeTitle, effectiveDate AS effectiveDate,
              articleNumber AS articleNumber, decisionNumber AS decisionNumber
       FROM ${source} WHERE rowid IN (${placeholders})`,
    )
    .all(...rowids.map((r) => BigInt(r)));
  const out: RankedCandidate[] = [];
  for (const row of rows) {
    const parsed = RankCandidateSchema.safeParse(row);
    if (!parsed.success) continue;
    const chunk = parsed.data;
    const score = scoreChunkWithoutText(queryTerms, chunk);
    const authority = sourceAuthorityTier({
      sourceKind: chunk.sourceKind ?? null,
      citation: chunk.citation ?? null,
    });
    out.push({ chunk, score, authority });
  }
  return out;
}

const LegacyLegalRowSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  sourceId: z.string().min(1),
  sourceKind: z.string().nullable(),
  jurisdictionId: z.string().min(1),
  citation: z.string().min(1),
  url: z.string().min(1),
  textGzip: z.instanceof(Uint8Array),
});

/**
 * Search the legacy monolithic legal.sqlite (contentless FTS5 + gzip bodies).
 * The FTS table stores only the index; the displayable columns and the
 * gzip-compressed text live in legal_chunks, joined by rowid. Mirrors the
 * scoring/snippeting of the new-format reader so callers see identical hits.
 */
function searchLegacyLegalSqlite(input: {
  path: string;
  queryTerms: readonly string[];
  limit: number;
  filters: LegalLibrarySearchInput["filters"];
}): LegalSearchHit[] {
  if (input.filters?.sourceKinds?.length === 0) return [];

  let db: SqliteDatabase;
  try {
    db = new Database(input.path, { readonly: true, fileMustExist: true });
  } catch (error) {
    throw sqliteIndexError("unreadable", error);
  }

  try {
    const rows = db
      .prepare(
        `SELECT c.id AS id, c.title AS title, c.source_id AS sourceId, c.source_kind AS sourceKind,
                c.jurisdiction_id AS jurisdictionId, c.citation AS citation, c.url AS url, c.text_gzip AS textGzip
         FROM legal_chunks_fts AS f
         JOIN legal_chunks AS c ON c.rowid = f.rowid
         WHERE legal_chunks_fts MATCH ?
         ORDER BY rank
         LIMIT ?`,
      )
      .all(sqliteMatchQuery(input.queryTerms), sqliteCandidateLimit(input.limit));

    const hits: LegalSearchHit[] = [];
    for (const row of rows) {
      const parsed = LegacyLegalRowSchema.safeParse(row);
      if (!parsed.success) continue;
      const data = parsed.data;

      const sourceKind = LegalSourceKindSchema.safeParse(data.sourceKind);
      if (input.filters?.sourceKinds !== undefined) {
        if (!sourceKind.success || !input.filters.sourceKinds.includes(sourceKind.data)) continue;
      }

      const jurisdiction = JurisdictionIdSchema.safeParse(data.jurisdictionId);
      if (!jurisdiction.success) continue;

      let text: string;
      try {
        text = gunzipSync(data.textGzip).toString("utf8");
      } catch {
        continue;
      }
      if (text.length === 0) continue;

      const chunk: SearchableLegalChunk = {
        id: data.id,
        title: data.title,
        sourceId: data.sourceId,
        sourceKind: sourceKind.success ? sourceKind.data : undefined,
        jurisdictionId: jurisdiction.data,
        citation: data.citation,
        url: data.url,
        text,
      };
      const score = scoreChunk(input.queryTerms, chunk);
      if (score > 0) pushTopHit(hits, toSearchHit(chunk, input.queryTerms, score), input.limit);
    }
    return hits;
  } catch (error) {
    if (error instanceof Error && error.message.startsWith("legal search sqlite index")) throw error;
    throw sqliteIndexError("invalid", error);
  } finally {
    db.close();
  }
}

function findSqliteSearchTable(db: SqliteDatabase): SqliteSearchTable | null {
  const rows = db
    .prepare("SELECT name FROM sqlite_master WHERE name IN ('legal_chunks_fts', 'chunks_fts')")
    .all();
  const names = new Set<string>();
  for (const row of rows) {
    const parsed = SqliteTableSchema.safeParse(row);
    if (parsed.success) names.add(parsed.data.name);
  }

  if (names.has("legal_chunks_fts")) return "legal_chunks_fts";
  if (names.has("chunks_fts")) return "chunks_fts";
  return null;
}

interface SqliteSearchPlan {
  table: SqliteSearchTable;
  externalContent: boolean;
}

/**
 * Resolve which FTS vtable to query and whether the index is external-content
 * (displayable columns live in the normal `legal_chunks` table, joined by
 * rowid) or the legacy all-in-fts layout (every column inside the vtable).
 */
function findSqliteSearchPlan(db: SqliteDatabase): SqliteSearchPlan | null {
  const table = findSqliteSearchTable(db);
  if (table === null) return null;
  const hasContent =
    db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='legal_chunks'")
      .get() != null;
  return { table, externalContent: hasContent };
}

/**
 * Two-step SQLite search. On the 17.6 GB index, dragging the long `text`
 * column for every ranked candidate cost 1-3 s; ranking the candidates on the
 * light columns and hydrating `text` only for the final `limit` hits brings the
 * query under ~500 ms. Both index layouts (external-content and all-in-fts) go
 * through this path; only `streamSearchJsonl`/`searchLegacyLegalSqlite` keep the
 * inline-text scoring (they already hold the body in hand).
 */
function querySqliteSearch(
  db: SqliteDatabase,
  plan: SqliteSearchPlan,
  input: {
    queryTerms: readonly string[];
    limit: number;
    filters: LegalLibrarySearchInput["filters"];
    domain: string | null;
  },
): LegalSearchHit[] {
  // Sans domaine : on garde EXACTEMENT `limit` (comportement historique). Avec un
  // domaine classé : on garde une fenêtre plus large pour pouvoir remonter les
  // articles du bon code (départage stable) AVANT la troncature à `limit`.
  const candidateLimit = sqliteRankCandidateLimit(input.limit);
  const keep = input.domain ? candidateLimit : input.limit;
  const ranked = rankSqliteCandidates(db, plan, {
    queryTerms: input.queryTerms,
    filters: input.filters,
    candidateLimit,
    keep,
  });
  // Départage DOMAINE (clé primaire) en préservant l'ordre autorité→score d'origine
  // dans chaque groupe, puis troncature à `limit`. Domaine null → `ranked` déjà de
  // taille `limit`, le tri stable ne change rien.
  const ordered = input.domain
    ? [...ranked].sort((a, b) => compareRanked(a, b, input.domain)).slice(0, input.limit)
    : ranked;
  return hydrateRankedToHits(db, plan, ordered, input.queryTerms);
}

/**
 * Step-1 ranking partagé : produit jusqu'à `keep` RankedCandidate (rowid + score
 * léger + autorité), triés par autorité puis score. `candidateLimit` borne la
 * fenêtre FTS récupérée (élargie en mode hybride). Extrait de querySqliteSearch
 * pour que le chemin dense réutilise EXACTEMENT le même classement FTS.
 */
function rankSqliteCandidates(
  db: SqliteDatabase,
  plan: SqliteSearchPlan,
  input: {
    queryTerms: readonly string[];
    filters: LegalLibrarySearchInput["filters"];
    candidateLimit: number;
    keep: number;
  },
): RankedCandidate[] {
  if (input.filters?.sourceKinds?.length === 0) return [];

  // External-content: read the displayable columns from `legal_chunks` (alias
  // c) via JOIN on rowid; the vtable only stores postings. Legacy all-in-fts:
  // every column lives in the vtable, so query it directly (no prefix).
  const c = plan.externalContent ? "c." : "";
  const from = plan.externalContent
    ? `${plan.table} AS f JOIN legal_chunks AS c ON c.rowid = f.rowid`
    : `${plan.table}`;

  const filterValues: SqliteValue[] = [];
  const where = [`${plan.table} MATCH ?`];
  if (input.filters?.sourceKinds !== undefined) {
    where.push(`${c}sourceKind IN (${input.filters.sourceKinds.map(() => "?").join(", ")})`);
    filterValues.push(...input.filters.sourceKinds);
  }
  if (input.filters?.codeTitle !== undefined) {
    where.push(`${c}codeTitle = ?`);
    filterValues.push(input.filters.codeTitle);
  }
  if (input.filters?.fromDate !== undefined) {
    where.push(`${c}effectiveDate >= ?`);
    filterValues.push(input.filters.fromDate);
  }
  if (input.filters?.toDate !== undefined) {
    where.push(`${c}effectiveDate <= ?`);
    filterValues.push(input.filters.toDate);
  }

  // Step 1 — rank the candidates WITHOUT reading `text`. We carry the rowid so
  // the few finalists can have their text hydrated in step 2. Deux passes MATCH
  // fusionnées : les termes-cœur en AND (précis) d'abord, puis l'OR-étendu comble
  // pour le recall (cf. fetchAndThenOrCandidates).
  const candidateStmt = db.prepare(
    `SELECT ${plan.externalContent ? "c.rowid" : `${plan.table}.rowid`} AS rowid,
            ${c}id AS id, ${c}documentId AS documentId, ${c}title AS title, ${c}sourceId AS sourceId,
            ${c}sourceKind AS sourceKind, ${c}jurisdictionId AS jurisdictionId, ${c}citation AS citation,
            ${c}url AS url, ${c}codeTitle AS codeTitle, ${c}effectiveDate AS effectiveDate,
            ${c}articleNumber AS articleNumber, ${c}decisionNumber AS decisionNumber
     FROM ${from}
     WHERE ${where.join(" AND ")}
     ORDER BY rank
     LIMIT ?`,
  );
  const candidateRows = fetchAndThenOrCandidates({
    stmt: candidateStmt,
    andMatch: buildAndMatchQuery(input.queryTerms),
    orCoreMatch: sqliteCoreMatchQuery(input.queryTerms),
    orMatch: sqliteMatchQuery(input.queryTerms),
    filterValues,
    rankCap: input.candidateLimit,
  });

  // Re-score on the light columns (no text component) and keep the top `keep`.
  // Every candidate already passed the FTS MATCH, so it is relevant even when
  // the query term lives only in the (not-yet-read) body and the light score is
  // 0 — we keep it and let the FTS rank order it. Candidates arrive in rank
  // order, so the stable sort in pushTopRanked breaks score ties by rank.
  const ranked: RankedCandidate[] = [];
  for (const row of candidateRows) {
    const chunk = RankCandidateSchema.parse(row);
    if (!matchesFilters(chunk, input.filters)) continue;
    const score = scoreChunkWithoutText(input.queryTerms, chunk);
    const authority = sourceAuthorityTier({ sourceKind: chunk.sourceKind ?? null, citation: chunk.citation ?? null });
    pushTopRanked(ranked, { chunk, score, authority }, input.keep, null);
  }
  return ranked;
}

/** Step-2 : hydrate le texte des finalistes et construit les snippets. */
function hydrateRankedToHits(
  db: SqliteDatabase,
  plan: SqliteSearchPlan,
  ranked: readonly RankedCandidate[],
  queryTerms: readonly string[],
): LegalSearchHit[] {
  if (ranked.length === 0) return [];

  const texts = hydrateCandidateTexts(
    db,
    plan,
    ranked.map((candidate) => candidate.chunk.rowid),
  );

  const hits: LegalSearchHit[] = [];
  for (const { chunk, score } of ranked) {
    const text = texts.get(chunk.rowid);
    if (text === undefined || text.length === 0) continue;
    const hydrated: SearchableLegalChunk = {
      id: chunk.id,
      documentId: chunk.documentId,
      title: chunk.title,
      sourceId: chunk.sourceId,
      sourceKind: chunk.sourceKind,
      jurisdictionId: chunk.jurisdictionId,
      citation: chunk.citation,
      url: chunk.url,
      codeTitle: chunk.codeTitle,
      effectiveDate: chunk.effectiveDate,
      articleNumber: chunk.articleNumber,
      decisionNumber: chunk.decisionNumber,
      text,
    };
    hits.push(toSearchHit(hydrated, queryTerms, score));
  }
  return hits;
}

/** Hydrate the body text for the finalist rowids (step 2). */
function hydrateCandidateTexts(
  db: SqliteDatabase,
  plan: SqliteSearchPlan,
  rowids: readonly number[],
): Map<number, string> {
  const texts = new Map<number, string>();
  if (rowids.length === 0) return texts;
  const placeholders = rowids.map(() => "?").join(", ");
  const source = plan.externalContent ? "legal_chunks" : plan.table;
  const rows = db
    .prepare(`SELECT rowid AS rowid, text AS text FROM ${source} WHERE rowid IN (${placeholders})`)
    .all(...rowids);
  for (const row of rows) {
    const parsed = HydratedTextSchema.safeParse(row);
    if (parsed.success) texts.set(parsed.data.rowid, parsed.data.text);
  }
  return texts;
}

/**
 * Échappe un terme pour un préfixe FTS5 SÛR. Un terme à caractère spécial FTS5
 * (tiret, `:`, guillemet…) injecté brut casse la requête : `non-conformite*` fait
 * lire « conformite » comme une COLONNE (`no such column: conformite`) → toute la
 * recherche crashe. La quote transforme le terme en phrase ; le `*` garde le préfixe.
 * Les guillemets internes sont doublés (échappement FTS5).
 */
function ftsPrefixTerm(term: string): string {
  return `"${term.replace(/"/g, '""')}"*`;
}

function sqliteMatchQuery(queryTerms: readonly string[]): string {
  return expandQueryTerms(queryTerms).map(ftsPrefixTerm).join(" OR ");
}

/**
 * Mots-outils français (≥3 caractères — le tokenizer jette déjà <3) qui ne portent
 * aucun signal de récupération mais SUR-restreignent un AND : présents dans certains
 * articles, absents d'autres (« le licenciement POUR faute grave » → exiger « pour »
 * éjecte L1234-5/9 qui ne l'emploient pas). Retirés avant de bâtir l'AND ; conservés
 * dans le fallback OR où ils sont inoffensifs.
 */
const AND_QUERY_STOPWORDS: ReadonlySet<string> = new Set([
  "pour", "par", "sur", "dans", "avec", "sans", "sous", "aux", "les", "des", "une",
  "leur", "leurs", "vos", "nos", "ces", "son", "ses", "qui", "que", "quoi", "dont",
  "est", "ont", "ete", "etre", "cette", "cet", "ceux", "mais", "donc", "car", "ainsi",
  "lors", "entre", "vers", "chez", "afin", "selon", "non", "pas",
]);

/**
 * Requête FTS5 « termes-cœur en AND » : retire les mots-outils puis exige TOUS les
 * termes de contenu (préfixe `*`). Restreint l'univers FTS aux documents contenant
 * réellement chaque terme-cœur — sur un index massif (871k chunks), c'est ce qui fait
 * entrer les bons articles dans la fenêtre de candidats là où un OR pur les noie
 * (BM25 dominé par les termes communs). Retourne `null` s'il reste moins de deux
 * termes de contenu : l'AND n'a alors pas de sens et on s'en remet à l'OR.
 */
export function buildAndMatchQuery(queryTerms: readonly string[]): string | null {
  const content = queryTerms.filter((term) => !AND_QUERY_STOPWORDS.has(term));
  if (content.length < 2) return null;
  return content.map(ftsPrefixTerm).join(" AND ");
}

/**
 * Requête FTS5 OR sur les termes-cœur SANS expansion de synonymes. Mesuré sur le
 * pack FR réel (golden set avocat, 22 questions) : l'expansion (expandQueryTerms)
 * inonde l'OR de synonymes communs (bail→loyer/location/bailleur…) qui NOIENT le bon
 * article sous le bruit lexical — l'article visé chute au rang 100-900 en BM25, hors
 * de la fenêtre de candidats → recall perdu. Ranger les candidats sur les seuls
 * termes-cœur remonte massivement le bon article (mesuré : plafonnement du loyer du
 * bail 352→2, congé du bail 107→13, prescription 34→2, vices cachés 429→43).
 * L'expansion reste un DERNIER filet de recall (fetchAndThenOrCandidates comble
 * ensuite avec sqliteMatchQuery pour les requêtes à vocabulaire décalé).
 */
function sqliteCoreMatchQuery(queryTerms: readonly string[]): string {
  const core = queryTerms.filter((term) => !AND_QUERY_STOPWORDS.has(term));
  const terms = core.length > 0 ? core : queryTerms;
  return terms.map(ftsPrefixTerm).join(" OR ");
}

/**
 * Candidats step-1 en deux passes fusionnées : d'abord les hits AND (termes-cœur
 * tous présents → précis, en ordre de rank), puis l'OR-étendu comble jusqu'à
 * `rankCap` pour préserver le recall. Dédoublonné par rowid. Garantit que les
 * documents contenant tous les termes-cœur sont MEMBRES de la fenêtre de candidats
 * (le re-score puis le reranker les ordonnent ensuite). `andMatch` null (≤1 terme de
 * contenu) → uniquement l'OR (comportement historique inchangé).
 */
function fetchAndThenOrCandidates(input: {
  stmt: Database.Statement;
  andMatch: string | null;
  orCoreMatch: string;
  orMatch: string;
  filterValues: readonly SqliteValue[];
  rankCap: number;
}): unknown[] {
  const rows: unknown[] = [];
  const seen = new Set<number>();
  const absorb = (candidateRows: unknown[]): void => {
    for (const row of candidateRows) {
      if (rows.length >= input.rankCap) break;
      const rowid = (row as { rowid?: unknown }).rowid;
      if (typeof rowid !== "number" || seen.has(rowid)) continue;
      seen.add(rowid);
      rows.push(row);
    }
  };
  if (input.andMatch !== null) {
    absorb(input.stmt.all(input.andMatch, ...input.filterValues, input.rankCap));
  }
  // OR sur les termes-cœur (SANS expansion) : range le bon article par BM25 (rank
  // FTS5) sans la dilution des synonymes. C'est ce tier qui porte le gros du recall
  // mesuré (top-5 59→73 %, recall@100 73→86 % sur le golden set FR, cf. sqliteCoreMatchQuery).
  if (rows.length < input.rankCap) {
    absorb(input.stmt.all(input.orCoreMatch, ...input.filterValues, input.rankCap));
  }
  // Dernier filet : OR-étendu (synonymes) pour les requêtes dont le vocabulaire
  // diffère de l'article (résiliation↔congé). En dernier → n'écrase pas le cœur.
  if (rows.length < input.rankCap) {
    absorb(input.stmt.all(input.orMatch, ...input.filterValues, input.rankCap));
  }
  return rows;
}

function sqliteCandidateLimit(limit: number): number {
  return Math.max(limit, Math.min(limit * 2, 80));
}

/**
 * How many candidates step 1 ranks before we hydrate text for the top `limit`.
 * Smaller than the legacy candidate window since each candidate is cheap (no
 * `text`), but still over-fetches a little so the light re-score can reorder.
 */
function sqliteRankCandidateLimit(limit: number): number {
  return Math.max(limit, Math.min(limit * 3, 60));
}

function sqliteIndexError(kind: "invalid" | "unreadable", error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error);
  return new Error(`legal search sqlite index ${kind}: ${message}`);
}

/**
 * Repli streaming quand aucun index SQLite n'est installé (chunks.jsonl seul, ~1 Go) :
 * UNE passe, top-K borné à `limit` (jamais tout le fichier en mémoire). Applique les
 * mêmes trois mécanismes que le chemin SQLite, via les mêmes fonctions :
 * 1. référence d'article exacte (`parseArticleRefs` puis `normalizeArticleRef`),
 *    sortie en tête par `prependExactHits` quel que soit son score lexical ;
 * 2. domaine de la requête (`classifyQueryDomain`) ;
 * 3. prior d'autorité (`sourceAuthorityTier`). 2 et 3 passent par `compareRanked`,
 *    la même clé de tri que `querySqliteSearch` (domaine, autorité, score).
 */
async function streamSearchJsonl(input: {
  path: string;
  queryTerms: readonly string[];
  limit: number;
  filters: LegalLibrarySearchInput["filters"];
  domain: string | null;
  refs: readonly string[];
}): Promise<LegalSearchHit[]> {
  if (!(await fileExists(input.path))) return [];

  const refSet = new Set(input.refs);
  // Pré-filtre ligne des références : la partie numérique (« 1235-3 »). La lettre et
  // le point varient selon le pack (« L1235-3 », « L. 1235-3 »).
  const refNeedles = input.refs.map((ref) => ref.slice(1));
  const exact: SearchableLegalChunk[] = [];
  const ranked: StreamRankedChunk[] = [];
  const lines = iterateJsonlLines(createReadStream(input.path, { encoding: "utf8" }));

  for await (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.length === 0) continue;
    const mayBeRef = refNeedles.some((needle) => trimmed.includes(needle));
    if (!mayBeRef && !lineMayMatch(trimmed, input.queryTerms)) continue;

    const chunk = SearchableLegalChunkSchema.parse(JSON.parse(trimmed));
    if (!matchesFilters(chunk, input.filters)) continue;

    if (mayBeRef && chunk.articleNumber && refSet.has(normalizeArticleRef(chunk.articleNumber))) {
      if (exact.length < input.limit) exact.push(chunk);
      continue;
    }

    const score = scoreChunk(input.queryTerms, chunk);
    if (score <= 0) continue;
    const authority = sourceAuthorityTier({
      sourceKind: chunk.sourceKind ?? null,
      citation: chunk.citation,
    });
    pushTopRanked(ranked, { chunk, score, authority }, input.limit, input.domain);
  }

  return prependExactHits(
    exact.map((chunk) => toSearchHit(chunk, [], EXACT_ARTICLE_SCORE)),
    ranked.map(({ chunk, score }) => toSearchHit(chunk, input.queryTerms, score)),
    input.limit,
  );
}

interface StreamRankedChunk {
  readonly chunk: SearchableLegalChunk;
  readonly score: number;
  readonly authority: number;
}

function matchesFilters(
  chunk: Pick<
    SearchableLegalChunk,
    "id" | "sourceKind" | "codeTitle" | "effectiveDate"
  >,
  filters: LegalLibrarySearchInput["filters"],
): boolean {
  if (filters?.sourceKinds !== undefined) {
    if (chunk.sourceKind === undefined || !filters.sourceKinds.includes(chunk.sourceKind))
      return false;
  }

  if (filters?.codeTitle !== undefined && chunk.codeTitle !== filters.codeTitle) return false;

  if (filters?.fromDate !== undefined || filters?.toDate !== undefined) {
    if (chunk.effectiveDate === undefined || chunk.effectiveDate === null) return false;
    if (!isCanonicalDate(chunk.effectiveDate)) {
      throw new Error(`legal chunk effectiveDate must be YYYY-MM-DD: ${chunk.id}`);
    }
    if (filters.fromDate !== undefined && chunk.effectiveDate < filters.fromDate) return false;
    if (filters.toDate !== undefined && chunk.effectiveDate > filters.toDate) return false;
  }

  return true;
}

function toSearchHit(
  chunk: SearchableLegalChunk,
  queryTerms: readonly string[],
  score: number,
): LegalSearchHit {
  return {
    ...chunk,
    text: buildSnippet(chunk.text, queryTerms),
    score,
  };
}

function scoreChunk(queryTerms: readonly string[], chunk: SearchableLegalChunk): number {
  const titleTerms = new Set(tokenize(chunk.title));
  const citationTerms = new Set(tokenize(chunk.citation));
  const codeTitleTerms = new Set(tokenize(chunk.codeTitle ?? ""));
  const identifierTerms = new Set(
    tokenize(`${chunk.articleNumber ?? ""} ${chunk.decisionNumber ?? ""}`),
  );
  const textTerms = new Set(tokenize(chunk.text));
  let score = 0;
  for (const term of queryTerms) {
    const weight = termWeight(term);
    if (identifierTerms.has(term)) score += weight * 10;
    if (citationTerms.has(term)) score += weight * 6;
    if (titleTerms.has(term)) score += weight * 4;
    if (codeTitleTerms.has(term)) score += weight * 3;
    if (textTerms.has(term)) score += weight;
  }
  return score;
}

/**
 * Score a step-1 ranking candidate WITHOUT its `text` (not read yet). Same
 * title/citation/codeTitle/identifier components and weights as scoreChunk, only
 * the text-body component is dropped. Kept separate so scoreChunk (which scores
 * the inline-text legacy/jsonl paths) is untouched.
 */
function scoreChunkWithoutText(queryTerms: readonly string[], chunk: RankCandidate): number {
  const titleTerms = new Set(tokenize(chunk.title));
  const citationTerms = new Set(tokenize(chunk.citation));
  const codeTitleTerms = new Set(tokenize(chunk.codeTitle ?? ""));
  const identifierTerms = new Set(
    tokenize(`${chunk.articleNumber ?? ""} ${chunk.decisionNumber ?? ""}`),
  );
  let score = 0;
  for (const term of queryTerms) {
    const weight = termWeight(term);
    if (identifierTerms.has(term)) score += weight * 10;
    if (citationTerms.has(term)) score += weight * 6;
    if (titleTerms.has(term)) score += weight * 4;
    if (codeTitleTerms.has(term)) score += weight * 3;
  }
  return score;
}

function termWeight(term: string): number {
  return term.length > 4 ? 2 : 1;
}

function pushTopHit(hits: LegalSearchHit[], hit: LegalSearchHit, limit: number): void {
  hits.push(hit);
  hits.sort((left, right) => right.score - left.score);
  if (hits.length > limit) hits.length = limit;
}

/** Score attribué aux correspondances exactes de référence d'article (toujours en tête). */
const EXACT_ARTICLE_SCORE = 1_000_000;

/** Même normalisation que le SQL de `lookupByArticleRef` : majuscules, sans espace ni point. */
function normalizeArticleRef(value: string): string {
  return value.toUpperCase().replace(/[ .]/g, "");
}

/** Place les correspondances exactes en tête, sans doublon, puis tronque à `limit`. */
function prependExactHits(
  exact: readonly LegalSearchHit[],
  hits: LegalSearchHit[],
  limit: number,
): LegalSearchHit[] {
  if (exact.length === 0) return hits;
  const seen = new Set(exact.map((hit) => hit.id));
  return [...exact, ...hits.filter((hit) => !seen.has(hit.id))].slice(0, limit);
}

interface RankableCandidate {
  readonly chunk: { readonly codeTitle?: string | null | undefined };
  readonly score: number;
  readonly authority: number;
}

/** 0 si le code du candidat relève du domaine de la requête, 1 sinon (domaine null : 1 partout). */
function domainRank(candidate: RankableCandidate, domain: string | null): number {
  return codeTitleMatchesDomain(candidate.chunk.codeTitle, domain) ? 0 : 1;
}

/**
 * Clé de classement partagée (SQLite et repli streaming) : domaine de la requête,
 * puis prior d'autorité (code/loi avant arrêté/annexe), puis score décroissant.
 */
function compareRanked(
  left: RankableCandidate,
  right: RankableCandidate,
  domain: string | null,
): number {
  return (
    domainRank(left, domain) - domainRank(right, domain) ||
    left.authority - right.authority ||
    right.score - left.score
  );
}

function pushTopRanked<T extends RankableCandidate>(
  ranked: T[],
  candidate: T,
  limit: number,
  domain: string | null,
): void {
  ranked.push(candidate);
  ranked.sort((left, right) => compareRanked(left, right, domain));
  if (ranked.length > limit) ranked.length = limit;
}

function buildSnippet(text: string, queryTerms: readonly string[]): string {
  const normalized = normalizeText(text);
  let matchIndex = -1;
  for (const term of queryTerms) {
    const index = normalized.indexOf(term);
    if (index >= 0 && (matchIndex === -1 || index < matchIndex)) matchIndex = index;
  }
  if (matchIndex === -1) return text.length > 120 ? `${text.slice(0, 117).trimEnd()}...` : text;

  const start = Math.max(0, matchIndex - 32);
  const end = Math.min(text.length, matchIndex + 72);
  const prefix = start > 0 ? "..." : "";
  const suffix = end < text.length ? "..." : "";
  return `${prefix}${text.slice(start, end).trim()}${suffix}`;
}

function lineMayMatch(line: string, queryTerms: readonly string[]): boolean {
  const normalized = normalizeText(line);
  return queryTerms.some((term) => normalized.includes(term));
}

async function fileExists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null)) !== null;
}

function normalizeLimit(limit: number): number {
  if (!Number.isSafeInteger(limit) || limit <= 0) {
    throw new Error("limit must be a positive integer");
  }
  return Math.min(limit, MAX_LEGAL_SEARCH_LIMIT);
}

function validateDateFilter(value: string | undefined, label: "fromDate" | "toDate"): void {
  if (value !== undefined && !isCanonicalDate(value)) {
    throw new Error(`${label} must be YYYY-MM-DD`);
  }
}

function isCanonicalDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (match === null) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  return (
    date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day
  );
}

function tokenize(value: string): string[] {
  const tokens: string[] = [];
  let current = "";

  for (const char of normalizeText(value)) {
    if (isTokenChar(char)) {
      current += char;
      continue;
    }
    pushToken(tokens, current);
    current = "";
  }
  pushToken(tokens, current);
  return [...new Set(tokens)];
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

function isTokenChar(char: string): boolean {
  const code = char.charCodeAt(0);
  return (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
}

function pushToken(tokens: string[], token: string): void {
  if (token.length < 3) return;
  tokens.push(token.endsWith("s") ? token.slice(0, -1) : token);
}
