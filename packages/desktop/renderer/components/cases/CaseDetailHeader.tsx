import { useState } from "react";
import { refreshCaseDetail } from "@/hooks/useCaseDetail";
import { NavLink, Link, useNavigate } from "react-router-dom";
import { ChevronRight, Pencil, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { CaseFixture } from "@/lib/fixtures/cases";
import { EditCaseDialog } from "@/components/cases/EditCaseDialog";
import { CaseActionsMenu } from "@/components/cases/CaseActionsMenu";
import { DraftFromTemplateDialog } from "@/components/cases/DraftFromTemplateDialog";

// Note: Tab navigation uses react-router-dom NavLinks (URL-based routing), NOT shadcn Tabs
// internal state. The shadcn Tabs primitive installed in Phase 4a is reserved for future phases
// where controlled tab state is needed (e.g. Phase 5+).

const TAB_DEFS = [
  { id: "overview", label: "Vue d'ensemble", urlSegment: "" },
  { id: "pieces", label: "Pièces", urlSegment: "pieces" },
  { id: "notes", label: "Notes", urlSegment: "notes" },
  { id: "conclusions", label: "Conclusions", urlSegment: "conclusions" },
  { id: "fees", label: "Temps & honoraires", urlSegment: "fees" },
  { id: "assistant", label: "Assistant", urlSegment: "assistant" },
  { id: "conformity", label: "Conformité", urlSegment: "conformity" },
] as const;

/** Référence, matière et juridiction non vides : pas de séparateur orphelin. */
export function headerMetaParts(c: { ref: string; matter: string; court?: string | null | undefined }): string[] {
  return [c.ref, c.matter, c.court ?? ""].filter((p) => p.trim() !== "");
}

/** « Client c. Partie adverse », ou le client seul. */
export function caseTitle(c: { client: string; opposingParty?: string | null | undefined }): string {
  return c.opposingParty?.trim() ? `${c.client} c. ${c.opposingParty.trim()}` : c.client;
}

export interface CaseDetailHeaderProps {
  case_: CaseFixture;
}

export function CaseDetailHeader({ case_ }: CaseDetailHeaderProps) {
  const title = caseTitle({ client: case_.title ?? case_.client, opposingParty: case_.opposing_party });
  const metaParts = headerMetaParts({ ref: case_.ref, matter: case_.matter, court: case_.court ?? case_.jurisdiction });
  const pieceCount = case_.counts?.pieces ?? case_.pieces;
  const conclusionsCount = case_.counts?.conclusions ?? 0;
  const navigate = useNavigate();
  const [editing, setEditing] = useState(false);
  const [drafting, setDrafting] = useState(false);

  return (
    <div className="shrink-0 border-b border-border bg-background">
      <div className="mx-auto w-full max-w-[1200px] px-6 pt-3 pb-0">
      {/* Breadcrumb */}
      <nav
        aria-label="Fil d'Ariane"
        className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground mb-2"
      >
        <Link to="/cases" className="inline-flex min-h-6 items-center rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          Affaires
        </Link>
        <ChevronRight size={11} strokeWidth={1.5} />
        <span className="text-foreground">{title}</span>
      </nav>

      {/* Title row */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-[20px] font-semibold tracking-tight text-foreground leading-tight">
            {title}
          </h1>
          <div className="flex items-center gap-2 mt-1 min-w-0">
            <code className="shrink-0 font-mono text-[11.5px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
              {metaParts[0]}
            </code>
            {metaParts.slice(1).map((part, i) => (
              <span key={i} className="contents">
                <span className="text-[12.5px] text-muted-foreground">·</span>
                <span
                  className="text-[12.5px] text-muted-foreground line-clamp-1"
                  title={part}
                >
                  {part}
                </span>
              </span>
            ))}
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => setEditing(true)}
          >
            <Pencil size={13} strokeWidth={1.5} />
            Modifier
          </Button>
          <Button
            type="button"
            onClick={() => navigate(`/cases/${case_.id}/assistant`)}
          >
            <Sparkles size={13} strokeWidth={1.5} />
            Ouvrir l'assistant
          </Button>
          <CaseActionsMenu
            caseId={case_.id}
            onEdit={() => setEditing(true)}
            onDraftFromTemplate={() => setDrafting(true)}
            onDeleted={() => navigate("/cases")}
          />
        </div>
      </div>

      {/* Tab strip — nav links for URL-based routing */}
      <nav
        aria-label="Onglets de l'affaire"
        className="flex items-center gap-1 mt-3 -mb-px overflow-x-auto"
      >
        {TAB_DEFS.map((t) => {
          const to =
            t.urlSegment === ""
              ? `/cases/${case_.id}`
              : `/cases/${case_.id}/${t.urlSegment}`;
          const count =
            t.id === "pieces"
              ? pieceCount
              : t.id === "conclusions"
                ? conclusionsCount
                : undefined;

          return (
            <NavLink
              key={t.id}
              id={`case-tab-${t.id}`}
              to={to}
              end={t.urlSegment === ""}
              className={({ isActive }) =>
                "h-9 px-3 inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-[13px] border-b-2 -mb-px " +
                (isActive
                  ? "border-primary text-foreground font-medium"
                  : "border-transparent text-muted-foreground hover:text-foreground")
              }
            >
              {t.label}
              {count != null && count > 0 && (
                <span className="text-[11px] tabular-nums text-muted-foreground">{count}</span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <DraftFromTemplateDialog open={drafting} caseId={case_.id} onClose={() => setDrafting(false)} />

      <EditCaseDialog
        open={editing}
        initial={{ id: case_.id, ref: case_.ref, client: case_.client, client_id: case_.client_id, matter: case_.matter, jurisdiction: case_.jurisdiction, client_role: case_.client_role, opposing_party: case_.opposing_party, opposing_counsel: case_.opposing_counsel, court: case_.court }}
        onClose={() => setEditing(false)}
        onSaved={() => refreshCaseDetail(case_.id)}
      />
      </div>
    </div>
  );
}
