import type { LucideIcon } from "lucide-react";
import type { AvatarTone } from "@/components/common/Avatar";
import type { CaseWorkflowStatus } from "@/lib/cases/workflow-status";

export type CaseStatusTone = "success" | "warning" | "error" | "info" | "muted";
export type { AvatarTone };

export interface CaseStatusFixture {
  tone: CaseStatusTone;
  icon: LucideIcon;
  label: string;
}

export interface CaseFixture {
  /** URL-safe unique identifier — used as the :id route param for /cases/:id. Equals ref. */
  id: string;
  client_id?: string | null;
  client: string;
  initials: string;
  tone: AvatarTone;
  ref: string;
  matter: string;
  pieces: number;
  workflow_status?: CaseWorkflowStatus;
  /** Date de clôture : une affaire close ne compte plus parmi les affaires en cours (`isCaseOpen`). */
  closed_at?: string;
  created_at?: string;
  /** Legacy status badge — no real status model yet, optional. */
  status?: CaseStatusFixture;
  updated: string;
  /** Full case display title shown on the detail page (e.g. "Rousseau c. Lefèvre"). */
  title?: string;
  /** Jurisdiction line shown in the detail header sub-line. */
  jurisdiction?: string;
  /** Partie que l'avocat représente (absente sur les anciennes affaires). */
  client_role?: "demandeur" | "defendeur" | "autre";
  opposing_party?: string;
  opposing_counsel?: string;
  court?: string;
  /** Long-form status detail for the header status badge (e.g. "Audience le 4 juin"). */
  statusDetail?: string;
  /** Counts surfaced in the tab strip. */
  counts?: { pieces?: number; conclusions?: number };
}
