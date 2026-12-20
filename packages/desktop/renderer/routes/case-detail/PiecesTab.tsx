import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { Search, Upload, FileText, FileDown, AlertCircle, Loader2, ListOrdered } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useParams, useSearchParams } from "react-router-dom";
import { PiecesTable } from "@/components/cases/PiecesTable";
import { EmptyState } from "@/components/common/EmptyState";
import { CasesTableSkeleton } from "@/components/cases/CasesTableSkeleton";
import { cn } from "@/lib/cn";
import { PageContainer } from "@/components/common/PageContainer";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { messageUtilisateur } from "@/lib/api/user-message";
import {
  ACCEPTED_EXTENSIONS,
  FORMAT_REFUSE,
  INTROUVABLE,
  baseName,
  filterPieces,
  hasAcceptedExtension,
  importBatchFailureText,
  importFailureReason,
  importReportText,
  type ImportFailure,
} from "@/lib/pieces-import";
import { useCaseDocuments } from "@/hooks/useCaseDocuments";
import { exportCaseDocx } from "@/lib/api/exports";
import { downloadBlob } from "@/lib/download";
import { exportDoneMessage } from "@/lib/to-complete";
import {
  importCaseDocuments,
  uploadCaseDocument,
  deleteCaseDocument,
  retryCaseDocument,
  updateCasePiece,
  reorderCasePieces,
  getCaseIngestionStatus,
  isIngestionInProgress,
} from "@/lib/api/cases";

const PROCESSING_STATUSES = new Set(["queued", "converting", "chunking", "indexing"]);

// Accepted upload types — mirrors the server SUPPORTED_DOCUMENT_EXTENSIONS.
const ACCEPTED_TYPES = ACCEPTED_EXTENSIONS.join(",");

// True when the native Electron bridge is present (running inside the app).
// When absent (browser / pnpm dev), we fall back to a real web file upload.
const nativePickerAvailable = (): boolean =>
  typeof window !== "undefined" && window.praxia?.pickCaseDocuments != null;

