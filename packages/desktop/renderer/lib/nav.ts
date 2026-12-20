import {
  Folder,
  FileText,
  BookOpen,
  Inbox,
  Users,
  ContactRound,
  CalendarDays,
  Settings,
  Sparkles,
  type LucideIcon,
} from "lucide-react";

export interface NavItem {
  to: string;
  id: string;
  label: string;
  icon: LucideIcon;
}

// Badges are derived from live data in the Sidebar (e.g. the "Dossiers" count),
// never hardcoded here.
export const NAV_ITEMS: readonly NavItem[] = [
  { to: "/dashboard", id: "dashboard", label: "Tableau de bord", icon: Folder },
  { to: "/assistant", id: "assistant", label: "Assistant", icon: Sparkles },
  { to: "/cases", id: "cases", label: "Affaires", icon: FileText },
  { to: "/agenda", id: "agenda", label: "Agenda", icon: CalendarDays },
  { to: "/clients", id: "clients", label: "Clients", icon: ContactRound },
  { to: "/library", id: "library", label: "Bibliothèque", icon: BookOpen },
  { to: "/messages", id: "messages", label: "Messages", icon: Inbox },
  { to: "/team", id: "team", label: "Assistants IA", icon: Users },
  { to: "/settings", id: "settings", label: "Réglages", icon: Settings },
];
