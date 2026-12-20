import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { useStorageInfo } from "@/hooks/useStorageInfo";
import { effectiveContextLength } from "@/lib/agent/context-usage";

/** Fenêtre de contexte réellement utilisée par l'assistant (jauge, en-têtes) ; undefined = inconnue. */
export function useEffectiveContextLength(): number | undefined {
  const { status, data } = useAiModelSettings();
  const local = useStorageInfo().info?.contextLength;
  return effectiveContextLength(status, { online: data?.contextWindow, local });
}
