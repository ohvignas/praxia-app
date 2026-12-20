import { useCallback, useEffect, useState } from "react";

import type { LibraryNewVersion, ReleaseNotes } from "../praxia-bridge.d";

/**
 * État du bandeau « nouvelle version de la bibliothèque » sur l'écran Bibliothèque.
 *
 * - `legal-pack:new-version` (riche, avec changelog) alimente le bandeau.
 * - fallback `legal-pack:update-available` : si la version arrive sans notes, on
 *   charge le changelog à la demande via `getLibraryReleaseNotes`.
 * - `legal-pack:open-changelog` (clic notif OS) déplie le détail.
 * - le rejet (`dismiss`) est persisté côté main → pas de ré-affichage de la même
 *   version.
 *
 * En dev navigateur / jsdom (pont absent), aucune souscription : `visible=false`.
 */
export function useLibraryUpdate() {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const [version, setVersion] = useState<string | null>(null);
  const [releaseNotes, setReleaseNotes] = useState<ReleaseNotes | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [dismissedVersion, setDismissedVersion] = useState<string | null>(null);

  // Version de bandeau déjà fermée (pour ne pas la ré-afficher au montage).
  useEffect(() => {
    let active = true;
    bridge
      ?.getLegalKnowledgeStatus?.()
      .then((status) => {
        if (active) setDismissedVersion(status.dismissedBannerVersion ?? null);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bridge]);

  useEffect(() => {
    if (!bridge?.onLibraryNewVersion) return;
    return bridge.onLibraryNewVersion((info: LibraryNewVersion) => {
      setVersion(info.version);
      setReleaseNotes(info.releaseNotes);
    });
  }, [bridge]);

  useEffect(() => {
    if (!bridge?.onLegalPackUpdateAvailable) return;
    return bridge.onLegalPackUpdateAvailable((info) => {
      setVersion((prev) => prev ?? info.targetVersion);
      if (bridge.getLibraryReleaseNotes) {
        bridge
          .getLibraryReleaseNotes(info.targetVersion)
          .then((notes) => {
            if (notes) setReleaseNotes((prev) => prev ?? notes);
          })
          .catch(() => {});
      }
    });
  }, [bridge]);

  useEffect(() => {
    if (!bridge?.onOpenLibraryChangelog) return;
    return bridge.onOpenLibraryChangelog((info) => {
      setVersion((prev) => prev ?? info.version);
      setExpanded(true);
    });
  }, [bridge]);

  const dismiss = useCallback(() => {
    if (version) {
      setDismissedVersion(version);
      bridge?.dismissLibraryBanner?.(version).catch(() => {});
    }
    setVersion(null);
    setExpanded(false);
  }, [bridge, version]);

  return {
    version,
    releaseNotes,
    expanded,
    setExpanded,
    dismiss,
    visible: version !== null && version !== dismissedVersion,
  };
}
