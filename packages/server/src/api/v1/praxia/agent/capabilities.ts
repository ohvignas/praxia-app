/** Capacités du composer transmises par le client dans `body.capabilities`. */
export interface AgentCapabilities {
  webSearch: boolean;
  deepResearch: boolean;
  agentId: string | null;
  competenceId: string | null;
}

/**
 * Lecture DÉFENSIVE des capacités envoyées par le client (entrée non fiable).
 * Tout type invalide retombe sur false/null. Les gates des phases suivantes
 * (recherche web, recherche approfondie, agent, compétence) consomment ce résultat.
 */
export function readCapabilities(raw: unknown): AgentCapabilities {
  const c = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    webSearch: c.webSearch === true,
    deepResearch: c.deepResearch === true,
    agentId: typeof c.agentId === "string" ? c.agentId : null,
    competenceId: typeof c.competenceId === "string" ? c.competenceId : null,
  };
}
