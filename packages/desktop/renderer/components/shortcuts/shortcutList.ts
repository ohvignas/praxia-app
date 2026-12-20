/**
 * The real global keyboard shortcuts wired in {@link ./GlobalShortcuts.tsx}.
 *
 * Kept next to the handlers in GlobalShortcuts.tsx so the Réglages › Raccourcis
 * display stays in lock-step with the shortcuts that actually fire. When you add
 * or change a binding there, update this list too.
 */
export interface GlobalShortcutDescriptor {
  /** Human label shown in settings. */
  label: string;
  /** Key combo as display tokens, e.g. ["⌘", "K"]. */
  keys: readonly string[];
}

export const GLOBAL_SHORTCUTS: readonly GlobalShortcutDescriptor[] = [
  { label: "Ouvrir la palette de commandes", keys: ["⌘", "K"] },
  { label: "Ouvrir l'assistant Praxia", keys: ["⌘", "L"] },
  { label: "Aller aux affaires", keys: ["⌘", "N"] },
  { label: "Ouvrir les raccourcis", keys: ["⌘", "/"] },
  { label: "Fermer la palette", keys: ["Échap"] },
];
