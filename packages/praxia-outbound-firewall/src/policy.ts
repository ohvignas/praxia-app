// Policy engine — décide allow/block d'une OutboundRequest selon :
//  1. Host loopback ? → toujours allow (sauf opt-out)
//  2. Host dans whitelist ? → sinon block_domain_not_whitelisted
//  3. Body contient PII (et scan activé) ? → block_pii_in_body
import { detectSync } from "@praxia/pii-detector";

import type { FirewallConfig, OutboundRequest, PolicyResult } from "./types.js";
import { extractHost, isHostWhitelisted, isLoopback } from "./whitelist.js";

export function decide(request: OutboundRequest, config: FirewallConfig): PolicyResult {
  const host = extractHost(request.url);
  if (!host) {
    return {
      decision: "block_domain_not_whitelisted",
      reason: `URL malformée: ${request.url}`,
    };
  }

  // 1. Loopback bypass
  if (config.allowLoopback !== false && isLoopback(host)) {
    return { decision: "allow", reason: `loopback (${host})` };
  }

  // 2. Whitelist domaine
  if (!isHostWhitelisted(host, config.whitelist)) {
    return {
      decision: "block_domain_not_whitelisted",
      reason: `${host} n'est pas dans la whitelist`,
    };
  }

  // 3. Scan PII du body (synchrone, regex only) si activé
  if (config.scanPii && request.body && request.body.trim().length > 0) {
    const { entities } = detectSync(request.body);
    if (entities.length > 0) {
      return {
        decision: "block_pii_in_body",
        reason: `${entities.length} PII détectée(s) dans le body (types: ${[
          ...new Set(entities.map((e) => e.type)),
        ].join(", ")})`,
        piiHits: entities,
      };
    }
  }

  return { decision: "allow", reason: `whitelist ok (${host})` };
}
