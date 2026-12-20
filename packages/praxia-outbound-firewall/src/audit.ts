// Sink d'audit par défaut — EventEmitter local. Plan 07 (Merkle chain) branchera
// son implémentation persistante en passant un AuditSink custom dans la config.
import { EventEmitter } from "node:events";

import type { AuditSink, FirewallBlockedEvent, OutboundRequest } from "./types.js";

export const FIREWALL_AUDIT_EVENT = "praxia-firewall:blocked" as const;
export const FIREWALL_ALLOW_EVENT = "praxia-firewall:allowed" as const;

/**
 * Sink AuditEmitter — émet des events Node.js sur lesquels on peut s'abonner.
 * Pratique en dev/test et tant que Plan 07 n'est pas en place.
 */
export class AuditEmitter extends EventEmitter implements AuditSink {
  onBlocked(event: FirewallBlockedEvent): void {
    this.emit(FIREWALL_AUDIT_EVENT, event);
  }

  onAllowed(request: OutboundRequest): void {
    this.emit(FIREWALL_ALLOW_EVENT, request);
  }
}

/**
 * Sink no-op — utilisé quand on ne veut pas de remontée audit (tests purs).
 */
export const SILENT_AUDIT_SINK: AuditSink = {
  onBlocked: () => {
    /* noop */
  },
};
