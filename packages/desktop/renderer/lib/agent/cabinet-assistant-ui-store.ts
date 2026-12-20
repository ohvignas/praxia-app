import { create } from "zustand";

interface CabinetAssistantUiState {
  historyOpen: boolean;
  setHistoryOpen: (open: boolean) => void;
  toggleHistory: () => void;
}

export const useCabinetAssistantUi = create<CabinetAssistantUiState>((set) => ({
  historyOpen: false,
  setHistoryOpen: (open) => set({ historyOpen: open }),
  toggleHistory: () => set((s) => ({ historyOpen: !s.historyOpen })),
}));
