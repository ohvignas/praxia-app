import { Sparkles, BookOpen } from "lucide-react";
import { PraxiaAgentRuntime } from "@/components/agent/PraxiaAgentRuntime";
import { AgentThreadList } from "@/components/agent/AgentThreadList";
import { Thread } from "@/components/assistant-ui/thread";
import { useCabinetAssistantUi } from "@/lib/agent/cabinet-assistant-ui-store";

/** Corps agent Praxia — portée cabinet (panneau latéral global). */
export function CabinetAssistantContent() {
  const historyOpen = useCabinetAssistantUi((s) => s.historyOpen);

  return (
    <PraxiaAgentRuntime>
      <div className="flex h-full min-h-0 flex-col">
        {historyOpen ? (
          <div className="h-[40%] min-h-0 shrink-0 overflow-hidden border-b border-border bg-muted/50">
            <AgentThreadList />
          </div>
        ) : null}
        <div className="min-h-0 flex-1">
          <Thread />
        </div>
      </div>
    </PraxiaAgentRuntime>
  );
}
