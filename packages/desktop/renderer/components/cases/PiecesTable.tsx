import { useRef, useState } from "react";
import { FileText, Trash2, Loader2, RotateCw, AlertCircle, ChevronUp, ChevronDown, Pencil } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { StatusBadge } from "@/components/common/StatusBadge";
import type { PieceFixture, PieceIngestStatus } from "@/lib/fixtures/case-pieces";

interface PiecesTableProps {
  pieces: readonly PieceFixture[];
  caseId: string;
  /** Per-row delete; receives the document id and name (for the confirm prompt). */
  onDelete?: (docId: string, name: string) => void;
  /** Per-row retry for failed/stuck documents. */
  onRetry?: (docId: string) => void;
  /** Enregistre un nouvel intitulé (champ vide = retour au nom du fichier). */
  onRename?: (docId: string, label: string) => void;
  /** Déplace la pièce d'un rang (renumérote 1..n). */
  onMove?: ((docId: string, direction: "up" | "down") => void) | undefined;
}

const PROCESSING: ReadonlySet<PieceIngestStatus> = new Set([
  "queued",
  "converting",
  "chunking",
  "indexing",
]);

const STAGE_LABEL: Record<PieceIngestStatus, string> = {
  queued: "En attente…",
  converting: "Lecture du fichier…",
  chunking: "Préparation pour l'assistant…",
  indexing: "Préparation pour l'assistant…",
  indexed: "Prête",
  failed: "Échec",
  cancelled: "Annulé",
};

