// Handlers modèles de courriers et d'actes : list / create / update / delete / fill (remplissage depuis l'affaire).
import {
  authenticate,
  praxiaError, requireHostIdentity,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import type { CaseSummary } from "../types.js";
import { DEFAULT_CABINET_NAME } from "../../../../persistence/schema.js";
import { formatDateFr } from "../agent/format-date-fr.js";
import { FEE_MODE_LABEL, formatEurosFr, formatPercentFr } from "../../../../exports/fees.js";
import type { FeeAgreement } from "../../../../persistence/fee-agreement-store.js";
import { fillTemplate, type TemplateField } from "./fill.js";
import {
  TemplateCreateRequest,
  TemplateUpdateRequest,
  type TemplateFillResponse,
  type TemplateListResponse,
  type TemplateSummary,
} from "./types.js";

function isSafeId(id: string): boolean {
  return /^[a-f0-9-]{10,}$/i.test(id) || /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(id);
}

const STORE_UNAVAILABLE = "Template store unavailable (encrypted database not mounted)";
const BUILTIN_READONLY = "Un modèle intégré ne peut ni être modifié ni être supprimé : dupliquez-le.";

function toSummary(t: {
  id: string;
  name: string;
  kind: TemplateSummary["kind"];
  body: string;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
}): TemplateSummary {
  return {
    id: t.id,
    name: t.name,
    kind: t.kind,
    body: t.body,
    is_builtin: t.is_builtin,
    created_at: t.created_at,
    updated_at: t.updated_at,
  };
}

/** Le contenu des modèles n'est jamais journalisé : seule la mutation l'est. */
async function auditMutation(ctx: PraxiaHandlerContext, userId: number): Promise<void> {
  await ctx.audit.log({
    action_type: "config_change",
    user_id: userId,
    case_file_id: null,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });
}

export async function handleListTemplates(
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<TemplateListResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!ctx.templates) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const data = ctx.templates.list({ cabinet_id: identity.cabinetId }).map(toSummary);
  return { ok: true, status: 200, body: { data } };
}

export async function handleCreateTemplate(
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<TemplateSummary>> {
  // Modèles partagés par tout le cabinet : écriture réservée au poste hôte.
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  const parsed = TemplateCreateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  if (!ctx.templates) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const created = ctx.templates.create({ cabinet_id: identity.cabinetId, ...parsed.data });
  await auditMutation(ctx, identity.userId);
  return { ok: true, status: 201, body: toSummary(created) };
}

export async function handleUpdateTemplate(
  templateId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<TemplateSummary>> {
  // Modèles partagés par tout le cabinet : écriture réservée au poste hôte.
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeId(templateId)) return praxiaError(400, "invalid_request_error", "invalid template id");
  const parsed = TemplateUpdateRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  if (!ctx.templates) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const current = ctx.templates.get({ id: templateId, cabinet_id: identity.cabinetId });
  if (!current) return praxiaError(404, "not_found", "Modèle introuvable");
  if (current.is_builtin) return praxiaError(403, "permission_error", BUILTIN_READONLY);

  const updated = ctx.templates.update({ id: templateId, cabinet_id: identity.cabinetId, ...parsed.data });
  if (!updated) return praxiaError(404, "not_found", "Modèle introuvable");

  await auditMutation(ctx, identity.userId);
  return { ok: true, status: 200, body: toSummary(updated) };
}

export async function handleDeleteTemplate(
  templateId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
): Promise<PraxiaOutcome<{ deleted: boolean }>> {
  // Modèles partagés par tout le cabinet : écriture réservée au poste hôte.
  const auth = await requireHostIdentity(ctx, bearer);
  if ("ok" in auth) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeId(templateId)) return praxiaError(400, "invalid_request_error", "invalid template id");
  if (!ctx.templates) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const current = ctx.templates.get({ id: templateId, cabinet_id: identity.cabinetId });
  if (!current) return praxiaError(404, "not_found", "Modèle introuvable");
  if (current.is_builtin) return praxiaError(403, "permission_error", BUILTIN_READONLY);

  const deleted = ctx.templates.delete({ id: templateId, cabinet_id: identity.cabinetId });
  if (!deleted) return praxiaError(404, "not_found", "Modèle introuvable");

  await auditMutation(ctx, identity.userId);
  return { ok: true, status: 200, body: { deleted: true } };
}

