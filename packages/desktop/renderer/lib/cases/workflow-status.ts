import type { LucideIcon } from "lucide-react";
import { Archive, Clock, Gavel, Inbox, Loader2 } from "lucide-react";

export type CaseWorkflowStatus = "intake" | "active" | "waiting" | "hearing" | "closed";

export interface CaseWorkflowColumn {
  id: CaseWorkflowStatus;
  label: string;
  icon: LucideIcon;
  barClass: string;
}

export const CASE_WORKFLOW_COLUMNS: readonly CaseWorkflowColumn[] = [
  { id: "intake", label: "Ouverture", icon: Inbox, barClass: "bg-muted-foreground/40" },
  { id: "active", label: "Instruction", icon: Loader2, barClass: "bg-primary/60" },
  { id: "waiting", label: "En attente", icon: Clock, barClass: "bg-muted-foreground/60" },
  { id: "hearing", label: "Audience", icon: Gavel, barClass: "bg-primary/40" },
  { id: "closed", label: "Clôturée", icon: Archive, barClass: "bg-muted-foreground/80" },
] as const;

export function normalizeCaseWorkflowStatus(value: string | null | undefined): CaseWorkflowStatus {
  if (value === "intake" || value === "waiting" || value === "hearing" || value === "closed") {
    return value;
  }
  return "active";
}

/** Affaire en cours : ni clôturée (étape « Clôturée ») ni close (date de clôture renseignée). */
export function isCaseOpen(c: { workflow_status?: string | null | undefined; closed_at?: string | null | undefined }): boolean {
  return normalizeCaseWorkflowStatus(c.workflow_status) !== "closed" && !c.closed_at;
}

export function caseWorkflowLabel(status: CaseWorkflowStatus): string {
  return CASE_WORKFLOW_COLUMNS.find((c) => c.id === status)?.label ?? "En cours";
}

export function groupAffairesByWorkflow<T extends { workflow_status: CaseWorkflowStatus }>(
  affaires: readonly T[],
): Record<CaseWorkflowStatus, T[]> {
  const grouped: Record<CaseWorkflowStatus, T[]> = {
    intake: [],
    active: [],
    waiting: [],
    hearing: [],
    closed: [],
  };
  for (const a of affaires) {
    grouped[normalizeCaseWorkflowStatus(a.workflow_status)].push(a);
  }
  return grouped;
}
