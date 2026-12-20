import { useState } from "react";
import { useOutletContext } from "react-router-dom";
import { PageContainer } from "@/components/common/PageContainer";
import { AffairesSection } from "@/components/affaires/AffairesSection";
import { NewCaseDialog } from "@/components/cases/NewCaseDialog";
import { normalizeCaseWorkflowStatus } from "@/lib/cases/workflow-status";
import type { ClientDetailOutletContext } from "../ClientDetailRoute";

export function ClientAffairesTab() {
  const { detail, reload } = useOutletContext<ClientDetailOutletContext>();
  const [open, setOpen] = useState(false);
  const affaireItems = detail.affaires.map((a) => ({
    id: a.id,
    reference: a.reference,
    matter: a.matter,
    workflow_status: normalizeCaseWorkflowStatus(a.workflow_status),
    created_at: a.created_at,
  }));

  return (
    <PageContainer>
      <AffairesSection
        affaires={affaireItems}
        onNewAffaire={() => setOpen(true)}
        onReload={reload}
      />
      <NewCaseDialog
        open={open}
        defaultClientId={detail.client.id}
        defaultClientName={detail.client.name}
        onClose={() => setOpen(false)}
        onCreated={reload}
      />
    </PageContainer>
  );
}
