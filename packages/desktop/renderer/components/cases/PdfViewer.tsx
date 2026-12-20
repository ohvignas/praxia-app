/**
 * In-app document viewer with a persistent note layer.
 *
 * Pages are rendered SERVER-SIDE (poppler/pdftoppm) to PNG and streamed here —
 * this renders any PDF, including scanned/JBIG2 government documents that
 * client-side pdf.js fails to draw. The lawyer sees the real page and can pin
 * notes anywhere; notes persist locally (per case+document).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  StickyNote,
  Trash2,
  X,
  Loader2,
} from "lucide-react";
import { fetchCaseDocumentPageCount, fetchCaseDocumentPageImage } from "@/lib/api/cases";
import { messageUtilisateur } from "@/lib/api/user-message";
import { formatPercent } from "../../../electron/format-units";

const BASE_PAGE_WIDTH = 820; // px at scale 1

interface PdfNote {
  id: string;
  page: number;
  xPct: number;
  yPct: number;
  text: string;
}

function notesKey(caseId: string, docId: string): string {
  return `praxia:pdfnotes:${caseId}:${docId}`;
}

function useDocNotes(caseId: string, docId: string) {
  const [notes, setNotes] = useState<PdfNote[]>(() => {
    try {
      const raw = localStorage.getItem(notesKey(caseId, docId));
      return raw ? (JSON.parse(raw) as PdfNote[]) : [];
    } catch {
      return [];
    }
  });
  const persist = useCallback(
    (next: PdfNote[]) => {
      setNotes(next);
      try {
        localStorage.setItem(notesKey(caseId, docId), JSON.stringify(next));
      } catch {
        /* quota — ignore */
      }
    },
    [caseId, docId],
  );
  return { notes, persist };
}

