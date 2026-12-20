import { useEffect, useState } from "react";
import { Check, ChevronRight, ArrowLeft, CalendarClock, FileWarning, RotateCcw } from "lucide-react";
import { ArticleReaderSkeleton } from "@/components/library/ArticleReaderSkeleton";
import { StatusBadge } from "@/components/common/StatusBadge";
import { EmptyState } from "@/components/common/EmptyState";
import { ApiError } from "@/lib/api/client";
import { estPhraseLisible, messageUtilisateur } from "@/lib/api/user-message";
import { useLegalLibraryDocument } from "@/hooks/useLegalLibraryDocument";
import type { LegalLibraryDocumentDto } from "@/lib/api/legal-library";
import { parseOfficialCitation, versionRank } from "@/lib/legal-library/legal-citation-link";

function formatDisplayDate(iso: string | null): string {
  if (!iso) return "";
  return new Intl.DateTimeFormat("fr-FR", { day: "2-digit", month: "long", year: "numeric" }).format(new Date(iso));
}

// Breadcrumb segments are full TOC titles ("Livre Ier : Election des députés…")
// — far too long to show in full. Truncate each, and collapse deep paths to
// first → … → last two so the trail stays on one compact line.
function truncateCrumb(label: string, max: number): string {
  return label.length > max ? `${label.slice(0, max - 1).trimEnd()}…` : label;
}

// En-tête structurel d'un texte juridique (ligne courte commençant par un
// marqueur de structure) → rendu en sous-titre dans le lecteur.
function isLegalHeading(line: string): boolean {
  return line.length <= 90 && /^(article|titre|chapitre|section|sous-section|annexe|préambule|livre)\b/i.test(line);
}

type Crumb = { label: string; full: string } | { ellipsis: true };

function buildCrumbs(items: string[]): Crumb[] {
  const seg = (s: string, max = 26): Crumb => ({ label: truncateCrumb(s, max), full: s });
  if (items.length <= 4) {
    return items.map((s, i) => seg(s, i === items.length - 1 ? 44 : 26));
  }
  const last = items.slice(-2);
  return [seg(items[0]!), { ellipsis: true }, seg(last[0]!), seg(last[1]!, 44)];
}

/**
 * Article d'un code français : ce que le lecteur montre, dit en haut. `null` pour tout autre document (décision, convention…).
 * En ligne, le serveur juridique donne l'état (`notice`) et le début de la version dans `updated_at`, jamais `effective_date`.
 */
function codeArticleVersion(doc: LegalLibraryDocumentDto): { inForce: boolean; detail: string | null } | null {
  const official = doc.jurisdiction_id === "FR" ? parseOfficialCitation(doc.citation) : null;
  if (!official) return null;
  if (versionRank(doc) === 2) return { inForce: false, detail: doc.notice || official.state || null };
  const online = doc.notice !== undefined;
  const since = (online ? doc.updated_at : doc.effective_date) || null;
  const inForce = since === null ? online : new Date(since) <= new Date();
  return { inForce, detail: inForce && since ? `Version en vigueur depuis le ${formatDisplayDate(since)}` : null };
}

export interface LibraryReaderProps {
  jurisdictionId: string;
  documentId: string;
  onClose: () => void;
}

/**
 * Lecteur de document juridique partagé entre les onglets Rechercher et
 * Parcourir : toolbar « ← Bibliothèque » (retour), fil d'Ariane texte, corps
 * formaté (split paragraphes + en-têtes légaux en `<h2>`), état d'erreur explicite
 * avec « Réessayer ». La source du document est `useLegalLibraryDocument`.
 */
/** Échec de lecture : un document absent (404) ne se confond jamais avec une panne du service. */
function readerErrorMessage(error: Error | null): string {
  if (error instanceof ApiError && estPhraseLisible(error.serverMessage)) return error.serverMessage.trim();
  if (error instanceof ApiError && error.status === 404) return "Ce document n'est pas disponible dans la bibliothèque juridique.";
  return `Le document n'a pas pu être chargé. ${messageUtilisateur(error, "Réessayez dans un instant, ou revenez à la bibliothèque.")}`;
}

