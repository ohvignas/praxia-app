import type { LucideIcon } from "lucide-react";
import {
  Users,
  Lock,
  KeyRound,
  Bell,
  Building2,
  FileText,
  Sparkles,
  BookOpen,
  Database,
  Globe,
  Search,
  PanelLeft,
  Command,
  Settings,
  Megaphone,
} from "lucide-react";

// NOTE: The mockup uses id: "library" for Bibliothèque légale, but that
// collides with the standalone /library route. Renamed to "library-settings"
// throughout to keep URL segments unambiguous.

export type SettingsSectionId =
  | "profile"
  | "license"
  | "security"
  | "notifs"
  | "cabinet"
  | "members"
  | "billing"
  | "model"
  | "library-settings"
  | "storage"
  | "connected"
  | "web-search"
  | "appearance"
  | "shortcuts"
  | "release-notes"
  | "advanced";

export interface SettingsNavItemFixture {
  id: SettingsSectionId;
  label: string;
  icon: LucideIcon;
  badge?: string;
}

export interface SettingsNavGroupFixture {
  group: string;
  items: readonly SettingsNavItemFixture[];
}

export interface SettingsMetaFixture {
  group: string;
  title: string;
  description: string;
}

export const SETTINGS_NAV: readonly SettingsNavGroupFixture[] = [
  {
    group: "Compte",
    items: [
      { id: "profile",  label: "Profil",        icon: Users },
      { id: "license",  label: "Licence",       icon: KeyRound },
      { id: "security", label: "Sécurité",       icon: Lock },
      { id: "notifs",   label: "Notifications",  icon: Bell },
    ],
  },
  {
    group: "Cabinet",
    items: [
      { id: "cabinet",  label: "Cabinet",             icon: Building2 },
      { id: "members",  label: "Membres",             icon: Users },
      { id: "billing",  label: "Abonnement Praxia", icon: FileText },
    ],
  },
  {
    group: "Praxia",
    items: [
      { id: "model",            label: "Modèle IA",           icon: Sparkles },
      { id: "library-settings", label: "Bibliothèque légale", icon: BookOpen },
      { id: "storage",          label: "Stockage local",      icon: Database },
      { id: "connected",        label: "Comptes connectés",   icon: Globe },
      { id: "web-search",       label: "Recherche web",       icon: Search },
    ],
  },
  {
    group: "Système",
    items: [
      { id: "appearance",    label: "Apparence",          icon: PanelLeft },
      { id: "shortcuts",     label: "Raccourcis clavier", icon: Command },
      { id: "release-notes", label: "Nouveautés",         icon: Megaphone },
      { id: "advanced",      label: "Avancé",             icon: Settings },
    ],
  },
] as const;

export const SETTINGS_META: Record<SettingsSectionId, SettingsMetaFixture> = {
  profile:          { group: "Compte",  title: "Profil",                description: "Vos informations d'avocat, visibles sur les conclusions, mémoires et signatures de courriers." },
  license:          { group: "Compte",  title: "Licence",               description: "Activez votre licence Praxia pour débloquer le téléchargement et les mises à jour de la bibliothèque juridique." },
  security:         { group: "Compte",  title: "Sécurité",              description: "Mot de passe, second facteur, sessions et accès biométrique." },
  notifs:           { group: "Compte",  title: "Notifications",         description: "Quand Praxia vous alerte, par quel canal et à quelle fréquence." },
  cabinet:          { group: "Cabinet", title: "Cabinet",               description: "Informations légales et structurelles du cabinet. Visibles par tous les sièges." },
  members:          { group: "Cabinet", title: "Membres",               description: "Les confrères, collaborateurs et assistants du cabinet, et leurs rôles." },
  billing:          { group: "Cabinet", title: "Abonnement Praxia",  description: "Votre formule Praxia, les sièges utilisés et vos factures Praxia (pas les honoraires de vos clients)." },
  model:            { group: "Praxia",  title: "Modèle IA",             description: "Choisissez où tourne l'assistant : sur ce Mac ou avec un modèle en ligne (votre clé OpenRouter). Praxia Premium ajoute un cloud souverain." }, // affiché selon l'état réel : modelPageDescription()
  "library-settings": { group: "Praxia",  title: "Bibliothèque légale",   description: "Bibliothèque juridique en ligne : état du serveur, version servie et sources couvertes." },
  storage:          { group: "Praxia",  title: "Stockage local",        description: "Où Praxia range vos affaires et combien d'espace il occupe." },
  connected:        { group: "Praxia",  title: "Comptes connectés",     description: "Comptes email, Praxia Link et les outils que Praxia interroge en local." },
  "web-search":     { group: "Praxia",  title: "Recherche web",         description: "Choisissez le moteur de recherche web de l'agent." },
  appearance:       { group: "Système", title: "Apparence",             description: "Thème clair, sombre ou celui du système." },
  shortcuts:        { group: "Système", title: "Raccourcis clavier",    description: "Naviguer vite, écrire vite, défendre vite." },
  "release-notes":  { group: "Système", title: "Nouveautés",            description: "L'historique des versions de Praxia et ce qui a changé à chaque mise à jour." },
  advanced:         { group: "Système", title: "Avancé",                description: "Journaux, télémétrie, exports, mode développeur." },
};