// Poll ingestion-status until no document is still processing (or we hit the cap).
async function waitForIngestion(caseId: string): Promise<void> {
  const MAX_POLLS = 60; // ~60s safety cap
  for (let i = 0; i < MAX_POLLS; i += 1) {
    const status = await getCaseIngestionStatus(caseId);
    if (!isIngestionInProgress(status)) return;
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}

interface ImportButtonProps {
  busy: boolean;
  onClick: () => void;
  /** Arrivée depuis « Ajouter des pièces » : le bouton porte un anneau de focus visible. */
  highlighted: boolean;
  buttonRef: RefObject<HTMLButtonElement>;
}

function ImportButton({ busy, onClick, highlighted, buttonRef }: ImportButtonProps) {
  return (
    <Button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      disabled={busy}
      className={cn("disabled:cursor-not-allowed", highlighted && "ring-2 ring-ring ring-offset-2")}
    >
      {busy ? (
        <Loader2 size={13} strokeWidth={1.5} className="animate-spin" />
      ) : (
        <Upload size={13} strokeWidth={1.5} />
      )}
      {busy ? "Import en cours…" : "Importer"}
    </Button>
  );
}

export function PiecesTab() {
  const { id } = useParams<{ id: string }>();
  const { data: pieces, loading, error, reload } = useCaseDocuments(id);
  const [importing, setImporting] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [exportDone, setExportDone] = useState<string | null>(null);
  // Bilan du dernier import : pièces ajoutées et fichiers refusés, un par un.
  const [importReport, setImportReport] = useState<{ text: string; hasFailures: boolean } | null>(null);
  const [query, setQuery] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{ docId: string; name: string } | null>(null);
  const [exportingBordereau, setExportingBordereau] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const importButtonRef = useRef<HTMLButtonElement>(null);
  const [searchParams] = useSearchParams();
  const arrivedForImport = searchParams.get("import") === "1";

  // Arrivée depuis « Ajouter des pièces » : on met « Importer » en évidence, sans lancer l'import.
  useEffect(() => {
    if (arrivedForImport) importButtonRef.current?.focus();
  }, [arrivedForImport]);

  // Live counts for the live header + polling decision.
  const processingCount = pieces.filter((p) => p.status != null && PROCESSING_STATUSES.has(p.status)).length;
  const failedCount = pieces.filter((p) => p.status === "failed").length;

  // While any document is processing, re-poll the list so statuses + elapsed
  // times update live (the ingestion worker runs in the background).
  useEffect(() => {
    if (processingCount === 0) return;
    const interval = setInterval(() => reload(), 2000);
    return () => clearInterval(interval);
  }, [processingCount, reload]);

  const handleRetry = useCallback(
    async (docId: string) => {
      if (!id) return;
      setActionError(null);
      try {
        await retryCaseDocument(id, docId);
        reload(); // immediate refresh → row flips to "En file d'attente…", polling takes over
      } catch (err) {
        setActionError(messageUtilisateur(err));
      }
    },
    [id, reload],
  );

  const handleRename = useCallback(
    async (docId: string, label: string) => {
      if (!id) return;
      setActionError(null);
      try {
        await updateCasePiece(id, docId, { pieceLabel: label });
        reload();
      } catch (err) {
        setActionError(messageUtilisateur(err));
      }
    },
    [id, reload],
  );

  const applyOrder = useCallback(
    async (order: string[]) => {
      if (!id) return;
      setActionError(null);
      try {
        await reorderCasePieces(id, order);
        reload();
      } catch (err) {
        setActionError(messageUtilisateur(err));
      }
    },
    [id, reload],
  );

  // Monter / descendre : échange avec la voisine puis renumérote 1..n.
  const handleMove = useCallback(
    (docId: string, direction: "up" | "down") => {
      const order = pieces.map((p) => p.docId);
      const from = order.indexOf(docId);
      const to = direction === "up" ? from - 1 : from + 1;
      if (from < 0 || to < 0 || to >= order.length) return;
      [order[from], order[to]] = [order[to]!, order[from]!];
      void applyOrder(order);
    },
    [pieces, applyOrder],
  );

  const handleBordereau = useCallback(async () => {
    if (!id) return;
    setActionError(null);
    setExportDone(null);
    setExportingBordereau(true);
    try {
      const { blob, filename } = await exportCaseDocx(id, { kind: "bordereau" });
      downloadBlob(blob, filename);
      setExportDone(exportDoneMessage(filename));
    } catch {
      setActionError("Le bordereau n'a pas pu être exporté. Réessayez.");
    } finally {
      setExportingBordereau(false);
    }
  }, [id]);

  // Des trous dans la numérotation (pièce supprimée) : proposer de renuméroter 1..n.
  const hasGaps = pieces.some((p, i) => p.pieceNumber !== undefined && p.pieceNumber !== i + 1);

  // Native (Electron) import — keeps the disk-path grant flow.
  const handleNativeImport = useCallback(async () => {
    if (!id || !window.praxia?.pickCaseDocuments) return;
    setActionError(null);
    setImportReport(null);
    try {
      const picked = await window.praxia.pickCaseDocuments();
      if (picked.canceled || picked.paths.length === 0) return;
      if (!picked.importGrant) {
        setActionError("L'import n'a pas été autorisé. Choisissez à nouveau les fichiers.");
        return;
      }
      // Les fichiers d'un format refusé sont écartés avant l'envoi : ils ne font plus échouer tout le lot. Un dossier
      // part toujours (le processus principal dit lesquels ; sans cette indication, rien n'est écarté et le serveur
      // refuse proprement, message traduit).
      const failures: ImportFailure[] = [];
      const accepted: string[] = [];
      const directories = picked.directories ? new Set(picked.directories) : null;
      const missing = new Set(picked.missing ?? []);
      for (const path of picked.paths) {
        const name = baseName(path);
        if (missing.has(path)) failures.push({ name, reason: INTROUVABLE });
        else if (directories && !directories.has(path) && !hasAcceptedExtension(name)) failures.push({ name, reason: FORMAT_REFUSE });
        else accepted.push(path);
      }
      let added = 0;
      let batchFailure: string | null = null;
      if (accepted.length > 0) {
        setImporting(true);
        try {
          const result = await importCaseDocuments(id, { sourcePaths: accepted, importGrant: picked.importGrant });
          added = result.data.length;
        } catch (err) {
          // Le serveur importe le lot d'un bloc sans dire quel fichier a échoué : un seul envoyé, on le nomme ;
          // plusieurs, une phrase pour le lot (ne pas prêter la même cause à chacun).
          const [only] = accepted;
          if (accepted.length === 1 && only !== undefined) failures.push({ name: baseName(only), reason: importFailureReason(err) });
          else batchFailure = importBatchFailureText(err);
        }
      }
      const text = [importReportText(added, failures), batchFailure].filter(Boolean).join(" ");
      setImportReport({ text, hasFailures: failures.length > 0 || batchFailure !== null });
      if (added > 0) {
        reload();
        await waitForIngestion(id);
        reload();
      }
    } catch (err) {
      setActionError(messageUtilisateur(err));
    } finally {
      setImporting(false);
    }
  }, [id, reload]);

  // Web upload — send each picked File's raw bytes to the server.
  const handleWebFiles = useCallback(
    async (files: FileList) => {
      if (!id || files.length === 0) return;
      setActionError(null);
      setImportReport(null);
      setImporting(true);
      try {
        // Un fichier refusé n'arrête pas les suivants ; le bilan les nomme un par un.
        let added = 0;
        const failures: ImportFailure[] = [];
        for (const file of Array.from(files)) {
          try {
            await uploadCaseDocument(id, file);
            added += 1;
          } catch (err) {
            failures.push({ name: file.name, reason: importFailureReason(err) });
          }
        }
        setImportReport({ text: importReportText(added, failures), hasFailures: failures.length > 0 });
        if (added > 0) {
          reload();
          await waitForIngestion(id);
          reload();
        }
      } catch (err) {
        setActionError(messageUtilisateur(err));
      } finally {
        setImporting(false);
      }
    },
    [id, reload],
  );

  // Single entry point: native picker if available, else the hidden file input.
  const triggerImport = useCallback(() => {
    if (nativePickerAvailable()) {
      void handleNativeImport();
    } else {
      fileInputRef.current?.click();
    }
  }, [handleNativeImport]);

  const handleDelete = useCallback((docId: string, name: string) => {
    setActionError(null);
    setPendingDelete({ docId, name });
  }, []);

  // Rejette en cas d'échec : le dialogue reste ouvert et affiche l'erreur.
  const confirmDelete = useCallback(async () => {
    if (!id || !pendingDelete) return;
    await deleteCaseDocument(id, pendingDelete.docId);
    reload();
  }, [id, pendingDelete, reload]);

  const visiblePieces = filterPieces(pieces, query);

  return (
    <PageContainer role="tabpanel" aria-labelledby="case-tab-pieces">
      {/* Hidden web file input — used when the native picker is unavailable. */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept={ACCEPTED_TYPES}
        className="hidden"
        aria-hidden="true"
        onChange={(e) => {
          if (e.target.files) void handleWebFiles(e.target.files);
          e.target.value = ""; // allow re-selecting the same file
        }}
      />

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <div className="inline-flex items-center h-8 px-3 rounded-md bg-card text-foreground text-[12.5px] font-medium shadow-sm border border-border">
            Toutes ({loading ? "…" : pieces.length})
          </div>
          {processingCount > 0 && (
            <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-[12px] text-muted-foreground bg-muted">
              <Loader2 size={12} strokeWidth={1.5} className="animate-spin" />
              {processingCount} en traitement
            </span>
          )}
          {failedCount > 0 && (
            <span className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-md text-[12px] text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/30">
              <AlertCircle size={12} strokeWidth={1.5} />
              {failedCount} en échec
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <div className="relative w-64">
            <Search
              size={14}
              strokeWidth={1.5}
              className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Rechercher dans les pièces"
              placeholder="Rechercher dans les pièces…"
              className="w-full h-9 pl-8 pr-3 rounded-md border border-border bg-card text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
            />
          </div>
          {hasGaps && (
            <Button
              type="button"
              variant="outline"
              onClick={() => void applyOrder(pieces.map((p) => p.docId))}
              title="Renuméroter les pièces de 1 à n, dans l'ordre actuel"
            >
              <ListOrdered size={13} strokeWidth={1.5} />
              Renuméroter
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={() => void handleBordereau()}
            disabled={loading || pieces.length === 0 || exportingBordereau}
            aria-busy={exportingBordereau}
          >
            {exportingBordereau ? (
              <Loader2 size={13} strokeWidth={1.5} className="animate-spin" aria-hidden="true" />
            ) : (
              <FileDown size={13} strokeWidth={1.5} aria-hidden="true" />
            )}
            Bordereau (Word)
          </Button>
          <ImportButton
            busy={importing}
            onClick={triggerImport}
            highlighted={arrivedForImport}
            buttonRef={importButtonRef}
          />
        </div>
      </div>

      {exportDone ? (
        <p role="status" className="text-[13px] text-muted-foreground">
          {exportDone}
        </p>
      ) : null}

      {actionError ? (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-md border border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-[13px] text-red-700 dark:text-red-300"
        >
          <AlertCircle size={14} strokeWidth={1.5} className="shrink-0" />
          {actionError}
        </div>
      ) : null}

      {importReport ? (
        <div
          role={importReport.hasFailures ? "alert" : "status"}
          className={cn(
            "flex items-start gap-2 rounded-md border px-3 py-2 text-[13px]",
            importReport.hasFailures
              ? "border-red-200 dark:border-red-900/50 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300"
              : "border-border bg-muted text-foreground",
          )}
        >
          {importReport.hasFailures && <AlertCircle size={14} strokeWidth={1.5} className="mt-0.5 shrink-0" />}
          {importReport.text}
        </div>
      ) : null}

      {loading ? (
        <CasesTableSkeleton />
      ) : error ? (
        <EmptyState
          icon={AlertCircle}
          title="Pièces indisponibles"
          description={messageUtilisateur(error, "La liste des pièces n'a pas pu être chargée. Réessayez.")}
          action={
            <Button type="button" size="sm" variant="outline" onClick={reload}>
              Réessayer
            </Button>
          }
        />
      ) : pieces.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="Aucune pièce"
          description="Cliquez sur « Importer » pour ajouter vos fichiers."
        />
      ) : visiblePieces.length === 0 ? (
        <p role="status" className="py-8 text-center text-[13px] text-muted-foreground">
          Aucune pièce ne correspond à « {query.trim()} ».
        </p>
      ) : (
        <PiecesTable
          pieces={visiblePieces}
          caseId={id!}
          onDelete={handleDelete}
          onRetry={handleRetry}
          onRename={(docId, label) => void handleRename(docId, label)}
          // Monter / descendre n'a de sens que sur la liste complète, pas sur un extrait filtré.
          onMove={query.trim() === "" ? handleMove : undefined}
        />
      )}

      <ConfirmDialog
        open={pendingDelete !== null}
        onOpenChange={(open) => !open && setPendingDelete(null)}
        title="Supprimer cette pièce ?"
        description={`« ${pendingDelete?.name ?? ""} » sera définitivement retirée de l'affaire. Cette action est irréversible.`}
        confirmLabel="Supprimer"
        destructive
        onConfirm={confirmDelete}
        failureMessage="La pièce n'a pas pu être supprimée. Réessayez."
      />
    </PageContainer>
  );
}
