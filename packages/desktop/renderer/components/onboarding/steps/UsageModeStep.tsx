import * as React from "react";
import {
  Laptop,
  Network,
  CheckCircle2,
  TriangleAlert,
  Loader2,
  ArrowRight,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BlockedReason, StepFooterActions } from "../onboarding-footer";
import { PRIVACY_COPY } from "../onboarding-copy";

type Mode = "standalone" | "client";

const PAIR_ERROR_MESSAGES = {
  invalid_request: "Adresse ou code d'invitation invalide. Vérifiez les deux champs.",
  invalid_invite: "Code d'invitation invalide ou expiré.",
  invalid_proof: "Votre licence ne correspond pas à celle du poste principal.",
  host_not_enabled: "Le poste principal n'accepte pas encore d'autres postes. Activez-le dans ses Réglages.",
  host_license_unavailable: "Le poste principal n'a pas de licence active.",
  pair_failed: "Connexion impossible. Réessayez ou contactez l'administrateur du cabinet.",
  network: "Connexion impossible. Vérifiez l'adresse du poste principal et votre réseau.",
  cert_pin_mismatch: "Le poste principal ne correspond pas à l'invitation : connexion refusée.",
  invite_missing_fingerprint: "Cette invitation est trop ancienne. Créez une nouvelle invitation sur le poste principal.",
  invalid_invite_format: "Invitation illisible. Copiez-la à nouveau depuis le poste principal.",
};

function pairErrorMessage(reason: string | undefined): string {
  if (!reason) return PAIR_ERROR_MESSAGES.pair_failed;
  return (PAIR_ERROR_MESSAGES as Record<string, string>)[reason] ?? PAIR_ERROR_MESSAGES.pair_failed;
}

/**
 * Step « Mode d'utilisation » : autonome sur ce Mac ou client connecté au cabinet.
 */
export function UsageModeStep({
  onStandalone,
  onClientPaired,
  initialMode = null,
}: {
  onStandalone: () => void;
  onClientPaired: () => void;
  /** Choix déjà fait (retour par « Précédent ») ; « client » : ce poste est déjà relié au cabinet. */
  initialMode?: Mode | null;
}) {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;

  const [mode, setMode] = React.useState<Mode | null>(initialMode);
  const [hostUrl, setHostUrl] = React.useState("");
  const [inviteCode, setInviteCode] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [paired, setPaired] = React.useState(initialMode === "client");

  const inputClass =
    "w-full rounded-md border border-input bg-background px-3 py-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  async function handleTestConnection(event: React.FormEvent) {
    event.preventDefault();
    if (!bridge?.link?.pair) {
      setError(PAIR_ERROR_MESSAGES.network);
      return;
    }
    const url = hostUrl.trim();
    const code = inviteCode.trim();
    if (!url || !code) {
      setError("Saisissez l'adresse du poste principal et le code d'invitation.");
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const result = await bridge.link.pair({ hostUrl: url, inviteCode: code });
      if (result.ok) {
        setPaired(true);
        onClientPaired();
        return;
      }
      setError(pairErrorMessage(result.reason));
    } catch {
      setError(PAIR_ERROR_MESSAGES.network);
    } finally {
      setBusy(false);
    }
  }

  const modeChoices: ReadonlyArray<{
    id: Mode;
    title: string;
    description: string;
    icon: typeof Laptop;
  }> = [
    {
      id: "standalone",
      title: "Sur ce Mac",
      description: PRIVACY_COPY.standaloneCard,
      icon: Laptop,
    },
    {
      id: "client",
      title: "Connecté au cabinet",
      description: "Accédez aux affaires et à l'IA hébergés sur le Mac du cabinet.",
      icon: Network,
    },
  ];

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Network className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
          Mode d&apos;utilisation
        </h1>
        <p className="text-sm text-muted-foreground">
          Praxia seul sur ce Mac, ou relié au poste principal du cabinet.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2" role="radiogroup" aria-label="Mode d'utilisation">
        {modeChoices.map((choice) => {
          const Icon = choice.icon;
          const selected = mode === choice.id;
          return (
            <button
              key={choice.id}
              type="button"
              role="radio"
              aria-checked={selected}
              data-testid={`usage-mode-${choice.id}`}
              onClick={() => {
                setMode(choice.id);
                setError(null);
              }}
              className={cn(
                "rounded-lg border p-4 text-left transition-colors",
                selected
                  ? "border-primary bg-muted/50 ring-1 ring-primary"
                  : "border-input hover:bg-muted/30",
              )}
            >
              <Icon className="mb-3 size-6 text-primary" strokeWidth={1.5} />
              <p className="font-medium">{choice.title}</p>
              <p className="mt-1 text-sm text-muted-foreground">{choice.description}</p>
            </button>
          );
        })}
      </div>

      <StepFooterActions>
        {mode === null ? (
          <>
            <BlockedReason>Choisissez un mode d&apos;utilisation.</BlockedReason>
            <Button disabled>
              Continuer
              <ArrowRight className="size-4" strokeWidth={1.5} />
            </Button>
          </>
        ) : mode === "standalone" ? (
          <Button onClick={onStandalone} data-testid="usage-standalone-continue">
            Continuer sur ce Mac
            <ArrowRight className="size-4" strokeWidth={1.5} />
          </Button>
        ) : paired ? (
          <Button onClick={onClientPaired}>
            Suivant
            <ArrowRight className="size-4" strokeWidth={1.5} />
          </Button>
        ) : (
          <Button type="submit" form="usage-pair-form" disabled={busy} data-testid="usage-test-connection">
            {busy ? <Loader2 className="size-4 animate-spin" strokeWidth={1.5} /> : null}
            Tester la connexion
          </Button>
        )}
      </StepFooterActions>

      {mode === "client" ? (
        <Card>
          <CardContent className="space-y-4 p-4">
            {paired ? (
              <p
                className="flex items-center gap-2 text-sm font-medium text-foreground"
                data-testid="usage-pair-success"
              >
                <CheckCircle2 className="size-4 text-success" strokeWidth={1.5} aria-hidden />
                Connecté au cabinet
              </p>
            ) : (
              <form id="usage-pair-form" className="space-y-3" onSubmit={(e) => void handleTestConnection(e)}>
                <div className="space-y-1">
                  <label htmlFor="usage-host-url" className="text-sm font-medium">
                    Adresse du poste principal
                  </label>
                  <input
                    id="usage-host-url"
                    type="url"
                    inputMode="url"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="https://mac-studio.votre-tailnet.ts.net"
                    value={hostUrl}
                    onChange={(e) => setHostUrl(e.target.value)}
                    className={inputClass}
                    required
                  />
                </div>
                <div className="space-y-1">
                  <label htmlFor="usage-invite-code" className="text-sm font-medium">
                    Code d&apos;appairage
                  </label>
                  <input
                    id="usage-invite-code"
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="AB12CD34.XXXXXXXX"
                    value={inviteCode}
                    onChange={(e) => setInviteCode(e.target.value)}
                    className={cn(inputClass, "font-mono")}
                    required
                  />
                </div>
              </form>
            )}

            {error ? (
              <p className="flex items-start gap-2 text-sm text-destructive">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
                <span>{error}</span>
              </p>
            ) : null}

            {!paired ? (
              <p className="text-xs text-muted-foreground">
                Demandez l&apos;adresse et le code d&apos;appairage à l&apos;administrateur du cabinet (Réglages du poste
                principal › Comptes connectés).
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
