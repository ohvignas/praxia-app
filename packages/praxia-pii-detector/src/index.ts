// Public API du module @praxia/pii-detector.

export {
  GLINER_LOAD_MARGIN_MS,
  GLINER_TIMEOUT_BASE_MS,
  GLINER_TIMEOUT_MAX_MS,
  GLINER_TIMEOUT_PER_WINDOW_MS,
  detect,
  detectSync,
  glinerReady,
  glinerTimeoutForWindows,
  GlinerUnavailableError,
  setGlinerDetector,
} from "./detector.js";
export type { GlinerDetectOptions, GlinerDetector, GlinerUnavailableReason } from "./detector.js";
export {
  countGlinerWindows,
  GlinerDecodeError,
  type GlinerDecodeReason,
  stripFormatChars,
} from "./gliner-span.js";
export { detectRegex } from "./regex-detector.js";
export { redact } from "./redact.js";
export type { RedactResult } from "./redact.js";
export { luhnCheck } from "./patterns/common.js";
export {
  GlinerDetectorImpl,
  createGlinerDetector,
  type GlinerDetectorOptions,
} from "./gliner-detector.js";
export {
  getCacheDir,
  GLINER_MANIFEST,
  GlinerModelIntegrityError,
  glinerModelInstalled,
  loadVerifiedGlinerModel,
  type GlinerIntegrityReason,
  type GlinerManifest,
  type GlinerManifestFile,
  type LoadVerifiedOptions,
} from "./model-loader.js";
export type {
  DetectionMethod,
  DetectionResult,
  DetectorOptions,
  PiiEntity,
  PiiType,
} from "./types.js";
export {
  createDetectionCache,
  createStreamRehydrator,
  type DetectionCache,
  maskingTimeoutFor,
  normalizeForPiiScan,
  PII_MASKING_TIMEOUT_BASE_MS,
  PII_MASKING_TIMEOUT_MAX_MS,
  PII_MASKING_TIMEOUT_PER_WINDOW_MS,
  PseudonymizationLeakError,
  PseudonymizationTimeoutError,
  pseudonymize,
  pseudonymizeMessages,
  rehydrate,
  type PseudonymizeManyResult,
  type PseudonymizeOptions,
  type PseudonymizeResult,
  type StreamRehydrator,
} from "./pseudonymize.js";
export {
  ensureGlinerModel,
  glinerFileUrl,
  GlinerDownloadError,
  type EnsureGlinerModelOptions,
  type GlinerDownloadProgress,
} from "./model-download.js";
export {
  decodeJsonTexts,
  type KeyCollision,
  MAX_JSON_DEPTH,
  unescapeJsonLenient,
  type DecodedJsonTexts,
} from "./json-leaves.js";
export {
  BATCH_SEPARATOR,
  entitiesForRange,
  GLINER_BATCH_MAX_CHARS,
  packBatches,
  type LeafBatch,
} from "./batch.js";
