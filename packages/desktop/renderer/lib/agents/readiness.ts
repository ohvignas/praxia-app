import type { AgentGraph } from "./graph";

export interface AgentRunReadiness {
  canRun: boolean;
  reason: string | null;
}

export function getAgentRunReadiness(graph: AgentGraph): AgentRunReadiness {
  if (graph.nodes.length === 0) {
    return {
      canRun: false,
      reason: "Ajoutez au moins un module avant de tester cet agent.",
    };
  }

  return { canRun: true, reason: null };
}
