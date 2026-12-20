// N1 — connecteurs aux sources juridiques officielles.
//
// V1 : interface + stubs documentés. Les vraies API (Légifrance OAuth2,
// CanLII, EUR-Lex SPARQL) seront connectées progressivement après que
// nous aurons des clés d'API officielles.
import type { SearchHit } from "./types.js";

export interface LegalSourceConnector {
  /** Identifiant lisible : "legifrance" | "canlii" | "eur_lex" | "hudoc" | "soquij" | "juricaf" */
  id: string;
  /** Domaine principal de la source (doit être dans la whitelist firewall). */
  domain: string;
  /** Exécute la requête et retourne les hits. */
  search(query: string, limit?: number): Promise<readonly SearchHit[]>;
}

/**
 * Stub Légifrance — à brancher sur l'API officielle (https://api.piste.gouv.fr).
 * Pour V1 on retourne une liste vide + log un avertissement.
 */
export class LegifranceConnector implements LegalSourceConnector {
  public readonly id = "legifrance";
  public readonly domain = "legifrance.gouv.fr";

  // eslint-disable-next-line @typescript-eslint/require-await -- stub async pour compat future
  async search(_query: string, _limit = 10): Promise<readonly SearchHit[]> {
    // TODO Plan 12b : OAuth2 piste.gouv.fr → /v1/list/jorf endpoint.
    return [];
  }
}

/** Stub CanLII — à brancher sur https://api.canlii.org/v1/. */
export class CanLIIConnector implements LegalSourceConnector {
  public readonly id = "canlii";
  public readonly domain = "canlii.org";

  // eslint-disable-next-line @typescript-eslint/require-await -- stub async pour compat future
  async search(_query: string, _limit = 10): Promise<readonly SearchHit[]> {
    return [];
  }
}

/** Stub EUR-Lex — SPARQL endpoint https://publications.europa.eu/webapi/rdf/sparql. */
export class EurLexConnector implements LegalSourceConnector {
  public readonly id = "eur_lex";
  public readonly domain = "eur-lex.europa.eu";

  // eslint-disable-next-line @typescript-eslint/require-await -- stub async pour compat future
  async search(_query: string, _limit = 10): Promise<readonly SearchHit[]> {
    return [];
  }
}

/** Catalogue par défaut — les 3 connecteurs initiaux. */
export const DEFAULT_LEGAL_CONNECTORS: readonly LegalSourceConnector[] = [
  new LegifranceConnector(),
  new CanLIIConnector(),
  new EurLexConnector(),
];

/**
 * Cherche en parallèle sur tous les connecteurs et agrège les hits.
 * Les erreurs d'un connecteur sont swallowed (search continue sur les autres).
 */
export async function searchAllLegalSources(
  query: string,
  connectors: readonly LegalSourceConnector[] = DEFAULT_LEGAL_CONNECTORS,
): Promise<readonly SearchHit[]> {
  const results = await Promise.allSettled(connectors.map((c) => c.search(query)));
  const hits: SearchHit[] = [];
  for (const r of results) {
    if (r.status === "fulfilled") hits.push(...r.value);
  }
  return hits;
}
