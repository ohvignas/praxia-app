import * as React from "react";
import { UserRound, CheckCircle2, TriangleAlert, Loader2, ExternalLink } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { LoginActivationResult } from "../../../praxia-bridge.d";
import { BlockedReason, StepFooterActions } from "../onboarding-footer";

type Mode = "login" | "key";

const ERROR_MESSAGES: Record<NonNullable<LoginActivationResult["error"]>, string> = {
  invalid_credentials: "Email ou mot de passe incorrect.",
  totp_required: "Code de double authentification requis.",
  no_license:
    "Aucune licence n'est associée à ce compte. Souscrivez une licence sur praxia.illith.com ou collez votre clé.",
  network: "Connexion impossible. Vérifiez votre réseau, réessayez ou collez votre clé de licence.",
  seat_in_use:
    "Ce siège est déjà lié à un autre appareil. Libérez-le sur praxia.illith.com → Mon compte (carte Appareils → « Libérer ce siège »), puis réessayez.",
  unknown: "Une erreur est survenue. Réessayez ou collez votre clé de licence.",
};

/**
 * Step « Votre compte » : gate licence à l'entrée de l'onboarding.
 * Deux modes : connexion compte praxia.illith.com (défaut) ou clé de licence collée.
 * En production (`accountRequired`), l'étape ne se contourne pas : la raison est écrite dans le pied et un échec se
 * relance par « Réessayer ». En développement, « Passer » (pied fixe du wizard) mène au mode découverte.
 */
