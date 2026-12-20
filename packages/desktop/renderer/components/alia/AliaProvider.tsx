import { createContext, useState } from "react";
import type { ReactNode } from "react";

export interface AliaState {
  /** Texte à pré-remplir dans le champ de la page Assistant (consommé une fois). */
  draft: string | null;
  /** Demande d'ouvrir un fil NEUF à la prochaine arrivée sur la page Assistant (consommée une fois). */
  newThreadRequested: boolean;
}

export interface AliaContextValue extends AliaState {
  setDraft: (draft: string) => void;
  clearDraft: () => void;
  requestNewThread: () => void;
  clearNewThreadRequest: () => void;
}

const AliaContext = createContext<AliaContextValue | null>(null);

export function AliaProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AliaState>({ draft: null, newThreadRequested: false });

  const setDraft = (draft: string) => setState((s) => ({ ...s, draft }));

  const clearDraft = () => setState((s) => ({ ...s, draft: null }));

  const requestNewThread = () => setState((s) => ({ ...s, newThreadRequested: true }));

  const clearNewThreadRequest = () => setState((s) => ({ ...s, newThreadRequested: false }));

  return (
    <AliaContext.Provider value={{ ...state, setDraft, clearDraft, requestNewThread, clearNewThreadRequest }}>
      {children}
    </AliaContext.Provider>
  );
}

export { AliaContext };
