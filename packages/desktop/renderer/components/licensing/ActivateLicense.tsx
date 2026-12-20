import { useState, type FormEvent } from "react";
import { Loader2, WifiOff } from "lucide-react";
import { BrandLogo } from "@/assets/brand/BrandLogo";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { LicenseActivationResult } from "../../praxia-bridge";

export interface ActivateLicenseProps {
  onActivated: () => void;
}

// Messages honnêtes par statut/erreur du portail. La clé n'est JAMAIS journalisée.
function messageFor(result: LicenseActivationResult): string {
  if (result.error === "offline") return "Hors ligne et aucune activation en cache.";
  if (result.error === "portal_error" || result.error === "invalid_request") {
    return "Le portail Praxia n'a pas pu valider la clé. Réessayez.";
  }
  switch (result.status) {
    case "invalid":
      return "Clé invalide.";
    case "seat_in_use":
      return "Ce siège est déjà lié à un autre appareil. Libérez-le sur praxia.illith.com → Mon compte (Appareils → « Libérer ce siège »), puis réessayez.";
    case "past_due":
      return "Abonnement en retard de paiement.";
    case "canceled":
      return "Cet abonnement a été annulé.";
    default:
      return "Activation impossible. Vérifiez votre clé et votre connexion.";
  }
}

export function ActivateLicense({ onActivated }: ActivateLicenseProps) {
  const [key, setKey] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const bridge = window.praxia;
    if (!bridge || pending) return;
    const trimmed = key.trim();
    if (trimmed.length === 0) return;

    setPending(true);
    setError(null);
    try {
      const result = await bridge.activateLicense(trimmed);
      if (result.valid) {
        onActivated();
        return;
      }
      setError(messageFor(result));
    } catch {
      setError("Une erreur inattendue est survenue pendant l'activation.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-6">
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-3 text-center">
          <BrandLogo variant="mark" className="mx-auto size-12" />
          <CardTitle className="text-xl">Activer Praxia</CardTitle>
          <CardDescription>
            Saisissez votre clé de licence pour déverrouiller l'application.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="space-y-1.5">
              <Label htmlFor="license-key">Clé de licence</Label>
              <Input
                id="license-key"
                autoComplete="off"
                spellCheck={false}
                placeholder="lic_…"
                value={key}
                onChange={(event) => setKey(event.target.value)}
                disabled={pending}
              />
            </div>
            {error !== null && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            <Button type="submit" className="w-full" disabled={pending || key.trim().length === 0}>
              {pending && <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />}
              {pending ? "Activation…" : "Activer"}
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-muted-foreground">
            Pas encore de licence ?{" "}
            <button
              type="button"
              onClick={() => void window.praxia?.openPortal?.("/#tarifs")}
              className="font-medium text-foreground underline underline-offset-2 hover:text-foreground/80"
            >
              S'abonner sur praxia.illith.com
            </button>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

// Note subtile affichée après une activation en grâce hors-ligne.
export function OfflineGraceNote() {
  return (
    <p className="flex items-center justify-center gap-1.5 text-xs text-muted-foreground">
      <WifiOff className="size-3.5" strokeWidth={1.5} />
      Mode hors ligne : activation validée localement.
    </p>
  );
}
