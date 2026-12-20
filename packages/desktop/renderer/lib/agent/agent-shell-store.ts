import { create } from "zustand";

export interface AgentSlotRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface AgentSurfaceEntry {
  runtimeMounted: boolean;
  visible: boolean;
  slotRect: AgentSlotRect | null;
}

export const AGENT_SURFACE = {
  library: "library",
  cabinet: "cabinet",
  case: (caseId: string): `case:${string}` => `case:${caseId}`,
} as const;

export type AgentSurfaceKey = typeof AGENT_SURFACE.library | typeof AGENT_SURFACE.cabinet | `case:${string}`;

function defaultEntry(): AgentSurfaceEntry {
  return { runtimeMounted: false, visible: false, slotRect: null };
}

function withSurface(
  surfaces: Record<string, AgentSurfaceEntry>,
  key: AgentSurfaceKey,
  patch: Partial<AgentSurfaceEntry>,
): Record<string, AgentSurfaceEntry> {
  const current = surfaces[key] ?? defaultEntry();
  return { ...surfaces, [key]: { ...current, ...patch } };
}

interface AgentShellState {
  surfaces: Record<string, AgentSurfaceEntry>;
  markRuntimeMounted: (key: AgentSurfaceKey) => void;
  setVisible: (key: AgentSurfaceKey, visible: boolean) => void;
  setSlotRect: (key: AgentSurfaceKey, rect: AgentSlotRect | null) => void;
  clearSurfaceVisibility: (key: AgentSurfaceKey) => void;
  reset: () => void;
}

export const useAgentShell = create<AgentShellState>((set) => ({
  surfaces: {},
  markRuntimeMounted: (key) =>
    set((s) => ({
      surfaces: withSurface(s.surfaces, key, { runtimeMounted: true }),
    })),
  setVisible: (key, visible) =>
    set((s) => ({
      surfaces: withSurface(s.surfaces, key, { visible }),
    })),
  setSlotRect: (key, slotRect) =>
    set((s) => ({
      surfaces: withSurface(s.surfaces, key, { slotRect }),
    })),
  clearSurfaceVisibility: (key) =>
    set((s) => ({
      surfaces: withSurface(s.surfaces, key, { visible: false, slotRect: null }),
    })),
  reset: () => set({ surfaces: {} }),
}));

export function getAgentSurface(key: AgentSurfaceKey): AgentSurfaceEntry {
  return useAgentShell.getState().surfaces[key] ?? defaultEntry();
}

export function listMountedCaseIds(surfaces: Record<string, AgentSurfaceEntry>): string[] {
  return Object.entries(surfaces)
    .filter(([key, entry]) => key.startsWith("case:") && entry.runtimeMounted)
    .map(([key]) => key.slice("case:".length));
}
