// Pseudonymiseur du chat Premium : l'implémentation vit dans @praxia/pii-detector
// (`pseudonymize.ts`), partagée avec le backend (mode en ligne OpenRouter, T12).
// Le flag `PRAXIA_PREMIUM_REQUIRE_GLINER` (strict sauf "0") y est lu à chaque appel.
export {
  PseudonymizationLeakError,
  pseudonymize,
  pseudonymizeMessages,
  rehydrate,
  type PseudonymizeManyResult,
  type PseudonymizeOptions,
  type PseudonymizeResult,
} from "@praxia/pii-detector";
