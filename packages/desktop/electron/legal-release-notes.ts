// Helpers PURS pour la notification « nouvelle version de la bibliothèque » +
// changelog. Aucun import Electron → testables en isolation (node).

import { parseReleaseNotes as parseReleaseNotesStrict, type ReleaseNotes } from "@praxia/legal-knowledge";

export type { ReleaseNotes } from "@praxia/legal-knowledge";

/** Charge utile de l'événement `legal-pack:new-version` envoyé au renderer. */
export interface LibraryNewVersion {
  jurisdictionId: string;
  version: string;
  releaseNotes: ReleaseNotes | null;
}

/** URL publique des notes de version (servies comme le manifest, sans jeton). */
export function releaseNotesUrl(portalUrl: string, jurisdictionId: string, version: string): string {
  const base = portalUrl.replace(/\/+$/, "");
  return `${base}/packs/${encodeURIComponent(jurisdictionId)}/release-notes/${encodeURIComponent(version)}.json`;
}

/**
 * Décide si on notifie l'utilisateur d'une nouvelle version. Dédup par version :
 * on ne notifie qu'une fois par `targetVersion`. Gère gratuitement le cas
 * « app fermée à 8h » : la version reste non notifiée jusqu'au prochain check.
 */
export function shouldNotifyNewVersion(input: {
  targetVersion: string;
  lastNotifiedVersion: string | null;
  notifyEnabled: boolean;
}): boolean {
  return (
    input.notifyEnabled &&
    input.targetVersion.length > 0 &&
    input.targetVersion !== input.lastNotifiedVersion
  );
}

/** Parse fail-closed : renvoie null sur note absente/malformée. */
export function parseReleaseNotes(raw: unknown): ReleaseNotes | null {
  try {
    return parseReleaseNotesStrict(raw);
  } catch {
    return null;
  }
}
