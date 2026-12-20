import type { AffairesViewMode } from "@/components/affaires/AffairesViewToggle";

const KEY = "praxia.affaires.view";

export function readAffairesView(): AffairesViewMode {
  try {
    const v = localStorage.getItem(KEY);
    return v === "kanban" ? "kanban" : "list";
  } catch {
    return "list";
  }
}

export function writeAffairesView(view: AffairesViewMode): void {
  try {
    localStorage.setItem(KEY, view);
  } catch {
    /* ignore */
  }
}
