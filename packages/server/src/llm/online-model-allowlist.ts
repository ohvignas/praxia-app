// Liste blanche des modèles en ligne, raisonnée par COUPLE (fournisseur, modèle) : un identifiant permis chez un
// fournisseur ne l'est pas chez un autre. Sources : table locale datée (fiche) ∪ modèles lus à l'API `/models` du
// fournisseur (rafraîchissement) ∪ modèles personnalisés retenus par l'utilisateur (`unverified`, non vérifiés par
// Praxia ; OpenRouter compris : zdr et data_collection restent imposés à chaque requête). Le masquage ne dépend pas du
// modèle. Un identifiant à recherche web intégrée ou à routage automatique n'est jamais permis.
import {
  isForbiddenOnlineModelId,
  staticModelsFor,
  type OnlineProviderId,
  type RemoteModel,
} from "@praxia/model-selector";

export function isAllowedProviderModel(
  providerId: OnlineProviderId,
  modelId: string,
  verified: readonly RemoteModel[] = [],
): boolean {
  const id = modelId.trim();
  if (isForbiddenOnlineModelId(id)) return false;
  if (staticModelsFor(providerId).models.some((m) => m.id === id)) return true;
  return verified.some((m) => m.id === id);
}

/** Modèle effectif : celui choisi s'il est permis, sinon null (fail-closed : aucun envoi, jamais de remplacement). */
export function resolveProviderModel(
  providerId: OnlineProviderId,
  modelId: string,
  verified: readonly RemoteModel[] = [],
): string | null {
  return isAllowedProviderModel(providerId, modelId, verified) ? modelId.trim() : null;
}
