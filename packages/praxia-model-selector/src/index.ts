// Public API du module @praxia/model-selector.

export {
  MODEL_CATALOG,
  approxContextPages,
  getModelBySlug,
  modelChoicesForTier,
  visibleModelCards,
} from "./catalog.js";
export type { ModelCard } from "./catalog.js";
export { detectHardware } from "./hardware-detector.js";
export { asMessages, OllamaClient, OllamaError } from "./ollama-client.js";
export type { ChatStreamEnd } from "./ollama-client.js";
export * from "./providers.js";
export * from "./online-models.js";
export * from "./provider-client.js";
export { NoModelAvailableError, selectModel } from "./selector.js";
export { resolveTier, resolveTierFromRamGb, tierDisplayName } from "./tier-resolver.js";
export type {
  HardwareInfo,
  LocalModel,
  TierModelChoices,
  OllamaChatOptions,
  OllamaChatResponse,
  OllamaMessage,
  SelectionContext,
  SelectionResult,
  Tier,
} from "./types.js";
