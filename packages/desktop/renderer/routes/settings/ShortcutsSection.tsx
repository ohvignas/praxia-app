import { Card } from "@/components/ui/card";
import { Section2 } from "@/components/settings/Section2";
import { GLOBAL_SHORTCUTS } from "@/components/shortcuts/shortcutList";

export function ShortcutsSection() {
  // Real, app-wide shortcuts only — sourced from the same list the handlers use
  // (see components/shortcuts/globalShortcuts.ts). No fabricated bindings, no
  // inert "customize" button (remapping is not implemented yet).
  return (
    <Section2
      title="Raccourcis globaux"
      description="Disponibles partout dans Praxia."
    >
      <Card className="p-0 overflow-hidden">
        {GLOBAL_SHORTCUTS.map((s, i, arr) => (
          <div
            key={s.label}
            className={
              "px-5 py-3 flex items-center justify-between " +
              (i < arr.length - 1 ? "border-b border-border" : "")
            }
          >
            <span className="text-[13px] text-foreground">{s.label}</span>
            <div className="flex items-center gap-1">
              {s.keys.map((k, j) => (
                <kbd
                  key={j}
                  className="inline-flex items-center justify-center min-w-[26px] h-6 px-1.5 rounded border border-border bg-muted text-[11.5px] font-medium text-foreground"
                >
                  {k}
                </kbd>
              ))}
            </div>
          </div>
        ))}
      </Card>
    </Section2>
  );
}
