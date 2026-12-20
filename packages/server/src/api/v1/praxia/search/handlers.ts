// Recherche transverse dans le texte des pièces (palette de commandes).
import { openCaseSearchIndex, type CaseSearchIndex } from "../cases/case-search-index.js";
import { resolveIndexEncryptionKey } from "../cases/encrypted-index-db.js";
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaIdentity,
  type PraxiaOutcome,
} from "../context.js";

export interface PieceSearchHit {
  caseId: string;
  caseReference: string;
  clientName: string;
  documentId: string;
  sourceLabel: string;
  excerpt: string;
}

const MIN_QUERY_CHARS = 3;
const MAX_QUERY_CHARS = 200;
const HIT_LIMIT = 8;
const MAX_CASES = 1000;

const indexes = new Map<string, Promise<CaseSearchIndex>>();

export function getIndex(dataDir: string): Promise<CaseSearchIndex> {
  let existing = indexes.get(dataDir);
  if (!existing) {
    existing = openCaseSearchIndex(dataDir, resolveIndexEncryptionKey());
    // Une ouverture en échec ne doit pas rester en cache.
    existing.catch(() => indexes.delete(dataDir));
    indexes.set(dataDir, existing);
  }
  return existing;
}

export async function listCabinetCases(identity: PraxiaIdentity, ctx: PraxiaHandlerContext) {
  const all = [];
  let cursor: string | undefined;
  do {
    const page = await ctx.cases.list({
      limit: 200,
      ...(cursor !== undefined ? { cursor } : {}),
      cabinet_id: identity.cabinetId,
      user_id: identity.userId,
      isAdmin: identity.isAdmin,
    });
    all.push(...page.data);
    cursor = page.next_cursor ?? undefined;
  } while (cursor !== undefined && all.length < MAX_CASES);
  return all;
}

export async function handleSearchPieces(
  q: string,
  identity: PraxiaIdentity,
  ctx: PraxiaHandlerContext,
  dataDir: string,
): Promise<{ data: PieceSearchHit[] }> {
  const query = q.trim().slice(0, MAX_QUERY_CHARS);
  if (query.length < MIN_QUERY_CHARS) return { data: [] };

  const cases = await listCabinetCases(identity, ctx);
  const byId = new Map(cases.map((c) => [c.id, c]));
  const index = await getIndex(dataDir);
  const rows = index.searchAcrossCases([...byId.keys()], query, HIT_LIMIT * 4);

  const seen = new Set<string>();
  const data: PieceSearchHit[] = [];
  for (const row of rows) {
    const c = byId.get(row.case_id);
    if (!c || seen.has(row.document_id)) continue;
    seen.add(row.document_id);
    const relative = row.source_relative_path.replace(/\\/g, "/");
    data.push({
      caseId: c.id,
      caseReference: c.reference,
      clientName: c.client_name,
      documentId: row.document_id,
      sourceLabel: row.source_root_name === relative ? relative : `${row.source_root_name}/${relative}`,
      excerpt: row.snippet,
    });
    if (data.length >= HIT_LIMIT) break;
  }
  return { data };
}

export async function handleSearchPiecesRoute(
  rawQuery: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: { dataDir: string },
): Promise<PraxiaOutcome<{ data: PieceSearchHit[] }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as PraxiaIdentity;
  const q = typeof (rawQuery as { q?: unknown } | null)?.q === "string" ? (rawQuery as { q: string }).q : "";
  try {
    return { ok: true, status: 200, body: await handleSearchPieces(q, identity, ctx, options.dataDir) };
  } catch (error) {
    // Jamais le texte de la requête (peut contenir des données client) : seulement sa longueur.
    process.stderr.write(
      `[search] recherche dans les pièces indisponible (requête de ${q.trim().length} caractères): ${error instanceof Error ? `${error.name}: ${error.message}` : "erreur inconnue"}\n`,
    );
    return praxiaError(503, "search_unavailable", "Recherche dans les pièces indisponible.");
  }
}
