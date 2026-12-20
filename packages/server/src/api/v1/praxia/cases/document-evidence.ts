import { realpath } from "node:fs/promises";
import { isAbsolute } from "node:path";

import { isPathInsideOrEqual, normalizedDir, readCaseDocumentManifest } from "./manifest.js";
import { readTextFileMaybeEncrypted } from "./file-crypto.js";
import { createCaseRetrieval, type CaseRetrieval } from "./case-retrieval.js";
import type { CaseVectorRetriever } from "./vector-retrieval.js";
import type { CaseReranker } from "./case-reranker.js";
import { buildRagPrompt, sanitizeForPrompt } from "./rag-prompt.js";
import type { PraxiaEvidenceHit } from "./document-model.js";

interface CaseDocumentEvidenceOptions {
  dataDir: string;
  vectorRetriever?: CaseVectorRetriever;
  reranker?: CaseReranker;
}

export function createCaseDocumentEvidence(options: CaseDocumentEvidenceOptions) {
  let retrieval: CaseRetrieval | null = null;

  function getRetrieval(): CaseRetrieval {
    if (!retrieval) {
      retrieval = createCaseRetrieval({
        dataDir: options.dataDir,
        ...(options.vectorRetriever ? { vectorRetriever: options.vectorRetriever } : {}),
        ...(options.reranker ? { reranker: options.reranker } : {}),
      });
    }
    return retrieval;
  }

  return {
    async buildContext(input: { caseId: string; question: string; limit: number }): Promise<{
      context: string;
      sources: { label: string; pageRange: string | null }[];
    }> {
      const r = getRetrieval();
      const hits = await r.search({
        caseId: input.caseId,
        query: input.question,
        limit: input.limit,
      });

      if (hits.length > 0) {
        return {
          context: buildRagPrompt(hits),
          sources: hits.map((h) => ({ label: h.sourceLabel, pageRange: h.pageRange })),
        };
      }

      return fallbackLegacySearch(options.dataDir, input);
    },

    /** Renvoie les hits structurés (pour des sources citables type Perplexity). */
    async retrieve(input: { caseId: string; question: string; limit: number }): Promise<PraxiaEvidenceHit[]> {
      const r = getRetrieval();
      return r.search({ caseId: input.caseId, query: input.question, limit: input.limit });
    },
  };
}

interface EvidenceHit {
  source: string;
  snippet: string;
  score: number;
}

const STOP_WORDS = new Set([
  "avec", "dans", "des", "donc", "elle", "est", "ils", "les", "leur",
  "lui", "par", "pas", "pour", "que", "qui", "quoi", "sur", "une", "vous",
]);

async function fallbackLegacySearch(
  dataDir: string,
  input: { caseId: string; question: string; limit: number },
): Promise<{ context: string; sources: { label: string; pageRange: string | null }[] }> {
  const queryTokens = tokenize(input.question);
  if (queryTokens.length === 0) return { context: "", sources: [] };

  const hits = await searchCaseDocumentsLegacy({ dataDir, caseId: input.caseId, queryTokens, limit: input.limit });
  if (hits.length === 0) return { context: "", sources: [] };

  const lines = [
    "Outil Praxia utilise: searchCaseDocuments.",
    "Extraits locaux du dossier client. Utiliser ces passages seulement s'ils sont pertinents.",
    "Citer le document entre crochets. Si les extraits ne suffisent pas, le dire clairement.",
  ];
  for (const hit of hits) {
    lines.push(`[${sanitizeForPrompt(hit.source)}]\n${sanitizeForPrompt(hit.snippet)}`);
  }
  return {
    context: lines.join("\n\n"),
    sources: hits.map((h) => ({ label: h.source, pageRange: null })),
  };
}

async function searchCaseDocumentsLegacy(input: {
  dataDir: string;
  caseId: string;
  queryTokens: readonly string[];
  limit: number;
}): Promise<EvidenceHit[]> {
  const manifest = await readManifestOrEmpty(input.dataDir, input.caseId);
  const hits: EvidenceHit[] = [];

  for (const document of manifest.documents) {
    if (document.normalizedPath === null) continue;
    const text = await readSafeNormalizedText(input.dataDir, input.caseId, document.normalizedPath);
    if (text === null) continue;
    const best = bestSnippet(text, input.queryTokens);
    if (best === null) continue;
    hits.push({
      source: sourceLabel(document.sourceRootName, document.sourceRelativePath),
      snippet: best.snippet,
      score: best.score,
    });
  }

  return hits
    .sort((left, right) => right.score - left.score || left.source.localeCompare(right.source, "fr"))
    .slice(0, Math.max(1, input.limit));
}

async function readManifestOrEmpty(dataDir: string, caseId: string): ReturnType<typeof readCaseDocumentManifest> {
  try {
    return await readCaseDocumentManifest(dataDir, caseId);
  } catch {
    return { documents: [] };
  }
}

async function readSafeNormalizedText(dataDir: string, caseId: string, normalizedPath: string): Promise<string | null> {
  const root = normalizedDir(dataDir, caseId);
  if (!isAbsolute(normalizedPath) || !isPathInsideOrEqual(normalizedPath, root)) return null;
  try {
    const [realRoot, realFile] = await Promise.all([realpath(root), realpath(normalizedPath)]);
    if (!isPathInsideOrEqual(realFile, realRoot)) return null;
    return await readTextFileMaybeEncrypted(realFile);
  } catch {
    return null;
  }
}

function bestSnippet(text: string, queryTokens: readonly string[]): { snippet: string; score: number } | null {
  const blocks = text.split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
  let best: { snippet: string; score: number } | null = null;

  for (const block of blocks) {
    const normalized = normalize(block);
    const score = queryTokens.reduce((sum, token) => sum + (normalized.includes(token) ? 1 : 0), 0);
    if (score === 0) continue;
    const snippet = compactSnippet(block);
    if (best === null || score > best.score || (score === best.score && snippet.length < best.snippet.length)) {
      best = { snippet, score };
    }
  }

  return best;
}

function tokenize(value: string): string[] {
  return Array.from(new Set(normalize(value).match(/[a-z0-9]{3,}/g) ?? [])).filter((token) => !STOP_WORDS.has(token));
}

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function compactSnippet(value: string): string {
  const compact = value.replace(/\s+/g, " ").trim();
  return compact.length <= 700 ? compact : `${compact.slice(0, 697).trim()}...`;
}

function sourceLabel(rootName: string, relativePath: string): string {
  const normalizedRelativePath = relativePath.replace(/\\/g, "/");
  if (rootName === normalizedRelativePath) return rootName;
  return `${rootName}/${normalizedRelativePath}`;
}
