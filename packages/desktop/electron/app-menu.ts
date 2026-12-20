import { Menu, type MenuItemConstructorOptions } from "electron";

import { openExternalSafely } from "./external-links";

export interface AppMenuOptions {
  appName: string;
  isMac: boolean;
  /** Optional: called when the user picks Help → FAQ Praxia. */
  onOpenDocs?: () => void;
  /** Mode sonde (main.ts, probeDir !== null) : Help → Documentation n'ouvre rien. */
  probe?: boolean;
}

export function buildAppMenuTemplate(options: AppMenuOptions): MenuItemConstructorOptions[] {
  const { appName, isMac } = options;
  const template: MenuItemConstructorOptions[] = [];

  if (isMac) {
    template.push({
      label: appName,
      submenu: [
        { role: "about", label: `À propos de ${appName}` },
        { type: "separator" },
        { role: "hide", label: `Masquer ${appName}` },
        { role: "hideOthers", label: "Masquer les autres" },
        { role: "unhide", label: "Tout afficher" },
        { type: "separator" },
        { role: "quit", label: `Quitter ${appName}` },
      ],
    });
  }

  // Édition
  template.push({
    label: "Édition",
    submenu: [
      { role: "undo", label: "Annuler" },
      { role: "redo", label: "Rétablir" },
      { type: "separator" },
      { role: "cut", label: "Couper" },
      { role: "copy", label: "Copier" },
      { role: "paste", label: "Coller" },
      { role: "selectAll", label: "Tout sélectionner" },
    ],
  });

  // Affichage
  template.push({
    label: "Affichage",
    submenu: [
      { role: "reload", label: "Recharger" },
      { role: "forceReload", label: "Forcer le rechargement" },
      ...(process.env.NODE_ENV === "development" || !isMac
        ? [{ role: "toggleDevTools" as const, label: "Outils de développement" }]
        : []),
      { type: "separator" },
      { role: "resetZoom", label: "Taille réelle" },
      { role: "zoomIn", label: "Agrandir" },
      { role: "zoomOut", label: "Réduire" },
      { type: "separator" },
      { role: "togglefullscreen", label: "Plein écran" },
    ],
  });

  // Fenêtre
  template.push({
    label: "Fenêtre",
    submenu: [
      { role: "minimize", label: "Réduire" },
      { role: "zoom", label: "Zoom" },
      ...(isMac
        ? [{ type: "separator" as const }, { role: "front" as const, label: "Tout ramener au premier plan" }]
        : [{ role: "close" as const, label: "Fermer" }]),
    ],
  });

  // Aide
  template.push({
    label: "Aide",
    role: "help",
    submenu: [
      {
        label: "FAQ Praxia",
        click: () => {
          if (options.probe) return;
          if (options.onOpenDocs) options.onOpenDocs();
          // Pas de page de documentation dédiée sur le portail au 2026-11-25 : FAQ de la page d'accueil (répond 200).
          else void openExternalSafely("https://praxia.illith.com/#faq").catch(() => undefined);
        },
      },
    ],
  });

  return template;
}

export function applyAppMenu(options: AppMenuOptions): void {
  const template = buildAppMenuTemplate(options);
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
