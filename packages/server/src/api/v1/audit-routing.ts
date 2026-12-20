/**
 * Routage écrit à l'audit d'après ce qui est réellement parti du Mac. La valeur est figée dans la chaîne d'audit et
 * reprise par l'export :
 * - `online` : texte envoyé à un modèle en ligne (raison = id du fournisseur — `mistral`, `openrouter`… — ou
 *   `praxia-premium` quand le chat « local » est relayé au portail Praxia par le proxy Premium du desktop, suivie du
 *   moteur web et de `legal-api` s'ils ont aussi été interrogés ; `unverified` = hôte du repli env sans fiche) ;
 * - `web_n2_search_api` : modèle local, mais une requête nettoyée est partie vers un moteur de recherche web (raison
 *   `duckduckgo` ou `perplexity`, plus `+legal-api` si la base juridique a aussi été interrogée) ;
 * - `web_n1_legal_source` : modèle local, seule la base juridique a reçu des termes juridiques (raison `legal-api`) ;
 * - `local` : rien n'est parti.
 */
import type { OnlineProviderRef } from "@praxia/model-selector";

export type WebSearchEngine = "duckduckgo" | "perplexity";

type LegalSuffix = "" | "+legal-api";

/** Modèle en ligne : fournisseur (fiche, ou `unverified`) ou portail Praxia (proxy Premium du desktop). */
export type OnlineModelProvider = OnlineProviderRef | "praxia-premium";

/** Raisons possibles (union fermée) : le modèle en ligne, puis le moteur web, puis `legal-api`, dans cet ordre. */
export type RoutingReason =
  | `${OnlineModelProvider}${"" | `+${WebSearchEngine}`}${LegalSuffix}`
  | `${WebSearchEngine}${LegalSuffix}`
  | "legal-api";

export type RoutingDecision = "local" | "online" | "web_n1_legal_source" | "web_n2_search_api";

export interface EgressRouting {
  routing_decision: RoutingDecision;
  routing_reason: RoutingReason | null;
}

export function egressRouting(sent: {
  modelOnline: boolean;
  /** Fournisseur du modèle en ligne (fiche) ; absent : « unverified » (jamais un fournisseur deviné). */
  modelProvider?: OnlineProviderRef | null;
  /** Chat « local » relayé au portail Premium (le proxy du desktop envoie le texte masqué). */
  modelPremium?: boolean;
  legalOnline: boolean;
  webEngine?: WebSearchEngine | null;
}): EgressRouting {
  const web = sent.webEngine ?? null;
  // L'ordre des morceaux suit `RoutingReason` (table de vérité dans tests/api/audit-routing.test.ts).
  const reason = (parts: Array<string | null | false>): RoutingReason =>
    parts.filter((p): p is string => typeof p === "string").join("+") as RoutingReason;
  if (sent.modelOnline) {
    return {
      routing_decision: "online",
      routing_reason: reason([sent.modelProvider ?? "unverified", web, sent.legalOnline && "legal-api"]),
    };
  }
  if (sent.modelPremium) {
    return { routing_decision: "online", routing_reason: reason(["praxia-premium", web, sent.legalOnline && "legal-api"]) };
  }
  if (web) return { routing_decision: "web_n2_search_api", routing_reason: reason([web, sent.legalOnline && "legal-api"]) };
  if (sent.legalOnline) return { routing_decision: "web_n1_legal_source", routing_reason: "legal-api" };
  return { routing_decision: "local", routing_reason: null };
}