export function LibraryReader({ jurisdictionId, documentId, onClose }: LibraryReaderProps) {
  // Réessayer après échec : `null` → même id force un refetch (deux rendus, donc
  // les deps du hook changent vraiment). On garde l'id courant en état local.
  const [activeId, setActiveId] = useState<string | null>(documentId);
  useEffect(() => setActiveId(documentId), [documentId]);

  const docData = useLegalLibraryDocument({ jurisdictionId, documentId: activeId });
  const liveDoc = docData.document;

  const retryDocument = (): void => {
    setActiveId(null);
    setTimeout(() => setActiveId(documentId), 0);
  };

  const breadcrumbItems = liveDoc !== null ? [...liveDoc.parent_path, liveDoc.title] : [];

  const effectiveDateLabel =
    liveDoc?.effective_date != null ? `En vigueur depuis le ${formatDisplayDate(liveDoc.effective_date)}` : null;
  const updatedAtLabel = liveDoc?.updated_at ? `Mis à jour le ${formatDisplayDate(liveDoc.updated_at)}` : null;
  const statusDetailLabel = [effectiveDateLabel, updatedAtLabel].filter(Boolean).join(" · ");

  const version = liveDoc !== null ? codeArticleVersion(liveDoc) : null;

  // Paragraphes de l'article : les textes LEGI utilisent des sauts de ligne
  // SIMPLES (`\n`) entre clauses — on découpe sur chaque saut pour retrouver la
  // structure naturelle (clauses, alinéas).
  const paragraphs =
    liveDoc !== null
      ? liveDoc.text
          .split(/\n+/)
          .map((p) => p.trim())
          .filter((p) => p.length > 0)
      : [];

  return (
    <section className="flex flex-1 flex-col min-w-0 overflow-hidden">
      {/* Toolbar : « Retour » (seul chemin de retour fiable vers l'accueil). */}
      <div className="h-12 border-b border-border bg-background px-3 flex items-center gap-3 shrink-0">
        <button
          type="button"
          onClick={onClose}
          className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-md text-foreground hover:bg-muted text-[12.5px]"
        >
          <ArrowLeft size={14} strokeWidth={1.5} />
          Bibliothèque
        </button>
        {liveDoc !== null && (
          <span className="text-[12.5px] font-medium text-foreground truncate min-w-0">
            {liveDoc.title}
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto">
        {/* Fil d'Ariane : orientation seule (segments parents = TEXTE, pas des
            boutons morts). */}
        {liveDoc !== null && breadcrumbItems.length > 0 && (
          <nav
            aria-label="Fil d'Ariane bibliothèque"
            className="px-10 pt-6 text-[12px] text-muted-foreground flex items-center gap-1.5 overflow-hidden whitespace-nowrap"
          >
            {buildCrumbs(breadcrumbItems).map((crumb, i, arr) => {
              const isLast = i === arr.length - 1;
              return (
                <span key={i} className="flex items-center gap-1.5 shrink-0">
                  {i > 0 && <ChevronRight size={11} strokeWidth={1.5} className="text-muted-foreground" />}
                  {"ellipsis" in crumb ? (
                    <span aria-hidden className="text-muted-foreground">
                      …
                    </span>
                  ) : (
                    <span title={crumb.full} className={isLast ? "text-foreground" : ""}>
                      {crumb.label}
                    </span>
                  )}
                </span>
              );
            })}
          </nav>
        )}

        {docData.loading ? (
          <ArticleReaderSkeleton />
        ) : liveDoc === null ? (
          /* Échec de chargement : message explicite + Réessayer. */
          <div className="max-w-[680px] mx-auto px-10 pt-24">
            <EmptyState
              icon={FileWarning}
              title="Impossible d'afficher ce document"
              description={readerErrorMessage(docData.error)}
              action={
                <button
                  type="button"
                  onClick={retryDocument}
                  className="h-9 px-3 inline-flex items-center gap-1.5 rounded-md border border-border bg-card text-[13px] font-medium text-foreground hover:bg-muted"
                >
                  <RotateCcw size={13} strokeWidth={1.5} /> Réessayer
                </button>
              }
            />
          </div>
        ) : (
          <div className="max-w-[680px] mx-auto px-10 pt-12 pb-16">
            {/* Category label */}
            <div className="text-[11px] font-medium tracking-[0.18em] uppercase text-muted-foreground mb-3">
              {liveDoc.citation}
            </div>

            {/* Title */}
            <h1 className="text-[32px] font-semibold tracking-tight text-foreground leading-tight mb-3">
              {liveDoc.title}
            </h1>

            {/* Status row */}
            <div className="flex flex-wrap items-center gap-3 text-[12.5px] text-muted-foreground mb-10 pb-6 border-b border-border">
              {version !== null ? (
                <>
                  <StatusBadge tone="muted">Code français</StatusBadge>
                  {version.inForce ? (
                    <>
                      <StatusBadge tone="success" icon={Check}>
                        En vigueur
                      </StatusBadge>
                      {version.detail && <span>{version.detail}</span>}
                    </>
                  ) : (
                    version.detail && (
                      <StatusBadge tone="warning" icon={CalendarClock}>
                        {version.detail}
                      </StatusBadge>
                    )
                  )}
                </>
              ) : (
                <>
                  {liveDoc.effective_date && new Date(liveDoc.effective_date) <= new Date() && (
                    <StatusBadge tone="success" icon={Check}>
                      En vigueur
                    </StatusBadge>
                  )}
                  {statusDetailLabel && <span>{statusDetailLabel}</span>}
                </>
              )}
            </div>

            {/* Corps : en-têtes structurels (Article, Titre, Chapitre…) en
                sous-titres pour casser le mur de texte juridique. */}
            <article className="space-y-4 text-[16px] leading-[1.75] text-foreground">
              {paragraphs.map((p, i) =>
                isLegalHeading(p) ? (
                  <h2 key={i} className="pt-3 text-[15px] font-semibold tracking-tight text-foreground">
                    {p}
                  </h2>
                ) : (
                  <p key={i}>{p}</p>
                ),
              )}
            </article>
          </div>
        )}
      </div>
    </section>
  );
}
