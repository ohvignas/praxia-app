// Export Word d'une affaire : conclusions (brouillon enregistré) ou texte libre.
import {
  authenticate,
  praxiaError,
  type PraxiaHandlerContext,
  type PraxiaOutcome,
} from "../context.js";
import { pieceLabelOf, readCaseDocumentManifest } from "../cases/manifest.js";
import { DEFAULT_CABINET_NAME } from "../../../../persistence/schema.js";
import { buildBordereauMarkdown } from "../../../../exports/bordereau.js";
import { buildFeeNoteMarkdown, checkFeeNote, isRealDay } from "../../../../exports/fees.js";
import { fillTemplate } from "../templates/fill.js";
import { CONVENTION_TEMPLATE_NAME } from "../templates/builtins.js";
import { valuesFor } from "../templates/handlers.js";
import { markdownToDocx, type DocxHeader } from "../../../../exports/markdown-to-docx.js";
import { escapeMarkdownText } from "../../../../exports/markdown-escape.js";
import { DOCX_CONTENT_TYPE, ExportDocxRequest, type ExportDocxFile } from "./types.js";

function isSafeCaseId(caseId: string): boolean {
  return /^[a-f0-9-]{10,}$/i.test(caseId) || /^[a-z0-9][a-z0-9_-]{1,127}$/i.test(caseId);
}

const STORE_UNAVAILABLE = "Generation store unavailable (encrypted database not mounted)";
const NO_PIECES = "Aucune pièce à inscrire au bordereau.";
const NO_DRAFT = "Aucun brouillon de conclusions à exporter.";
const BAD_PERIOD = "Indiquez une période valide : deux dates, la première ne dépassant pas la seconde.";
const NO_CONVENTION_TEMPLATE = "Trame de convention d'honoraires introuvable.";

/** Le Word garde chaque ligne du modèle (adresse, signature) : un saut simple devient un saut de ligne. */
function keepLineBreaks(text: string): string {
  return text.replace(/([^\n])\n(?!\n)/g, "$1  \n");
}

function localDate(now: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Nom de fichier sûr : la référence d'affaire est saisie librement. */
function safeFilenamePart(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{M}+/gu, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "") || "affaire";
}

