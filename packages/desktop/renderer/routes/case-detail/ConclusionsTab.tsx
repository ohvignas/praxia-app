import { useEffect, useMemo, useRef, useState } from "react";
import { UnsavedNotice } from "@/components/common/UnsavedNotice";
import { useParams } from "react-router-dom";
import { FileText, FileDown, Sparkles, RefreshCw, Copy, Check, AlertTriangle, Loader2, Square } from "lucide-react";
import { useElapsedSeconds } from "@/hooks/useElapsedSeconds";
import { EmptyState } from "@/components/common/EmptyState";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { PageContainer } from "@/components/common/PageContainer";
import { useConclusionsDraft } from "@/hooks/useConclusionsDraft";
import { useCaseDetail } from "@/hooks/useCaseDetail";
import { SourcedMarkdown } from "@/components/citations/SourcedMarkdown";
import { describeGenerationError } from "@/lib/agent/agent-error";
import { detectsAdverseThesis } from "@/lib/cases/adverse-thesis";
import { exportCaseDocx } from "@/lib/api/exports";
import { downloadBlob } from "@/lib/download";
import { countToComplete, exportDoneMessage, toCompleteWarning } from "@/lib/to-complete";

// Les conseils génériques renvoient à « Réessayer » ; ici le bouton s'appelle autrement.
const RETRY_ADVICE_CODES = new Set(["unknown", "timeout", "conversation_invalid"]);
const RETRY_ADVICE = "Relancez la génération avec le bouton ci-dessus.";

