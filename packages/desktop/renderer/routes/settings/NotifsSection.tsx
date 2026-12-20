import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";

/**
 * Réglage des notifications. Aujourd'hui un seul canal réel : la notification
 * (bureau + bandeau) des mises à jour de la bibliothèque juridique. Le toggle
 * gouverne la notif OS ; le bandeau in-app (non intrusif) reste affiché.
 *
 * En dev navigateur / jsdom (pont absent), on retombe sur l'état « pas de
 * réglage » plutôt que d'afficher un toggle inerte.
 */
export function NotifsSection() {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const [enabled, setEnabled] = useState<boolean | null>(null);

  useEffect(() => {
    let active = true;
    bridge
      ?.getNotifyPreference?.()
      .then((pref) => {
        if (active) setEnabled(pref.notifyOnLibraryUpdate);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [bridge]);

  if (!bridge?.getNotifyPreference || !bridge.setNotifyPreference || enabled === null) {
    return (
      <EmptyState
        icon={Bell}
        title="Aucun réglage de notification pour l'instant"
        description="Les notifications de mise à jour de la bibliothèque s'activeront ici une fois l'application installée."
      />
    );
  }

  const toggle = async () => {
    const next = !enabled;
    setEnabled(next); // optimiste
    try {
      const result = await bridge.setNotifyPreference!(next);
      setEnabled(result.notifyOnLibraryUpdate);
    } catch {
      setEnabled(!next); // revert
    }
  };

  return (
    <div className="rounded-lg border border-border p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold text-foreground">
            Mises à jour de la bibliothèque
          </h3>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Une notification du bureau et un bandeau s'affichent quand une nouvelle version du
            corpus juridique est publiée, avec le détail des changements.
          </p>
        </div>
        <button
          type="button"
          role="switch"
          aria-checked={enabled}
          aria-label="Me notifier des mises à jour de la bibliothèque"
          onClick={() => void toggle()}
          className={
            "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors " +
            (enabled ? "bg-primary" : "bg-muted")
          }
        >
          <span
            className={
              "inline-block h-4 w-4 transform rounded-full bg-background shadow transition-transform " +
              (enabled ? "translate-x-4" : "translate-x-0.5")
            }
          />
        </button>
      </div>
    </div>
  );
}
