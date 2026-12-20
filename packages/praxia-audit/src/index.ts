// Public API du module @praxia/audit.

export { AuditLogger, type PrismaClientLike } from "./audit-logger.js";
export {
  GENESIS_PREV_HASH,
  canonicalJson,
  chainEntries,
  computeEntryHash,
} from "./merkle-chain.js";
export { verifyChain } from "./verify-chain.js";
export {
  exportCsv,
  exportSyndicResponse,
  type ExportPeriod,
  type SyndicExport,
} from "./exporter.js";
export type {
  AuditActionType,
  AuditEntryInput,
  AuditHashable,
  AuditLogRow,
  AuditStatus,
  RoutingDecision,
  Sensitivity,
  VerifyResult,
} from "./types.js";
export * as Timestamping from "./timestamping/index.js";
