import { useContext } from "react";
import { AliaContext } from "./AliaProvider";
import type { AliaContextValue } from "./AliaProvider";

export function useAlia(): AliaContextValue {
  const ctx = useContext(AliaContext);
  if (!ctx) {
    throw new Error("useAlia must be used within an AliaProvider");
  }
  return ctx;
}
