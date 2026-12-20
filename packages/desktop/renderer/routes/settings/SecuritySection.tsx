import { useEffect, useState } from "react";
import { Lock, Fingerprint, Timer, KeyRound, ExternalLink } from "lucide-react";
import { EmptyState } from "@/components/common/EmptyState";
import { Section2 } from "@/components/settings/Section2";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { SecurityState } from "../../praxia-bridge.d";

const TIMEOUT_OPTIONS = [5, 15, 30, 60] as const;

export function SecuritySection() {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const [state, setState] = useState<SecurityState | null>(null);
  const [loading, setLoading] = useState<boolean>(Boolean(bridge?.getSecurityState));
  const [savingTimeout, setSavingTimeout] = useState(false);
  const [savingEnabled, setSavingEnabled] = useState(false);

  useEffect(() => {
    if (!bridge?.getSecurityState) {
      setLoading(false);
      return;
    }
    let cancelled = false;
    bridge
      .getSecurityState()
      .then((res) => {
        if (!cancelled) setState(res);
      })
      .catch((err: unknown) => {
        console.warn("[SecuritySection] getSecurityState failed:", err);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  // Hors Electron (dev navigateur) : la sécurité du verrouillage est native.
  if (!bridge?.getSecurityState) {
    return (
      <EmptyState
        icon={Lock}
        title="Sécurité indisponible"
        description="Disponible dans l'application Praxia installée sur votre Mac."
      />
    );
  }

  if (loading || !state) {
    return <p className="text-sm text-muted-foreground">Chargement…</p>;
  }

  const onToggleEnabled = async () => {
    if (savingEnabled || !bridge.setAutoLockEnabled || !state) return;
    const next = !state.autoLockEnabled;
    setSavingEnabled(true);
    setState((prev) => (prev ? { ...prev, autoLockEnabled: next } : prev)); // optimiste
    try {
      const res = await bridge.setAutoLockEnabled(next);
      setState((prev) => (prev ? { ...prev, autoLockEnabled: res.autoLockEnabled } : prev));
    } catch (err) {
      console.warn("[SecuritySection] setAutoLockEnabled failed:", err);
      setState((prev) => (prev ? { ...prev, autoLockEnabled: !next } : prev)); // revert
    } finally {
      setSavingEnabled(false);
    }
  };

  const onChangeTimeout = async (minutes: number) => {
    if (!bridge.setIdleLock) return;
    setSavingTimeout(true);
    try {
      const res = await bridge.setIdleLock(minutes);
      setState((prev) => (prev ? { ...prev, idleLockMinutes: res.idleLockMinutes } : prev));
    } catch (err) {
      console.warn("[SecuritySection] setIdleLock failed:", err);
    } finally {
      setSavingTimeout(false);
    }
  };

  return (
    <>
      <Section2
        title="Verrouillage automatique"
        description="Désactivé par défaut. Une fois activé, Praxia se verrouille après une période d'inactivité : le coffre chiffré est démonté et la clé effacée de la mémoire."
        right={
          <button
            type="button"
            role="switch"
            aria-checked={state.autoLockEnabled}
            aria-label="Activer le verrouillage automatique"
            disabled={savingEnabled}
            onClick={() => void onToggleEnabled()}
            className={
              "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors " +
              (state.autoLockEnabled ? "bg-primary" : "bg-muted")
            }
          >
            <span
              className={
                "inline-block h-4 w-4 transform rounded-full bg-background shadow transition-transform " +
                (state.autoLockEnabled ? "translate-x-4" : "translate-x-0.5")
              }
            />
          </button>
        }
      >
        <Card>
          <div className="px-5 py-4 flex items-center gap-4">
            <span className="size-9 rounded-md grid place-items-center shrink-0 bg-muted text-muted-foreground">
              <Timer size={16} strokeWidth={1.5} />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-[13.5px] font-medium text-foreground">Délai d'inactivité</p>
              <p className="text-[11.5px] text-muted-foreground mt-0.5">
                {state.autoLockEnabled
                  ? `Verrouille après ${state.idleLockMinutes} min sans activité.`
                  : "Activez le verrouillage automatique pour régler le délai."}
              </p>
            </div>
            <select
              value={state.idleLockMinutes}
              disabled={savingTimeout || !state.autoLockEnabled}
              onChange={(e) => void onChangeTimeout(Number(e.target.value))}
              className="h-9 rounded-md border border-input bg-transparent px-3 text-sm shadow-sm focus:outline-none focus:ring-1 focus:ring-ring disabled:opacity-50"
              aria-label="Délai de verrouillage automatique"
            >
              {TIMEOUT_OPTIONS.map((m) => (
                <option key={m} value={m}>
                  {m} minutes
                </option>
              ))}
            </select>
          </div>
        </Card>
      </Section2>

      <Section2
        title="Déverrouillage biométrique"
        description="Touch ID protège le déverrouillage du coffre, en plus du chiffrement lié à votre session macOS."
      >
        <Card>
          <div className="px-5 py-4 flex items-center gap-4">
            <span className="size-9 rounded-md grid place-items-center shrink-0 bg-muted text-muted-foreground">
              <Fingerprint size={16} strokeWidth={1.5} />
            </span>
            <div className="flex-1 min-w-0">
              <p className="text-[13.5px] font-medium text-foreground">Touch ID</p>
              <p className="text-[11.5px] text-muted-foreground mt-0.5">
                {state.biometricAvailable
                  ? "Demandé au déverrouillage après un verrouillage automatique."
                  : "Indisponible sur ce Mac (pas de capteur Touch ID détecté)."}
              </p>
            </div>
            <Badge variant={state.biometricAvailable ? "secondary" : "outline"}>
              {state.biometricAvailable ? "Disponible" : "Indisponible"}
            </Badge>
          </div>
        </Card>
      </Section2>

      <Section2
        title="Phrase de récupération"
        description="Elle vous a été remise lors de la configuration initiale. Pour des raisons de sécurité, elle ne peut pas être réaffichée ici."
      >
        <Card>
          <div className="px-5 py-4 flex items-center gap-4">
            <span className="size-9 rounded-md grid place-items-center shrink-0 bg-muted text-muted-foreground">
              <KeyRound size={16} strokeWidth={1.5} />
            </span>
            <p className="text-[12.5px] text-muted-foreground">
              Conservez votre phrase de récupération hors-ligne, en lieu sûr. Elle est la seule façon de restaurer
              votre coffre si vous perdez l'accès à cette session macOS.
            </p>
          </div>
        </Card>
      </Section2>

      <Section2
        title="Mot de passe & double authentification"
        description="Votre mot de passe de compte et le second facteur (2FA) se gèrent sur le portail sécurisé praxia.illith.com."
      >
        <Button type="button" variant="outline" size="sm" onClick={() => void bridge.openPortal?.("/compte")}>
          <ExternalLink strokeWidth={1.5} />
          Gérer sur praxia.illith.com
        </Button>
      </Section2>
    </>
  );
}