export function PdfViewer({ caseId, docId }: { caseId: string; docId: string }) {
  const [numPages, setNumPages] = useState(0);
  const [page, setPage] = useState(1);
  const [scale, setScale] = useState(1);
  const [pageUrl, setPageUrl] = useState<string | null>(null);
  const [pageLoading, setPageLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [openNoteId, setOpenNoteId] = useState<string | null>(null);
  const pageWrapRef = useRef<HTMLDivElement>(null);

  const { notes, persist } = useDocNotes(caseId, docId);
  const pageNotes = useMemo(() => notes.filter((n) => n.page === page), [notes, page]);

  // Page count.
  useEffect(() => {
    let cancelled = false;
    fetchCaseDocumentPageCount(caseId, docId)
      .then((n) => {
        if (cancelled) return;
        setNumPages(n);
        if (n === 0) setError("Document non rendu (format non pris en charge).");
      })
      .catch((e: unknown) => {
        if (!cancelled) setError(messageUtilisateur(e, "Le document n'a pas pu être affiché."));
      });
    return () => {
      cancelled = true;
    };
  }, [caseId, docId]);

  // Current page image (fetched with auth → object URL).
  useEffect(() => {
    let cancelled = false;
    let url: string | null = null;
    setPageLoading(true);
    fetchCaseDocumentPageImage(caseId, docId, page)
      .then((blob) => {
        if (cancelled) return;
        url = URL.createObjectURL(blob);
        setPageUrl(url);
        setPageLoading(false);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setError(messageUtilisateur(e, "Cette page n'a pas pu être affichée."));
        setPageLoading(false);
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [caseId, docId, page]);

  const handlePageClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (!adding || !pageWrapRef.current) return;
      const rect = pageWrapRef.current.getBoundingClientRect();
      const xPct = (e.clientX - rect.left) / rect.width;
      const yPct = (e.clientY - rect.top) / rect.height;
      if (xPct < 0 || xPct > 1 || yPct < 0 || yPct > 1) return;
      const note: PdfNote = { id: `note-${Date.now()}`, page, xPct, yPct, text: "" };
      persist([...notes, note]);
      setOpenNoteId(note.id);
      setAdding(false);
    },
    [adding, page, notes, persist],
  );

  const updateNote = useCallback(
    (id: string, text: string) => persist(notes.map((n) => (n.id === id ? { ...n, text } : n))),
    [notes, persist],
  );
  const deleteNote = useCallback(
    (id: string) => {
      persist(notes.filter((n) => n.id !== id));
      setOpenNoteId(null);
    },
    [notes, persist],
  );

  return (
    <div className="relative flex h-full min-h-0 flex-col">
      {/* Toolbar */}
      <div className="h-11 shrink-0 border-b border-border bg-background px-3 flex items-center gap-2">
        <button
          type="button"
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          disabled={page <= 1}
          className="size-7 grid place-items-center rounded-md hover:bg-muted disabled:opacity-40"
          aria-label="Page précédente"
        >
          <ChevronLeft size={15} strokeWidth={1.5} />
        </button>
        <span className="text-[12.5px] tabular-nums text-muted-foreground min-w-[64px] text-center">
          {numPages ? `${page} / ${numPages}` : "…"}
        </span>
        <button
          type="button"
          onClick={() => setPage((p) => Math.min(numPages || p, p + 1))}
          disabled={numPages !== 0 && page >= numPages}
          className="size-7 grid place-items-center rounded-md hover:bg-muted disabled:opacity-40"
          aria-label="Page suivante"
        >
          <ChevronRight size={15} strokeWidth={1.5} />
        </button>

        <div className="mx-1 h-5 w-px bg-border" />

        <button
          type="button"
          onClick={() => setScale((s) => Math.max(0.6, +(s - 0.2).toFixed(2)))}
          className="size-7 grid place-items-center rounded-md hover:bg-muted"
          aria-label="Dézoomer"
        >
          <ZoomOut size={15} strokeWidth={1.5} />
        </button>
        <span className="text-[12px] tabular-nums text-muted-foreground w-12 text-center">
          {formatPercent(scale * 100, 0, Infinity)}
        </span>
        <button
          type="button"
          onClick={() => setScale((s) => Math.min(3, +(s + 0.2).toFixed(2)))}
          className="size-7 grid place-items-center rounded-md hover:bg-muted"
          aria-label="Zoomer"
        >
          <ZoomIn size={15} strokeWidth={1.5} />
        </button>

        <div className="mx-1 h-5 w-px bg-border" />

        <button
          type="button"
          onClick={() => setAdding((v) => !v)}
          className={[
            "h-7 px-2.5 inline-flex items-center gap-1.5 rounded-md text-[12px] border transition-colors",
            adding
              ? "border-amber-300 dark:border-amber-700 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300"
              : "border-border text-muted-foreground hover:bg-muted",
          ].join(" ")}
        >
          <StickyNote size={13} strokeWidth={1.5} />
          {adding ? "Cliquez sur le document…" : "Ajouter une note"}
        </button>
        {notes.length > 0 && (
          <span className="text-[11.5px] text-muted-foreground">
            {notes.length} note{notes.length > 1 ? "s" : ""}
          </span>
        )}
      </div>

      {/* Scroll area */}
      <div className="flex-1 overflow-auto bg-muted p-6">
        {error ? (
          <div className="mx-auto max-w-md mt-10 text-center text-[13px] text-red-600 dark:text-red-400">
            {error}
          </div>
        ) : (
          <div className="flex justify-center">
            <div
              ref={pageWrapRef}
              onClick={handlePageClick}
              style={{ width: BASE_PAGE_WIDTH * scale }}
              className={[
                "relative bg-white shadow-lg min-h-[200px]",
                adding ? "cursor-crosshair" : "",
              ].join(" ")}
            >
              {pageLoading && (
                <div className="absolute inset-0 grid place-items-center text-muted-foreground">
                  <Loader2 size={20} className="animate-spin" />
                </div>
              )}
              {pageUrl && (
                <img src={pageUrl} alt={`Page ${page}`} className="block w-full select-none" draggable={false} />
              )}
              {pageNotes.map((n, i) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setOpenNoteId((cur) => (cur === n.id ? null : n.id));
                  }}
                  style={{ left: `${n.xPct * 100}%`, top: `${n.yPct * 100}%` }}
                  className="absolute -translate-x-1/2 -translate-y-1/2 grid size-6 place-items-center rounded-full bg-amber-400 text-amber-950 text-[11px] font-bold shadow ring-2 ring-white"
                  title={n.text || "Note"}
                >
                  {i + 1}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Note editor */}
      {openNoteId && (() => {
        const n = notes.find((x) => x.id === openNoteId);
        if (!n) return null;
        return (
          <div className="absolute bottom-4 right-4 z-20 w-72 rounded-xl border border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between border-b border-border px-3 py-2">
              <span className="text-[12px] font-medium text-foreground">Note · page {n.page}</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => deleteNote(n.id)}
                  aria-label="Supprimer la note"
                  className="size-6 grid place-items-center rounded-md text-muted-foreground hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40"
                >
                  <Trash2 size={13} strokeWidth={1.5} />
                </button>
                <button
                  type="button"
                  onClick={() => setOpenNoteId(null)}
                  aria-label="Fermer"
                  className="size-6 grid place-items-center rounded-md text-muted-foreground hover:bg-muted"
                >
                  <X size={13} strokeWidth={1.5} />
                </button>
              </div>
            </div>
            <textarea
              autoFocus
              value={n.text}
              onChange={(e) => updateNote(n.id, e.target.value)}
              placeholder="Votre note sur cette pièce…"
              rows={4}
              className="w-full resize-none bg-transparent px-3 py-2 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none"
            />
          </div>
        );
      })()}
    </div>
  );
}
