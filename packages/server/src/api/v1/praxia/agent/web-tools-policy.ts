import type { OnlineProviderId, RemoteModel } from "@praxia/model-selector";
import { isAllowedProviderModel } from "../../../../llm/online-model-allowlist";

/**
 * Coupure des outils qui sortent sur le web (banc procès) : `PRAXIA_DISABLE_WEB_TOOLS=1` retire l'outil
 * `rechercher_web` et tous les outils MCP de l'agent, et refuse un modèle à recherche web intégrée. Sans la variable,
 * rien ne change.
 */
export function webToolsDisabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.PRAXIA_DISABLE_WEB_TOOLS?.trim() === "1";
}

/**
 * Modèle permis quand la recherche web est coupée : liste blanche par couple (fournisseur, modèle), jamais une liste
 * noire seule (passeraient `*-search-preview`, `*-deep-research`, `@preset/…`, `openrouter/auto`). Défaut : OpenRouter
 * (repli env de développement, liste de l'écran Réglages).
 */
export function modelAllowedWithoutWeb(
  modelId: string,
  providerId: OnlineProviderId = "openrouter",
  verified: readonly RemoteModel[] = [],
): boolean {
  return isAllowedProviderModel(providerId, modelId, verified);
}
