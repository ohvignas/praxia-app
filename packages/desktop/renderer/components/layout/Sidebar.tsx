import { Plus, PanelLeft } from "lucide-react";
import { isCaseOpen } from "@/lib/cases/workflow-status";
import { NavLink, useNavigate } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { NAV_ITEMS } from "@/lib/nav";
import { useCases } from "@/hooks/useCases";
import { useModels } from "@/hooks/useModels";
import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { modelStatusTitle, sidebarModelLabel } from "@/lib/ai-model-copy";
import { useState } from "react";

// Ancres de la visite guidée (GuidedTour) sur les entrées de navigation.
const TOUR_IDS: Record<string, string> = {
  cases: "dossiers",
  library: "bibliotheque",
  messages: "messages",
  settings: "reglages",
};

export function Sidebar() {
  const [collapsed, setCollapsed] = useState(false);
  const navigate = useNavigate();
  const { data: cases } = useCases();
  const models = useModels();
  const { online, status: aiStatus, providerName } = useAiModelSettings();

  // Nombre d'affaires en cours (les clôturées ne comptent pas) ; pas de badge à zéro.
  const openCount = cases.filter(isCaseOpen).length;
  const casesBadge = openCount > 0 ? String(openCount) : undefined;
  const badgeFor = (id: string): string | undefined =>
    id === "cases" ? casesBadge : undefined;

  // Most recent cases (the list is already returned recency-first by the API).
  const recentCases = cases.slice(0, 4);

  // Pas de nom technique de modèle exposé à l'avocat ; libellé selon l'état réel du réglage.
  const modelLabel = sidebarModelLabel(aiStatus);

  // Honest status dot: green ONLY when the backend reports at least one model
  // (same availability rule as AssistantTab). Loading/none/error → neutral gray,
  // never a fake "online" green.
  const modelAvailable = online || models.data.length > 0;
  const statusDotClass = modelAvailable ? "bg-emerald-500" : "bg-muted-foreground/40";
  const statusTitle = modelAvailable
    ? modelLabel
    : modelStatusTitle(aiStatus, { available: false, loading: models.loading }, providerName);

  if (collapsed) {
    return (
      <aside className="flex w-[56px] shrink-0 flex-col border-r border-border bg-muted/50">
        <div className="flex flex-col items-center gap-1.5 p-2 pb-1.5">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setCollapsed(false)}
            aria-label="Déplier la barre latérale"
            title="Déplier la barre latérale"
          >
            <PanelLeft size={15} strokeWidth={1.5} />
          </Button>
          <Button
            variant="outline"
            size="icon"
            title="Nouvelle affaire"
            aria-label="Nouvelle affaire"
            data-tour-id="nouveau-dossier"
            onClick={() => navigate("/cases/new")}
          >
            <Plus size={15} strokeWidth={2} />
          </Button>
        </div>
        <div className="flex flex-1 flex-col gap-0.5 overflow-hidden px-2 pt-2">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const badge = badgeFor(item.id);
            return (
              <NavLink
                key={item.id}
                to={item.to}
                data-tour-id={TOUR_IDS[item.id]}
                title={item.label + (badge ? " (" + badge + ")" : "")}
                className={({ isActive }) =>
                  "relative grid size-9 place-items-center rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring " +
                  (isActive
                    ? "bg-foreground/[0.08] text-foreground"
                    : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground")
                }
              >
                <Icon size={15} strokeWidth={1.5} />
                {badge && (
                  <span className="absolute right-0.5 top-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-xs font-semibold tabular-nums text-primary-foreground">
                    {badge}
                  </span>
                )}
              </NavLink>
            );
          })}
          {recentCases.length > 0 && (
            <div className="mx-2 my-2 h-px bg-border" />
          )}
          {recentCases.slice(0, 3).map((c) => {
            const label = (c.title ?? c.client) + " · " + c.ref;
            return (
              <button
                key={c.id}
                title={label}
                aria-label={label}
                onClick={() => navigate(`/cases/${c.id}`)}
                className="grid size-9 place-items-center rounded-md bg-muted text-xs font-semibold text-foreground hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
              >
                {c.initials}
              </button>
            );
          })}
        </div>
        <div className="flex justify-center border-t border-border p-2">
          <span
            className={`size-2 rounded-full ${statusDotClass}`}
            title={statusTitle}
            aria-label={statusTitle}
          />
        </div>
      </aside>
    );
  }

  return (
    <aside className="flex w-[244px] shrink-0 flex-col border-r border-border bg-muted/50">
      <div className="flex items-center gap-2 p-3 pb-2">
        <Button
          variant="outline"
          className="flex-1"
          aria-label="Nouvelle affaire"
          data-tour-id="nouveau-dossier"
          onClick={() => navigate("/cases/new")}
        >
          <Plus size={14} strokeWidth={2} />
          Nouvelle affaire
        </Button>
        <Button
          variant="outline"
          size="icon"
          onClick={() => setCollapsed(true)}
          aria-label="Replier la barre latérale"
          title="Replier la barre latérale"
        >
          <PanelLeft size={14} strokeWidth={1.5} />
        </Button>
      </div>

      <div className="flex-1 overflow-hidden px-2">
        <div className="px-2 pb-1.5 pt-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Navigation
        </div>
        <nav className="flex flex-col gap-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const badge = badgeFor(item.id);
            return (
              <NavLink
                key={item.id}
                to={item.to}
                data-tour-id={TOUR_IDS[item.id]}
                className={({ isActive }) =>
                  "inline-flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring " +
                  (isActive
                    ? "bg-foreground/[0.06] font-medium text-foreground"
                    : "text-muted-foreground hover:bg-foreground/[0.04]")
                }
              >
                <Icon size={14} strokeWidth={1.5} />
                <span className="flex-1 text-left">{item.label}</span>
                {badge && (
                  <span className="text-xs font-medium tabular-nums text-muted-foreground">
                    {badge}
                  </span>
                )}
              </NavLink>
            );
          })}
        </nav>

        <div className="flex items-center justify-between px-2 pb-1.5 pt-5 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          <span>Affaires récentes</span>
          <Plus size={11} strokeWidth={2} />
        </div>
        <nav className="flex flex-col gap-0.5">
          {recentCases.length === 0 ? (
            <p className="px-2 py-1.5 text-[12px] text-muted-foreground">
              Aucune affaire récente
            </p>
          ) : (
            recentCases.map((c) => {
              const label = (c.title ?? c.client) + " · " + c.ref;
              return (
                <button
                  key={c.id}
                  aria-label={label}
                  onClick={() => navigate(`/cases/${c.id}`)}
                  className="inline-flex h-7 items-center gap-2 rounded-md px-2 text-[12.5px] text-muted-foreground hover:bg-foreground/[0.04] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
                >
                  <span className="size-1.5 shrink-0 rounded-full bg-muted-foreground/40" />
                  <span className="flex-1 truncate text-left">{c.title ?? c.client}</span>
                </button>
              );
            })
          )}
        </nav>
      </div>

      {/* Footer */}
      <div className="border-t border-border p-2.5">
        <div className="flex items-center gap-2 px-1.5 py-1.5 text-[11.5px] text-muted-foreground">
          <span className={`size-1.5 rounded-full ${statusDotClass}`} title={statusTitle} aria-label={statusTitle} />
          <span>{modelLabel}</span>
        </div>
      </div>
    </aside>
  );
}
