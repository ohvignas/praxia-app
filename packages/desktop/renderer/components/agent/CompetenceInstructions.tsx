import { useEffect } from "react";
import { useAssistantInstructions } from "@assistant-ui/react";
import { useCapabilities } from "@/lib/agent/capabilities-store";
import { competenceById, competenceInstruction } from "@/lib/agent/competences";

/**
 * Injecte les instructions de la compétence sélectionnée dans le system prompt,
 * comme ModeInstructions. Plusieurs `useAssistantInstructions` s'additionnent.
 *
 * Une compétence ACTIVE aussi ses capacités (ex : Veille → recherche web). On
 * applique ses flags quand la compétence change, sans écraser un toggle manuel
 * non lié (on n'active que ce qui est demandé, on ne désactive rien).
 */
export function CompetenceInstructions() {
  const competenceId = useCapabilities((s) => s.competenceId);
  useAssistantInstructions(
    competenceInstruction(competenceId) || "Aucune compétence spécifique active.",
  );

  useEffect(() => {
    const c = competenceById(competenceId);
    if (!c) return;
    const st = useCapabilities.getState();
    if (c.capabilities.webSearch && !st.webSearch) st.toggle("webSearch");
    if (c.capabilities.deepResearch && !st.deepResearch) st.toggle("deepResearch");
  }, [competenceId]);

  return null;
}