export function ConclusionsTab() {
  const { id: caseId } = useParams<{ id: string }>();
  const caseDetail = useCaseDetail(caseId);
  const caseData = caseDetail.data;
  // Les conclusions sont rédigées pour la partie représentée : sans rôle connu, rien n'est généré.
  const representation = useMemo(
    () =>
      caseData?.client_role
        ? {
            clientName: caseData.client_name,
            clientRole: caseData.client_role,
            opposingParty: caseData.opposing_party ?? null,
            court: caseData.court ?? null,
          }
        : null,
    [caseData],
  );
  const {
    draft,
    sources,
    isStreaming,
    hasGenerated,
    awaitingFirstText,
    newSourcesRead,
    error,
    truncated,
    generate,
    abort,
    saveFailed,
    retrySave,
  } = useConclusionsDraft({
    caseId,
    representation,
  });
  const failure = error ? describeGenerationError(error) : null;
  // Même signe de vie que les autres analyses tant qu'aucun texte n'est arrivé (UX-12).
  const waitingFirstText = isStreaming && awaitingFirstText;
  // Les pièces ont été lues dès que le serveur les transmet : la rédaction commence, sans texte visible encore.
  const waitingPhase = newSourcesRead ? "Rédaction en cours…" : "Lecture des pièces de l'affaire…";
  // Régénérer remplace un brouillon peut-être déjà relu : on demande d'abord.
  const [confirmRegenerate, setConfirmRegenerate] = useState(false);
  const elapsedSeconds = useElapsedSeconds(waitingFirstText);
  // Garde-fou après génération : un brouillon qui sert l'adverse est signalé, jamais masqué.
  const wrongSide = !isStreaming && representation !== null && detectsAdverseThesis(draft, representation);
  const [copied, setCopied] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportFailed, setExportFailed] = useState(false);
  const [exportDone, setExportDone] = useState<string | null>(null);
  const [confirmExport, setConfirmExport] = useState(false);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
    },
    [],
  );

  // Generation is grounded in the case's documents via `praxia_case_id`; with no
  // case id there is nothing to ground the draft in, so the action is disabled.
  const hasCase = Boolean(caseId);
  const canGenerate = hasCase && representation !== null;
  const roleMissing = hasCase && !caseDetail.loading && caseData !== null && representation === null;

  const handleCopy = async () => {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft);
      setCopied(true);
      if (copiedTimer.current) clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard unavailable (e.g. no permission) — silently ignore.
    }
  };

  // Le serveur exporte le brouillon enregistré : jamais pendant la rédaction, ni s'il n'est pas enregistré.
  // Des repères « [à compléter] » restent dans le brouillon : on prévient d'abord.
  const requestExport = () => {
    if (countToComplete(draft) > 0) {
      setConfirmExport(true);
      return;
    }
    void handleExport();
  };
  const handleExport = async () => {
    if (!caseId) return;
    setExporting(true);
    setExportFailed(false);
    setExportDone(null);
    try {
      const { blob, filename } = await exportCaseDocx(caseId, { kind: "conclusions" });
      downloadBlob(blob, filename);
      setExportDone(exportDoneMessage(filename));
    } catch {
      setExportFailed(true);
    } finally {
      setExporting(false);
    }
  };

  return (
    <PageContainer role="tabpanel" aria-labelledby="case-tab-conclusions">
      {/* Header: makes the AI-draft nature unambiguous */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <h2 className="text-lg font-semibold text-foreground">Conclusions</h2>
            <Badge variant="secondary" className="gap-1">
              <Sparkles className="size-3" strokeWidth={1.5} />
              Brouillon IA
            </Badge>
          </div>
          <p className="max-w-xl text-sm text-muted-foreground">
            Brouillon généré par l'IA, à vérifier. Le texte ci-dessous est rédigé à partir des
            pièces de l'affaire et n'a aucune valeur juridique tant qu'il n'a pas été relu et validé
            par un avocat.
          </p>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {isStreaming && (
            <Button type="button" variant="outline" size="sm" onClick={abort}>
              <Square strokeWidth={1.5} />
              Arrêter
            </Button>
          )}
          {hasGenerated && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setConfirmRegenerate(true)}
                disabled={!canGenerate || isStreaming}
              >
                <RefreshCw className={isStreaming ? "animate-spin" : ""} strokeWidth={1.5} />
                Régénérer
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleCopy}
                disabled={!draft || isStreaming}
              >
                {copied ? <Check strokeWidth={1.5} /> : <Copy strokeWidth={1.5} />}
                {copied ? "Copié" : truncated ? "Copier le texte incomplet" : "Copier"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={requestExport}
                disabled={!draft || isStreaming || exporting || saveFailed || truncated}
                aria-busy={exporting}
              >
                {exporting ? (
                  <Loader2 className="animate-spin" strokeWidth={1.5} aria-hidden="true" />
                ) : (
                  <FileDown strokeWidth={1.5} />
                )}
                Exporter en Word
              </Button>
            </>
          )}
          {!hasGenerated && (
            <Button type="button" size="sm" onClick={generate} disabled={!canGenerate || isStreaming}>
              <Sparkles strokeWidth={1.5} />
              Générer un brouillon
            </Button>
          )}
        </div>
      </div>

      {/* Disabled note when no case context is available */}
      {hasCase && !caseDetail.loading && caseDetail.error && (
        <p role="alert" className="text-sm text-muted-foreground">
          Impossible de charger l'affaire : la génération est indisponible pour le moment. Réessayez dans un instant.
        </p>
      )}
      {!hasCase && (
        <p className="text-sm text-muted-foreground">
          Génération indisponible : aucune affaire n'est associée à cette vue. Ouvrez une affaire pour
          rédiger ses conclusions.
        </p>
      )}

      {exportDone && !exporting && (
        <p role="status" className="text-sm text-muted-foreground">
          {exportDone}
        </p>
      )}

      {exportFailed && (
        <p role="alert" className="text-sm text-destructive">
          L'export Word a échoué. Réessayez.
        </p>
      )}

      {/* Error state — honest, no fallback fake content */}
      {failure && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-md border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
          <div>
            <p className="font-medium">Génération impossible</p>
            <p className="text-destructive/90">
              {failure.message} {RETRY_ADVICE_CODES.has(failure.code) ? RETRY_ADVICE : failure.advice}
            </p>
          </div>
        </div>
      )}

      {/* Empty state before first generation */}
      {!hasGenerated && !error && hasCase && (
        <EmptyState
          icon={FileText}
          title="Aucun brouillon pour l'instant"
          description={
            roleMissing
              ? "Indiquez d'abord la partie que vous représentez (Modifier l'affaire)."
              : "Lancez la génération pour obtenir un premier jet de conclusions structurées (faits, discussion, par ces motifs) ancré dans les pièces de l'affaire."
          }
        />
      )}

      {truncated && !isStreaming && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.5} />
          <p className="font-medium">
            Texte coupé avant la fin : ce brouillon incomplet n'est pas enregistré. Relancez la rédaction.
          </p>
        </div>
      )}

      {wrongSide && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-md border border-warning/40 bg-warning/10 px-4 py-3 text-sm text-foreground"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" strokeWidth={1.5} />
          <p className="font-medium">Vérifiez le camp : ce brouillon semble reprendre la thèse adverse.</p>
        </div>
      )}

      {/* Draft output */}
      {hasGenerated && (draft.length > 0 || isStreaming) && (
        <div className="rounded-lg border border-border bg-card px-6 py-5">
          {waitingFirstText ? (
            <div className="space-y-1 text-muted-foreground">
              <p className="flex items-center gap-2 text-[12.5px]">
                <Loader2 size={14} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
                {/* Seule la phase est annoncée ; le compteur change chaque seconde, hors zone vivante. */}
                <span role="status">{waitingPhase}</span>{" "}
                <span aria-hidden="true">{`${elapsedSeconds} s`}</span>
              </p>
              <p className="text-xs">
                Un brouillon complet prend souvent une à deux minutes.
                {draft.trim().length > 0 && " Le brouillon précédent reste affiché jusqu'à l'arrivée du nouveau texte."}
              </p>
            </div>
          ) : null}
          <div className="text-[14px] leading-relaxed text-foreground">
            <SourcedMarkdown text={draft} sources={sources} caseId={caseId} />
            {isStreaming && !waitingFirstText && (
              <span
                className="ml-1 inline-block size-1.5 animate-pulse rounded-full bg-muted-foreground align-middle"
                aria-hidden="true"
              />
            )}
          </div>
          {isStreaming && !waitingFirstText && (
            <p className="mt-3 text-xs italic text-muted-foreground">Rédaction en cours…</p>
          )}
          {!isStreaming && saveFailed && (
            <div className="mt-3">
              <UnsavedNotice onRetry={retrySave} />
            </div>
          )}
        </div>
      )}

      <ConfirmDialog
        open={confirmExport}
        onOpenChange={setConfirmExport}
        title="Des champs restent à compléter"
        description={toCompleteWarning(countToComplete(draft))}
        confirmLabel="Exporter quand même"
        cancelLabel="Revenir au texte"
        alert
        onConfirm={() => void handleExport()}
      />
      <ConfirmDialog
        open={confirmRegenerate}
        onOpenChange={setConfirmRegenerate}
        title="Remplacer le brouillon actuel ?"
        description="Un nouveau brouillon sera rédigé à partir des pièces de l'affaire et remplacera celui-ci. Le brouillon actuel reste affiché jusqu'à l'arrivée du nouveau texte."
        confirmLabel="Remplacer"
        onConfirm={generate}
      />
    </PageContainer>
  );
}
