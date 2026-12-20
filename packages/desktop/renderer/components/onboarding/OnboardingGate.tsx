import * as React from "react";
import { Button } from "@/components/ui/button";
import { OnboardingWizard } from "./OnboardingWizard";
import { RestoreFromPhraseScreen } from "./RestoreFromPhraseScreen";

const ONBOARDED_KEY = "praxia.onboarded";
const TOUR_REQUESTED_KEY = "praxia.tour.requested";
/** État de l'accueil lu chez le processus principal. `charterFinalized: null` : le principal ne le dit pas. */
interface MainState {
  initialized: boolean;
  baseExists: boolean;
  charterFinalized: boolean | null;
  /** Base présente sans clé sur ce Mac : écran de restauration par la phrase. */
  restoreRequired: boolean;
}
/** Pont sans `getOnboardingState` : seul le flag localStorage décide. */
const NO_MAIN_STATE: MainState = { initialized: false, baseExists: false, charterFinalized: null, restoreRequired: false };

/** Lecture de l'état de la phrase : réessais avant l'écran d'erreur. */
const STATUS_ATTEMPTS = 3;
const STATUS_RETRY_MS = 400;

/**
 * Décide si l'onboarding doit s'afficher avant l'app.
 *
 * - Pas de pont natif (`window.praxia` undefined → dev navigateur / tests jsdom) :
 *   la configuration native est impossible, on rend directement l'app.
 * - Pont présent mais onboarding non terminé : on rend le wizard plein écran.
 * - Accueil terminé d'après le processus principal (`getOnboardingState` : base présente ET charte finalisée) : on
 *   rend l'app, même si le flag localStorage a été perdu.
 * - Charte non finalisée : JAMAIS l'app, même avec une base présente ou le flag posé. La base est créée à l'étape
 *   bibliothèque, avant la charte : une relance entre les deux reprend l'accueil à l'étape charte (ou à la phrase de
 *   récupération si elle attend encore sa confirmation ; déjà confirmée, elle n'est ni régénérée ni réaffichée).
 * - État illisible : écran d'erreur avec « Réessayer », ni l'app ni l'accueil.
 * - Pont sans `getOnboardingState` (dev navigateur, jsdom, ancien principal) : repli sur le flag localStorage.
 */
