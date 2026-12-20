import { Check } from "lucide-react";
import { Section2 } from "@/components/settings/Section2";
import { useTheme, type Theme } from "@/components/theme/ThemeProvider";

// Fixed (theme-independent) swatch colors: these thumbnails must always depict
// light vs dark regardless of the active theme, so they use the fixed neutral
// palette rather than theme-aware tokens.
const THEMES = [
  { id: "light",  label: "Clair",   bg: "bg-white",                                    fg: "bg-neutral-300" },
  { id: "dark",   label: "Sombre",  bg: "bg-neutral-900",                              fg: "bg-neutral-600" },
  { id: "system", label: "Système", bg: "bg-gradient-to-br from-white to-neutral-900", fg: "bg-neutral-500" },
] as const satisfies readonly { id: Theme; label: string; bg: string; fg: string }[];

export function AppearanceSection() {
  const { theme, setTheme } = useTheme();

  return (
    <>
      {/* ── Thème ── */}
      <Section2 title="Thème">
        <div className="grid grid-cols-3 gap-3">
          {THEMES.map((t) => {
            const active = theme === t.id;
            return (
              <button
                key={t.id}
                type="button"
                aria-label={`Thème ${t.label}`}
                aria-pressed={active}
                onClick={() => setTheme(t.id)}
                className={
                  "rounded-xl border bg-card p-3 flex flex-col gap-2 transition-colors " +
                  (active
                    ? "border-primary ring-2 ring-ring/30 dark:ring-ring/30"
                    : "border-border hover:border-muted-foreground/40")
                }
              >
                <div className={"h-20 rounded-md " + t.bg + " relative overflow-hidden"}>
                  <span className={"absolute top-2 left-2 w-1/3 h-2 rounded " + t.fg} />
                  <span
                    className={"absolute top-5 left-2 w-2/3 h-1.5 rounded " + t.fg + " opacity-60"}
                  />
                  <span
                    className={
                      "absolute bottom-3 left-2 right-2 h-6 rounded " + t.fg + " opacity-40"
                    }
                  />
                </div>
                <div className="flex items-center justify-between text-[12.5px]">
                  <span className={active ? "font-medium text-foreground" : "text-foreground"}>
                    {t.label}
                  </span>
                  {active && <Check size={13} strokeWidth={1.5} className="text-foreground" />}
                </div>
              </button>
            );
          })}
        </div>
      </Section2>

    </>
  );
}