export interface FillTemplateOptions {
  /** Tests : horloge. */
  now?: () => Date;
}

/** Jour calendaire LOCAL `YYYY-MM-DD` (jamais via toISOString, qui décale en UTC). */
function localDay(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function clientAddress(c: { address_line?: string | null; postal_code?: string | null; city?: string | null } | null): string {
  if (!c) return "";
  const town = [c.postal_code?.trim(), c.city?.trim()].filter((x): x is string => !!x).join(" ");
  return [c.address_line?.trim(), town].filter((x): x is string => !!x).join("\n");
}

const NOT_APPLICABLE = "sans objet";

/**
 * Champs d'honoraires de la convention. Un champ qui ne concerne pas le mode choisi est « sans objet » ;
 * un champ qui le concerne mais n'est pas renseigné reste absent (donc « à compléter »).
 */
function honorairesValues(a: FeeAgreement | null): Partial<Record<TemplateField, string>> {
  if (!a) return {};
  const hourly = a.mode === "horaire" || a.mode === "mixte";
  const flat = a.mode === "forfait" || a.mode === "mixte";
  const success = a.mode === "resultat" || a.mode === "mixte";
  return {
    "honoraires.mode": FEE_MODE_LABEL[a.mode],
    "honoraires.taux_horaire": hourly ? (a.hourly_rate_cents === null ? "" : `${formatEurosFr(a.hourly_rate_cents)} HT`) : NOT_APPLICABLE,
    "honoraires.forfait": flat ? (a.flat_fee_cents === null ? "" : `${formatEurosFr(a.flat_fee_cents)} HT`) : NOT_APPLICABLE,
    "honoraires.resultat": success ? (a.success_fee_pct === null ? "" : formatPercentFr(a.success_fee_pct)) : NOT_APPLICABLE,
  };
}

/** Valeurs des champs, lues dans les vraies tables ; ce qui n'est pas renseigné reste absent. */
export function valuesFor(
  found: CaseSummary,
  cabinetId: string,
  ctx: PraxiaHandlerContext,
  now: Date,
): Partial<Record<TemplateField, string>> {
  // « Mon cabinet » est le nom par défaut, pas un nom saisi.
  const storedName = ctx.cabinet?.get(cabinetId)?.name.trim() ?? "";
  const client = found.client_id ? (ctx.clients?.get?.({ id: found.client_id, cabinet_id: cabinetId }) ?? null) : null;
  return {
    date_du_jour: formatDateFr(localDay(now)),
    "cabinet.nom": storedName === DEFAULT_CABINET_NAME ? "" : storedName,
    "client.nom": found.client_name,
    "client.adresse": clientAddress(client),
    "affaire.reference": found.reference,
    "affaire.objet": found.matter,
    "affaire.juridiction": found.court ?? "",
    partie_adverse: found.opposing_party ?? "",
    avocat_adverse: found.opposing_counsel ?? "",
    ...honorairesValues(ctx.feeAgreements?.get({ cabinet_id: cabinetId, case_id: found.id }) ?? null),
  };
}

export async function handleFillTemplate(
  caseId: string,
  templateId: string,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: FillTemplateOptions = {},
): Promise<PraxiaOutcome<TemplateFillResponse>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  if (!isSafeId(templateId)) return praxiaError(400, "invalid_request_error", "invalid template id");
  if (!ctx.templates) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  const template = ctx.templates.get({ id: templateId, cabinet_id: identity.cabinetId });
  if (!template) return praxiaError(404, "not_found", "Modèle introuvable");

  const filled = fillTemplate(template.body, valuesFor(found, identity.cabinetId, ctx, (options.now ?? (() => new Date()))()));
  return { ok: true, status: 200, body: filled };
}
