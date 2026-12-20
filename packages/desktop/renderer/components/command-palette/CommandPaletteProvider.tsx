import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { CommandPalette } from "./CommandPalette";
import { track } from "@/lib/telemetry";

interface CommandPaletteContextValue {
  isOpen: boolean;
  open: () => void;
  close: () => void;
  toggle: () => void;
}

const Ctx = createContext<CommandPaletteContextValue | undefined>(undefined);

export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => {
    setIsOpen(true);
    track("command_palette_opened");
  }, []);
  const close = useCallback(() => setIsOpen(false), []);
  const toggle = useCallback(() => setIsOpen((v) => !v), []);

  return (
    <Ctx.Provider value={{ isOpen, open, close, toggle }}>
      {children}
      <CommandPalette open={isOpen} onClose={close} />
    </Ctx.Provider>
  );
}

export function useCommandPalette(): CommandPaletteContextValue {
  const v = useContext(Ctx);
  if (!v) throw new Error("useCommandPalette must be used inside <CommandPaletteProvider>");
  return v;
}
