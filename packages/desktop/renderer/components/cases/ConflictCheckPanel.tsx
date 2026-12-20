import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { checkConflicts, type ConflictHit } from "@/lib/api/conflicts";
import { MAX_CONFLICT_HITS, conflictKey, countConflicts, keepConflictHits, sortConflictHits } from "@/lib/cases/conflict-hits";

export interface ConflictCheckResult {
  checkedAt: string;
  hits: ConflictHit[];
}

/**
 * État du contrôle, tenu par le panneau seul : « checking » (saisie récente ou requête en cours), « clear » (aucun
 * conflit), « conflict » (au moins un conflit), « error » (échec ou délai dépassé), « idle » (rien à contrôler).
 */
export type ConflictCheckStatus = "idle" | "checking" | "clear" | "conflict" | "error";

/** Au-delà, un contrôle sans réponse est traité comme un échec : l'avocat n'attend pas indéfiniment. */
export const CONFLICT_CHECK_TIMEOUT_MS = 10_000;

export interface ConflictCheckPanelProps {
  clientName: string | null;
  /** Client existant choisi : ses propres affaires sont exclues du contrôle. */
  clientId?: string | null;
  opposingParty: string;
  /** Avocat adverse saisi : cherché parmi les clients du cabinet, comme une partie adverse. */
  opposingCounsel?: string;
  /** Résultat du dernier contrôle abouti (null quand il est périmé ou en échec). */
  onResult: (result: ConflictCheckResult | null) => void;
  /** Chaque changement d'état du contrôle : la création attend la fin du contrôle et décide selon son issue. */
  onStatusChange?: (status: ConflictCheckStatus) => void;
  /** Délai maximal d'attente d'une réponse (par défaut `CONFLICT_CHECK_TIMEOUT_MS`). */
  timeoutMs?: number;
  /** Une création attendait ce contrôle : un conflit trouvé est annoncé en alerte (`role="alert"`), pas poliment. */
  assertive?: boolean;
}

const DEBOUNCE_MS = 400;

type State =
  | { phase: "idle" }
  | { phase: "checking" }
  | { phase: "error" }
  | { phase: "done"; hits: Found[]; dropped: number };

/** Champ du formulaire dont la saisie a donné le résultat. */
type Field = "client" | "partie_adverse" | "avocat_adverse";
const FIELD_LABEL: Record<Field, string> = {
  client: "client saisi",
  partie_adverse: "partie adverse saisie",
  avocat_adverse: "avocat adverse saisi",
};

interface Found {
  hit: ConflictHit;
  typed: string;
  field: Field;
}

interface ConflictGroup extends Found {
  refs: string[];
  /** Le même conflit vient aussi d'un autre champ : la ligne nomme son champ. */
  sharedWithOtherField: boolean;
}

/** Une ligne par client/partie/pièce trouvé(e) et par champ saisi : les affaires concernées sont regroupées. */
function groupHits(hits: Found[]): ConflictGroup[] {
  const groups = new Map<string, ConflictGroup>();
  for (const { hit, typed, field } of hits) {
    const key = `${field}\u0000${conflictKey(hit)}`;
    let group = groups.get(key);
    if (!group) {
      group = { hit, typed, field, refs: [], sharedWithOtherField: false };
      groups.set(key, group);
    }
    if (hit.caseReference && !group.refs.includes(hit.caseReference)) group.refs.push(hit.caseReference);
  }
  const all = [...groups.values()];
  for (const g of all) {
    g.sharedWithOtherField = all.some((o) => o !== g && o.field !== g.field && conflictKey(o.hit) === conflictKey(g.hit));
  }
  return all;
}

function describe({ hit, typed, field, refs, sharedWithOtherField }: ConflictGroup): string {
  const where = refs.length > 0 ? refs.join(", ") : "une autre affaire";
  const name = sharedWithOtherField ? `« ${hit.label} » (${FIELD_LABEL[field]})` : `« ${hit.label} »`;
  switch (hit.kind) {
    case "partie_adverse":
      return `${name} est partie adverse dans ${where}.`;
    case "avocat_adverse":
      return `${name} est avocat adverse dans ${where}.`;
    case "piece":
      return `${typed} apparaît dans une pièce de ${where} (${hit.label}).`;
    case "client":
      return refs.length > 0 ? `${name} est déjà client du cabinet (${where}).` : `${name} est déjà client du cabinet.`;
  }
}

/**
 * Contrôle des conflits d'intérêts à la saisie. Il avertit sans interdire la création, mais signale son état
 * (`onStatusChange`) : le formulaire attend la fin du contrôle, puis demande un clic explicite si un conflit est
 * trouvé ou si le contrôle n'a pas pu être fait.
 */
