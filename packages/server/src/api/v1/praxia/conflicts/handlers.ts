// Contrôle des conflits d'intérêts : un nom saisi comme client est cherché parmi les
// parties et avocats adverses des affaires et dans le texte des pièces ; un nom saisi
// comme partie adverse est cherché parmi les clients du cabinet.
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaIdentity,
  type PraxiaOutcome,
} from "../context.js";
import { getIndex, listCabinetCases } from "../search/handlers.js";
import { namesMatch, normalizeName } from "./match.js";
import { ConflictCheckQuery, MAX_CONFLICT_HITS, type ConflictHit } from "./types.js";

const PIECE_ROWS = 40;

export async function handleCheckConflicts(
  name: string,
  role: "client" | "adverse",
  clientId: string | undefined,
  identity: PraxiaIdentity,
  ctx: PraxiaHandlerContext,
  dataDir: string,
): Promise<{ data: ConflictHit[] }> {
  const hits: ConflictHit[] = [];

  if (role === "adverse") {
    for (const client of ctx.clients?.list({ cabinet_id: identity.cabinetId }) ?? []) {
      if (namesMatch(name, client.name)) {
        hits.push({ kind: "client", label: client.name, caseId: null, caseReference: null, clientId: client.id });
      }
    }
    return { data: hits.slice(0, MAX_CONFLICT_HITS) };
  }

  const all = ctx.cases.listAll
    ? await ctx.cases.listAll({ cabinet_id: identity.cabinetId })
    : await listCabinetCases(identity, ctx);
  // Les affaires du même client (client récurrent) ne sont pas des conflits.
  const cases = clientId === undefined ? all : all.filter((c) => c.client_id !== clientId);
  for (const c of cases) {
    if (c.opposing_party && namesMatch(name, c.opposing_party)) {
      hits.push({ kind: "partie_adverse", label: c.opposing_party, caseId: c.id, caseReference: c.reference });
    }
    if (c.opposing_counsel && namesMatch(name, c.opposing_counsel)) {
      hits.push({ kind: "avocat_adverse", label: c.opposing_counsel, caseId: c.id, caseReference: c.reference });
    }
  }

  // Un nom sans mot de 4 lettres (« Le ») serait trop bruyant dans le texte des pièces.
  if (normalizeName(name).length > 0) {
    const byId = new Map(cases.map((c) => [c.id, c]));
    const index = await getIndex(dataDir);
    const seen = new Set<string>();
    for (const row of index.searchAcrossCases([...byId.keys()], name, PIECE_ROWS, { phrase: true, throwOnError: true })) {
      const c = byId.get(row.case_id);
      if (!c || seen.has(row.document_id)) continue;
      seen.add(row.document_id);
      const relative = row.source_relative_path.replace(/\\/g, "/");
      hits.push({
        kind: "piece",
        label: row.source_root_name === relative ? relative : `${row.source_root_name}/${relative}`,
        caseId: c.id,
        caseReference: c.reference,
      });
    }
  }
  return { data: hits.slice(0, MAX_CONFLICT_HITS) };
}

export async function handleCheckConflictsRoute(
  rawQuery: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: { dataDir: string },
): Promise<PraxiaOutcome<{ data: ConflictHit[] }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as PraxiaIdentity;
  const parsed = ConflictCheckQuery.safeParse(rawQuery);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", "Paramètres name et role invalides.");
  try {
    const body = await handleCheckConflicts(
      parsed.data.name, parsed.data.role, parsed.data.clientId, identity, ctx, options.dataDir,
    );
    // Journal sans le nom saisi (donnée client) : rôle et nombre de correspondances seulement.
    await ctx.audit.log({
      action_type: "rag_query",
      user_id: identity.userId,
      routing_decision: "local",
      pii_detected_count: 0,
      tokens_in: null,
      tokens_out: null,
      duration_ms: null,
      status: "success",
    });
    return { ok: true, status: 200, body };
  } catch (error) {
    // Jamais le nom saisi (donnée client) dans les journaux.
    process.stderr.write(
      `[conflicts] contrôle indisponible: ${error instanceof Error ? `${error.name}: ${error.message}` : "erreur inconnue"}\n`,
    );
    return praxiaError(503, "conflicts_unavailable", "Contrôle des conflits indisponible.");
  }
}
