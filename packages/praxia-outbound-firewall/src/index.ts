// Public API du module @praxia/outbound-firewall.

export { decide } from "./policy.js";
export {
  DEFAULT_WHITELIST,
  extractHost,
  isHostWhitelisted,
  isLoopback,
  LEGAL_API_HOST,
} from "./whitelist.js";
export {
  AuditEmitter,
  FIREWALL_ALLOW_EVENT,
  FIREWALL_AUDIT_EVENT,
  SILENT_AUDIT_SINK,
} from "./audit.js";
export { install, isInstalled, uninstall } from "./node-wrapper.js";
export { attachToElectronSession, decideElectronRequest } from "./electron-wrapper.js";
export {
  PraxiaFirewallBlockedError,
  type AuditSink,
  type FirewallBlockedEvent,
  type FirewallConfig,
  type FirewallDecision,
  type OutboundRequest,
  type PolicyResult,
} from "./types.js";