/** Human elapsed since an ISO timestamp, e.g. "12s", "3 min 5 s". */
function elapsedSince(iso: string | undefined): string {
  if (!iso) return "";
  const sec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m} min ${s}s`;
}

/** « convocation.txt » → « convocation » (intitulé par défaut proposé à partir du nom de fichier). */
function stripExtension(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

const ICON_BUTTON =
  "size-8 hit-44 grid place-items-center rounded-md hover:bg-muted text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 disabled:pointer-events-none";

export function PiecesTable({ pieces, caseId, onDelete, onRetry, onRename, onMove }: PiecesTableProps) {
  const navigate = useNavigate();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  // Entrée/Échap ferment le champ : le blur qui peut suivre ne doit pas enregistrer une seconde fois.
  const skipBlurRef = useRef(false);

  const startEdit = (docId: string, current: string) => {
    skipBlurRef.current = false;
    setEditingId(docId);
    setDraft(current);
  };
  const commitEdit = (docId: string, current: string) => {
    skipBlurRef.current = true;
    setEditingId(null);
    if (draft.trim() !== current.trim()) onRename?.(docId, draft.trim());
  };

  return (
    <Card className="p-0 overflow-hidden">
      <table className="w-full text-[13px]">
        <thead className="bg-muted/60 border-b border-border">
          <tr className="text-left text-xs font-medium text-muted-foreground uppercase tracking-wider">
            <th className="py-2.5 pl-4 pr-3 w-[56px] whitespace-nowrap">N°</th>
            <th className="py-2.5 px-3 w-full">Document</th>
            <th className="py-2.5 px-3 whitespace-nowrap">Type</th>
            <th className="py-2.5 px-3 text-right whitespace-nowrap">Volume</th>
            <th className="py-2.5 px-3 whitespace-nowrap">État</th>
            <th className="py-2.5 px-3 whitespace-nowrap">Prête depuis</th>
            <th className="py-2.5 w-[216px]"></th>
          </tr>
        </thead>
        <tbody>
          {pieces.map((piece, index) => {
            const number = piece.pieceNumber ?? index + 1;
            const label = piece.pieceLabel ?? piece.name;
            const editing = editingId === piece.docId;
            const status = piece.status;
            const processing = status != null && PROCESSING.has(status);
            const failed = status === "failed";
            const clickable = !processing && !failed;

            return (
              <tr
                key={piece.docId}
                onClick={clickable ? () => navigate(`/cases/${caseId}/pieces/${piece.docId}`) : undefined}
                className={[
                  "border-b border-border last:border-b-0",
                  processing
                    ? "opacity-60 animate-pulse cursor-progress bg-muted/40"
                    : failed
                      ? "bg-red-50/40 dark:bg-red-950/20"
                      : "hover:bg-muted/60 cursor-pointer",
                ].join(" ")}
                title={processing ? "Document en cours de traitement, patientez avant de l'utiliser" : undefined}
              >
                <td className="py-3 pl-4 pr-3 tabular-nums font-medium text-foreground whitespace-nowrap">{number}</td>
                <td className="py-3 px-3 max-w-0 w-full">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="size-8 rounded-md bg-muted grid place-items-center text-muted-foreground shrink-0">
                      {processing ? (
                        <Loader2 size={14} strokeWidth={1.5} className="animate-spin" />
                      ) : failed ? (
                        <AlertCircle size={14} strokeWidth={1.5} className="text-red-500" />
                      ) : (
                        <FileText size={14} strokeWidth={1.5} />
                      )}
                    </span>
                    <div className="min-w-0">
                      {editing ? (
                        <input
                          type="text"
                          autoFocus
                          onFocus={(e) => e.currentTarget.select()}
                          aria-label={`Intitulé de la pièce ${number}`}
                          value={draft}
                          maxLength={200}
                          onChange={(e) => setDraft(e.target.value)}
                          onClick={(e) => e.stopPropagation()}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitEdit(piece.docId, label);
                            else if (e.key === "Escape") {
                              skipBlurRef.current = true;
                              setEditingId(null);
                            }
                          }}
                          onBlur={() => {
                            if (!skipBlurRef.current) commitEdit(piece.docId, label);
                          }}
                          className="w-full h-8 px-2 rounded-md border border-border bg-card text-[13px] text-foreground focus:outline-none focus:ring-2 focus:ring-ring/40"
                        />
                      ) : clickable ? (
                        // Lien : la ligne s'ouvre aussi au clavier (Tab puis Entrée), pas seulement à la souris.
                        <Link
                          to={`/cases/${caseId}/pieces/${piece.docId}`}
                          onClick={(e) => e.stopPropagation()}
                          className="block font-medium text-foreground truncate hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                          title={label}
                        >
                          {label}
                        </Link>
                      ) : (
                        <span
                          className="block font-medium text-foreground truncate"
                          title={onRename ? `${label} (double-cliquez pour renommer)` : label}
                          onDoubleClick={
                            onRename
                              ? (e) => {
                                  e.stopPropagation();
                                  startEdit(piece.docId, label);
                                }
                              : undefined
                          }
                        >
                          {label}
                        </span>
                      )}
                      {!editing && piece.pieceLabel && piece.pieceLabel !== piece.name && piece.pieceLabel !== stripExtension(piece.name) && (
                        <span className="block text-xs text-muted-foreground truncate" title={piece.name}>
                          {piece.name}
                        </span>
                      )}
                      {failed && piece.error && (
                        <span
                          className="block text-xs text-destructive truncate"
                          title={piece.error}
                        >
                          {piece.error}
                        </span>
                      )}
                    </div>
                  </div>
                </td>
                <td className="py-3 px-3 whitespace-nowrap">
                  <code className="font-mono text-xs text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                    {piece.type}
                  </code>
                </td>
                <td className="py-3 px-3 text-right tabular-nums text-foreground whitespace-nowrap">{piece.volume}</td>
                <td className="py-3 px-3 whitespace-nowrap">
                  {processing && status != null ? (
                    <span className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground">
                      {STAGE_LABEL[status]}
                      <span className="tabular-nums text-muted-foreground">· {elapsedSince(piece.createdAt)}</span>
                    </span>
                  ) : (
                    <StatusBadge tone={piece.category.tone} icon={piece.category.icon}>
                      {piece.category.label}
                    </StatusBadge>
                  )}
                </td>
                <td className="py-3 px-3 text-muted-foreground text-[12.5px] whitespace-nowrap">
                  {status === "indexed" && !piece.noReadableText ? piece.indexedAt : "-"}
                </td>
                <td className="py-3 pr-4">
                  <div className="flex items-center justify-end gap-1">
                    {onMove && (
                      <>
                        <button
                          type="button"
                          aria-label={`Monter la pièce ${number}`}
                          title="Monter"
                          disabled={index === 0}
                          onClick={(e) => {
                            e.stopPropagation();
                            onMove(piece.docId, "up");
                          }}
                          className={ICON_BUTTON}
                        >
                          <ChevronUp size={14} strokeWidth={1.5} />
                        </button>
                        <button
                          type="button"
                          aria-label={`Descendre la pièce ${number}`}
                          title="Descendre"
                          disabled={index === pieces.length - 1}
                          onClick={(e) => {
                            e.stopPropagation();
                            onMove(piece.docId, "down");
                          }}
                          className={ICON_BUTTON}
                        >
                          <ChevronDown size={14} strokeWidth={1.5} />
                        </button>
                      </>
                    )}
                    {onRename && (
                      <button
                        type="button"
                        aria-label={`Renommer la pièce ${number}`}
                        title="Renommer"
                        onClick={(e) => {
                          e.stopPropagation();
                          startEdit(piece.docId, label);
                        }}
                        className={ICON_BUTTON}
                      >
                        <Pencil size={14} strokeWidth={1.5} />
                      </button>
                    )}
                    {failed && onRetry && (
                      <button
                        type="button"
                        aria-label={`Relancer ${piece.name}`}
                        title="Relancer la lecture"
                        onClick={(e) => {
                          e.stopPropagation();
                          onRetry(piece.docId);
                        }}
                        className="size-8 hit-44 grid place-items-center rounded-md hover:bg-muted text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <RotateCw size={14} strokeWidth={1.5} />
                      </button>
                    )}
                    <button
                      type="button"
                      aria-label={`Supprimer ${piece.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onDelete?.(piece.docId, piece.name);
                      }}
                      className="size-8 hit-44 grid place-items-center rounded-md hover:bg-destructive/10 text-muted-foreground hover:text-destructive focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Trash2 size={14} strokeWidth={1.5} />
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </Card>
  );
}
