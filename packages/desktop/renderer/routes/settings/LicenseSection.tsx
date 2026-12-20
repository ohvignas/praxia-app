import * as React from "react";
import { onlineLibraryInService } from "@/lib/legal-api-status";
import { CheckCircle2, TriangleAlert, Loader2, ExternalLink, Download } from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import type { LoginActivationResult } from "../../praxia-bridge.d";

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

const inputClass =
  "w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Section « Licence » : activation de la licence HORS onboarding (la promesse
 * « activez plus tard dans Réglages » de l'étape compte). Sans licence active, la
 * bibliothèque juridique ne se télécharge pas (contenu payant). À l'activation,
 * on sélectionne la juridiction France et on lance le téléchargement du pack.
 */
export function LicenseSection() {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;

  const [checking, setChecking] = React.useState(true);
  const [active, setActive] = React.useState(false);
  const [mode, setMode] = React.useState<Mode>("login");
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [totp, setTotp] = React.useState("");
  const [totpRequired, setTotpRequired] = React.useState(false);
  const [licenseKey, setLicenseKey] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [packLaunched, setPackLaunched] = React.useState(false);

  React.useEffect(() => {
    if (!bridge?.getLicenseStatus) {
      setChecking(false);
      return;
    }
    let cancelled = false;
    void bridge
      .getLicenseStatus()
      .then((s) => {
        if (!cancelled) setActive(s.valid === true);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setChecking(false);
      });
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  // À l'activation : pose la juridiction France et lance l'install du pack (même
  // chemin que l'onboarding). Best effort — l'échec ne casse pas l'activation.
  async function launchPack() {
    try {
      const status = await bridge?.getLegalKnowledgeStatus?.();
      if (status?.pack?.status === "installed") return;
      // Bibliothèque en ligne en service : rien à télécharger, on enregistre seulement le droit applicable.
      // État illisible (appel en échec) : traité comme « en ligne », le main refuserait de toute façon l'installation.
      const health = bridge?.getLegalApiHealth ? await bridge.getLegalApiHealth().catch(() => null) : undefined;
      if (health !== undefined && (health === null || onlineLibraryInService(health))) {
        void bridge?.setLegalJurisdiction?.("FR").catch(() => {});
        return;
      }
      // SANS await : la juridiction est écrite de façon synchrone en tête de
      // handler ; attendre le redémarrage du backend retarderait le premier
      // événement de progression (cf. OnboardingWizard.startPackDownload).
      void bridge?.setLegalJurisdiction?.("FR").catch(() => {});
      void bridge?.installLegalKnowledge?.().catch(() => {});
      setPackLaunched(true);
    } catch {
      // L'utilisateur pourra relancer depuis Réglages → Bibliothèque légale.
    }
  }

  async function onActivated() {
    setActive(true);
    await launchPack();
  }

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
        await onActivated();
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
        await onActivated();
        return;
      }
      setError(result.error ?? "Clé de licence invalide. Vérifiez-la sur praxia.illith.com → Mon compte.");
    } catch {
      setError(ERROR_MESSAGES.network);
    } finally {
      setBusy(false);
    }
  }

  if (checking) {
    return <p className="text-sm text-muted-foreground">Lecture de l&apos;état de la licence…</p>;
  }

  if (active) {
    return (
      <div className="space-y-3">
        <p className="flex items-center gap-2 text-sm font-medium text-emerald-600 dark:text-emerald-500">
          <CheckCircle2 className="size-4" strokeWidth={1.5} />
          Licence active sur ce Mac.
        </p>
        {packLaunched ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground">
            <Download className="size-4" strokeWidth={1.5} />
            Téléchargement de la bibliothèque juridique lancé (suivi dans la barre du haut).
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            La bibliothèque juridique et ses mises à jour sont débloquées. Gérez-la dans Réglages
            → Bibliothèque légale.
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        Sans licence active, la bibliothèque juridique (contenu payant) ne peut pas être téléchargée
        ni mise à jour. Connectez votre compte praxia.illith.com ou collez votre clé.
      </p>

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
            <form className="space-y-3" onSubmit={(e) => void handleLogin(e)}>
              <div className="space-y-1">
                <label htmlFor="license-email" className="text-sm font-medium">
                  Email
                </label>
                <input
                  id="license-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className={inputClass}
                  required
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="license-password" className="text-sm font-medium">
                  Mot de passe
                </label>
                <input
                  id="license-password"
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
                  <label htmlFor="license-totp" className="text-sm font-medium">
                    Code de vérification (2FA)
                  </label>
                  <input
                    id="license-totp"
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    value={totp}
                    onChange={(e) => setTotp(e.target.value)}
                    className={inputClass}
                  />
                </div>
              ) : null}
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" strokeWidth={1.5} /> : null}
                Connecter et activer
              </Button>
            </form>
          ) : (
            <form className="space-y-3" onSubmit={(e) => void handleActivateKey(e)}>
              <div className="space-y-1">
                <label htmlFor="license-key" className="text-sm font-medium">
                  Clé de licence
                </label>
                <input
                  id="license-key"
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
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="size-4 animate-spin" strokeWidth={1.5} /> : null}
                Activer la licence
              </Button>
            </form>
          )}

          {error ? (
            <p className="mt-3 flex items-start gap-2 text-sm text-destructive">
              <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
              <span>{error}</span>
            </p>
          ) : null}
        </CardContent>
      </Card>

      <button
        type="button"
        onClick={() => void window.praxia?.openPortal?.("/")}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground underline-offset-4 hover:underline"
      >
        Pas encore de compte ? Créer un compte sur praxia.illith.com
        <ExternalLink className="size-3.5" strokeWidth={1.5} />
      </button>
    </div>
  );
}
