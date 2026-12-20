import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { MoreHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  CASE_WORKFLOW_COLUMNS,
  caseWorkflowLabel,
  groupAffairesByWorkflow,
  normalizeCaseWorkflowStatus,
  type CaseWorkflowStatus,
} from "@/lib/cases/workflow-status";
import { updateCaseWorkflowStatus } from "@/lib/api/cases";
import { CloseCaseDialog, type CloseCaseValues } from "@/components/cases/CloseCaseDialog";

export interface AffaireKanbanItem {
  id: string;
  reference: string;
  matter: string;
  workflow_status: CaseWorkflowStatus;
  created_at: string;
  client_name?: string;
}

export interface AffairesKanbanProps {
  affaires: readonly AffaireKanbanItem[];
  onStatusChanged?: () => void;
  showClient?: boolean;
}

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function AffairesKanban({ affaires, onStatusChanged, showClient = false }: AffairesKanbanProps) {
  const navigate = useNavigate();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<CaseWorkflowStatus | null>(null);
  const [moveError, setMoveError] = useState(false);
  const [closingId, setClosingId] = useState<string | null>(null);
  const grouped = groupAffairesByWorkflow(
    affaires.map((a) => ({ ...a, workflow_status: normalizeCaseWorkflowStatus(a.workflow_status) })),
  );

  async function moveAffaire(id: string, workflow_status: CaseWorkflowStatus, closure?: CloseCaseValues) {
    if (workflow_status === "closed" && closure === undefined) {
      // La clôture demande motif et date de conservation ; ouverte après la fermeture du menu (sinon les deux
      // pièges à focus Radix s'affrontent).
      setTimeout(() => setClosingId(id), 0);
      return;
    }
    setMoveError(false);
    try {
      if (closure === undefined) await updateCaseWorkflowStatus(id, workflow_status);
      else await updateCaseWorkflowStatus(id, workflow_status, closure);
    } catch {
      setMoveError(true);
    }
    onStatusChanged?.();
  }

  return (
    <div className="space-y-2">
      {moveError && (
        <p role="alert" className="text-[12.5px] text-destructive">
          La modification n'a pas été enregistrée. Réessayez.
        </p>
      )}
    <div className="flex min-h-[320px] gap-3 overflow-x-auto pb-2">
      {CASE_WORKFLOW_COLUMNS.map((column) => {
        const items = grouped[column.id];
        const isDropTarget = dropTarget === column.id;
        return (
          <div
            key={column.id}
            className="flex min-w-[200px] flex-1 flex-col rounded-xl border border-border bg-muted/30"
            onDragOver={(e) => {
              e.preventDefault();
              setDropTarget(column.id);
            }}
            onDragLeave={() => setDropTarget((prev) => (prev === column.id ? null : prev))}
            onDrop={(e) => {
              e.preventDefault();
              setDropTarget(null);
              const id = e.dataTransfer.getData("text/affaire-id");
              if (id) void moveAffaire(id, column.id);
              setDraggingId(null);
            }}
          >
            <div className={`h-1 rounded-t-xl ${column.barClass}`} />
            <div className="flex items-center justify-between gap-2 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <column.icon size={14} strokeWidth={1.5} className="shrink-0 text-muted-foreground" />
                <h2 className="truncate text-[13px] font-semibold text-foreground">{column.label}</h2>
                <span className="text-[11.5px] text-muted-foreground tabular-nums">{items.length}</span>
              </div>
            </div>
            <div
              className={`flex flex-1 flex-col gap-2 overflow-y-auto px-2 pb-2 ${isDropTarget ? "bg-muted/40" : ""}`}
            >
              {items.length === 0 ? (
                <div className="flex flex-1 items-center justify-center px-4 py-8 text-center text-[11.5px] text-muted-foreground">
                  Déposez une affaire ici
                </div>
              ) : (
                items.map((a) => (
                  <Card
                    key={a.id}
                    draggable
                    onDragStart={(e) => {
                      e.dataTransfer.setData("text/affaire-id", a.id);
                      e.dataTransfer.effectAllowed = "move";
                      setDraggingId(a.id);
                    }}
                    onDragEnd={() => setDraggingId(null)}
                    onClick={() => navigate(`/cases/${a.id}`)}
                    className={`cursor-grab p-3 shadow-sm transition-opacity active:cursor-grabbing ${
                      draggingId === a.id ? "opacity-50" : "hover:bg-muted/60"
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-start justify-between gap-1">
                        <code className="font-mono text-[10.5px] whitespace-nowrap text-muted-foreground bg-muted px-1 py-0.5 rounded">
                          {a.reference}
                        </code>
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              aria-label={`Changer l'étape de ${a.reference}`}
                              onClick={(e) => e.stopPropagation()}
                              className="-mr-1 -mt-1 size-6"
                            >
                              <MoreHorizontal size={14} strokeWidth={1.5} />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
                            {CASE_WORKFLOW_COLUMNS.map((step) => (
                              <DropdownMenuItem
                                key={step.id}
                                onSelect={() => void moveAffaire(a.id, step.id)}
                              >
                                <step.icon size={14} strokeWidth={1.5} className="text-muted-foreground" />
                                {step.label}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                      <Link
                        to={`/cases/${a.id}`}
                        onClick={(e) => e.stopPropagation()}
                        className="block rounded-sm py-1 text-[13px] font-medium leading-snug text-foreground line-clamp-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {a.matter}
                      </Link>
                      {showClient && a.client_name && (
                        <p className="text-[11.5px] text-muted-foreground truncate">{a.client_name}</p>
                      )}
                      <p className="text-[11px] text-muted-foreground">{formatDate(a.created_at)}</p>
                    </div>
                  </Card>
                ))
              )}
            </div>
          </div>
        );
      })}
    </div>
      <CloseCaseDialog
        open={closingId !== null}
        onClose={() => setClosingId(null)}
        onConfirm={async (values) => {
          const id = closingId;
          setClosingId(null);
          if (id) await moveAffaire(id, "closed", values);
        }}
      />
    </div>
  );
}

export function AffairesListTable({
  affaires,
  showClient = false,
}: {
  affaires: readonly AffaireKanbanItem[];
  showClient?: boolean;
}) {
  const navigate = useNavigate();

  function formatDate(iso: string): string {
    return new Date(iso).toLocaleDateString("fr-FR", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  }

  return (
    <Card className="p-0 overflow-hidden">
      <table className="w-full text-[13px]">
        <thead className="bg-muted/60 border-b border-border">
          <tr className="text-left text-[11.5px] font-medium text-muted-foreground uppercase tracking-wider">
            <th className="px-4 py-2.5">Référence</th>
            {showClient && <th className="py-2.5">Client</th>}
            <th className="py-2.5">Matière</th>
            <th className="py-2.5">État</th>
            <th className="py-2.5 pr-4">Créée le</th>
          </tr>
        </thead>
        <tbody>
          {affaires.map((a) => (
            <tr
              key={a.id}
              onClick={() => navigate(`/cases/${a.id}`)}
              className="border-b border-border last:border-b-0 cursor-pointer hover:bg-muted/60"
            >
              <td className="px-4 py-3">
                {/* Lien : la ligne s'ouvre aussi au clavier (Tab puis Entrée). */}
                <Link
                  to={`/cases/${a.id}`}
                  onClick={(e) => e.stopPropagation()}
                  className="inline-block rounded-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <code className="font-mono text-[11.5px] bg-muted px-1.5 py-0.5 rounded">
                    {a.reference}
                  </code>
                </Link>
              </td>
              {showClient && (
                <td className="py-3 text-muted-foreground">{a.client_name ?? "—"}</td>
              )}
              <td className="py-3 text-muted-foreground">{a.matter}</td>
              <td className="py-3 text-muted-foreground text-[12.5px]">
                {caseWorkflowLabel(normalizeCaseWorkflowStatus(a.workflow_status))}
              </td>
              <td className="py-3 pr-4 text-muted-foreground text-[12.5px]">
                {formatDate(a.created_at)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
