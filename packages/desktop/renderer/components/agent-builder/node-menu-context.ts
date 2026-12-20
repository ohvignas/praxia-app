// Shared channel so a node's "⋯" button (rendered deep inside React Flow) can ask
// the canvas route to open the contextual menu, without threading callbacks through
// node `data` (which would churn React Flow re-renders).
import { createContext, useContext } from "react";

export interface NodeMenuApi {
  open: (nodeId: string, x: number, y: number) => void;
  /** Exécute ce module seul (avec sa chaîne amont). */
  runNode: (nodeId: string) => void;
}

export const NodeMenuContext = createContext<NodeMenuApi | null>(null);

export function useNodeMenu(): NodeMenuApi | null {
  return useContext(NodeMenuContext);
}
