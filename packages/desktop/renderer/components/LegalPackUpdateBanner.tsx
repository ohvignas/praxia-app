import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { reportLegalPackUpdate } from "@/lib/api/notifications";
import type { LegalPackUpdateAvailable } from "../praxia-bridge.d";
import { formatBytes } from "../../electron/format-units";

/**
 * Bandeau non bloquant : signale qu'une mise à jour de la base juridique est
 * disponible. L'utilisateur clique « Installer » pour la télécharger via le pont
 * `installLegalKnowledge` existant. Se masque une fois l'installation réussie.
 *
 * S'abonne à l'événement IPC `legal-pack:update-available` exposé par le preload.
 * En dev navigateur / tests (pont absent), il ne s'abonne pas et ne s'affiche pas.
 */
export function LegalPackUpdateBanner() {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const [info, setInfo] = useState<LegalPackUpdateAvailable | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!bridge?.onLegalPackUpdateAvailable) return;
    return bridge.onLegalPackUpdateAvailable((next) => {
      setInfo(next);
      void bridge.notifyNative?.({
        title: "Mise à jour de la bibliothèque juridique",
        body: `La version ${next.targetVersion} est disponible.`,
      });
      // Persiste l'événement dans la cloche (best-effort).
      void reportLegalPackUpdate(next.targetVersion).catch(() => {});
    });
  }, [bridge]);

  if (!info) return null;

  const install = async () => {
    if (!bridge) return;
    setBusy(true);
    try {
      await bridge.installLegalKnowledge();
      setInfo(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="status"
      className="flex items-center justify-between gap-3 border-b border-border bg-muted px-4 py-2 text-sm text-muted-foreground"
    >
      <span>
        Mise à jour de la base juridique disponible (v{info.targetVersion}, ~{formatBytes(info.totalBytes)}).
      </span>
      <Button size="sm" disabled={busy} onClick={install}>
        {busy ? "Installation…" : "Installer"}
      </Button>
    </div>
  );
}
