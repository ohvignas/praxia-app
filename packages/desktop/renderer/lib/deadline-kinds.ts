export type DeadlineKind = "audience" | "echeance" | "rdv";

export const DEADLINE_KIND_LABELS: Record<DeadlineKind, string> = {
  audience: "Audience",
  echeance: "Échéance",
  rdv: "Rendez-vous",
};

export const DEADLINE_KINDS: readonly DeadlineKind[] = ["echeance", "audience", "rdv"];
