/**
 * CaseAssistantSurface — agent Praxia scopé au dossier courant.
 *
 * IMPORTANT : cette surface est rendue et GARDÉE MONTÉE par `CaseDetailRoute`
 * (masquée en CSS hors de l'onglet Assistant), pas via une route enfant
 * `<Outlet/>`. Raison : le runtime assistant-ui (`PraxiaAgentRuntime`) et son
 * stream en cours ne doivent PAS être détruits au changement d'onglet — sinon la
 * conversation en cours est perdue / dupliquée (cf. plan 2026-06-23).
 */

import { useParams } from "react-router-dom";
import { formatPieceCount } from "@/lib/format-piece-count";
import { FolderOpen, FileStack } from "lucide-react";
import { BrandLogo } from "@/assets/brand/BrandLogo";
import { useModels } from "@/hooks/useModels";
import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { aiLocationLabel } from "@/lib/ai-model-copy";
import { useStorageInfo } from "@/hooks/useStorageInfo";
import { useEffectiveContextLength } from "@/hooks/useEffectiveContextLength";
import { formatContextLabel } from "@/components/assistant-ui/context-label";
import { useCaseDocuments } from "@/hooks/useCaseDocuments";
import { useCaseDetail } from "@/hooks/useCaseDetail";
import { useClientDetail } from "@/hooks/useClientDetail";
import { caseWorkflowLabel, normalizeCaseWorkflowStatus } from "@/lib/cases/workflow-status";
import { PraxiaAgentRuntime } from "@/components/agent/PraxiaAgentRuntime";
import { CaseContext } from "@/components/agent/CaseContext";
import { AgentThreadList } from "@/components/agent/AgentThreadList";
import { Thread } from "@/components/assistant-ui/thread";

export function CaseAssistantSurface({ caseId: caseIdProp }: { caseId?: string } = {}) {
  const { id: routeCaseId } = useParams<{ id: string }>();
  const caseId = caseIdProp ?? routeCaseId;
  const models = useModels();
  const storage = useStorageInfo();
  const contextLength = useEffectiveContextLength();
  // Présence d'un modèle local (sans exposer son nom technique à l'avocat).
  const hasLocalModel =
    models.data.length > 0 && Boolean(storage.info?.modelId ?? storage.info?.modelName);
  const { status: aiStatus, providerName } = useAiModelSettings();
  // Taille de contexte réellement utilisée (en ligne : celle du serveur) ; rien si inconnue.
  const ctxLabel = formatContextLabel(contextLength) || null;
  const docs = useCaseDocuments(caseId);
  const docCount = docs.data.length;
  const caseDetail = useCaseDetail(caseId);
  const case_ = caseDetail.data;
  const clientDetail = useClientDetail(case_?.client_id ?? undefined);
  const clientRow = clientDetail.data?.client;
  const clientDetailProp = clientRow
    ? {
        kind: clientRow.kind ?? "person",
        contact: clientRow.contact ?? null,
        phone: clientRow.phone,
        email: clientRow.emails[0] ?? null,
        city: clientRow.city ?? null,
        notes: clientRow.notes,
      }
    : null;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b border-border px-4 py-2.5 shrink-0">
        <BrandLogo variant="mark" decorative className="size-6" />
        <span className="text-sm font-semibold text-foreground">Praxia</span>
        <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground">
          <FolderOpen size={11} strokeWidth={1.5} /> Ce dossier
        </span>
        <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
          <FileStack size={11} strokeWidth={1.5} /> {formatPieceCount(docCount)}
        </span>
        {hasLocalModel || aiStatus === "online" ? (
          <span className="ml-auto text-xs text-muted-foreground">
            {aiLocationLabel(aiStatus, providerName)}
            {ctxLabel ? ` · ${ctxLabel}` : ""}
          </span>
        ) : null}
      </div>

      <div className="flex-1 min-h-0">
        <PraxiaAgentRuntime {...(caseId ? { caseId } : {})}>
          <div className="flex h-full min-h-0">
            {/* Rail historique — liste/switch/supprimer/épingler (même runtime). */}
            <div className="w-[300px] shrink-0 border-r border-border bg-muted/20">
              <AgentThreadList />
            </div>
            <div className="flex min-w-0 flex-1 flex-col">
              {case_ ? (
                <CaseContext
                  reference={case_.reference}
                  clientName={case_.client_name}
                  matter={case_.matter}
                  stageLabel={caseWorkflowLabel(normalizeCaseWorkflowStatus(case_.workflow_status))}
                  pieceNames={docs.data.map((d) => d.name)}
                  piecesCount={docCount}
                  clientDetail={clientDetailProp}
                />
              ) : null}
              <Thread />
            </div>
          </div>
        </PraxiaAgentRuntime>
      </div>
    </div>
  );
}
