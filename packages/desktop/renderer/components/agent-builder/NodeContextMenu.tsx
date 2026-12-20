// n8n-style contextual menu for a canvas node. Positioned at (x, y); closes on
// outside click or Escape. Items carry an optional keyboard-shortcut chip.
import { useEffect, useRef } from "react";

export interface MenuItem {
  label: string;
  shortcut?: string;
  onClick: () => void;
  destructive?: boolean;
  disabled?: boolean;
}
export type MenuEntry = MenuItem | "separator";

export function NodeContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuEntry[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onDown = (e: MouseEvent) => { if (ref.current && !ref.current.contains(e.target as Node)) onClose(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("keydown", onKey); };
  }, [onClose]);

  // Keep the menu inside the viewport.
  const left = Math.min(x, window.innerWidth - 240);
  const top = Math.min(y, window.innerHeight - items.length * 36 - 16);

  return (
    <div
      ref={ref}
      role="menu"
      className="fixed z-50 min-w-[220px] rounded-lg border border-border bg-card shadow-lg py-1"
      style={{ left, top }}
    >
      {items.map((it, i) =>
        it === "separator" ? (
          <div key={`sep-${i}`} className="my-1 h-px bg-border" />
        ) : (
          <button
            key={it.label}
            type="button"
            role="menuitem"
            disabled={it.disabled}
            onClick={() => { it.onClick(); onClose(); }}
            className={
              "w-full px-3 py-1.5 flex items-center justify-between gap-6 text-left text-[13px] disabled:opacity-40 disabled:cursor-not-allowed " +
              (it.destructive ? "text-destructive hover:bg-destructive/10" : "text-foreground hover:bg-muted")
            }
          >
            <span>{it.label}</span>
            {it.shortcut && <span className="text-[11px] tabular-nums text-muted-foreground">{it.shortcut}</span>}
          </button>
        ),
      )}
    </div>
  );
}