export function ConflictCheckPanel({
  clientName,
  clientId,
  opposingParty,
  opposingCounsel = "",
  onResult,
  onStatusChange,
  timeoutMs = CONFLICT_CHECK_TIMEOUT_MS,
  assertive = false,
}: ConflictCheckPanelProps) {
  const [state, setState] = useState<State>({ phase: "idle" });
  const [attempt, setAttempt] = useState(0);
  const onResultRef = useRef(onResult);
  onResultRef.current = onResult;
  const onStatusRef = useRef(onStatusChange);
  onStatusRef.current = onStatusChange;
  const client = clientName?.trim() ?? "";
  const adverse = opposingParty.trim();
  const counsel = opposingCounsel.trim();

  useEffect(() => {
    onResultRef.current(null);
    if (!client && !adverse && !counsel) {
      setState({ phase: "idle" });
      onStatusRef.current?.("idle");
      return;
    }
    setState({ phase: "checking" });
    onStatusRef.current?.("checking");
    let cancelled = false;
    // Délai dépassé, saisie modifiée ou panneau démonté : la requête en cours est coupée, pas seulement ignorée.
    const controller = new AbortController();
    const fail = () => {
      if (cancelled) return;
      cancelled = true;
      controller.abort();
      setState({ phase: "error" });
      onStatusRef.current?.("error");
    };
    // Le délai court dès la saisie : anti-rebond compris, le contrôle ne fait jamais attendre plus que `timeoutMs`.
    const deadline = setTimeout(fail, timeoutMs);
    const timer = setTimeout(() => {
      const jobs: Array<Promise<Found[]>> = [];
      if (client) jobs.push(checkConflicts(client, "client", clientId ?? undefined, controller.signal).then((h) => h.map((hit) => ({ hit, typed: client, field: "client" as const }))));
      if (adverse) jobs.push(checkConflicts(adverse, "adverse", undefined, controller.signal).then((h) => h.map((hit) => ({ hit, typed: adverse, field: "partie_adverse" as const }))));
      if (counsel) jobs.push(checkConflicts(counsel, "adverse", undefined, controller.signal).then((h) => h.map((hit) => ({ hit, typed: counsel, field: "avocat_adverse" as const }))));
      Promise.all(jobs)
        .then((groups) => {
          if (cancelled) return;
          cancelled = true;
          clearTimeout(deadline);
          // Dédoublonnés, du plus fort au plus faible, plafonnés à ce que le serveur accepte d'enregistrer.
          const all = sortConflictHits(groups.flat());
          const hits = all.slice(0, MAX_CONFLICT_HITS);
          setState({ phase: "done", hits, dropped: countConflicts(all.map((h) => h.hit)) - countConflicts(hits.map((h) => h.hit)) });
          // Enregistré sur l'affaire : sans le champ saisi, donc dédoublonné à nouveau (un conflit trouvé par deux champs
          // ne prend qu'une place sur les 20), puis plafonné.
          onResultRef.current({ checkedAt: new Date().toISOString(), hits: keepConflictHits(all.map((h) => h.hit)).hits });
          onStatusRef.current?.(hits.length > 0 ? "conflict" : "clear");
        })
        .catch(() => {
          clearTimeout(deadline);
          fail();
        });
    }, DEBOUNCE_MS);
    return () => {
      cancelled = true;
      controller.abort();
      clearTimeout(timer);
      clearTimeout(deadline);
    };
  }, [client, clientId, adverse, counsel, attempt, timeoutMs]);

  if (state.phase === "idle") return null;

  const base = "flex items-start gap-2 rounded-md border px-3 py-2 text-[12.5px] text-foreground";
  if (state.phase === "checking") {
    return (
      <div role="status" className={`${base} border-border bg-muted/40 text-muted-foreground`}>
        <Loader2 size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 animate-spin" aria-hidden="true" />
        <span>Contrôle des conflits…</span>
      </div>
    );
  }
  if (state.phase === "error") {
    return (
      <div role="alert" className={`${base} items-center border-warning/40 bg-warning/10`}>
        <AlertTriangle size={14} strokeWidth={1.5} className="shrink-0 text-warning" aria-hidden="true" />
        <span className="flex-1">Le contrôle des conflits n'a pas pu être fait.</span>
        <Button type="button" size="sm" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
          Réessayer
        </Button>
      </div>
    );
  }
  if (state.hits.length === 0) {
    return (
      <div role="status" className={`${base} border-border bg-muted/40`}>
        <CheckCircle2 size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-success" aria-hidden="true" />
        <span>Aucun conflit trouvé dans vos affaires et vos pièces.</span>
      </div>
    );
  }
  return (
    <div role={assertive ? "alert" : "status"} className={`${base} border-warning/40 bg-warning/10`}>
      <AlertTriangle size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-warning" aria-hidden="true" />
      <ul className="space-y-1">
        {groupHits(state.hits).map((group, i) => (
          <li key={`${group.field}-${group.hit.kind}-${group.hit.label}-${i}`}>Possible conflit : {describe(group)}</li>
        ))}
        {state.dropped > 0 && (
          <li>{state.dropped === 1 ? "Et 1 autre conflit possible." : `Et ${state.dropped} autres conflits possibles.`}</li>
        )}
      </ul>
    </div>
  );
}
