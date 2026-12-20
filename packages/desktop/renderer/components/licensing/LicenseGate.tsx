import { useCallback, useEffect, useState, type ReactNode } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";

import { ActivateLicense } from "./ActivateLicense";

type GateState =
  | { phase: "loading" }
  | { phase: "valid"; updatesAllowed: boolean }
  | { phase: "needs-activation" };

export interface LicenseGateProps {
  children: ReactNode;
}

export function LicenseGate({ children }: LicenseGateProps) {
  // Dev/navigateur/test : pas de pont Electron → on laisse passer.
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const [state, setState] = useState<GateState>(
    bridge ? { phase: "loading" } : { phase: "valid", updatesAllowed: true },
  );

  const refresh = useCallback(async () => {
    if (!bridge) {
      setState({ phase: "valid", updatesAllowed: true });
      return;
    }
    try {
      const result = await bridge.getLicenseStatus();
      // Abonnement expiré (lapse) : `valid` reste vrai → accès conservé, mais
      // `updatesAllowed` est faux → on affiche une bannière non bloquante.
      setState(
        result.valid
          ? { phase: "valid", updatesAllowed: result.updatesAllowed }
          : { phase: "needs-activation" },
      );
    } catch {
      setState({ phase: "needs-activation" });
    }
  }, [bridge]);

  useEffect(() => {
    if (bridge) void refresh();
  }, [bridge, refresh]);

  useEffect(() => {
    if (!bridge?.onLicenseInvalidated) return;
    return bridge.onLicenseInvalidated(() => {
      void refresh();
    });
  }, [bridge, refresh]);

  if (state.phase === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background">
        <Loader2 className="size-6 animate-spin text-muted-foreground" strokeWidth={1.5} />
      </div>
    );
  }

  if (state.phase === "needs-activation") {
    return <ActivateLicense onActivated={() => void refresh()} />;
  }

  return (
    <>
      {!state.updatesAllowed && (
        <div
          role="status"
          className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-900/40 dark:bg-amber-950/40 dark:text-amber-200"
        >
          <AlertTriangle className="size-4 shrink-0" strokeWidth={1.5} />
          <span>
            Abonnement expiré : l'accès reste actif mais les mises à jour (bases juridiques et
            application) sont désactivées. Renouvelez l'abonnement annuel pour les réactiver.
          </span>
        </div>
      )}
      {children}
    </>
  );
}
