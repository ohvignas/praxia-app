import { useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";

export interface HeaderPopoverProps {
  label: string;
  triggerClassName?: string;
  trigger: (open: boolean) => ReactNode;
  /** Largeur du panneau (classe Tailwind). Défaut : `w-64`. */
  widthClassName?: string;
  children: ReactNode;
}

export function HeaderPopover({ label, triggerClassName, trigger, widthClassName = "w-64", children }: HeaderPopoverProps) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const { pathname } = useLocation();

  // Changer de page referme le panneau.
  useEffect(() => {
    setOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!open) return;
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      setOpen(false);
      triggerRef.current?.focus();
    }
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={ref} className="relative">
      <button
        ref={triggerRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => setOpen((v) => !v)}
        className={triggerClassName ?? "grid size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"}
      >
        {trigger(open)}
      </button>
      {open && (
        <div
          role="dialog"
          aria-label={label}
          className={`absolute right-0 z-30 mt-1 ${widthClassName} overflow-hidden rounded-md border border-border bg-card shadow-lg`}
        >
          {children}
        </div>
      )}
    </div>
  );
}
