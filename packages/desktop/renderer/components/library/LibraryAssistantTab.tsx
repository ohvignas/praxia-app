import { BookOpen } from "lucide-react";
import { BrandLogo } from "@/assets/brand/BrandLogo";
import { useAssistantInstructions } from "@assistant-ui/react";
import { useModels } from "@/hooks/useModels";
import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { aiLocationLabel } from "@/lib/ai-model-copy";
import { useStorageInfo } from "@/hooks/useStorageInfo";
import { useEffectiveContextLength } from "@/hooks/useEffectiveContextLength";
import { formatContextLabel } from "@/components/assistant-ui/context-label";
import { PraxiaAgentRuntime } from "@/components/agent/PraxiaAgentRuntime";
import { AgentThreadList } from "@/components/agent/AgentThreadList";
import { Thread } from "@/components/assistant-ui/thread";

/**
 * Onglet « Assistant » de la bibliothèque : chat Praxia scopé au pack juridique
 * (RAG via `jurisdictionId`, pas de `caseId`) avec l'HISTORIQUE des conversations
 * à gauche. Calque le pattern de `routes/case-detail/AssistantTab.tsx`
 * (`PraxiaAgentRuntime` + `AgentThreadList` + `Thread`). Remplace l'ancien
 * `LibraryAssistant` (chat seul, sans historique).
 */

/** Injecte le contexte « portée bibliothèque » dans le system prompt (forwardé au backend). */
function LibraryContext() {
  useAssistantInstructions(
    "Aucun dossier n'est ouvert : tu réponds depuis la bibliothèque juridique installée. " +
      "Fonde tes réponses de droit sur les sources de la bibliothèque juridique et cite la référence officielle.",
  );
  return null;
}

export interface LibraryAssistantTabProps {
  /** Juridiction du pack installé (scope du RAG juridique). */
  jurisdictionId: string;
}

export function LibraryAssistantTab({ jurisdictionId }: LibraryAssistantTabProps) {
  const models = useModels();
  const storage = useStorageInfo();
  const contextLength = useEffectiveContextLength();
  // Présence d'un modèle local (sans exposer son nom technique à l'avocat).
  const hasLocalModel =
    models.data.length > 0 && Boolean(storage.info?.modelId ?? storage.info?.modelName);
  const { status: aiStatus, providerName } = useAiModelSettings();
  // Taille de contexte réellement utilisée (en ligne : celle du serveur) ; rien si inconnue.
  const ctxLabel = formatContextLabel(contextLength) || null;

  return (
    <div className="flex h-full min-h-[640px] flex-col">
      <PraxiaAgentRuntime jurisdictionId={jurisdictionId}>
        <LibraryContext />
        <div className="flex h-full min-h-0 flex-1">
          {/* Rail historique — liste/switch/supprimer/épingler (même runtime). */}
          <div className="w-[220px] shrink-0 border-r border-border bg-muted/20">
            <AgentThreadList />
          </div>
          <div className="flex min-w-0 flex-1 flex-col">
            {/* En-tête : Praxia · portée bibliothèque · modèle. */}
            <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2.5">
              <BrandLogo variant="mark" decorative className="size-6" />
              <span className="text-sm font-semibold text-foreground">Praxia</span>
              <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground">
                <BookOpen size={11} strokeWidth={1.5} /> Bibliothèque juridique
              </span>
              {hasLocalModel || aiStatus === "online" ? (
                <span className="ml-auto text-xs text-muted-foreground">
                  {aiLocationLabel(aiStatus, providerName)}
                  {ctxLabel ? ` · ${ctxLabel}` : ""}
                </span>
              ) : null}
            </div>
            <Thread />
          </div>
        </div>
      </PraxiaAgentRuntime>
    </div>
  );
}
