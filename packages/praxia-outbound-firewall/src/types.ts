// Types publics du module @praxia/outbound-firewall.

import type { PiiEntity } from "@praxia/pii-detector";

/** Décision du firewall pour une requête sortante. */
export type FirewallDecision =
  | "allow"
  | "block_domain_not_whitelisted"
  | "block_pii_in_body"
  | "require_confirmation";

/** Requête sortante interceptée — capture minimale, agnostique du transport. */
export interface OutboundRequest {
  /** URL complète (avec protocole, host, path, query). */
  url: string;
  /** Méthode HTTP (GET / POST / etc.). */
  method?: string;
  /** Corps de la requête (si applicable). String pour analyse PII. */
  body?: string | undefined;
  /** Origine logique de la requête (utile pour debug/audit). */
  source?: string;
}

/** Résultat d'évaluation par le policy engine. */
export interface PolicyResult {
  decision: FirewallDecision;
  reason: string;
  /** Si décision = block_pii_in_body, liste des entités détectées (utile audit). */
  piiHits?: readonly PiiEntity[];
}

/** Événement émis quand la décision est de bloquer une requête. */
export interface FirewallBlockedEvent {
  request: OutboundRequest;
  result: PolicyResult;
  blockedAt: Date;
}

/** Sink d'audit — Plan 07 (Merkle chain) branchera son implémentation ici. */
export interface AuditSink {
  onBlocked(event: FirewallBlockedEvent): void;
  onAllowed?(request: OutboundRequest): void;
}

/** Erreur typée levée quand une requête est bloquée par le firewall. */
export class PraxiaFirewallBlockedError extends Error {
  public readonly request: OutboundRequest;
  public readonly result: PolicyResult;

  constructor(request: OutboundRequest, result: PolicyResult) {
    super(`[praxia-firewall] ${result.decision}: ${result.reason}`);
    this.name = "PraxiaFirewallBlockedError";
    this.request = request;
    this.result = result;
  }
}

/** Configuration utilisée par le policy engine et le wrapper. */
export interface FirewallConfig {
  /** Liste exacte des domaines autorisés (pas de wildcard implicite). */
  whitelist: readonly string[];
  /** Si `true`, scanne le body avec @praxia/pii-detector et bloque si PII détectées. */
  scanPii?: boolean;
  /** Domaines qui ne sont jamais bloqués (localhost, 127.0.0.1, ::1). Défaut : oui. */
  allowLoopback?: boolean;
  /** Sink optionnel pour l'audit log. */
  auditSink?: AuditSink;
}
