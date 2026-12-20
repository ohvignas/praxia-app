import { useEffect, useState } from "react";
import { ApiError } from "@/lib/api/client";
import type { ModelDto } from "@/lib/api/models";
import { useModels } from "./useModels";
import { useAiModelSettings } from "./useAiModelSettings";

// Le moteur local peut démarrer après l'ouverture du chat : on relit la liste jusqu'à ce qu'un modèle apparaisse.
const RETRY_MS = 3000;
// Un démarrage à froid répond 503 un moment : « injoignable » seulement sans succès après ce délai.
export const UNREACHABLE_GRACE_MS = 60_000;

export type AssistantNotReadyReason = "starting" | "model_missing" | "unreachable";

export interface AssistantReadiness {
  ready: boolean;
  reason: AssistantNotReadyReason | null;
}

/** Texte du bandeau au-dessus de la saisie quand l'assistant n'est pas prêt. */
export const ASSISTANT_NOT_READY_MESSAGE: Record<AssistantNotReadyReason, string> = {
  starting: "L'assistant démarre… Vous pourrez poser votre question dans quelques instants.",
  unreachable: "L'assistant ne s'est pas lancé. Quittez puis rouvrez Praxia.",
  model_missing: "L'assistant n'est pas encore installé sur ce Mac. Ouvrez Réglages › Modèle IA.",
};

// Modèles de recherche (pas de conversation) : même heuristique que la page Modèle IA.
const isSearchModel = (id: string): boolean => /bge|embed|nomic|minilm/i.test(id);
const noChatModel = (data: readonly ModelDto[]): boolean => !data.some((m) => !isSearchModel(m.id));

/**
 * L'assistant peut-il répondre ? Dérivé de la liste des modèles installés :
 * chargement → `starting` ; 503 → `starting` pendant le délai de grâce, puis `unreachable` ;
 * aucun modèle de conversation → `model_missing`. Toute autre erreur (réseau)
 * ne bloque pas la saisie : on ne peut pas affirmer que l'assistant est absent.
 * Mode « modèle en ligne » (clé OpenRouter enregistrée) : prêt sans modèle de conversation local.
 */
export function useAssistantReadiness(): AssistantReadiness {
  // On relit tant qu'aucun modèle de conversation n'est installé (le modèle de recherche seul ne suffit pas).
  const { online } = useAiModelSettings();
  const { data, loading, error } = useModels({
    retryMs: RETRY_MS,
    retryWhile: (d) => !online && noChatModel(d),
  });
  const [graceOver, setGraceOver] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setGraceOver(true), UNREACHABLE_GRACE_MS);
    return () => clearTimeout(timer);
  }, []);
  if (online) return { ready: true, reason: null };
  if (loading) return { ready: false, reason: "starting" };
  if (error instanceof ApiError && error.status === 503) {
    return { ready: false, reason: graceOver ? "unreachable" : "starting" };
  }
  if (error) return { ready: true, reason: null };
  if (noChatModel(data)) return { ready: false, reason: "model_missing" };
  return { ready: true, reason: null };
}
