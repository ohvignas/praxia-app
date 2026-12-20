import { useState } from "react";
import { FileText, Loader2, Receipt } from "lucide-react";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import type { FeeMode } from "@/lib/api/caseFees";
import { ApiError } from "@/lib/api/client";
import { exportCaseDocx, type ExportDocxBody } from "@/lib/api/exports";
import { monthStartLocal, todayLocal } from "@/lib/dates/local-day";
import { downloadBlob } from "@/lib/download";
import { fillTemplate, listTemplates } from "@/lib/api/templates";
import { countToComplete, exportDoneMessage, toCompleteWarning } from "@/lib/to-complete";

const PERIOD_ERROR = "Indiquez une période valide : la date de début ne peut pas suivre la date de fin.";
const GENERIC_ERROR = "Le document n'a pas pu être généré. Réessayez.";

/**
 * Repères « [à compléter : …] » que la convention exportée contiendra (même trame et même remplissage que le
 * serveur). 0 si la vérification échoue : l'export part alors comme avant, il n'est jamais bloqué par l'aperçu.
 */
async function conventionToCompleteCount(caseId: string): Promise<number> {
  try {
    const { data } = await listTemplates();
    const template = data.find((t) => t.is_builtin && t.kind === "convention");
    if (!template) return 0;
    return countToComplete((await fillTemplate(caseId, template.id)).text);
  } catch {
    return 0;
  }
}

/** Exports Word de l'onglet Temps & honoraires : convention, et note d'honoraires sur une période. */
export function FeesExports({ caseId, feeMode }: { caseId: string | undefined; feeMode: FeeMode | null }) {
  const [from, setFrom] = useState(() => monthStartLocal());
  const [to, setTo] = useState(() => todayLocal());
  // null = défaut du mode : forfait inclus en mode forfait, exclu en mode mixte (déjà facturé ailleurs).
  const [includeFlatChoice, setIncludeFlatChoice] = useState<boolean | null>(null);
  const hasFlat = feeMode === "forfait" || feeMode === "mixte";
  const includeFlat = includeFlatChoice ?? feeMode === "forfait";
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  /** Repères restants dans la convention : la confirmation est ouverte tant qu'il y en a. */
  const [conventionMarks, setConventionMarks] = useState(0);

  async function generate(body: ExportDocxBody) {
    if (!caseId || busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const { blob, filename } = await exportCaseDocx(caseId, body);
      downloadBlob(blob, filename);
      setDone(exportDoneMessage(filename));
    } catch (err) {
      // Les refus (400) portent un message prêt à lire : convention absente, aucun temps facturable…
      setError(err instanceof ApiError && err.status === 400 && err.serverMessage ? err.serverMessage : GENERIC_ERROR);
    } finally {
      setBusy(false);
    }
  }

  async function exportConvention() {
    if (!caseId || busy) return;
    setBusy(true);
    setError(null);
    setDone(null);
    const marks = await conventionToCompleteCount(caseId);
    setBusy(false);
    if (marks > 0) {
      setConventionMarks(marks);
      return;
    }
    await generate({ kind: "convention" });
  }

  function exportNote() {
    // Les dates `YYYY-MM-DD` se comparent comme du texte : aucun passage par Date.
    if (from === "" || to === "" || from > to) {
      setError(PERIOD_ERROR);
      return;
    }
    void generate({ kind: "note_honoraires", from, to, ...(hasFlat ? { include_flat_fee: includeFlat } : {}) });
  }

  return (
    <Card className="space-y-4 p-5">
      <h3 className="text-sm font-semibold text-foreground">Documents</h3>
      <div className="flex flex-wrap items-end gap-4">
        <div className="space-y-1.5">
          <Label htmlFor="fees-export-from">Du</Label>
          <Input id="fees-export-from" type="date" className="w-44" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="fees-export-to">Au</Label>
          <Input id="fees-export-to" type="date" className="w-44" value={to} onChange={(e) => setTo(e.target.value)} />
        </div>
        <Button type="button" variant="outline" disabled={busy || !caseId} onClick={exportNote}>
          <Receipt strokeWidth={1.5} />
          Note d'honoraires (Word)
        </Button>
        <Button type="button" variant="outline" disabled={busy || !caseId} onClick={() => void exportConvention()}>
          <FileText strokeWidth={1.5} />
          Convention (Word)
        </Button>
      </div>
      {hasFlat && (
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Switch
              id="fees-export-include-flat"
              checked={includeFlat}
              onCheckedChange={setIncludeFlatChoice}
              aria-describedby="fees-export-include-flat-hint"
            />
            <Label htmlFor="fees-export-include-flat">Inclure le forfait sur cette note</Label>
          </div>
          <p id="fees-export-include-flat-hint" className="text-[13px] text-muted-foreground">
            Décochez si le forfait a déjà été facturé.
          </p>
        </div>
      )}
      <p className="text-[13px] text-muted-foreground">
        La période ne concerne que la note d'honoraires : elle reprend les temps facturables de ces dates.
      </p>
      {busy && (
        <p role="status" className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Loader2 className="size-4 animate-spin" strokeWidth={1.5} aria-hidden="true" />
          Génération du document en cours…
        </p>
      )}
      {done && !busy && (
        <p role="status" className="text-[13px] text-muted-foreground">
          {done}
        </p>
      )}
      {error && (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      )}
      <ConfirmDialog
        open={conventionMarks > 0}
        onOpenChange={(open) => {
          if (!open) setConventionMarks(0);
        }}
        title="Des champs restent à compléter"
        description={toCompleteWarning(conventionMarks)}
        confirmLabel="Exporter quand même"
        cancelLabel="Revenir aux honoraires"
        alert
        onConfirm={() => {
          setConventionMarks(0);
          void generate({ kind: "convention" });
        }}
      />
    </Card>
  );
}
