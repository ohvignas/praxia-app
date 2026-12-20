import { create } from "zustand";

export interface CapabilityFlags { webSearch: boolean; deepResearch: boolean; }
interface CapabilitiesState extends CapabilityFlags {
  agentId: string | null;       // agent du builder sélectionné (Phase 4)
  competenceId: string | null;  // compétence sélectionnée (Phase 5)
  toggle: (k: keyof CapabilityFlags) => void;
  setAgent: (id: string | null) => void;
  setCompetence: (id: string | null) => void;
  reset: () => void;
  /** Objet transmis au backend dans body.capabilities (réactif via Resolvable). */
  forRequest: () => CapabilityFlags & { agentId: string | null; competenceId: string | null };
}
export const useCapabilities = create<CapabilitiesState>((set, get) => ({
  webSearch: false, deepResearch: false, agentId: null, competenceId: null,
  toggle: (k) => set((s) => ({ [k]: !s[k] }) as Partial<CapabilitiesState>),
  setAgent: (agentId) => set({ agentId }),
  setCompetence: (competenceId) => set({ competenceId }),
  reset: () => set({ webSearch: false, deepResearch: false, agentId: null, competenceId: null }),
  forRequest: () => { const s = get(); return { webSearch: s.webSearch, deepResearch: s.deepResearch, agentId: s.agentId, competenceId: s.competenceId }; },
}));
