import { useMemo } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useKeyboardShortcut } from "@/hooks/useKeyboardShortcut";
import { useCommandPalette } from "@/components/command-palette/CommandPaletteProvider";

export function GlobalShortcuts(): null {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const palette = useCommandPalette();

  const bindings = useMemo(() => [
    {
      key: "k",
      meta: true,
      handler: (ev: KeyboardEvent) => { ev.preventDefault(); palette.toggle(); },
    },
    {
      key: "l",
      meta: true,
      handler: (ev: KeyboardEvent) => { ev.preventDefault(); navigate("/assistant", { replace: pathname === "/assistant" }); },
    },
    {
      key: "n",
      meta: true,
      handler: (ev: KeyboardEvent) => { ev.preventDefault(); navigate("/cases"); },
    },
    {
      key: "/",
      meta: true,
      handler: (ev: KeyboardEvent) => { ev.preventDefault(); navigate("/settings/shortcuts"); },
    },
    {
      key: "Escape",
      ignoreInEditable: false,
      handler: (_ev: KeyboardEvent) => {
        if (palette.isOpen) palette.close();
      },
    },
  ], [navigate, pathname, palette]);

  useKeyboardShortcut(bindings);
  return null;
}