export function OnboardingGate({ children }: { children: React.ReactNode }) {
  const bridgeAvailable = typeof window !== "undefined" && window.praxia != null;

  const [onboarded, setOnboarded] = React.useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    return window.localStorage.getItem(ONBOARDED_KEY) === "1";
  });
  // Phrase de récupération en attente de confirmation (processus principal) : l'accueil s'impose et reprend sur
  // cette étape, même s'il avait été marqué terminé. `undefined` tant que la réponse n'est pas arrivée ; `error` si
  // l'état n'a pas pu être lu malgré les réessais : jamais l'app sans réponse.
  // L'accueil vient d'être mené à son terme dans cette session (la charte y a été finalisée).
  const [completedHere, setCompletedHere] = React.useState(false);
  const canAskStatus = bridgeAvailable && typeof window.praxia?.getSetupMnemonicStatus === "function";
  const [recoveryPending, setRecoveryPending] = React.useState<boolean | "error" | undefined>(
    canAskStatus ? undefined : false,
  );
  // État de l'accueil d'après le processus principal, demandé MÊME si le flag localStorage dit « terminé » (le flag
  // ne prouve pas que la charte est finalisée). `undefined` : pas encore de réponse ; `error` : illisible.
  const canAskBase = bridgeAvailable && typeof window.praxia?.getOnboardingState === "function";
  const [mainState, setMainState] = React.useState<MainState | "error" | undefined>(canAskBase ? undefined : NO_MAIN_STATE);
  const [stateReload, setStateReload] = React.useState(0);
  // Phrase saisie dans cette session : l'écran de restauration ne revient pas avant que les services aient pu ouvrir
  // la base (charte non finalisée : c'est l'accueil qui les démarre).
  const [restoredHere, setRestoredHere] = React.useState(false);
  // Dossier de données changé depuis l'écran de restauration : aucun service n'a démarré (le démarrage avait buté sur
  // la base sans clé). Ils démarrent avant que l'app s'affiche. `error` : échec, « Réessayer ».
  const [servicesAfterStorage, setServicesAfterStorage] = React.useState<"idle" | "starting" | "error">("idle");
  const rereadMainState = React.useCallback(() => {
    setMainState(undefined);
    setStateReload((n) => n + 1);
  }, []);
  React.useEffect(() => {
    if (!canAskBase) return;
    let cancelled = false;
    window.praxia
      ?.getOnboardingState?.()
      .then((state) => {
        if (cancelled) return;
        setMainState({
          initialized: state?.initialized === true,
          baseExists: state?.baseExists === true || state?.initialized === true,
          // Champ absent (ancien principal) : on ne peut pas dire « non finalisée ».
          charterFinalized: state?.charterFinalized ?? null,
          restoreRequired: state?.restoreRequired === true,
        });
      })
      .catch(() => {
        if (!cancelled) setMainState("error");
      });
    return () => {
      cancelled = true;
    };
  }, [canAskBase, stateReload]);
  const [reload, setReload] = React.useState(0);
  React.useEffect(() => {
    if (!canAskStatus) return;
    let cancelled = false;
    const read = async () => {
      for (let attempt = 0; attempt < STATUS_ATTEMPTS; attempt += 1) {
        try {
          const status = await window.praxia?.getSetupMnemonicStatus?.();
          if (!cancelled) setRecoveryPending(status === "pending");
          return;
        } catch {
          if (attempt < STATUS_ATTEMPTS - 1) await new Promise((r) => setTimeout(r, STATUS_RETRY_MS));
        }
        if (cancelled) return;
      }
      if (!cancelled) setRecoveryPending("error");
    };
    void read();
    return () => {
      cancelled = true;
    };
  }, [canAskStatus, reload]);
  // Les services créent le coffre (et sa phrase) après l'ouverture : l'état est relu à leur signal. Le signal a pu
  // partir avant que l'écoute soit posée : l'état est relu une fois, juste après.
  React.useEffect(() => {
    if (!canAskStatus) return;
    const subscribe = window.praxia?.onRecoveryStatusChanged;
    if (typeof subscribe !== "function") return;
    const unsubscribe = subscribe(() => setReload((n) => n + 1));
    setReload((n) => n + 1);
    return unsubscribe;
  }, [canAskStatus]);

  if (!bridgeAvailable) return <>{children}</>;
  if (recoveryPending === undefined || mainState === undefined) return null;
  if (recoveryPending === "error" || mainState === "error") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-8 text-foreground">
        <div className="max-w-md space-y-4 text-center">
          <p role="alert" className="text-sm">
            {recoveryPending === "error"
              ? "Praxia n'a pas pu vérifier l'état de votre phrase de récupération."
              : "Praxia n'a pas pu vérifier l'état de l'accueil."}{" "}
            Réessayez ; si le problème persiste, redémarrez Praxia.
          </p>
          <Button
            onClick={() => {
              if (recoveryPending === "error") {
                setRecoveryPending(undefined);
                setReload((n) => n + 1);
              }
              if (mainState === "error") {
                setMainState(undefined);
                setStateReload((n) => n + 1);
              }
            }}
          >
            Réessayer
          </Button>
        </div>
      </div>
    );
  }
  // Base présente sans clé sur ce Mac : ni l'app ni l'accueil, seule la phrase de récupération la rouvre.
  if (mainState.restoreRequired && !restoredHere && typeof window.praxia?.restoreFromPhrase === "function") {
    const restoreFromPhrase = window.praxia.restoreFromPhrase.bind(window.praxia);
    return (
      <RestoreFromPhraseScreen
        restore={restoreFromPhrase}
        onRestored={() => {
          setRestoredHere(true);
          // La restauration a démarré les services elle-même.
          setServicesAfterStorage("idle");
          rereadMainState();
        }}
        {...(typeof window.praxia.chooseStorage === "function"
          ? { chooseStorage: () => window.praxia!.chooseStorage() }
          : {})}
        onStorageChanged={() => {
          setRestoredHere(false);
          setServicesAfterStorage("starting");
          rereadMainState();
        }}
      />
    );
  }
  // Terminé : fin d'accueil dans cette session, ou accueil terminé d'après le principal, ou flag posé SANS que le
  // principal dise la charte non finalisée (poste client sans base locale ; ancien principal).
  const charterMissing = mainState.charterFinalized === false;
  const done = completedHere || mainState.initialized || (onboarded && !charterMissing);
  if (done && !recoveryPending) {
    if (servicesAfterStorage !== "idle") {
      return (
        <StartServicesAfterStorage
          failed={servicesAfterStorage === "error"}
          onRetry={() => setServicesAfterStorage("starting")}
          start={async () => {
            const result = await window.praxia?.unlock?.();
            if (result === undefined || result.ready) {
              // Un dossier vide reçoit une clé neuve : sa phrase attend peut-être. L'état est relu avant l'app.
              if (canAskStatus) {
                setRecoveryPending(undefined);
                setReload((n) => n + 1);
              }
              setServicesAfterStorage("idle");
              return;
            }
            if ("reason" in result) {
              // Charte à refaire ou base sans clé dans ce dossier : la porte relit l'état et aiguille.
              setServicesAfterStorage("idle");
              if (result.reason === "charter_required") setOnboarded(false);
              rereadMainState();
              return;
            }
            setServicesAfterStorage("error");
          }}
          onError={() => setServicesAfterStorage("error")}
        />
      );
    }
    return <>{children}</>;
  }
  // Reprise : la phrase d'abord si elle attend sa confirmation ; sinon la charte dès qu'un accueil a déjà créé la
  // base (ou avait été marqué terminé) sans la finaliser ; sinon le début.
  const resumeAt = recoveryPending ? ("recovery" as const) : charterMissing && (mainState.baseExists || onboarded) ? ("charter" as const) : null;

  return (
    <OnboardingWizard
      {...(resumeAt ? { initialStep: resumeAt } : {})}
      // Les services ont trouvé une base sans clé (dossier choisi pendant l'accueil) : l'état est relu, l'écran de
      // restauration s'affiche.
      onRestoreRequired={() => {
        setRestoredHere(false);
        rereadMainState();
      }}
      onComplete={(next) => {
        window.localStorage.setItem(ONBOARDED_KEY, "1");
        // Le tour guidé (composant monté dans le Layout) consomme ce flag.
        if (next === "tour") window.localStorage.setItem(TOUR_REQUESTED_KEY, "1");
        setOnboarded(true);
        setCompletedHere(true);
        // L'accueil a démarré les services (étape Prêt).
        setServicesAfterStorage("idle");
        setRecoveryPending(false);
      }}
    />
  );
}

/** Démarre les services une fois (Touch ID compris) ; l'app n'est rendue qu'après. */
function StartServicesAfterStorage({
  failed,
  start,
  onRetry,
  onError,
}: {
  failed: boolean;
  start: () => Promise<void>;
  onRetry: () => void;
  onError: () => void;
}) {
  React.useEffect(() => {
    if (failed) return;
    start().catch(onError);
    // Une seule tentative par passage en « starting ».
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [failed]);
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-8 text-foreground">
      <div className="max-w-md space-y-4 text-center">
        {failed ? (
          <>
            <p role="alert" className="text-sm">
              Les services de Praxia n'ont pas démarré dans ce dossier (Touch ID annulé ou moteur indisponible).
            </p>
            <Button onClick={onRetry}>Réessayer</Button>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">Démarrage de Praxia…</p>
        )}
      </div>
    </div>
  );
}
