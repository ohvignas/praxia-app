import { describe, expect, it } from "vitest";

import { egressRouting, type RoutingDecision, type RoutingReason } from "../../src/api/v1/audit-routing.js";

/**
 * Table de vérité complète du routage écrit à l'audit (valeur figée dans la chaîne et l'export) : ce qui est
 * réellement parti du Mac. Modèle en ligne = texte envoyé ; moteur web = requête nettoyée ; base juridique = termes.
 */
const TABLE: Array<[modelOnline: boolean, web: "duckduckgo" | "perplexity" | null, legalOnline: boolean, decision: RoutingDecision, reason: RoutingReason | null]> = [
  [false, null, false, "local", null],
  [false, null, true, "web_n1_legal_source", "legal-api"],
  [false, "duckduckgo", false, "web_n2_search_api", "duckduckgo"],
  [false, "duckduckgo", true, "web_n2_search_api", "duckduckgo+legal-api"],
  [false, "perplexity", false, "web_n2_search_api", "perplexity"],
  [false, "perplexity", true, "web_n2_search_api", "perplexity+legal-api"],
  [true, null, false, "online", "openrouter"],
  [true, null, true, "online", "openrouter+legal-api"],
  [true, "duckduckgo", false, "online", "openrouter+duckduckgo"],
  [true, "duckduckgo", true, "online", "openrouter+duckduckgo+legal-api"],
  [true, "perplexity", false, "online", "openrouter+perplexity"],
  [true, "perplexity", true, "online", "openrouter+perplexity+legal-api"],
];

describe("egressRouting : table de vérité", () => {
  it.each(TABLE)("modèle en ligne %s, web %s, base juridique %s → %s (%s)", (modelOnline, web, legalOnline, decision, reason) => {
    expect(egressRouting({ modelOnline, modelProvider: "openrouter", legalOnline, webEngine: web })).toEqual({
      routing_decision: decision,
      routing_reason: reason,
    });
  });

  // Proxy Premium : l'URL « locale » du backend est le proxy du desktop, qui envoie le texte (masqué) au
  // portail Praxia. Ce n'est pas « local » : c'est un modèle en ligne, raison `praxia-premium`.
  it.each([
    [null, false, "praxia-premium"],
    [null, true, "praxia-premium+legal-api"],
    ["duckduckgo", false, "praxia-premium+duckduckgo"],
    ["perplexity", true, "praxia-premium+perplexity+legal-api"],
  ] as const)("modèle Premium (portail), web %s, base juridique %s → online (%s)", (web, legalOnline, reason) => {
    expect(egressRouting({ modelOnline: false, modelPremium: true, legalOnline, webEngine: web })).toEqual({
      routing_decision: "online",
      routing_reason: reason,
    });
  });

  it("sans moteur web indiqué : comme aucun moteur web", () => {
    expect(egressRouting({ modelOnline: false, legalOnline: false })).toEqual({ routing_decision: "local", routing_reason: null });
  });

  it("fournisseur non indiqué : « unverified », jamais un fournisseur deviné", () => {
    expect(egressRouting({ modelOnline: true, legalOnline: false })).toEqual({ routing_decision: "online", routing_reason: "unverified" });
  });

  it("raison hors de l'union fermée : refusée à la compilation", () => {
    // @ts-expect-error -- ordre inversé : la base juridique vient toujours après le modèle et le moteur web.
    const wrong: RoutingReason = "legal-api+openrouter";
    expect(wrong).toBeTruthy();
  });
});
