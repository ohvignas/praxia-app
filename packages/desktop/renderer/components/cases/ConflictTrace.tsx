import type { CaseDto } from "@/lib/api/cases";
import { MAX_CONFLICT_HITS, countConflicts } from "@/lib/cases/conflict-hits";

type TraceFields = Pick<CaseDto, "conflict_checked_at" | "conflict_hits">;

/** « 14 novembre 2026 », « 1er décembre 2026 » (seul le 1er du mois prend « er »). */
function dayFr(iso: string): string {
  const date = new Date(iso);
  const n = date.getDate();
  return `${n === 1 ? "1er" : n} ${date.toLocaleDateString("fr-FR", { month: "long" })} ${date.getFullYear()}`;
}

/**
 * Trace, sur l'affaire, du contrôle des conflits fait à sa création. Champs existants (`conflict_checked_at`,
 * `conflict_hits`) : une affaire créée « sans contrôle des conflits » (contrôle en échec) n'a pas de date de contrôle.
 */
export function conflictTraceText(case_: Partial<TraceFields>): string {
  const checkedAt = case_.conflict_checked_at;
  if (!checkedAt || Number.isNaN(new Date(checkedAt).getTime())) {
    return "Aucun contrôle des conflits enregistré à la création de l'affaire.";
  }
  const hits = case_.conflict_hits ?? [];
  const count = countConflicts(hits);
  // Liste gardée pleine : le contrôle en avait peut-être davantage (seuls les plus forts sont enregistrés).
  const full = hits.length >= MAX_CONFLICT_HITS;
  const signaled = count === 1 ? "1 conflit possible signalé" : `${count} conflits possibles signalés`;
  const outcome =
    count === 0
      ? "aucun conflit trouvé"
      : full
        ? `affaire créée malgré au moins ${signaled} (seuls les ${MAX_CONFLICT_HITS} plus forts sont gardés)`
        : `affaire créée malgré ${signaled}`;
  return `Contrôle fait à la création, le ${dayFr(checkedAt)} : ${outcome}.`;
}

export function ConflictTrace({ case_ }: { case_: Partial<TraceFields> }) {
  return (
    <div>
      <dt className="text-muted-foreground">Conflits d&apos;intérêts</dt>
      <dd className="text-foreground">{conflictTraceText(case_)}</dd>
    </div>
  );
}
