import { useState } from "react";
import type { KeyboardEvent } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  Search, LayoutDashboard, Folder, ContactRound, BookOpen, Sparkles, Settings, FilePlus, UserPlus, FileText,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useAlia } from "@/components/alia/useAlia";
import { useCases } from "@/hooks/useCases";
import { usePieceSearch } from "@/hooks/usePieceSearch";

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
}

interface PaletteOption {
  id: string;
  group: "Actions" | "Affaires" | "Dans les pièces" | "Praxia";
  icon: LucideIcon;
  /** Nom accessible de l'option. */
  label: string;
  /** Texte secondaire visible (référence, extrait). */
  detail?: string;
  mono?: boolean;
  onSelect: () => void;
}

/** Extrait de recherche -> passage à surligner dans le lecteur (sans « … », sur une ligne). */
function passageOf(excerpt: string): string {
  return excerpt.replace(/…/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
}

export function CommandPalette({ open, onClose }: CommandPaletteProps) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const alia = useAlia();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const cases = useCases();
  const pieces = usePieceSearch(open ? query : "");

  if (!open) return null;

  const q = query.trim().toLowerCase();

  function go(path: string) {
    onClose();
    setQuery("");
    navigate(path);
  }

  // Déjà sur /assistant : on remplace l'entrée d'historique au lieu d'empiler un doublon.
  const openAssistant = () => navigate("/assistant", { replace: pathname === "/assistant" });

  const allActions: PaletteOption[] = [
    { id: "new-case",   group: "Actions", icon: FilePlus,        label: "Nouvelle affaire",         onSelect: () => go("/cases/new") },
    { id: "new-client", group: "Actions", icon: UserPlus,        label: "Nouveau client",           onSelect: () => go("/clients/new") },
    { id: "dash",       group: "Actions", icon: LayoutDashboard, label: "Aller au tableau de bord", onSelect: () => go("/dashboard") },
    { id: "cases",      group: "Actions", icon: Folder,          label: "Aller aux affaires",       onSelect: () => go("/cases") },
    { id: "clients",    group: "Actions", icon: ContactRound,    label: "Aller aux clients",        onSelect: () => go("/clients") },
    { id: "lib",        group: "Actions", icon: BookOpen,        label: "Aller à la bibliothèque",  onSelect: () => go("/library") },
    { id: "alia",       group: "Actions", icon: Sparkles,        label: "Ouvrir Praxia",            onSelect: () => { onClose(); setQuery(""); openAssistant(); } },
    { id: "settings",   group: "Actions", icon: Settings,        label: "Ouvrir les réglages",      onSelect: () => go("/settings/profile") },
  ];
  const actions = allActions.filter((a) => a.label.toLowerCase().includes(q));

  const caseOptions: PaletteOption[] = q === ""
    ? []
    : cases.data
        .filter((c) => [c.client, c.ref, c.matter, c.title ?? ""].some((f) => f.toLowerCase().includes(q)))
        .slice(0, 6)
        .map((c) => ({
          id: `case-${c.id}`, group: "Affaires" as const, icon: Folder, label: c.client, detail: c.ref, mono: true,
          onSelect: () => go(`/cases/${c.id}`),
        }));

  const pieceOptions: PaletteOption[] = pieces.hits.map((h) => ({
    id: `piece-${h.caseId}-${h.documentId}`,
    group: "Dans les pièces" as const,
    icon: FileText,
    label: `${h.sourceLabel} · ${h.caseReference}`,
    detail: h.excerpt,
    onSelect: () => go(`/cases/${h.caseId}/pieces/${h.documentId}?passage=${encodeURIComponent(passageOf(h.excerpt))}`),
  }));

  const found = [...actions, ...caseOptions, ...pieceOptions];
  const fallback: PaletteOption[] = q !== "" && found.length === 0 && !pieces.loading && !pieces.unavailable
    ? [{
        id: "ask", group: "Praxia", icon: Sparkles, label: `Demander à Praxia : « ${query.trim()} »`,
        onSelect: () => { const draft = query.trim(); onClose(); setQuery(""); alia.setDraft(draft); openAssistant(); },
      }]
    : [];
  const options = [...found, ...fallback];
  const activeIndex = Math.min(active, Math.max(options.length - 1, 0));

  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive(Math.min(activeIndex + 1, options.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive(Math.max(activeIndex - 1, 0)); }
    else if (e.key === "Enter") { options[activeIndex]?.onSelect(); }
  }

  const rows: Array<{ header: string } | { option: PaletteOption; index: number }> = [];
  options.forEach((option, index) => {
    if (index === 0 || options[index - 1]?.group !== option.group) rows.push({ header: option.group });
    rows.push({ option, index });
  });

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Recherche universelle"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-6 pt-[15vh]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-[560px] overflow-hidden rounded-xl border border-border bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-border px-3.5">
          <Search size={15} strokeWidth={1.5} className="text-muted-foreground" aria-hidden="true" />
          <input
            autoFocus
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-palette-list"
            aria-activedescendant={options[activeIndex] ? `palette-opt-${options[activeIndex].id}` : undefined}
            placeholder="Rechercher une action, une affaire, un mot dans vos pièces…"
            value={query}
            onChange={(e) => { setQuery(e.target.value); setActive(0); }}
            onKeyDown={onKeyDown}
            aria-label="Recherche universelle"
            className="h-12 flex-1 bg-transparent text-[13.5px] text-foreground placeholder:text-muted-foreground focus:outline-none"
          />
          <kbd className="hidden h-6 items-center justify-center rounded border border-border bg-muted px-1.5 text-[10.5px] font-medium text-muted-foreground md:inline-flex">
            Esc
          </kbd>
        </div>
        <div aria-live="polite" className="sr-only">
          {found.length} résultat{found.length > 1 ? "s" : ""}
        </div>
        <ul id="command-palette-list" role="listbox" aria-label="Résultats" className="max-h-[60vh] overflow-y-auto py-2">
          {rows.map((row) =>
            "header" in row ? (
              <li key={`h-${row.header}`} role="presentation"
                className="px-4 pt-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                {row.header}
              </li>
            ) : (
              <li
                key={row.option.id}
                id={`palette-opt-${row.option.id}`}
                role="option"
                aria-labelledby={`palette-opt-${row.option.id}-label`}
                aria-describedby={row.option.detail !== undefined ? `palette-opt-${row.option.id}-detail` : undefined}
                aria-selected={row.index === activeIndex}
                onClick={row.option.onSelect}
                className={`flex w-full cursor-pointer items-start gap-2.5 px-4 py-2 text-left text-[13px] text-foreground hover:bg-muted ${
                  row.index === activeIndex ? "bg-muted" : ""
                }`}
              >
                <row.option.icon size={14} strokeWidth={1.5} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span id={`palette-opt-${row.option.id}-label`} className="block truncate">{row.option.label}</span>
                  {row.option.detail !== undefined && row.option.group === "Dans les pièces" ? (
                    <span id={`palette-opt-${row.option.id}-detail`} className="line-clamp-2 text-[12px] text-muted-foreground">{row.option.detail}</span>
                  ) : null}
                </span>
                {row.option.detail !== undefined && row.option.group !== "Dans les pièces" ? (
                  <span id={`palette-opt-${row.option.id}-detail`} className={`ml-auto text-[11px] text-muted-foreground ${row.option.mono ? "font-mono" : ""}`}>
                    {row.option.detail}
                  </span>
                ) : null}
              </li>
            ),
          )}
          {pieces.unavailable && (
            <li role="presentation" className="px-4 py-2 text-[12px] text-muted-foreground">
              Recherche dans les pièces indisponible pour le moment.
            </li>
          )}
          {pieces.loading && (
            <li role="presentation" className="px-4 py-2 text-[12px] text-muted-foreground">Recherche dans vos pièces…</li>
          )}
        </ul>
      </div>
    </div>
  );
}
