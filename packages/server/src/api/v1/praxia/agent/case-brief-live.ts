import { listCaseDocuments } from "../cases/documents";
import type { PraxiaHandlerContext, PraxiaIdentity } from "../context";
import type { CaseSummary } from "../types";
import { formatCaseBrief, notFoundBrief, type CaseBriefResult } from "./case-brief";

const STAGE: Record<string, string> = {
  intake: "Ouverture",
  active: "Instruction",
  waiting: "En attente",
  hearing: "Audience",
  closed: "Clôturée",
};

export async function loadCaseBrief(
  ctx: PraxiaHandlerContext,
  identity: PraxiaIdentity,
  caseId: string,
  dataDir: string,
): Promise<CaseBriefResult> {
  const found: CaseSummary | null = await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId });
  if (!found) return notFoundBrief();
  let client: Parameters<typeof formatCaseBrief>[0]["client"] = null;
  if (found.client_id && ctx.clients) {
    const row = ctx.clients.get?.({ id: found.client_id, cabinet_id: identity.cabinetId }) ?? null;
    if (row) {
      const emails = Array.isArray(row.emails) ? row.emails : [];
      client = {
        name: row.name,
        kind: row.kind ?? "person",
        contact: row.contact ?? null,
        phone: row.phone ?? null,
        email: emails[0] ?? null,
        city: row.city ?? null,
        notes: row.notes ?? null,
      };
    }
  }
  if (!client && found.client_name) {
    client = {
      name: found.client_name,
      kind: "person",
      contact: null,
      phone: null,
      email: null,
      city: null,
      notes: null,
    };
  }
  let pieceNames: string[] = [];
  try {
    const listed = await listCaseDocuments({
      caseId,
      cabinetId: identity.cabinetId,
      dataDir,
      cases: ctx.cases,
    });
    pieceNames = listed.data.map((d) => d.name);
  } catch {
    pieceNames = [];
  }
  const openTasks = (ctx.tasks?.list({ cabinet_id: identity.cabinetId, case_id: caseId }) ?? [])
    .filter((t) => !t.done)
    .map((t) => t.title);
  const upcomingDeadlines = (ctx.deadlines?.list({ cabinet_id: identity.cabinetId, case_id: caseId }) ?? [])
    .slice()
    .sort((a, b) => a.due_date.localeCompare(b.due_date))
    .map((d) => ({ label: d.label, dueDate: d.due_date }));
  const mailSubjects = (ctx.mail?.listThreadsByCase({ cabinet_id: identity.cabinetId, case_id: caseId }) ?? [])
    .map((t) => t.subject)
    .filter((s): s is string => typeof s === "string" && s.length > 0);
  const notes = (ctx.notes?.list({ cabinet_id: identity.cabinetId, case_id: caseId }) ?? []).map((n) => ({
    title: n.title,
    metAt: n.met_at,
    body: n.body,
  }));
  return formatCaseBrief({
    reference: found.reference,
    matter: found.matter,
    clientName: found.client_name,
    clientRole: found.client_role ?? null,
    opposingParty: found.opposing_party ?? null,
    court: found.court ?? null,
    stageLabel: STAGE[found.workflow_status ?? "active"] ?? "Instruction",
    client,
    pieceNames,
    openTasks,
    upcomingDeadlines,
    mailSubjects,
    notes,
  });
}
