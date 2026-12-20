import { createReadStream } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { iterateJsonlLines } from "./jsonl-lines.js";

import { z } from "zod";

import { legalKnowledgeRoot } from "./pack-store.js";
import { searchLegalLibrary } from "./legal-search.js";
import type { DenseHit } from "./legal-vector-search.js";
import { JurisdictionIdSchema, type JurisdictionId } from "./types.js";

export const LegalChunkSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  sourceId: z.string().min(1),
  jurisdictionId: JurisdictionIdSchema,
  citation: z.string().min(1),
  url: z.string().url(),
  text: z.string().min(1),
});

export type LegalChunk = z.infer<typeof LegalChunkSchema>;

export interface LegalSearchHit extends LegalChunk {
  score: number;
}

interface CachedLegalIndex {
  readonly fingerprint: string;
  readonly chunks: readonly LegalChunk[];
}

const legalIndexCache = new Map<string, CachedLegalIndex>();
let legalIndexLoadCount = 0;

export async function searchLegalPack(input: {
  dataRoot: string;
  jurisdictionId: JurisdictionId;
  query: string;
  limit: number;
  denseSearch?: (args: { sqlitePath: string; query: string; k: number }) => Promise<DenseHit[]>;
}): Promise<LegalSearchHit[]> {
  const queryTerms = tokenize(input.query);
  if (queryTerms.length === 0 || input.limit <= 0) return [];

  const packDir = join(legalKnowledgeRoot(input.dataRoot), "active", input.jurisdictionId);
  // search.sqlite = new repository format; legal.sqlite = legacy monolithic
  // format. searchLegalLibrary handles both, so route either to it.
  if (
    (await fileExists(join(packDir, "search.sqlite"))) ||
    (await fileExists(join(packDir, "legal.sqlite")))
  ) {
    return searchLegalLibrary({
      packDir,
      query: input.query,
      limit: input.limit,
      ...(input.denseSearch !== undefined ? { denseSearch: input.denseSearch } : {}),
    });
  }

  const chunksPath = join(packDir, "chunks.jsonl");
  const chunksFile = await stat(chunksPath).catch(() => null);
  if (chunksFile === null) return [];
  if (chunksFile.size > maxCachedIndexBytes()) {
    return streamSearchJsonl({
      path: chunksPath,
      jurisdictionId: input.jurisdictionId,
      queryTerms,
      limit: input.limit,
    });
  }

  const chunks = await loadCachedJsonl(
    chunksPath,
    `${chunksFile.size}:${chunksFile.mtimeMs}`,
  ).catch(() => []);

  return chunks
    .filter((chunk) => chunk.jurisdictionId === input.jurisdictionId)
    .map((chunk) => ({ ...chunk, score: scoreChunk(queryTerms, chunk) }))
    .filter((chunk) => chunk.score > 0)
    .sort((left, right) => right.score - left.score)
    .slice(0, input.limit);
}

export function clearLegalSearchIndexCache(): void {
  legalIndexCache.clear();
  legalIndexLoadCount = 0;
}

export function getLegalSearchIndexCacheStats(): { entries: number; loads: number } {
  return {
    entries: legalIndexCache.size,
    loads: legalIndexLoadCount,
  };
}

async function loadCachedJsonl(path: string, fingerprint: string): Promise<readonly LegalChunk[]> {
  const cached = legalIndexCache.get(path);
  if (cached?.fingerprint === fingerprint) return cached.chunks;
  const chunks = await readJsonl(path);
  legalIndexCache.set(path, { fingerprint, chunks });
  legalIndexLoadCount += 1;
  return chunks;
}

async function fileExists(path: string): Promise<boolean> {
  return (await stat(path).catch(() => null)) !== null;
}

async function streamSearchJsonl(input: {
  path: string;
  jurisdictionId: JurisdictionId;
  queryTerms: readonly string[];
  limit: number;
}): Promise<LegalSearchHit[]> {
  const hits: LegalSearchHit[] = [];
  const lines = iterateJsonlLines(createReadStream(input.path, { encoding: "utf8" }));

  for await (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!lineMayMatch(trimmed, input.queryTerms)) continue;
    const chunk = LegalChunkSchema.parse(JSON.parse(trimmed));
    if (chunk.jurisdictionId !== input.jurisdictionId) continue;
    const score = scoreChunk(input.queryTerms, chunk);
    if (score > 0) pushTopHit(hits, { ...chunk, score }, input.limit);
  }

  return hits;
}

async function readJsonl(path: string): Promise<LegalChunk[]> {
  const content = await readFile(path, "utf8");
  const chunks: LegalChunk[] = [];
  for (const line of content.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    chunks.push(LegalChunkSchema.parse(JSON.parse(trimmed)));
  }
  return chunks;
}

function scoreChunk(queryTerms: readonly string[], chunk: LegalChunk): number {
  const contentTerms = new Set(tokenize(`${chunk.title} ${chunk.citation} ${chunk.text}`));
  let score = 0;
  for (const term of queryTerms) {
    if (contentTerms.has(term)) score += term.length > 4 ? 2 : 1;
  }
  return score;
}

function pushTopHit(hits: LegalSearchHit[], hit: LegalSearchHit, limit: number): void {
  hits.push(hit);
  hits.sort((left, right) => right.score - left.score);
  if (hits.length > limit) hits.length = limit;
}

function lineMayMatch(line: string, queryTerms: readonly string[]): boolean {
  const normalized = normalizeText(line);
  return queryTerms.some((term) => normalized.includes(term));
}

function maxCachedIndexBytes(): number {
  const override = Number.parseInt(process.env.PRAXIA_LEGAL_SEARCH_CACHE_MAX_BYTES ?? "", 10);
  if (Number.isSafeInteger(override) && override > 0) return override;
  return 64 * 1024 * 1024;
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
  return value.toLowerCase().normalize("NFD").replaceAll(String.fromCharCode(769), "");
}

function isTokenChar(char: string): boolean {
  const code = char.charCodeAt(0);
  return (code >= 97 && code <= 122) || (code >= 48 && code <= 57);
}

function pushToken(tokens: string[], token: string): void {
  if (token.length < 3) return;
  tokens.push(token.endsWith("s") ? token.slice(0, -1) : token);
}
