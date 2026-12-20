// Handlers calendrier procédural : list / create / delete.
import {
  estimateWholeCaseTokens,
  loadWholeCaseSources,
  wholeCaseBudgetTokens,
} from "../../openai/whole-case-context.js";
import { readCaseDocumentManifest } from "../cases/manifest.js";
import { egressRouting } from "../../audit-routing.js";
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import {
  formatSourcesForPrompt,
  parseDeadlineLines,
  SUGGEST_SYSTEM_PROMPT,
  verifySuggestion,
  type SuggestSource,
} from "./suggest.js";
import {
  DeadlineCreateRequest,
  DeadlineOverdueQuery,
  DeadlineRangeQuery,
  DeadlineUpdateRequest,
  type AgendaDeadlineListResponse,
  type DeadlineListResponse,
  type DeadlineSuggestion,
  type DeadlineSuggestResponse,
  type DeadlineSummary,
} from "./types.js";

function isSafeCaseId(caseId: string): boolean {
  return /^[a-f0-9-]{10,}$/i.test(caseId) || /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(caseId);
}

const STORE_UNAVAILABLE = "Deadline store unavailable (encrypted database not mounted)";

function isSafeDeadlineId(deadlineId: string): boolean {
  return /^[a-f0-9-]{10,}$/i.test(deadlineId) || /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(deadlineId);
}

export async function handleListDeadlines(
  caseId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<DeadlineListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!ctx.deadlines) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const data = ctx.deadlines.list({ cabinet_id: identity.cabinetId, case_id: caseId }) as DeadlineSummary[];
  return { ok: true, status: 200, body: { data } };
}

export interface CreateDeadlineOptions {
  dataDir: string;
  /** Tests : remplace la lecture du manifeste de pièces. */
  documentExists?: (caseId: string, documentId: string) => Promise<boolean>;
}

async function caseHasDocument(caseId: string, documentId: string, options: CreateDeadlineOptions | undefined): Promise<boolean> {
  if (!options) return false;
  if (options.documentExists) return options.documentExists(caseId, documentId);
  const manifest = await readCaseDocumentManifest(options.dataDir, caseId);
  return manifest.documents.some((d) => d.id === documentId && d.status !== "cancelled");
}

export async function handleCreateDeadline(
  caseId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options?: CreateDeadlineOptions,
): Promise<PraxiaOutcome<DeadlineSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");

  const parsed = DeadlineCreateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.deadlines) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  if (
    parsed.data.source_document_id !== undefined &&
    !(await caseHasDocument(caseId, parsed.data.source_document_id, options))
  ) {
    return praxiaError(400, "invalid_request_error", "Pièce introuvable dans cette affaire.");
  }

  const created = ctx.deadlines.create({
    cabinet_id: identity.cabinetId,
    case_id: caseId,
    label: parsed.data.label,
    due_date: parsed.data.due_date,
    kind: parsed.data.kind,
    source_document_id: parsed.data.source_document_id,
    source_excerpt: parsed.data.source_excerpt,
  });

  await ctx.audit.log({
    action_type: "config_change",
    user_id: identity.userId,
    case_file_id: caseId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });

  return { ok: true, status: 201, body: created };
}

export async function handleDeleteDeadline(
  caseId: string,
  deadlineId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ deleted: boolean }>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!isSafeDeadlineId(deadlineId)) return praxiaError(400, "invalid_request_error", "invalid deadline id");

  if (!ctx.deadlines) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const deleted = ctx.deadlines.delete({ id: deadlineId, cabinet_id: identity.cabinetId, case_id: caseId });
  if (!deleted) return praxiaError(404, "not_found", "Échéance introuvable");

  await ctx.audit.log({
    action_type: "config_change",
    user_id: identity.userId,
    case_file_id: caseId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });

  return { ok: true, status: 200, body: { deleted: true } };
}

export async function handleUpdateDeadline(
  caseId: string,
  deadlineId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<DeadlineSummary>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!isSafeDeadlineId(deadlineId)) return praxiaError(400, "invalid_request_error", "invalid deadline id");

  const parsed = DeadlineUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.deadlines) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const updated = ctx.deadlines.update({
    id: deadlineId,
    cabinet_id: identity.cabinetId,
    case_id: caseId,
    ...parsed.data,
  });
  if (!updated) return praxiaError(404, "not_found", "Échéance introuvable");

  await ctx.audit.log({
    action_type: "config_change",
    user_id: identity.userId,
    case_file_id: caseId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });

  return { ok: true, status: 200, body: updated };
}

/** Agenda : échéances de toutes les affaires du cabinet entre `from` et `to` (≤ 366 jours). */
export async function handleListDeadlinesRange(
  query: { from?: unknown; to?: unknown },
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<AgendaDeadlineListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  const parsed = DeadlineRangeQuery.safeParse({ from: query.from, to: query.to });
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.deadlines) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const data = ctx.deadlines.listRange({ cabinet_id: identity.cabinetId, ...parsed.data });
  return { ok: true, status: 200, body: { data } };
}

