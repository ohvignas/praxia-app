// Entrée BROWSER-SAFE de @praxia/model-selector : uniquement le catalogue et les
// helpers PURS (aucun import node:os / systeminformation / process). Le renderer
// Electron (sandboxé, bundle Vite) DOIT importer d'ici — importer l'index complet
// tire hardware-detector (Node) et crashe le renderer (« process is not defined »).
export {
  MODEL_CATALOG,
  approxContextPages,
  getModelBySlug,
  modelChoicesForTier,
  visibleModelCards,
} from "./catalog.js";
export type { ModelCard } from "./catalog.js";
export { resolveTier, resolveTierFromRamGb, tierDisplayName } from "./tier-resolver.js";
export type { LocalModel, Tier, TierModelChoices } from "./types.js";
// Fournisseurs en ligne (fiches, tables de modèles, appels minimaux) : purs, sûrs pour le renderer.
export * from "./providers.js";
export * from "./online-models.js";
export * from "./provider-client.js";
