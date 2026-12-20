import { useEffect, useMemo, useRef, useState } from "react";
import { Navigate, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { ChevronRight, FileText, FileType2, AlertCircle, Copy, Download, RotateCw, Check } from "lucide-react";
import ReactMarkdown from "react-markdown";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/common/EmptyState";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CasesTableSkeleton } from "@/components/cases/CasesTableSkeleton";
import { DocReaderRail } from "@/components/cases/DocReaderRail";
import { PdfViewer } from "@/components/cases/PdfViewer";
import { useCaseDocuments } from "@/hooks/useCaseDocuments";
import { findPassage, remarkHighlightRange } from "@/lib/citations/find-passage";
import { getCaseDocumentContent, retryCaseDocument } from "@/lib/api/cases";
import { messageUtilisateur } from "@/lib/api/user-message";

// Types served as a real PDF/image by the original-file endpoint.
const PDF_VIEWABLE = new Set(["PDF", "PNG", "JPG", "JPEG", "WEBP"]);

// Reader for a single case document. Metadata (name, type, size, status) comes
// from the real /v1/cases/:id/documents list via useCaseDocuments. The body is
// the REAL normalized markdown served by /v1/cases/:id/documents/:docId/content.
// We render it via ReactMarkdown so extracted content is faithfully formatted;
// an empty body falls back to an honest empty state rather than fabricated text.
//
// Future features intentionally omitted (no real implementation exists yet):
// - Export / download button (no IPC bridge)
// - Zoom / page navigation (content is markdown, not paginated)
// - Highlight / annotation tools

interface DocumentContentState {
  content: string;
  truncated: boolean;
  loading: boolean;
  error: Error | null;
}

export function DocumentReaderRoute() {
  const { id, docId } = useParams<{ id: string; docId: string }>();
  const navigate = useNavigate();
  const passage = useSearchParams()[0].get("passage");

  const { data: pieces, loading, error, reload } = useCaseDocuments(id);
  const [copied, setCopied] = useState(false);
  const [reindexing, setReindexing] = useState(false);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [body, setBody] = useState<DocumentContentState>({
    content: "",
    truncated: false,
    loading: true,
    error: null,
  });
  // "pdf" shows the original document (server-rendered pages + notes); "text"
  // shows the indexed/normalized markdown. Defaults to PDF for viewable types.
  // Arrivée depuis une citation (?passage=) : on ouvre le texte, seul à pouvoir surligner.
  const [view, setView] = useState<"pdf" | "text">(passage ? "text" : "pdf");

  // Passage cité : plage surlignée dans le texte, puis amenée au centre de l'écran.
  const passageRange = useMemo(
    () => (passage ? findPassage(body.content, passage) : null),
    [passage, body.content],
  );
  const markdownPlugins = useMemo(() => [remarkHighlightRange(passageRange)], [passageRange]);
  const textRef = useRef<HTMLDivElement>(null);
  // Le texte n'est affiché qu'une fois la pièce ET son contenu chargés : l'effet dépend des deux (la liste des
  // pièces peut arriver après le texte), du passage surligné et de la vue.
  const piecesLoaded = !loading;
  useEffect(() => {
    textRef.current?.querySelector("mark")?.scrollIntoView?.({ block: "center" });
  }, [passageRange, view, body.loading, body.content, piecesLoaded]);

  useEffect(() => {
    if (!id || !docId) return;
    let cancelled = false;
    setBody({ content: "", truncated: false, loading: true, error: null });
    getCaseDocumentContent(id, docId)
      .then((res) => {
        if (cancelled) return;
        setBody({ content: res.content, truncated: res.truncated, loading: false, error: null });
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setBody({
          content: "",
          truncated: false,
          loading: false,
          error: err instanceof Error ? err : new Error(String(err)),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [id, docId]);

  if (!id || !docId) {
    return <Navigate to="/cases" replace />;
  }

  const piece = pieces.find((p) => p.docId === docId);
  const isPdfViewable = piece != null && PDF_VIEWABLE.has(piece.type);
  const showPdf = isPdfViewable && view === "pdf";
  const hasText = !body.loading && !body.error && body.content.trim() !== "";

  const handleCopy = () => {
    void navigator.clipboard.writeText(body.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  const handleDownload = () => {
    const blob = new Blob([body.content], { type: "text/markdown;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(piece?.name ?? "document").replace(/\.[^.]+$/, "")}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };
  const handleReindex = async () => {
    if (!id || !docId || reindexing) return;
    setReindexing(true);
    setActionMsg(null);
    try {
      const { requeued } = await retryCaseDocument(id, docId);
      reload();
      setActionMsg(
        requeued
          ? "Préparation de l'aperçu lancée. Suivez l'avancement dans l'onglet Pièces."
          : "Impossible de préparer l'aperçu : cette pièce est déjà à jour.",
      );
    } catch (e) {
      setActionMsg(messageUtilisateur(e, "La préparation de l'aperçu n'a pas pu être lancée. Réessayez."));
    } finally {
      setReindexing(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 bg-muted/40">
      {/* Left rail — real pieces list, real count, active state for current doc */}
      {!loading && !error && (
        <DocReaderRail pieces={pieces} caseId={id} activeDocId={docId} />
      )}

      {/* Right viewport */}
      <section className="flex-1 flex flex-col min-w-0">
        {/* Toolbar: Retour on the left, doc title + status on the right */}
        <div className="h-12 border-b border-border bg-background px-3 flex items-center justify-between shrink-0">
          <button
            type="button"
            onClick={() => navigate(`/cases/${id}/pieces`)}
            className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md text-foreground hover:bg-muted text-[12.5px]"
          >
            <ChevronRight size={12} strokeWidth={1.5} className="rotate-180" />
            Retour
          </button>

          {/* Doc title + status — shown only when the piece is found */}
          {piece && (
            <div className="flex items-center gap-2 min-w-0 ml-3 mr-auto">
              <span className="text-[12.5px] font-medium text-foreground truncate max-w-[360px]">
                {piece.name}
              </span>
              <StatusBadge tone={piece.category.tone} icon={piece.category.icon}>
                {piece.category.label}
              </StatusBadge>
            </div>
          )}

          {/* Actions — copy/download markdown (text view) + reindex */}
          {piece && (
            <div className="flex items-center gap-1.5 shrink-0">
              {!showPdf && hasText && (
                <>
                  <button
                    type="button"
                    onClick={handleCopy}
                    className="h-7 px-2 inline-flex items-center gap-1.5 rounded-md border border-border text-[12px] text-muted-foreground hover:bg-muted"
                    title="Copier le texte extrait (Markdown)"
                  >
                    {copied ? <Check size={12} strokeWidth={2} className="text-emerald-500" /> : <Copy size={12} strokeWidth={1.5} />}
                    {copied ? "Copié" : "Copier"}
                  </button>
                  <button
                    type="button"
                    onClick={handleDownload}
                    className="h-7 px-2 inline-flex items-center gap-1.5 rounded-md border border-border text-[12px] text-muted-foreground hover:bg-muted"
                    title="Télécharger en .md"
                  >
                    <Download size={12} strokeWidth={1.5} />
                    .md
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={handleReindex}
                disabled={reindexing}
                className="h-7 px-2 inline-flex items-center gap-1.5 rounded-md border border-border text-[12px] text-muted-foreground hover:bg-muted disabled:opacity-50"
                title="Praxia relit le fichier pour que l'assistant puisse s'en servir"
              >
                <RotateCw size={12} strokeWidth={1.5} className={reindexing ? "animate-spin" : ""} />
                {reindexing ? "Relecture…" : "Relire"}
              </button>
            </div>
          )}

          {/* PDF / Texte indexé toggle — only for viewable originals */}
          {isPdfViewable && (
            <div className="inline-flex items-center rounded-md border border-border p-0.5 text-[12px] shrink-0">
              {(["pdf", "text"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setView(mode)}
                  className={[
                    "h-6 px-2.5 inline-flex items-center gap-1 rounded",
                    view === mode
                      ? "bg-primary text-primary-foreground font-medium"
                      : "text-muted-foreground hover:text-foreground",
                  ].join(" ")}
                >
                  {mode === "pdf" ? <FileType2 size={12} strokeWidth={1.5} /> : <FileText size={12} strokeWidth={1.5} />}
                  {mode === "pdf" ? "PDF" : "Texte extrait"}
                </button>
              ))}
            </div>
          )}
        </div>

        {actionMsg && (
          <div className="shrink-0 px-4 py-1.5 text-[12px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border-b border-amber-200 dark:border-amber-900/40">
            {actionMsg}
          </div>
        )}

        {/* PDF view — real original document + note layer */}
        {showPdf && id && docId ? (
          <div className="flex-1 min-h-0">
            <PdfViewer caseId={id} docId={docId} />
          </div>
        ) : (
        /* Content area — indexed/normalized text */
        <div className="flex-1 overflow-y-auto px-8 py-8">
          <div className="max-w-[760px] mx-auto">
            {loading ? (
              <CasesTableSkeleton />
            ) : error ? (
              <EmptyState
                icon={AlertCircle}
                title="Document indisponible"
                description={messageUtilisateur(error, "Ce document n'a pas pu être ouvert. Réessayez.")}
              />
            ) : !piece ? (
              <EmptyState
                icon={FileText}
                title="Document introuvable"
                description="Cette pièce n'existe pas ou n'est plus rattachée à cette affaire."
              />
            ) : (
              <div className="bg-card rounded-md border border-border shadow-sm">
                {/* Document header — metadata (type, size, indexed date) */}
                <div className="px-8 py-6 border-b border-border">
                  <h1 className="text-[18px] font-semibold text-foreground tracking-tight">
                    {piece.name}
                  </h1>
                  <dl className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-[12.5px] text-muted-foreground">
                    <div className="flex items-center gap-1.5">
                      <dt className="text-muted-foreground">Type</dt>
                      <dd className="font-medium text-foreground tabular-nums">
                        {piece.type}
                      </dd>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <dt className="text-muted-foreground">Taille</dt>
                      <dd className="font-medium text-foreground tabular-nums">
                        {piece.volume}
                      </dd>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <dt className="text-muted-foreground">Statut</dt>
                      <dd>
                        <StatusBadge tone={piece.category.tone} icon={piece.category.icon}>
                          {piece.category.label}
                        </StatusBadge>
                      </dd>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <dt className="text-muted-foreground">Importé</dt>
                      <dd className="font-medium text-foreground">
                        {piece.indexedAt}
                      </dd>
                    </div>
                  </dl>
                </div>

                {/* Document body — real normalized markdown */}
                <div className="px-12 py-10">
                  {body.loading ? (
                    <CasesTableSkeleton />
                  ) : body.error ? (
                    <EmptyState
                      icon={AlertCircle}
                      title="Aperçu indisponible pour ce document"
                      description={messageUtilisateur(body.error, "Le texte de ce document n'a pas pu être lu.")}
                    />
                  ) : piece.noReadableText ? (
                    <EmptyState
                      icon={FileText}
                      title="Aucun texte lisible"
                      description="Cette pièce ne contient pas de texte lisible (document scanné ?). L'assistant ne peut pas la lire."
                    />
                  ) : body.content.trim() === "" && piece.status === "indexed" ? (
                    <EmptyState
                      icon={FileText}
                      title="Aperçu en cours de préparation"
                      description="Cette pièce est prête pour l'assistant, mais son texte n'est pas encore affichable."
                      action={
                        <Button variant="outline" size="sm" onClick={handleReindex} disabled={reindexing}>
                          Préparer l'aperçu
                        </Button>
                      }
                    />
                  ) : body.content.trim() === "" ? (
                    <EmptyState
                      icon={FileText}
                      title="Aperçu indisponible pour ce document"
                      description="Le contenu normalisé de cette pièce n'est pas encore disponible."
                    />
                  ) : (
                    <>
                      {passage && !passageRange ? (
                        <p role="status" className="mb-4 text-[12.5px] text-muted-foreground">
                          Passage cité introuvable dans cette version de la pièce.
                        </p>
                      ) : null}
                      <div ref={textRef} className={`text-[13.5px] leading-relaxed text-foreground${piece?.type === "TXT" ? " [&_p]:whitespace-pre-wrap" : ""} [&_h1]:text-[20px] [&_h1]:font-semibold [&_h1]:mt-4 [&_h1]:mb-2 [&_h2]:text-[16px] [&_h2]:font-semibold [&_h2]:mt-3 [&_h2]:mb-1.5 [&_p]:my-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_li]:my-0.5 [&_strong]:font-semibold [&_h3]:text-[14px] [&_h3]:font-semibold [&_h3]:mt-3 [&_h3]:mb-1 [&_code]:font-mono [&_code]:text-[12px] [&_code]:bg-muted [&_code]:px-1 [&_code]:py-0.5 [&_code]:rounded [&_pre]:overflow-x-auto [&_pre]:bg-muted [&_pre]:p-3 [&_pre]:rounded-md [&_pre]:my-2 [&_a]:text-info [&_a]:underline`}>
                        <ReactMarkdown remarkPlugins={markdownPlugins}>{body.content}</ReactMarkdown>
                      </div>
                      {body.truncated ? (
                        <p className="mt-6 text-[12px] text-muted-foreground">
                          Aperçu tronqué : seul le début du document est affiché.
                        </p>
                      ) : null}
                    </>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
        )}
      </section>
    </div>
  );
}
