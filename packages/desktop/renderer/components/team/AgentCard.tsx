import { Bot, MoreHorizontal, Plus, Play, Pause, Pencil } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { StatusBadge } from "@/components/common/StatusBadge";
import type { AgentFixture } from "@/lib/fixtures/team";
import { formatPercent } from "../../../electron/format-units";

const STATUS_MAP = {
  active: { tone: "success" as const, icon: Play, label: "Actif" },
  paused: { tone: "warning" as const, icon: Pause, label: "En pause" },
  draft: { tone: "muted" as const, icon: Pencil, label: "Brouillon" },
};

function toneClass(tone: AgentFixture["tone"]): string {
  switch (tone) {
    case "primary":
      return "bg-primary text-primary-foreground";
    case "blue":
      return "bg-blue-500/10 text-blue-600 dark:text-blue-400";
    case "emerald":
      return "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400";
    case "amber":
      return "bg-amber-500/10 text-amber-600 dark:text-amber-400";
    default:
      return "bg-rose-500/10 text-rose-600 dark:text-rose-400";
  }
}

export function AgentCard({ agent }: { agent: AgentFixture }) {
  const s = STATUS_MAP[agent.status];
  const navigate = useNavigate();
  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Ouvrir l'agent ${agent.name}`}
      className="rounded-xl border border-border bg-card hover:border-muted-foreground/40 transition-colors cursor-pointer flex flex-col"
      onClick={() => navigate(`/agent-builder/${agent.id}`)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") navigate(`/agent-builder/${agent.id}`);
      }}
    >
      <div className="px-5 py-4 flex items-start gap-3">
        <span
          className={
            "size-10 rounded-xl grid place-items-center shrink-0 " +
            toneClass(agent.tone)
          }
        >
          <Bot size={20} strokeWidth={1.5} />
        </span>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 mb-0.5">
            <h2 className="text-[15px] font-semibold text-foreground leading-tight">
              {agent.name}
            </h2>
            <StatusBadge tone={s.tone} icon={s.icon}>
              {s.label}
            </StatusBadge>
          </div>
          <p className="text-[12px] text-muted-foreground">{agent.role}</p>
        </div>
        <button
          type="button"
          aria-label="Options de l'agent"
          className="size-8 grid place-items-center rounded-md text-muted-foreground hover:bg-muted"
          onClick={(e) => e.stopPropagation()}
        >
          <MoreHorizontal size={14} strokeWidth={1.5} />
        </button>
      </div>

      <div className="px-5 pb-3">
        <p className="text-[12.5px] text-muted-foreground leading-relaxed">
          {agent.description}
        </p>
      </div>

      <div className="px-5 pb-4">
        <div className="flex items-center gap-1.5 flex-wrap">
          {agent.tools.map((t, i) => {
            const TIcon = t.icon;
            return (
              <span
                key={i}
                className="inline-flex items-center gap-1.5 h-6 px-2 rounded-md border border-border bg-muted text-[11px] text-foreground"
              >
                <TIcon size={11} strokeWidth={1.5} className="text-muted-foreground" />
                {t.label}
              </span>
            );
          })}
          <button
            type="button"
            aria-label="Ajouter un outil"
            className="inline-flex items-center justify-center size-6 rounded-md border border-dashed border-border text-muted-foreground hover:border-muted-foreground/40 hover:text-foreground"
            onClick={(e) => e.stopPropagation()}
          >
            <Plus size={11} strokeWidth={1.5} />
          </button>
        </div>
      </div>

      <div className="px-5 py-3 border-t border-border mt-auto grid grid-cols-3 gap-3 text-[11.5px]">
        <div>
          <p className="text-muted-foreground">Déclencheur</p>
          <p className="text-foreground font-medium leading-tight mt-0.5">
            {agent.schedule}
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Exécutions</p>
          <p className="text-foreground font-medium tabular-nums leading-tight mt-0.5">
            {agent.runs}
            <span className="text-muted-foreground font-normal ml-1">
              · {agent.lastRun}
            </span>
          </p>
        </div>
        <div>
          <p className="text-muted-foreground">Réussite</p>
          <p className="text-foreground font-medium tabular-nums leading-tight mt-0.5">
            {formatPercent(agent.success)}
          </p>
        </div>
      </div>
    </div>
  );
}
