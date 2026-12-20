import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Card } from "@/components/ui/card";
import { Avatar } from "@/components/common/Avatar";
import { StatusBadge } from "@/components/common/StatusBadge";
import { CaseActionsMenu } from "@/components/cases/CaseActionsMenu";
import { EditCaseDialog, type EditCaseInitial } from "@/components/cases/EditCaseDialog";
import type { CaseFixture } from "@/lib/fixtures/cases";
import {
  CASE_WORKFLOW_COLUMNS,
  caseWorkflowLabel,
  normalizeCaseWorkflowStatus,
  type CaseWorkflowStatus,
} from "@/lib/cases/workflow-status";

export interface CasesTableProps {
  cases: readonly CaseFixture[];
}

export function CasesTable({ cases }: CasesTableProps) {
  const navigate = useNavigate();
  const [editing, setEditing] = useState<EditCaseInitial | null>(null);

  return (
    <Card className="p-0 overflow-hidden">
      <table className="w-full text-[13px]">
        <thead className="bg-muted/60 border-b border-border">
          <tr className="text-left text-[11.5px] font-medium text-muted-foreground uppercase tracking-wider">
            <th className="px-4 py-2.5 w-[40px]"></th>
            <th className="py-2.5">Client</th>
            <th className="py-2.5">Réf.</th>
            <th className="py-2.5">Matière</th>
            <th className="py-2.5">Étape</th>
            <th className="py-2.5 text-right pr-4">Pièces</th>
            <th className="py-2.5">Créée</th>
            <th className="py-2.5 w-[40px]"></th>
          </tr>
        </thead>
        <tbody>
          {cases.map((c) => (
            <tr
              key={c.ref}
              onClick={() => navigate(`/cases/${c.id}`)}
              className="border-b border-border last:border-b-0 cursor-pointer hover:bg-muted/60"
            >
              <td className="px-4 py-3">
                <Avatar initials={c.initials} tone={c.tone} />
              </td>
              <td className="py-3">
                <Link
                  to={`/cases/${c.id}`}
                  onClick={(e) => e.stopPropagation()}
                  className="font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
                >
                  {c.client}
                </Link>
              </td>
              <td className="py-3">
                <code className="font-mono text-[11.5px] whitespace-nowrap text-muted-foreground bg-muted px-1.5 py-0.5 rounded">
                  {c.ref}
                </code>
              </td>
              <td className="py-3 text-muted-foreground">{c.matter}</td>
              <td className="py-3">
                <CaseEtapeBadge status={c.workflow_status} />
              </td>
              <td className="py-3 pr-4 text-right tabular-nums text-foreground">
                {c.pieces}
              </td>
              <td className="py-3 text-muted-foreground text-[12.5px]">{c.updated}</td>
              <td className="py-3 pr-4" onClick={(e) => e.stopPropagation()}>
                <CaseActionsMenu
                  caseId={c.id}
                  onOpen={() => navigate(`/cases/${c.id}`)}
                  onEdit={() => setEditing({ id: c.id, ref: c.ref, client: c.client, client_id: c.client_id, matter: c.matter, jurisdiction: c.jurisdiction, client_role: c.client_role, opposing_party: c.opposing_party, opposing_counsel: c.opposing_counsel, court: c.court })}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {editing && (
        <EditCaseDialog
          open
          initial={editing}
          onClose={() => setEditing(null)}
          onSaved={() => setEditing(null)}
        />
      )}
    </Card>
  );
}

function CaseEtapeBadge({ status }: { status: CaseWorkflowStatus | undefined }) {
  const step = normalizeCaseWorkflowStatus(status);
  const col = CASE_WORKFLOW_COLUMNS.find((x) => x.id === step)
    ?? CASE_WORKFLOW_COLUMNS.find((x) => x.id === "active")!;
  const tone =
    step === "closed" ? "success" : step === "waiting" ? "warning" : step === "hearing" ? "info" : "muted";
  return (
    <StatusBadge tone={tone} icon={col.icon}>
      {caseWorkflowLabel(step)}
    </StatusBadge>
  );
}
