// Entrées de l'IPC praxia:choose-storage, PURES (testables) : main.ts n'en garde que l'appel.
// Le renderer dit seulement QUEL modèle a été choisi à l'accueil ; la taille vient de la liste des modèles du main
// (jamais d'un chiffre fourni par le renderer), puis l'espace exigé sort de computeStorageRequirement.
import type { ChatModelChoice } from "./storage-requirement";

export type StorageChoiceRequest = { chatModel: "online" } | { chatModel: "skipped" } | { chatModel: { modelId: string } };

const MODEL_ID = /^[A-Za-z0-9._:/-]{1,100}$/;

export function parseStorageChoiceRequest(raw: unknown): StorageChoiceRequest | null {
  if (raw === null || typeof raw !== "object") return null;
  const chatModel = (raw as { chatModel?: unknown }).chatModel;
  if (chatModel === "online") return { chatModel: "online" };
  if (chatModel === "skipped") return { chatModel: "skipped" };
  if (chatModel !== null && typeof chatModel === "object") {
    const modelId = (chatModel as { modelId?: unknown }).modelId;
    if (typeof modelId === "string" && MODEL_ID.test(modelId)) return { chatModel: { modelId } };
  }
  return null;
}

/** Requête absente (Réglages) ou modèle inconnu : modèle de conversation effectif du main (`fallbackSizeBytes`). */
export function chatModelChoiceFromRequest(
  req: StorageChoiceRequest | null,
  sizeOfModel: (id: string) => number | null,
  fallbackSizeBytes: number,
): ChatModelChoice {
  if (req?.chatModel === "online") return { kind: "online" };
  if (req?.chatModel === "skipped") return { kind: "skipped" };
  const id = req ? req.chatModel.modelId : null;
  const size = id === null ? null : sizeOfModel(id);
  return { kind: "local", sizeBytes: size ?? fallbackSizeBytes };
}

/**
 * Données d'essai : l'emplacement déjà choisi ne se change pas, et un premier choix doit rester dans la copie
 * (`profileRefusal`, de devProfileStorageRefusal). Le renderer désactive aussi le bouton ; ce contrôle reste la règle.
 */
export function trialModeRefusal(o: {
  trialMode: boolean;
  alreadyConfigured: boolean;
  profileRefusal: string | null;
}): { code: "trial-profile"; reason: string } | null {
  if (!o.trialMode) return null;
  if (o.alreadyConfigured) {
    return { code: "trial-profile", reason: "mode d'essai : l'emplacement des données d'essai ne se change pas" };
  }
  return o.profileRefusal === null ? null : { code: "trial-profile", reason: o.profileRefusal };
}
