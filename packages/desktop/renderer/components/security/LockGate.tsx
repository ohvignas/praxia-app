import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { BrandLogo } from "@/assets/brand/BrandLogo";
import { messageUtilisateur } from "@/lib/api/user-message";

/**
 * Écran de verrouillage global. Le main coupe le backend après inactivité
 * (Réglages › Sécurité) et émet `praxia:locked` ; sans ce gate, le renderer
 * continuait d'afficher l'app avec un backend mort → fausses pages vides
 * (« Aucun pack juridique installé », dossiers vides…). Ici : on masque l'app,
 * on explique, et « Déverrouiller » relance les services (Touch ID compris).
 */
export function LockGate({
  children,
  // Charte non finalisée : la page est rechargée, la porte de l'accueil (OnboardingGate) reprend à l'étape charte.
  onCharterRequired = () => window.location.reload(),
}: {
  children: React.ReactNode;
  onCharterRequired?: () => void;
}) {
  const [locked, setLocked] = useState(false);
  const [unlocking, setUnlocking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Touch ID refermé sans confirmer : rien n'a échoué, mais l'avocat doit savoir pourquoi l'écran reste là.
  const [notConfirmed, setNotConfirmed] = useState(false);

  useEffect(() => {
    const bridge = window.praxia;
    if (!bridge?.onLocked) return;
    return bridge.onLocked(() => {
      setLocked(true);
      setError(null);
      setNotConfirmed(false);
    });
  }, []);

  if (!locked) return <>{children}</>;

  const unlock = async () => {
    setUnlocking(true);
    setError(null);
    setNotConfirmed(false);
    try {
      const result = await window.praxia?.unlock?.();
      // L'avocat a fermé Touch ID lui-même (code transmis par le processus principal) : rien n'a échoué,
      // l'écran reste verrouillé, avec une ligne neutre (pas une alerte).
      // Le principal refuse de démarrer les services hors accueil tant que la charte n'est pas finalisée (code
      // `charter_required`) : ce n'est ni un échec ni une annulation, on retourne à l'accueil.
      // Base sans clé sur ce Mac (`restore_required`) : même retour à la porte, qui propose la restauration par la phrase.
      if (result?.ready === false && "reason" in result && (result.reason === "charter_required" || result.reason === "restore_required")) {
        onCharterRequired();
        return;
      }
      if (result?.ready === false) {
        setNotConfirmed(true);
        return;
      }
      setLocked(false);
    } catch (err) {
      setError(messageUtilisateur(err, "Déverrouillage impossible. Réessayez."));
    } finally {
      setUnlocking(false);
    }
  };

  return (
    <div className="flex h-screen flex-col items-center justify-center gap-6 bg-background">
      <BrandLogo variant="mark" className="size-14" />
      <div className="flex flex-col items-center gap-1.5 text-center">
        <h1 className="text-lg font-semibold text-foreground">Session verrouillée</h1>
        <p className="max-w-sm text-sm text-muted-foreground">
          Praxia s&apos;est verrouillé après une période d&apos;inactivité pour protéger vos
          affaires. Vos données restent chiffrées sur ce Mac.
        </p>
      </div>
      <Button onClick={() => void unlock()} disabled={unlocking}>
        {unlocking ? "Déverrouillage…" : "Déverrouiller"}
      </Button>
      {notConfirmed && (
        <p className="text-sm text-muted-foreground" role="status">
          Touch ID n&apos;a pas confirmé. La session reste verrouillée.
        </p>
      )}
      {error !== null && (
        <p className="text-sm text-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