export function AccountStep({
  onActivated,
  licenseActive = false,
  accountRequired = false,
}: {
  onActivated: () => void;
  /** Licence déjà active (retour sur l'étape, réinstallation) : pas de nouveau formulaire. */
  licenseActive?: boolean;
  /** Aucun moyen de continuer sans compte (production, aperçu `&prod=1`). */
  accountRequired?: boolean;
}) {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;

  const [mode, setMode] = React.useState<Mode>("login");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [totp, setTotp] = React.useState("");
  const [totpRequired, setTotpRequired] = React.useState(false);
  const [licenseKey, setLicenseKey] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [activated, setActivated] = React.useState<{ cabinetName: string | undefined } | null>(null);

  async function handleLogin(event: React.FormEvent) {
    event.preventDefault();
    if (!bridge?.loginAndActivateLicense) {
      setError(ERROR_MESSAGES.network);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await bridge.loginAndActivateLicense(
        email.trim(),
        password,
        totpRequired && totp ? totp.trim() : undefined,
      );
      if (result.ok) {
        setActivated({ cabinetName: result.cabinetName });
        onActivated();
        return;
      }
      if (result.error === "totp_required") {
        setTotpRequired(true);
        setError(ERROR_MESSAGES.totp_required);
        return;
      }
      setError(ERROR_MESSAGES[result.error ?? "unknown"]);
    } catch {
      setError(ERROR_MESSAGES.network);
    } finally {
      setBusy(false);
    }
  }

  async function handleActivateKey(event: React.FormEvent) {
    event.preventDefault();
    if (!bridge?.activateLicense) {
      setError(ERROR_MESSAGES.network);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const result = await bridge.activateLicense(licenseKey.trim());
      if (result.valid) {
        setActivated({ cabinetName: undefined });
        onActivated();
        return;
      }
      setError(result.error ?? "Clé de licence invalide. Vérifiez-la sur praxia.illith.com → Mon compte.");
    } catch {
      setError(ERROR_MESSAGES.network);
    } finally {
      setBusy(false);
    }
  }

  const formId = mode === "login" ? "account-login-form" : "account-key-form";

  const inputClass =
    "w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <UserRound className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
          Votre compte
        </h1>
        <p className="text-sm text-muted-foreground">
          Connectez votre compte praxia.illith.com pour activer votre licence.
        </p>
      </div>

      {activated || licenseActive ? (
        <>
          <p className="flex items-center gap-2 text-sm font-medium text-foreground">
            <CheckCircle2 className="size-4 text-success" strokeWidth={1.5} aria-hidden />
            Licence activée{activated?.cabinetName ? ` (cabinet ${activated.cabinetName})` : ""}
          </p>
          <StepFooterActions>
            <Button onClick={onActivated}>Suivant</Button>
          </StepFooterActions>
        </>
      ) : (
        <>
          {/* Segmented control */}
          <div className="inline-flex rounded-lg border border-input p-1" role="group" aria-label="Mode d'activation">
            {(
              [
                { id: "login", label: "Se connecter" },
                { id: "key", label: "J'ai une clé de licence" },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setMode(m.id);
                  setError(null);
                }}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm transition-colors",
                  mode === m.id ? "bg-muted font-medium text-foreground" : "text-muted-foreground",
                )}
              >
                {m.label}
              </button>
            ))}
          </div>

          <Card>
            <CardContent className="p-4">
              {mode === "login" ? (
                <form id="account-login-form" className="space-y-3" onSubmit={(e) => void handleLogin(e)}>
                  <div className="space-y-1">
                    <label htmlFor="account-email" className="text-sm font-medium">
                      Email
                    </label>
                    <input
                      id="account-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className={inputClass}
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="account-password" className="text-sm font-medium">
                      Mot de passe
                    </label>
                    <input
                      id="account-password"
                      type="password"
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={inputClass}
                      required
                    />
                  </div>
                  {totpRequired ? (
                    <div className="space-y-1">
                      <label htmlFor="account-totp" className="text-sm font-medium">
                        Code de vérification (2FA)
                      </label>
                      <input
                        id="account-totp"
                        type="text"
                        inputMode="numeric"
                        autoComplete="one-time-code"
                        value={totp}
                        onChange={(e) => setTotp(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                  ) : null}
                </form>
              ) : (
                <form id="account-key-form" className="space-y-3" onSubmit={(e) => void handleActivateKey(e)}>
                  <div className="space-y-1">
                    <label htmlFor="account-license-key" className="text-sm font-medium">
                      Clé de licence
                    </label>
                    <input
                      id="account-license-key"
                      type="text"
                      autoComplete="off"
                      spellCheck={false}
                      placeholder="lic_…"
                      value={licenseKey}
                      onChange={(e) => setLicenseKey(e.target.value)}
                      className={cn(inputClass, "font-mono")}
                      required
                    />
                  </div>
                </form>
              )}

              {error ? (
                <div className="mt-3 flex items-start gap-3">
                  <p className="flex flex-1 items-start gap-2 text-sm text-destructive">
                    <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
                    <span>{error}</span>
                  </p>
                  {/* Même envoi que l'action du pied : la connexion (ou la clé) est relancée telle quelle. */}
                  <Button type="submit" form={formId} variant="outline" size="sm" disabled={busy}>
                    Réessayer
                  </Button>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => void window.praxia?.openPortal?.("/")}
              className="inline-flex min-h-6 items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline"
            >
              Pas encore de compte ? Créer un compte sur praxia.illith.com
              <ExternalLink className="size-3.5" strokeWidth={1.5} />
            </button>
            {accountRequired ? null : (
              <p className="text-xs text-muted-foreground">
                Sans licence, la recherche juridique en ligne reste désactivée. Vous pourrez activer votre licence
                plus tard dans Réglages → Licence.
              </p>
            )}
          </div>
          {/* Envoi du formulaire depuis le pied fixe (attribut form) : une seule action principale, toujours visible. */}
          <StepFooterActions>
            {accountRequired ? <BlockedReason>Un compte Praxia est nécessaire pour continuer.</BlockedReason> : null}
            <Button type="submit" form={formId} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" strokeWidth={1.5} /> : null}
              {mode === "login" ? "Connecter et activer" : "Activer la licence"}
            </Button>
          </StepFooterActions>
        </>
      )}
    </div>
  );
}