/** Échéances non faites dont la date est passée (strictement avant `before`), toutes affaires. */
export async function handleListOverdueDeadlines(
  query: { before?: unknown },
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<AgendaDeadlineListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  const parsed = DeadlineOverdueQuery.safeParse({ before: query.before });
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);

  if (!ctx.deadlines) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const data = ctx.deadlines.listOverdue({ cabinet_id: identity.cabinetId, before: parsed.data.before });
  return { ok: true, status: 200, body: { data } };
}

/** Jour calendaire LOCAL `YYYY-MM-DD` (jamais via toISOString, qui décale en UTC). */
function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export interface SuggestDeadlinesOptions {
  dataDir: string;
  /** Tests : horloge. Les dates avant le jour local de `now()` ne sont pas proposées. */
  now?: () => Date;
  /** Tests : remplace la lecture des pièces. */
  loadSources?: (args: { caseId: string; cabinetId: string; budgetTokens: number }) => Promise<SuggestSource[]>;
}

const SUGGEST_UNAVAILABLE = "Assistant IA indisponible : le moteur d'IA n'est pas configuré.";
const SUGGEST_FAILED = "La lecture des pièces a échoué. Réessayez dans un instant.";

/**
 * Propose des échéances trouvées dans les pièces de l'affaire. Rien n'est enregistré :
 * seules les suggestions dont l'extrait est vérifié dans la pièce citée sont renvoyées.
 */
export async function handleSuggestDeadlines(
  caseId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: SuggestDeadlinesOptions,
): Promise<PraxiaOutcome<DeadlineSuggestResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!ctx.deadlines) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const llm = ctx.chatLlm ?? ctx.llm;
  if (!llm) return praxiaError(503, "api_error", SUGGEST_UNAVAILABLE);

  const started = Date.now();
  const today = localDay((options.now ?? (() => new Date()))());
  const routing = llm.routingDecision?.() === "online" ? "online" : "local";
  // Raison de l'audit en ligne : l'id du fournisseur (fiche), règle commune `egressRouting`.
  const routingReason = egressRouting({
    modelOnline: routing === "online",
    modelProvider: llm.routingProvider?.() ?? null,
    legalOnline: false,
  }).routing_reason;
  let suggestions: DeadlineSuggestion[];
  try {
    await llm.prepareContextWindow?.();
    const budgetTokens = wholeCaseBudgetTokens(estimateWholeCaseTokens(SUGGEST_SYSTEM_PROMPT), llm.contextWindow?.());
    const loadArgs = { caseId, cabinetId: identity.cabinetId, budgetTokens };
    const sources: SuggestSource[] = options.loadSources
      ? await options.loadSources(loadArgs)
      : await loadWholeCaseSources({ dataDir: options.dataDir, cases: ctx.cases, ...loadArgs });
    if (!sources.some((s) => s.documentId !== undefined)) {
      return { ok: true, status: 200, body: { data: [] } };
    }

    const res = await llm.chat({
      model: "local",
      messages: [
        { role: "system", content: SUGGEST_SYSTEM_PROMPT },
        { role: "user", content: formatSourcesForPrompt(sources) },
      ],
    });

    const existing = new Set(
      ctx.deadlines.list({ cabinet_id: identity.cabinetId, case_id: caseId }).map((d) => `${d.due_date}|${d.kind}`),
    );
    const names = new Map(sources.filter((s) => s.documentId !== undefined).map((s) => [s.documentId, s.label]));
    const seen = new Set<string>();
    suggestions = [];
    for (const line of parseDeadlineLines(res.message.content)) {
      if (line.date < today) continue;
      const verified = verifySuggestion(line, sources);
      if (!verified) continue;
      if (existing.has(`${line.date}|${line.kind}`)) continue;
      // Une même date (même pièce), ou une même échéance (même date, même type) citée par deux pièces :
      // une seule proposition, sinon l'avocat l'ajouterait deux fois au calendrier.
      const byDocument = `doc|${line.date}|${verified.documentId}`;
      const byDeadline = `kind|${line.date}|${line.kind}`;
      if (seen.has(byDocument) || seen.has(byDeadline)) continue;
      seen.add(byDocument);
      seen.add(byDeadline);
      suggestions.push({
        date: line.date,
        kind: line.kind,
        label: line.label,
        documentId: verified.documentId,
        documentName: names.get(verified.documentId) ?? line.document,
        excerpt: line.excerpt,
      });
    }
  } catch {
    // Jamais le détail (peut contenir des morceaux de pièces) : message clair seulement.
    await ctx.audit.log({
      action_type: "chat",
      user_id: identity.userId,
      case_file_id: caseId,
      routing_decision: routing,
      routing_reason: routingReason,
      pii_detected_count: 0,
      tokens_in: null,
      tokens_out: null,
      duration_ms: Date.now() - started,
      status: "error",
    });
    return praxiaError(503, "api_error", SUGGEST_FAILED);
  }

  // Ni le contenu des pièces ni les extraits ne sont journalisés.
  await ctx.audit.log({
    action_type: "chat",
    user_id: identity.userId,
    case_file_id: caseId,
    routing_decision: routing,
    routing_reason: routingReason,
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: Date.now() - started,
    status: "success",
  });

  return { ok: true, status: 200, body: { data: suggestions } };
}
