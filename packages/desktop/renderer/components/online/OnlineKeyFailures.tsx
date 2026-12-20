import * as React from "react";
import { CircleAlert, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { keyFailureText } from "@/lib/online-key-failure-copy";
import type { OnlineProviderFailureView, OnlineProvidersBridge } from "../../praxia-bridge.d";

/**
 * Clés de fournisseur en ligne qui n'ont pas pu être effacées ou enregistrées (lu chez le principal), avec
 * « Réessayer ». Écran Prêt et Réglages. Rien n'est rendu sans échec ; jamais de succès supposé.
 */
export function OnlineKeyFailures({ bridge }: { bridge: OnlineProvidersBridge | undefined }) {
  const [failures, setFailures] = React.useState<OnlineProviderFailureView[]>([]);
  const [busy, setBusy] = React.useState(false);

  const refresh = React.useCallback(async () => {
    if (!bridge) return;
    try {
      setFailures((await bridge.list()).failures ?? []);
    } catch {
      // État illisible : on garde le dernier état connu (jamais « tout va bien » par défaut).
    }
  }, [bridge]);

  React.useEffect(() => {
    void refresh();
  }, [refresh]);

  async function retry() {
    if (!bridge) return;
    setBusy(true);
    try {
      await bridge.retry();
    } catch {
      // Le motif réel reste affiché par l'état relu ci-dessous.
    }
    await refresh();
    setBusy(false);
  }

  if (failures.length === 0) return null;
  return (
    <div className="space-y-1.5" data-testid="online-key-failures">
      {failures.map((f) => (
        <div key={f.providerId} role="alert" data-testid={`online-key-failure-${f.providerId}`} className="flex items-start gap-1.5 text-sm text-foreground">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-error" strokeWidth={1.5} aria-hidden />
          <span className="min-w-0 flex-1">{keyFailureText(f)}</span>
          <Button variant="outline" size="sm" className="shrink-0" onClick={() => void retry()} disabled={busy}>
            {busy ? <Loader2 className="size-4 animate-spin" strokeWidth={1.5} aria-hidden /> : null}
            Réessayer
          </Button>
        </div>
      ))}
    </div>
  );
}
