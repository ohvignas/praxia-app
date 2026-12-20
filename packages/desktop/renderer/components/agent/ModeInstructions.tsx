import { useAssistantInstructions } from "@assistant-ui/react";
import { modeInstructionFor, useComposerPrefs } from "@/lib/agent/composer-prefs";
import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { useStorageInfo } from "@/hooks/useStorageInfo";

/**
 * Injecte le style de réponse choisi (Concis / Standard / Approfondi) dans le
 * system prompt, comme CaseContext. Plusieurs `useAssistantInstructions`
 * s'additionnent : ceci s'ajoute au contexte du dossier courant.
 * `/no_think` n'est envoyé qu'aux modèles qwen locaux (cf. modeInstructionFor).
 */
export function ModeInstructions() {
  const mode = useComposerPrefs((s) => s.mode);
  const { online } = useAiModelSettings();
  const localModelId = useStorageInfo().info?.modelId;
  useAssistantInstructions(modeInstructionFor(mode, { online, localModelId }) || "Style de réponse : standard.");
  return null;
}