export async function handleExportDocx(
  caseId: string,
  rawBody: unknown,
  bearer: string | null,
  ctx: PraxiaHandlerContext,
  options: { dataDir: string },
): Promise<PraxiaOutcome<never> | ExportDocxFile> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth && auth.ok === false) return auth;
  const identity = auth as { userId: number; cabinetId: string };

  if (!isSafeCaseId(caseId)) return praxiaError(400, "invalid_request_error", "invalid case id");
  const parsed = ExportDocxRequest.safeParse(rawBody);
  if (!parsed.success) return praxiaError(400, "invalid_request_error", parsed.error.message);
  const body = parsed.data;
  if (body.kind === "free" && !body.markdown?.trim()) {
    return praxiaError(400, "invalid_request_error", "Aucun texte à exporter.");
  }
  if (body.kind === "conclusions" && !ctx.caseGenerations) {
    return praxiaError(500, "api_error", STORE_UNAVAILABLE);
  }
  let period: { from: string; to: string } | null = null;
  if (body.kind === "note_honoraires") {
    const { from, to } = body;
    if (from === undefined || to === undefined || !isRealDay(from) || !isRealDay(to) || from > to) {
      return praxiaError(400, "invalid_request_error", BAD_PERIOD);
    }
    period = { from, to };
    if (!ctx.timeEntries || !ctx.feeAgreements) return praxiaError(500, "api_error", STORE_UNAVAILABLE);
  }
  if (body.kind === "convention" && !ctx.templates) return praxiaError(500, "api_error", STORE_UNAVAILABLE);

  const found = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return praxiaError(404, "not_found", "case not found");

  // « Mon cabinet » est le nom par défaut, pas un nom saisi : on ne l'écrit pas dans l'en-tête.
  const storedName = ctx.cabinet?.get(identity.cabinetId)?.name.trim() ?? "";
  const cabinetName = storedName === DEFAULT_CABINET_NAME ? "" : storedName;
  const header: DocxHeader = {
    cabinetName,
    caseReference: found.reference,
    court: found.court,
    clientName: found.client_name,
    clientRole: found.client_role,
    opposingParty: found.opposing_party,
    opposingCounsel: found.opposing_counsel,
    title: body.kind === "conclusions" ? "Conclusions" : (body.title ?? "Document"),
  };
  if (body.kind === "convention" || body.kind === "note_honoraires") {
    // Un document d'honoraires s'adresse au client : ni juridiction, ni partie adverse, ni rôle.
    Object.assign(header, {
      court: null,
      clientRole: null,
      opposingParty: null,
      opposingCounsel: null,
      title: body.kind === "convention" ? "Convention d'honoraires" : "Note d'honoraires",
    });
  }

  let markdown: string;
  const citationLabels: Record<number, string> = {};
  if (body.kind === "conclusions") {
    const draft = ctx.caseGenerations
      ?.list({ cabinet_id: identity.cabinetId, case_id: caseId })
      .find((g) => g.kind === "conclusions");
    if (!draft || !draft.content.trim()) return praxiaError(400, "invalid_request_error", NO_DRAFT);
    markdown = draft.content;
    // Seules les pièces numérotées donnent « Pièce n° X » ; le reste reste « à vérifier ».
    const manifest = await readCaseDocumentManifest(options.dataDir, caseId);
    const numbers = new Map(manifest.documents.map((d) => [d.id, d.pieceNumber]));
    for (const source of draft.sources) {
      if (source.type !== "document" || source.documentId === undefined) continue;
      const pieceNumber = numbers.get(source.documentId);
      if (pieceNumber !== undefined) citationLabels[source.n] = `Pièce n° ${pieceNumber}`;
    }
  } else if (body.kind === "bordereau") {
    const manifest = await readCaseDocumentManifest(options.dataDir, caseId);
    if (manifest.documents.length === 0) return praxiaError(400, "invalid_request_error", NO_PIECES);
    // Le titre est dans le tableau lui-même : pas de second titre dans l'en-tête.
    header.title = "";
    markdown = buildBordereauMarkdown(
      manifest.documents.map((d) => ({
        ...(d.pieceNumber !== undefined ? { pieceNumber: d.pieceNumber } : {}),
        pieceLabel: pieceLabelOf(d),
      })),
      header,
    );
  } else if (body.kind === "note_honoraires" && period && ctx.timeEntries && ctx.feeAgreements) {
    const agreement = ctx.feeAgreements.get({ cabinet_id: identity.cabinetId, case_id: caseId });
    const entries = ctx.timeEntries.list({ cabinet_id: identity.cabinetId, case_id: caseId });
    const includeFlatFee = body.include_flat_fee;
    const problem = checkFeeNote({ entries, agreement, ...period, includeFlatFee });
    if (problem || !agreement) return praxiaError(400, "invalid_request_error", problem ?? "");
    // Le titre est dans le texte lui-même : pas de second titre dans l'en-tête.
    header.title = "";
    markdown = buildFeeNoteMarkdown({ entries, agreement, ...period, header, includeFlatFee });
  } else if (body.kind === "convention" && ctx.templates) {
    const template = ctx.templates
      .list({ cabinet_id: identity.cabinetId })
      .find((t) => t.is_builtin && t.name === CONVENTION_TEMPLATE_NAME);
    if (!template) return praxiaError(500, "api_error", NO_CONVENTION_TEMPLATE);
    // Les valeurs saisies (nom du cabinet, objet…) sont du texte, pas du Markdown.
    const values = Object.fromEntries(
      Object.entries(valuesFor(found, identity.cabinetId, ctx, new Date())).map(([k, v]) => [k, escapeMarkdownText(v)]),
    );
    markdown = keepLineBreaks(fillTemplate(template.body, values).text);
  } else {
    // Texte d'un modèle relu par l'avocat : rendu tel quel, sans interprétation Markdown.
    markdown = escapeMarkdownText(body.markdown ?? "");
  }

  const data = await markdownToDocx({
    markdown,
    header,
    citationLabels,
    // Seules les conclusions ont des sources : ailleurs, « [1] » est le texte de l'avocat.
    resolveCitations: body.kind === "conclusions",
  });

  await ctx.audit.log({
    action_type: "doc_export",
    user_id: identity.userId,
    case_file_id: caseId,
    routing_decision: "local",
    pii_detected_count: 0,
    tokens_in: null,
    tokens_out: null,
    duration_ms: null,
    status: "success",
  });

  return {
    ok: true,
    status: 200,
    file: {
      data,
      filename: `${safeFilenamePart(found.reference)}-${body.kind}-${localDate(new Date())}.docx`,
      contentType: DOCX_CONTENT_TYPE,
    },
  };
}
