import { createContext, useContext } from "react";

/**
 * Portée de la surface agent courante : `caseId` du dossier ouvert, ou
 * `undefined` en portée cabinet.
 */
export const AgentScopeContext = createContext<string | undefined>(undefined);

export function useAgentScopeCaseId(): string | undefined {
  return useContext(AgentScopeContext);
}

/**
 * `jurisdictionId` de la surface englobante — défini UNIQUEMENT en portée
 * « bibliothèque juridique » (onglet Assistant de la Bibliothèque).
 */
export const AgentJurisdictionContext = createContext<string | undefined>(undefined);

export function useAgentScopeJurisdictionId(): string | undefined {
  return useContext(AgentJurisdictionContext);
}
