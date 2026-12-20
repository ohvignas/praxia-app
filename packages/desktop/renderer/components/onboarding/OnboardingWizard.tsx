import * as React from "react";
import {
  Check,
  FolderOpen,
  KeyRound,
  ScrollText,
  CheckCircle2,
  TriangleAlert,
  HardDrive,
  Loader2,
  ArrowRight,
  ArrowLeft,
  Copy,
  Download,
  Info,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/cn";
import { BrandLogo } from "@/assets/brand/BrandLogo";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { BlockedReason, FooterSlotContext } from "./onboarding-footer";
import { modelChoicesForTier, resolveTierFromRamGb } from "@praxia/model-selector/public";
import type { TierModelChoices } from "@praxia/model-selector/public";
import type { LegalApiHealthResult, StorageInfo, StorageHealth, StorageChoiceRequest } from "../../praxia-bridge.d";
import { AccountStep } from "./steps/AccountStep";
import { StorageHealthCard, storageSpaceCheck } from "./steps/StorageHealthCard";
import { computeStorageRequirement } from "../../../electron/storage-requirement";
import { storageRefusalMessage } from "@/lib/storage-refusal-copy";
import { PRIVACY_COPY, STORAGE_COPY } from "./onboarding-copy";
import type { ModelLocation } from "./steps/ModelStep";
import { PackStep } from "./steps/PackStep";
import { packFooterAction } from "./pack-footer";
import { onlineLibraryInService } from "@/lib/legal-api-status";
import { ModelStep } from "./steps/ModelStep";
import {
  EMPTY_ONLINE_CONFIG,
  applyOnlineSelection,
  onlineConfigBlockedReason,
  onlineConfigComplete,
  type OnlineConfig,
} from "./steps/OnlineProviderPanel";
import { providerChoiceName } from "@/lib/online-provider-choices";
import { ReadyStep } from "./steps/ReadyStep";
import type { ReadyChecks } from "./steps/ReadyStep";
import { UsageModeStep } from "./steps/UsageModeStep";
import {
  CHARTER_SECTIONS,
  CHARTER_VERSION,
  charterAcceptanceIsCurrent,
  charterTextSha256,
  type CharterAcceptance,
} from "./charter-content";
import { CharterStep } from "./steps/CharterStep";
import { messageUtilisateur } from "@/lib/api/user-message";
import { onboardingShortcutsShown } from "./onboarding-shortcuts";

export type StepId =
  | "welcome"
  | "account"
  | "usage-mode"
  | "storage"
  | "pack"
  | "model"
  | "recovery"
  | "charter"
  | "ready";

// Poste client (connecté à l'hôte du cabinet) : aucune donnée ni modèle IA
// local — stockage/pack/modèle/récupération n'ont pas de sens sur ce poste.
const CLIENT_SKIPPED_STEPS: ReadonlySet<StepId> = new Set(["storage", "pack", "model", "recovery"]);

const ALL_STEPS: ReadonlyArray<{ id: StepId; label: string }> = [
  { id: "welcome", label: "Bienvenue" },
  { id: "account", label: "Votre compte" },
  { id: "usage-mode", label: "Mode d'utilisation" },
  // Le modèle se choisit AVANT le stockage : l'espace demandé au dossier en dépend (en ligne = rien à télécharger).
  { id: "model", label: "Modèle IA" },
  { id: "storage", label: "Stockage" },
  { id: "pack", label: "Bibliothèque juridique" },
  { id: "recovery", label: "Phrase de récupération" },
  { id: "charter", label: "Charte" },
  { id: "ready", label: "Prêt" },
];

/** Case de confirmation (pied fixe de l'accueil), stylée avec les tokens du design system (pas de hex en dur). */
function Checkbox({
  checked,
  onChange,
  children,
  id,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  children: React.ReactNode;
  id: string;
}) {
  return (
    <label htmlFor={id} className="flex min-h-6 cursor-pointer items-start gap-2 text-sm">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 shrink-0 accent-primary"
      />
      <span className="text-foreground">{children}</span>
    </label>
  );
}

/** Symbole Praxia au gabarit d'une icône d'en-tête d'étape, toujours à l'encre du texte (jamais grisé). */
function BrandMark({ className }: { className?: string; strokeWidth?: number; "aria-hidden"?: boolean }) {
  return <BrandLogo variant="mark" decorative className={cn(className, "text-foreground")} />;
}

function StepHeader({
  icon: Icon,
  title,
  subtitle,
}: {
  icon: LucideIcon | typeof BrandMark;
  title: string;
  subtitle?: string;
}) {
  return (
    <div className="space-y-2">
      <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
        <Icon className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
        {title}
      </h1>
      {subtitle ? <p className="text-sm text-muted-foreground">{subtitle}</p> : null}
    </div>
  );
}

/** Affichage de l'étape Phrase de récupération. */
type RecoveryView =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "phrase"; phrase: string }
  | { kind: "confirmed" }
  /** Profil ancien : phrase plus conservée ; `acknowledged` : l'avocat en a déjà pris acte (jamais une confirmation). */
  | { kind: "unavailable"; acknowledged: boolean };

type PhraseStatus = "pending" | "confirmed" | "unavailable" | "unavailable-acknowledged" | "absent";

/** Durée de l'avertissement « phrase copiée » : le processus principal l'efface du presse-papiers à 60 s. */
const CLIPBOARD_CLEAR_MS = 60_000;

/** Chemin coupé après chaque « / » (jamais au milieu d'un nom de dossier). */
function withPathBreaks(path: string): React.ReactNode {
  return path.split("/").map((part, i) => (
    <React.Fragment key={i}>
      {i > 0 ? (
        <>
          /<wbr />
        </>
      ) : null}
      {part}
    </React.Fragment>
  ));
}

function apercuProdNow(): boolean {
  return typeof document !== "undefined" && document.documentElement.dataset.apercuProd === "1";
}

function subscribeApercuProd(onChange: () => void): () => void {
  if (typeof MutationObserver === "undefined" || typeof document === "undefined") return () => {};
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-apercu-prod"] });
  return () => obs.disconnect();
}

/** Aperçu rendu « comme en production » (`&prod=1`). Toujours faux hors aperçu. */
function useApercuProd(): boolean {
  return React.useSyncExternalStore(subscribeApercuProd, apercuProdNow, () => false);
}

/**
 * « Passer » et « Plus tard », raccourcis de développement : le composant n'existe que si `import.meta.env.DEV` est
 * vrai. La build de production remplace la condition par `false` et retire le composant, ses libellés et ses
 * data-testid (contrôlé par tests/onboarding-prod-bundle.test.ts et scripts/check-onboarding-prod-bundle.mjs).
 * Son affichage suit `onboardingShortcutsShown`, la même règle pour l'app et pour l'aperçu `&prod=1`.
 */
const DevShortcutButton = import.meta.env.DEV
  ? function DevShortcutButton({
      shortcut,
      ...props
    }: Omit<React.ComponentProps<typeof Button>, "children"> & { shortcut: "skip" | "later" }) {
      return (
        <Button {...props} data-testid={shortcut === "skip" ? "onboarding-skip" : "onboarding-later"}>
          {shortcut === "skip" ? "Passer" : "Plus tard"}
        </Button>
      );
    }
  : null;

/** Téléchargement du modèle local, lancé à l'entrée de la bibliothèque (le stockage est alors en place). */
type ModelDownload =
  | { kind: "idle" }
  /** Demandé, aucun signe du processus principal encore (ni progression, ni fin). */
  | { kind: "starting" }
  /** Démarré : une progression est arrivée, ou l'installation a abouti. */
  | { kind: "running" }
  | { kind: "failed"; detail: string };

/** Repli quand le principal ne transmet pas de phrase lisible (« Ollama pull failed with HTTP 500 »). */
export const MODEL_DOWNLOAD_FALLBACK =
  "Le téléchargement du modèle n'a pas abouti. Vérifiez la connexion à internet et l'espace libre sur ce Mac, puis réessayez.";

/** Échec d'installation, en phrase lisible (enveloppe IPC retirée, détail technique jamais affiché). */
function modelDownloadDetail(err: unknown): string {
  return messageUtilisateur(err, MODEL_DOWNLOAD_FALLBACK);
}

const SERVICES_FAILED =
  "Les services locaux n'ont pas démarré (Touch ID refermé ou moteur indisponible). Réessayez pour terminer l'accueil.";

export function OnboardingWizard({
  onComplete,
  initialStep,
  onRestoreRequired,
}: {
  onComplete: (next: "tour" | "none") => void;
  /** Les services ont trouvé une base sans clé sur ce Mac (code `restore_required`) : restauration par la phrase. */
  onRestoreRequired?: () => void;
  /**
   * Étape de départ (n'importe laquelle) : reprise sur la phrase non confirmée, ou accès direct depuis l'aperçu
   * navigateur. Les étapes d'avant comptent comme atteintes, donc Précédent et la barre latérale y ramènent.
   */
  initialStep?: StepId;
}) {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;

  const [step, setStep] = React.useState<StepId>(initialStep ?? "welcome");
  // Étapes déjà atteintes par le parcours normal : la barre latérale ne permet de revenir qu'à
  // celles-ci, pour qu'on ne saute pas la phrase de récupération ni la charte.
  const [reached, setReached] = React.useState<ReadonlySet<StepId>>(() =>
    initialStep
      ? new Set<StepId>(ALL_STEPS.slice(0, ALL_STEPS.findIndex((s) => s.id === initialStep) + 1).map((s) => s.id))
      : new Set<StepId>(["welcome"]),
  );

  // Étape Compte — la licence gate le téléchargement du pack (step pack).
  const [licenseActivated, setLicenseActivated] = React.useState(false);
  // Sonde de la bibliothèque (étape Bibliothèque), remontée pour le pied : « Réessayer » d'un compte payant hors ligne.
  const [packHealth, setPackHealth] = React.useState<LegalApiHealthResult | null>(null);
  const [packHealthRetry, setPackHealthRetry] = React.useState(0);

  // Étape Mode d'utilisation — poste client : pas de stockage/pack/modèle local.
  // Une phrase en attente n'existe que sur un poste autonome (le poste client n'a pas de coffre local).
  // Au-delà de l'étape Mode, on part d'un poste autonome ; avant, le choix reste à faire.
  const [usageMode, setUsageMode] = React.useState<"standalone" | "client" | null>(
    initialStep && ALL_STEPS.findIndex((s) => s.id === initialStep) > ALL_STEPS.findIndex((s) => s.id === "usage-mode")
      ? "standalone"
      : null,
  );
  const STEPS = React.useMemo(
    () => (usageMode === "client" ? ALL_STEPS.filter((s) => !CLIENT_SKIPPED_STEPS.has(s.id)) : ALL_STEPS),
    [usageMode],
  );

  // Étape Pack — carte France sélectionnée par défaut ; le téléchargement part
  // au clic « Suivant » du step pack (voir handleNext).
  const [packSelected, setPackSelected] = React.useState(true);
  // Téléchargement du pack réellement lancé chez le processus principal (et non déduit de la sélection) :
  // « started » tant qu'il tourne, « installed » s'il a abouti ou si le pack était déjà là.
  const [packDownload, setPackDownload] = React.useState<"none" | "started" | "installed">("none");
  // Bibliothèque juridique en ligne en service (« serveur seul ») : aucun téléchargement de pack à l'accueil.
  // Faux tant que le main n'a pas répondu, et sur une app qui n'expose pas cet état (comportement d'avant).
  const [onlineLibrary, setOnlineLibrary] = React.useState(false);
  // Droit applicable coché à l'étape bibliothèque (réglage de juridiction, legal-settings.json du processus principal).
  const [franceSelected, setFranceSelected] = React.useState(true);
  React.useEffect(() => {
    let cancelled = false;
    void bridge
      ?.getLegalApiHealth?.()
      .then((result) => {
        if (!cancelled) setOnlineLibrary(onlineLibraryInService(result));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  // Étape Stockage
  const [storage, setStorage] = React.useState<StorageInfo | null>(null);
  const [storageBusy, setStorageBusy] = React.useState(false);
  const [storageError, setStorageError] = React.useState<string | null>(null);
  // Dernier choix refusé faute de place : l'étape reste bloquée (ni Suivant ni Passer) jusqu'à un dossier valable.
  const [storageSpaceRefused, setStorageSpaceRefused] = React.useState(false);
  const [storageHealth, setStorageHealth] = React.useState<StorageHealth | null>(null);
  const [storageHealthLoading, setStorageHealthLoading] = React.useState(false);
  // Le principal a refusé le dossier à la lecture de sa santé (code typé, ex. `outside-home`).
  const [storageHealthRefused, setStorageHealthRefused] = React.useState(false);
  const [storageRiskAccepted, setStorageRiskAccepted] = React.useState(false);

  // Étape Modèle IA — l'entrée dans l'étape démarre les services locaux (ce qui
  // crée le coffre + génère la phrase BIP39). CRITIQUE : même si l'utilisateur
  // saute le téléchargement du modèle (« Passer »), le coffre DOIT être créé
  // pour que la phrase existe à l'étape « Phrase de récupération ». Seul le
  // pull est optionnel ; le démarrage des services ne l'est jamais.
  // Les 3 cartes (étude 2026-06-10) sont déduites de la RAM réelle du Mac.
  const [modelChoices, setModelChoices] = React.useState<TierModelChoices | null>(null);
  // Contexte (num_ctx) réellement utilisé sur ce Mac : base de l'annonce « ≈ N pages ».
  const [modelContextLength, setModelContextLength] = React.useState<number | null>(null);
  const [selectedModelSlug, setSelectedModelSlug] = React.useState<string | null>(null);
  // Modèle en ligne (fournisseur, clé et modèle choisis à l'étape Modèle) ou sur ce Mac.
  const [modelLocation, setModelLocation] = React.useState<ModelLocation>("local");
  const [onlineConfig, setOnlineConfig] = React.useState<OnlineConfig>(EMPTY_ONLINE_CONFIG);
  // Activation du fournisseur refusée à la fin de l'accueil : message affiché sur Prêt.
  const [onlineError, setOnlineError] = React.useState<string | null>(null);
  const [onlineApplying, setOnlineApplying] = React.useState(false);
  // Couple « fournisseur/modèle » déjà accepté par le serveur : pas de second appel en revenant sur Prêt.
  const [onlineAppliedFor, setOnlineAppliedFor] = React.useState<string | null>(null);
  const onlineIncomplete = modelLocation === "online" && !onlineConfigComplete(onlineConfig);
  // « Suivant » sur le modèle (sur ce Mac) : le téléchargement part dès que le stockage est en place (entrée dans la
  // bibliothèque ou la phrase), jamais avant — sans dossier de données, le modèle n'a nulle part où aller.
  const [modelPullWanted, setModelPullWanted] = React.useState(false);
  // « Passer » sur l'étape Modèle : aucun modèle local à télécharger, donc rien à compter dans l'espace requis.
  const [modelSkipped, setModelSkipped] = React.useState(false);
  const modelPullStartedRef = React.useRef(false);
  const [modelDownload, setModelDownload] = React.useState<ModelDownload>({ kind: "idle" });
  // Numéro du dernier lancement : la réponse d'un lancement abandonné (nouvel essai, mode en ligne) est ignorée.
  const modelDownloadRunRef = React.useRef(0);
  // Données d'essai : l'emplacement déjà choisi est fixé (le processus principal le refuse aussi).
  const [trialMode, setTrialMode] = React.useState(false);
  const servicesPromiseRef = React.useRef<Promise<void> | null>(null);
  // Issue du dernier démarrage des services (null : en cours ou jamais demandé).
  const servicesOutcomeRef = React.useRef<"ok" | "failed" | "restore" | null>(null);
  const [servicesError, setServicesError] = React.useState<string | null>(null);
  const [servicesRetrying, setServicesRetrying] = React.useState(false);

  // Étape Phrase de récupération (BIP39) — SÉCURITÉ : jamais journalisée, jamais dans localStorage. Le processus
  // principal la conserve (chiffrée) jusqu'à la confirmation ; le state React l'oublie dès qu'on quitte l'étape.
  // L'accueil ne peut pas se terminer tant qu'elle n'est pas confirmée.
  const [recoveryView, setRecoveryView] = React.useState<RecoveryView>({ kind: "loading" });
  const [recoveryAck, setRecoveryAck] = React.useState(false);
  const [unavailableAck, setUnavailableAck] = React.useState(false);
  const [recoveryConfirmed, setRecoveryConfirmed] = React.useState(false);
  // Profil ancien : prise d'acte enregistrée (« phrase indisponible »), distincte d'une confirmation.
  const [unavailableAcknowledged, setUnavailableAcknowledged] = React.useState(false);
  // État de la phrase chez le processus principal (`null` : pas encore lu). Une phrase en attente interdit de
  // terminer l'accueil, même après une bascule vers le mode « poste client ».
  const [phraseStatus, setPhraseStatus] = React.useState<PhraseStatus | null>(() =>
    bridge?.getSetupMnemonicStatus ? null : "absent",
  );
  const [recoveryNoted, setRecoveryNoted] = React.useState(false);
  const [ackBusy, setAckBusy] = React.useState(false);
  const [ackError, setAckError] = React.useState(false);
  const mnemonic = recoveryView.kind === "phrase" ? recoveryView.phrase : null;
  const [phraseCopied, setPhraseCopied] = React.useState(false);
  const [clipboardNotice, setClipboardNotice] = React.useState(false);
  const [phraseSavedPath, setPhraseSavedPath] = React.useState<string | null>(null);

  // Étape Charte : acceptation horodatée, enregistrée par le processus principal pour le texte affiché.
  const [charterAccepted, setCharterAccepted] = React.useState<CharterAcceptance | null>(null);
  const charterAck = charterAccepted !== null;
  React.useEffect(() => {
    if (!bridge?.getCharterAcceptance) return;
    let cancelled = false;
    void (async () => {
      const sha = await charterTextSha256();
      const stored = await bridge.getCharterAcceptance!({ version: CHARTER_VERSION, textSha256: sha });
      // Autre version ou autre texte : l'acceptation ne vaut plus, l'étape charte est à refaire.
      if (!cancelled && charterAcceptanceIsCurrent(stored, sha)) setCharterAccepted(stored);
    })().catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  async function acceptCharter(acceptance: CharterAcceptance) {
    // L'horodatage enregistré est celui du processus principal ; hors Electron (tests), l'acceptation reste locale.
    const stored = bridge?.acceptCharter
      ? await bridge.acceptCharter({ name: acceptance.name, version: acceptance.version, textSha256: acceptance.textSha256 })
      : acceptance;
    setCharterAccepted(stored);
  }

  async function revokeCharter() {
    // Tant que l'accueil n'est pas terminé, « Annuler » retire l'acceptation enregistrée ; après, le principal refuse.
    if (bridge?.revokeCharter) {
      try {
        const result = await bridge.revokeCharter();
        if (!result.revoked && result.reason !== "none") return;
      } catch {
        return;
      }
    }
    setCharterAccepted(null);
  }

  /**
   * Fin de l'accueil : l'acceptation est finalisée par le processus principal AVANT d'ouvrir l'app (elle ne peut plus
   * être retirée depuis l'app). Pas d'acceptation à finaliser, ou échec : l'app ne s'ouvre pas, la charte est à refaire.
   * Hors Electron (pont sans `finalizeCharter` : tests, dev navigateur), rien à finaliser.
   */
  async function completeOnboarding(next: "tour" | "none") {
    // Services d'abord (demandés par l'accueil, donc permis avant la charte) : une fois la charte finalisée, l'app
    // s'ouvre avec son moteur. Déjà démarrés dans le parcours complet : rien n'est relancé.
    if (usageMode !== "client" && bridge) {
      await ensureServicesStarted();
      // Services en échec (Touch ID refermé, moteur absent…) : l'accueil ne se termine pas. Erreur avec « Réessayer » ;
      // un nouveau clic relance les services. Restauration requise : la porte a pris la main.
      if (servicesOutcomeRef.current !== "ok") {
        if (servicesOutcomeRef.current === "failed") {
          servicesPromiseRef.current = null;
          setServicesError(SERVICES_FAILED);
        }
        return;
      }
    }
    if (bridge?.finalizeCharter) {
      const finalized = await bridge.finalizeCharter().then(
        (r) => r.finalized === true,
        () => false,
      );
      if (!finalized) {
        setCharterAccepted(null);
        setStep("charter");
        return;
      }
    }
    onComplete(next);
  }

  const currentIndex = STEPS.findIndex((s) => s.id === step);

  async function retryServices() {
    setServicesRetrying(true);
    servicesPromiseRef.current = null;
    await ensureServicesStarted();
    setServicesRetrying(false);
    setServicesError(servicesOutcomeRef.current === "failed" ? SERVICES_FAILED : null);
  }

  // Démarre les services locaux UNE seule fois (coffre + mnemonic + Ollama).
  // Les erreurs sont avalées ici : l'étape recovery affiche son propre état
  // honnête si la phrase n'est pas disponible.
  const readPhraseStatus = React.useCallback(async (): Promise<PhraseStatus | "error"> => {
    if (!bridge?.getSetupMnemonicStatus) return "absent";
    try {
      const status = await bridge.getSetupMnemonicStatus();
      setPhraseStatus(status);
      return status;
    } catch {
      return "error";
    }
  }, [bridge]);

  const ensureServicesStarted = React.useCallback((): Promise<void> => {
    if (!servicesPromiseRef.current) {
      servicesOutcomeRef.current = null;
      servicesPromiseRef.current = bridge
        ? bridge
            .startLocalServices()
            .then((result) => {
              // Base présente sans clé : la porte propose la restauration par la phrase (jamais une clé neuve).
              if (result && "reason" in result && result.reason === "restore_required") {
                servicesOutcomeRef.current = "restore";
                onRestoreRequired?.();
                return;
              }
              servicesOutcomeRef.current = "ok";
            })
            // Les étapes intermédiaires n'attendent pas les services ; la fin de l'accueil lit l'issue (completeOnboarding).
            .catch(() => {
              servicesOutcomeRef.current = "failed";
            })
            // Les services créent le coffre (et sa phrase) : l'état est relu.
            .then(() => void readPhraseStatus())
        : Promise.resolve();
    }
    return servicesPromiseRef.current;
  }, [bridge, readPhraseStatus, onRestoreRequired]);

  React.useEffect(() => {
    void readPhraseStatus();
  }, [readPhraseStatus]);

  // Licence déjà active (réinstallation, onboarding relancé) → pas de re-gate.
  React.useEffect(() => {
    if (!bridge) return;
    let cancelled = false;
    void bridge
      .getLicenseStatus()
      .then((status) => {
        if (!cancelled && status.valid) setLicenseActivated(true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  // Charge les infos de stockage à l'entrée de l'étape correspondante.
  React.useEffect(() => {
    if (step !== "storage" || !bridge) return;
    let cancelled = false;
    void bridge.getStorageInfo().then((info) => {
      if (!cancelled) setStorage(info);
    });
    return () => {
      cancelled = true;
    };
  }, [step, bridge]);

  // Carte santé de l'emplacement (espace, cloud-sync, FileVault, volume externe).
  const storageDataRoot = storage?.configured ? storage.dataRoot : null;
  React.useEffect(() => {
    if (step !== "storage" || !bridge?.getStorageHealth || !storageDataRoot) return;
    let cancelled = false;
    setStorageHealthLoading(true);
    setStorageRiskAccepted(false);
    setStorageHealthRefused(false);
    void bridge
      .getStorageHealth(storageDataRoot)
      .then((health) => {
        if (cancelled) return;
        if ("ok" in health && health.ok === false) {
          setStorageHealth(null);
          setStorageHealthRefused(true);
          setStorageError(storageRefusalMessage(health));
          return;
        }
        setStorageHealth(health as StorageHealth);
      })
      .catch(() => {
        // Check de confort : son échec ne bloque jamais le wizard (fail-open).
        if (!cancelled) setStorageHealth(null);
      })
      .finally(() => {
        if (!cancelled) setStorageHealthLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [step, bridge, storageDataRoot]);

  // Entrée dans l'étape Modèle : palier machine (RAM réelle → 3 cartes toutes exécutables). Les services locaux
  // (coffre/phrase) démarrent plus tard, une fois le stockage choisi (entrée dans la bibliothèque ou la phrase).
  React.useEffect(() => {
    // Aussi au stockage : la taille du modèle choisi (ou recommandé) y est comptée, jamais « 0 o ».
    if (step !== "model" && step !== "storage") return;
    let cancelled = false;
    const applyRam = (ramGb: number | undefined, contextLength?: number) => {
      if (cancelled) return;
      setModelContextLength(contextLength ?? null);
      const tier = resolveTierFromRamGb(ramGb ?? 0) ?? "standard";
      const choices = modelChoicesForTier(tier);
      setModelChoices(choices);
      // Présélection = la reco de l'étude (Gemma) ; un choix utilisateur prime.
      setSelectedModelSlug((prev) => prev ?? choices[choices.recommended].slug);
    };
    if (!bridge) {
      applyRam(undefined);
      return;
    }
    void bridge
      .getStorageInfo()
      .then((info) => applyRam(info.totalRamGb, info.contextLength))
      .catch(() => applyRam(undefined));
    return () => {
      cancelled = true;
    };
  }, [step, bridge]);

  React.useEffect(() => {
    if (!bridge?.getOnboardingState) return;
    let cancelled = false;
    bridge
      .getOnboardingState()
      .then((state) => {
        if (!cancelled) setTrialMode(state.trialMode === true);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  // Lit la phrase à l'entrée de l'étape recovery (lecture répétable tant qu'elle n'est pas confirmée), après que
  // les services (qui créent le coffre) ont démarré.
  React.useEffect(() => {
    if (step !== "recovery" || !bridge || recoveryView.kind !== "loading") return;
    let cancelled = false;
    void ensureServicesStarted()
      .then(() => bridge.getSetupMnemonic())
      .then(async (phrase): Promise<RecoveryView> => {
        if (phrase) return { kind: "phrase", phrase };
        const status = bridge.getSetupMnemonicStatus ? await bridge.getSetupMnemonicStatus() : "unavailable";
        if (status === "confirmed") return { kind: "confirmed" };
        if (status === "unavailable") return { kind: "unavailable", acknowledged: false };
        if (status === "unavailable-acknowledged") return { kind: "unavailable", acknowledged: true };
        // « absent » (coffre pas encore créé) ou incohérent : un échec à réessayer, jamais une fausse « indisponible ».
        return { kind: "error" };
      })
      .then((view) => {
        if (cancelled) return;
        if (view.kind === "confirmed") {
          setRecoveryConfirmed(true);
          setRecoveryNoted(true);
        }
        if (view.kind === "unavailable" && view.acknowledged) {
          setUnavailableAck(true);
          setUnavailableAcknowledged(true);
        }
        setRecoveryView(view);
      })
      .catch(() => {
        // Échec du démarrage des services / bridge absent : on sort du spinner
        // et on affiche un état d'erreur plutôt qu'un chargement perpétuel.
        if (!cancelled) setRecoveryView({ kind: "error" });
      });
    return () => {
      cancelled = true;
    };
  }, [step, bridge, recoveryView.kind, ensureServicesStarted]);

  function retryRecovery() {
    // Le coffre a pu échouer au démarrage : on relance les services, pas seulement la lecture.
    servicesPromiseRef.current = null;
    setRecoveryView({ kind: "loading" });
  }

  function goToStep(next: StepId) {
    // Jamais vers une étape postérieure tant que l'étape courante, ou une étape bloquée qu'on sauterait, l'est.
    if (forwardBlocked(next)) return;
    // SÉCURITÉ : en quittant l'étape recovery, la phrase sort du state React. Non confirmée, elle sera relue au
    // retour (le processus principal la garde) ; confirmée, elle n'est plus affichée.
    if (step === "recovery" && next !== "recovery") {
      setRecoveryView((v) => (v.kind === "confirmed" || v.kind === "unavailable" ? v : { kind: "loading" }));
      setAckError(false);
    }
    // « Prêt » aussi : un accueil repris à la charte (relance) n'est passé ni par la bibliothèque ni par la phrase, et
    // le processus principal ne démarre pas les services tant que la charte n'est pas finalisée. Poste client : rien
    // à démarrer sur ce poste.
    if (next === "ready" && usageMode !== "client") void ensureServicesStarted();
    if (next === "pack" || next === "recovery") {
      void ensureServicesStarted();
      if (modelPullWanted && !modelPullStartedRef.current) {
        modelPullStartedRef.current = true;
        startSelectedModelDownload();
      }
    }
    setReached((prev) => (prev.has(next) ? prev : new Set([...prev, next])));
    setStep(next);
  }

  const selectedModel =
    modelChoices && selectedModelSlug
      ? [modelChoices.fast, modelChoices.balanced, modelChoices.powerful].find((m) => m.slug === selectedModelSlug)
      : undefined;
  // Calcul unique de l'espace (carte, bouton « Suivant », contrôle du processus principal).
  const storageRequirement = computeStorageRequirement({
    chatModel:
      modelLocation === "online"
        ? { kind: "online" }
        : modelSkipped
          ? { kind: "skipped" }
          : { kind: "local", sizeBytes: (selectedModel?.sizeGb ?? 0) * 1024 ** 3 },
    library: onlineLibrary ? "online" : "local",
  });
  const storageChoiceRequest: StorageChoiceRequest | undefined =
    modelLocation === "online"
      ? { chatModel: "online" }
      : modelSkipped
        ? { chatModel: "skipped" }
        : selectedModel
        ? { chatModel: { modelId: selectedModel.ollamaPullId } }
        : undefined;
  const storageLocked = trialMode && storage?.configured === true;

  async function handleChooseStorage() {
    if (!bridge) return;
    setStorageBusy(true);
    setStorageError(null);
    try {
      const result = await bridge.chooseStorage(storageChoiceRequest);
      if ("code" in result || result.configured) setStorageSpaceRefused("code" in result && result.code === "insufficient-space");
      if (result.configured) {
        const info = await bridge.getStorageInfo();
        setStorage(info);
      } else if ("code" in result && result.code === "trial-profile") {
        // Données d'essai : l'étape le dit déjà (message discret), pas une erreur en rouge.
        setTrialMode(true);
      } else if ("code" in result) {
        // Sélection refusée (espace disque insuffisant, dossier cloud, droits…).
        setStorageError(storageRefusalMessage(result));
      }
      // canceled → on ne change rien.
    } catch (err) {
      setStorageError(messageUtilisateur(err, "Le dossier de stockage n'a pas pu être choisi. Réessayez."));
    } finally {
      setStorageBusy(false);
    }
  }

  // Étape Modèle : le pull du modèle SÉLECTIONNÉ part en arrière-plan (entrée dans la bibliothèque). « Suivant »
  // attend seulement qu'il ait démarré (première progression) ; un échec est affiché tel quel, jamais avalé.
  function startSelectedModelDownload() {
    if (!bridge) return;
    const selected =
      modelChoices && selectedModelSlug
        ? [modelChoices.fast, modelChoices.balanced, modelChoices.powerful].find(
            (m) => m.slug === selectedModelSlug,
          )
        : undefined;
    const run = ++modelDownloadRunRef.current;
    const current = () => modelDownloadRunRef.current === run;
    setModelDownload({ kind: "starting" });
    const unsubscribe = bridge.onModelInstallProgress?.(() => {
      if (current()) setModelDownload((d) => (d.kind === "starting" ? { kind: "running" } : d));
    });
    void ensureServicesStarted()
      .then(() => {
        // installModel cible la sélection ; fallback reco du main si absent.
        if (selected && bridge.installModel) return bridge.installModel(selected.ollamaPullId);
        return bridge.ensureDefaultModel();
      })
      .then(() => {
        if (current()) setModelDownload({ kind: "running" });
      })
      .catch((err: unknown) => {
        if (current()) setModelDownload({ kind: "failed", detail: modelDownloadDetail(err) });
      })
      .finally(() => unsubscribe?.());
  }

  /** Sortie de l'échec : le modèle en ligne (rien à télécharger), choisi à l'étape Modèle. */
  function chooseOnlineAfterModelFailure() {
    modelDownloadRunRef.current += 1;
    modelPullStartedRef.current = false;
    setModelPullWanted(false);
    setModelDownload({ kind: "idle" });
    setModelLocation("online");
    goToStep("model");
  }

  function recoveryFileContent(phrase: string): string {
    return [
      "PRAXIA : Phrase de récupération",
      `Générée le ${new Date().toLocaleString("fr-FR")}`,
      "",
      phrase,
      "",
      "ATTENTION : SECRET. Cette phrase est la SEULE façon de récupérer votre coffre chiffré.",
      "• Conservez-la hors ligne (papier) ou dans un gestionnaire de mots de passe.",
      "• Ne la laissez PAS en clair dans un cloud synchronisé ni dans vos Téléchargements.",
      "• Quiconque possède cette phrase peut déchiffrer vos affaires.",
      "",
    ].join("\n");
  }

  async function copyMnemonic() {
    if (!mnemonic || !bridge?.copySetupMnemonic) return;
    try {
      // SÉCURITÉ : copie et effacement par le processus principal (module `clipboard`) ; la phrase n'est pas
      // transmise, il la relit lui-même. Effacée à 60 s, ou à la fermeture, si rien d'autre n'a été copié.
      const { copied } = await bridge.copySetupMnemonic();
      if (!copied) return;
      setPhraseCopied(true);
      setClipboardNotice(true);
      window.setTimeout(() => setPhraseCopied(false), 2500);
      window.setTimeout(() => setClipboardNotice(false), CLIPBOARD_CLEAR_MS);
    } catch {
      // Copie impossible : pas de feedback positif (l'utilisateur a « Enregistrer »).
    }
  }

  async function downloadMnemonic() {
    if (!mnemonic || !bridge) return;
    const result = await bridge.saveRecoveryPhrase(recoveryFileContent(mnemonic));
    if (result.saved && result.path) setPhraseSavedPath(result.path);
  }

  const storageCloudWarning =
    storageHealth?.warnings.some((w) => w.kind === "cloud-sync") ?? false;

  // Le bouton "Suivant" est-il bloqué pour l'étape courante ?
  const recoveryBlocked =
    ackBusy ||
    recoveryView.kind === "loading" ||
    recoveryView.kind === "error" ||
    (recoveryView.kind === "phrase" && !recoveryAck) ||
    (recoveryView.kind === "unavailable" && !unavailableAck);
  // Stockage à reprendre (espace insuffisant, dossier refusé, risque iCloud non accepté) : état gardé hors de l'étape.
  const storageBlocked =
    storageSpaceRefused ||
    storageHealthRefused ||
    (storageHealth ? !storageSpaceCheck(storageHealth, storageRequirement).ok : false) ||
    (storageCloudWarning && !storageRiskAccepted);
  // Modèle sur ce Mac : on ne quitte la bibliothèque (ou la phrase) qu'une fois son téléchargement démarré.
  const modelDownloadBlocked =
    modelLocation === "local" && (modelDownload.kind === "starting" || modelDownload.kind === "failed");
  const storageMissing = storage?.configured !== true;
  // Compte gratuit = sans licence (même règle que PackStep) ; « Continuer sans bibliothèque » lui est réservé.
  const packAction = packFooterAction(licenseActivated ? "payant" : "gratuit", packHealth);
  const nextBlocked =
    (step === "pack" && packAction === "retry") ||
    (step === "model" && onlineIncomplete) ||
    (step === "storage" && (storageBlocked || storageMissing)) ||
    ((step === "pack" || step === "recovery") && modelDownloadBlocked) ||
    (step === "recovery" && recoveryBlocked) ||
    (step === "charter" && !charterAck);

  // Étape postérieure refusée : l'étape courante est bloquée, ou le saut passerait par le stockage à reprendre ou
  // par une charte non acceptée (la barre latérale ne contourne aucune confirmation).
  function forwardBlocked(target: StepId): boolean {
    const to = STEPS.findIndex((s) => s.id === target);
    if (to <= currentIndex) return false;
    if (nextBlocked) return true;
    return STEPS.slice(currentIndex + 1, to).some(
      (s) => (s.id === "storage" && storageBlocked) || (s.id === "charter" && !charterAck),
    );
  }

  // Les étapes recovery et charter exigent une confirmation : jamais de "Passer" qui contournerait l'accusé de
  // réception. Storage bloqué (espace / risque cloud non accepté) : pas de contournement non plus. Bienvenue, Mode
  // et Prêt n'ont rien à passer.
  // « Passer » et « Plus tard » : raccourcis de développement, jamais en production ni dans l'aperçu `&prod=1`
  // (même règle, `onboardingShortcutsShown`). En production, chaque étape bloquée dit pourquoi.
  const shortcutsShown = onboardingShortcutsShown({ dev: import.meta.env.DEV, apercuProd: useApercuProd() });
  const canSkip =
    shortcutsShown &&
    step !== "welcome" &&
    step !== "usage-mode" &&
    step !== "ready" &&
    step !== "recovery" &&
    step !== "charter" &&
    !(step === "storage" && storageBlocked);

  // Raison écrite à côté de « Suivant » quand il est grisé.
  const storageSpaceShort =
    step === "storage" && (storageSpaceRefused || (storageHealth ? !storageSpaceCheck(storageHealth, storageRequirement).ok : false));
  const blockedReason: string | null = !nextBlocked
    ? null
    : (step === "pack" || step === "recovery") && modelDownloadBlocked
      ? modelDownload.kind === "failed"
        ? "Le modèle IA doit se télécharger, ou choisissez le mode en ligne."
        : "Démarrage du téléchargement du modèle…"
    : step === "pack" && packAction === "retry"
      ? "La bibliothèque juridique ne répond pas : vérifiez la connexion internet, puis réessayez."
    : step === "model"
      ? onlineConfigBlockedReason(onlineConfig)
      : step === "storage"
      ? storageSpaceShort
        ? "Espace insuffisant : choisissez un autre dossier."
        : storageMissing
          ? storage === null
            ? null
            : "Choisissez un dossier pour continuer."
          : "Cochez « Je comprends le risque » pour continuer."
      : step === "recovery"
        ? recoveryView.kind === "loading"
          ? "Chargement de la phrase…"
          : recoveryView.kind === "error"
            ? "La phrase doit s'afficher pour continuer."
            : ackBusy
              ? null
              : "Cochez la case pour continuer."
        : step === "charter"
          ? "Approuvez la charte pour continuer."
          : null;

  // Étape précédente dans le parcours affiché (le poste client saute stockage, bibliothèque, modèle et phrase).
  const previousStep = currentIndex > 0 ? STEPS[currentIndex - 1] : undefined;
  // Compte, Mode et Prêt gardent leur propre état : leur action principale arrive dans le pied par un portail.
  const stepOwnsPrimary = step === "account" || step === "usage-mode" || step === "ready";
  const [footerSlot, setFooterSlot] = React.useState<HTMLElement | null>(null);

  // État réel de chaque point, pour les coches de l'écran final.
  const isClient = usageMode === "client";
  // Étape de la phrase réglée : phrase confirmée, ou (profil ancien) indisponibilité prise en compte.
  const recoverySettled = recoveryConfirmed || unavailableAcknowledged;
  // L'accueil ne se termine (« Plus tard », écran final) qu'une fois l'étape réglée ; un poste client n'a pas de
  // phrase, sauf s'il était d'abord autonome (coffre créé) : une phrase en attente bloque alors aussi.
  // La charte n'est jamais contournée : rien ne termine l'accueil sans elle, et sur son étape seul « Suivant » avance.
  const canFinish =
    charterAck &&
    step !== "charter" &&
    ((isClient && phraseStatus !== null && phraseStatus !== "pending") || recoverySettled);
  const readyChecks: ReadyChecks = {
    license: licenseActivated,
    storage: isClient ? "n/a" : storage?.configured === true,
    library: isClient
      ? "n/a"
      : onlineLibrary
        ? "online"
        : packDownload === "installed"
          ? "installed"
          : packDownload === "started"
            ? "installing"
            : "none",
    recovery: isClient ? "n/a" : recoveryNoted ? "noted" : unavailableAcknowledged ? "unavailable" : "not-noted",
    charter: charterAck,
  };

  // Écran final : l'état du pack est relu chez le processus principal (installé entre-temps, ou déjà présent).
  React.useEffect(() => {
    if (step !== "ready" || !bridge || onlineLibrary || isClient) return;
    let cancelled = false;
    void bridge
      .getLegalKnowledgeStatus()
      .then((s) => {
        if (!cancelled && s.pack?.status === "installed") setPackDownload("installed");
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [step, bridge, onlineLibrary, isClient]);

  // Fin d'accueil (Prêt) : le coffre est ouvert, la clé et les cases sont chez le serveur. On active le fournisseur et
  // le modèle choisis ; un refus est affiché tel quel avec « Réessayer », jamais maquillé en succès.
  const onlineTarget = modelLocation === "online" && !isClient ? `${onlineConfig.providerId}/${onlineConfig.modelId}` : null;
  const applyOnline = React.useCallback(async () => {
    if (onlineTarget === null) return;
    setOnlineApplying(true);
    setOnlineError(null);
    const error = await applyOnlineSelection(bridge?.onlineProviders, onlineConfig);
    setOnlineApplying(false);
    setOnlineError(error);
    if (error === null) setOnlineAppliedFor(onlineTarget);
  }, [bridge, onlineConfig, onlineTarget]);

  React.useEffect(() => {
    if (step !== "ready" || onlineTarget === null || onlineAppliedFor === onlineTarget) return;
    void applyOnline();
    // Une seule tentative automatique par arrivée sur Prêt ; la suite passe par « Réessayer ».
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, onlineTarget]);

  async function finish(next: "tour" | "none") {
    if (!charterAck) {
      goToStep("charter");
      return;
    }
    if (recoverySettled) {
      await completeOnboarding(next);
      return;
    }
    // État relu au dernier moment chez le processus principal. Accueil repris à la charte (relance) : l'étape de la
    // phrase n'a pas été revue dans cette session, mais la phrase est déjà confirmée (ou son indisponibilité prise en
    // compte) : l'accueil se termine sans y revenir. Poste client : pas de phrase, sauf une créée entre-temps.
    const status = await readPhraseStatus();
    if (status === "confirmed" || status === "unavailable-acknowledged") {
      await completeOnboarding(next);
      return;
    }
    if (isClient) {
      if (status !== "pending" && status !== "error") {
        await completeOnboarding(next);
        return;
      }
      setUsageMode("standalone");
    }
    goToStep("recovery");
  }

  function advance() {
    const next = STEPS[currentIndex + 1];
    if (next) goToStep(next.id);
  }

  // Pack : le téléchargement part au clic « Suivant » si la carte France est
  // sélectionnée (install en arrière-plan, jamais bloquant pour le wizard).
  // Comme le modèle : on s'assure d'abord que les services locaux tournent,
  // sinon l'install retourne « skipped » EN SILENCE (storage pas configuré).
  async function startPackDownload() {
    if (!bridge) return;
    try {
      // Non bloquant : l'install du pack (process main) n'a besoin ni du backend
      // ni d'Ollama — on prépare la suite du wizard sans retarder le pack.
      void ensureServicesStarted();
      const s = await bridge.getLegalKnowledgeStatus();
      if (s.pack?.status === "installed") {
        setPackDownload("installed");
        return;
      }
      // SANS await : le main écrit la juridiction de façon synchrone en tête de
      // handler, puis redémarre le backend (~10-20 s). Attendre ce restart
      // retardait d'autant le premier événement de progression — l'utilisateur
      // croyait que rien ne partait. L'install (tick suivant) lit la juridiction
      // déjà écrite et émet « 0 % » immédiatement.
      void bridge.setLegalJurisdiction("FR").catch(() => {});
      setPackDownload("started");
      void bridge
        .installLegalKnowledge()
        .then((result) => setPackDownload(result.status === "skipped" ? "none" : "installed"))
        .catch(() => setPackDownload("none"));
    } catch {
      // Un échec de lancement ne bloque jamais le wizard (relançable dans Réglages).
    }
  }

  async function confirmRecovery(): Promise<boolean> {
    if (recoverySettled) return true;
    setAckBusy(true);
    setAckError(false);
    const unavailable = recoveryView.kind === "unavailable";
    try {
      if (unavailable) {
        // Profil ancien : prise d'acte seulement, jamais le marqueur d'une vraie confirmation.
        if (!bridge?.acknowledgeRecoveryUnavailable) throw new Error("prise d'acte indisponible");
        await bridge.acknowledgeRecoveryUnavailable();
      } else {
        // Seul appel qui efface la phrase chez le processus principal.
        await bridge?.ackSetupMnemonic?.();
      }
    } catch {
      setAckError(true);
      return false;
    } finally {
      setAckBusy(false);
    }
    if (unavailable) {
      setUnavailableAcknowledged(true);
      setRecoveryView({ kind: "unavailable", acknowledged: true });
      return true;
    }
    setRecoveryConfirmed(true);
    if (recoveryView.kind === "phrase") {
      setRecoveryNoted(true);
      setRecoveryView({ kind: "confirmed" });
    }
    return true;
  }

  async function handleNext() {
    if (nextBlocked) return;
    if (step === "recovery" && !(await confirmRecovery())) return;
    if (step === "pack" && onlineLibrary) {
      // Rien à télécharger : on enregistre seulement le droit applicable coché.
      if (franceSelected && licenseActivated) void bridge?.setLegalJurisdiction("FR").catch(() => {});
    } else if (step === "pack" && packSelected && licenseActivated) void startPackDownload();
    if (step === "model") {
      setModelPullWanted(modelLocation === "local");
      setModelSkipped(false);
    }
    advance();
  }

  // Case de confirmation de l'étape : dans le pied fixe, jamais sous le pli.
  const confirmation =
    step === "storage" && storageCloudWarning ? (
      <Checkbox id="storage-risk-ack" checked={storageRiskAccepted} onChange={setStorageRiskAccepted}>
        Je comprends le risque
      </Checkbox>
    ) : step === "recovery" && recoveryView.kind === "phrase" ? (
      <Checkbox id="recovery-ack" checked={recoveryAck} onChange={setRecoveryAck}>
        J&apos;ai noté ma phrase de récupération dans un endroit sûr et hors ligne.
      </Checkbox>
    ) : step === "recovery" && recoveryView.kind === "unavailable" && !recoveryView.acknowledged ? (
      <Checkbox id="recovery-unavailable-ack" checked={unavailableAck} onChange={setUnavailableAck}>
        J&apos;ai compris que ce coffre n&apos;a pas de phrase de récupération disponible.
      </Checkbox>
    ) : null;

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-background text-foreground" data-testid="onboarding-wizard">
      {/* En-tête et corps dans la même colonne : le logo s'aligne sur la barre des étapes. */}
      <div className="mx-auto flex min-h-0 w-full max-w-4xl flex-1 flex-col px-8">
      <header className="drag-region flex shrink-0 items-center justify-between pt-4">
        <BrandLogo className="h-7" />
        {/* Hauteur toujours réservée : l'apparition de « Plus tard » (développement) ne décale pas le contenu. */}
        {DevShortcutButton && canFinish && shortcutsShown ? (
          <DevShortcutButton shortcut="later" variant="ghost" size="sm" onClick={() => void finish("none")} className="no-drag" />
        ) : (
          <span className="h-8" aria-hidden />
        )}
      </header>

      <div className="flex min-h-0 w-full flex-1 gap-10 py-4" data-testid="onboarding-body">
        {/* Sidebar étapes (sticky) */}
        <nav className="hidden h-fit w-48 shrink-0 space-y-1 md:block" aria-label="Étapes">
          {STEPS.map((s, idx) => {
            const isActive = s.id === step;
            const isDone = idx < currentIndex;
            return (
              <button
                key={s.id}
                type="button"
                disabled={!reached.has(s.id) || forwardBlocked(s.id)}
                onClick={() => goToStep(s.id)}
                className={cn(
                  "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm transition-colors",
                  isActive
                    ? "bg-muted font-medium text-foreground"
                    : "text-muted-foreground hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:bg-transparent",
                )}
              >
                <span
                  className={cn(
                    "flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-medium",
                    isDone
                      ? "border-primary bg-primary text-primary-foreground"
                      : isActive
                        ? "border-foreground"
                        : "border-muted-foreground/30",
                  )}
                >
                  {isDone ? <Check className="size-3.5" strokeWidth={1.5} /> : idx + 1}
                </span>
                <span className="min-w-0">{s.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Contenu de l'étape */}
        <main key={step} data-step={step} className="flex min-h-0 min-w-0 flex-1 flex-col animate-in fade-in duration-300">
          <FooterSlotContext.Provider value={footerSlot}>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1" data-testid="onboarding-scroll">
          <div className="md:hidden mb-6 text-sm text-muted-foreground">
            {currentIndex + 1} / {STEPS.length}
          </div>

          {step === "welcome" && (
            <div className="space-y-6">
              <StepHeader
                icon={BrandMark}
                title="Bienvenue dans Praxia"
                subtitle={PRIVACY_COPY.welcome}
              />
            </div>
          )}

          {step === "account" && (
            <AccountStep
              accountRequired={!shortcutsShown}
              // Retour sur l'étape (« Précédent ») avec une licence active : on l'affiche au lieu du formulaire.
              licenseActive={licenseActivated && reached.has("usage-mode")}
              onActivated={() => {
                setLicenseActivated(true);
                goToStep("usage-mode");
              }}
            />
          )}

          {step === "usage-mode" && (
            <UsageModeStep
              initialMode={usageMode}
              onStandalone={() => {
                setUsageMode("standalone");
                goToStep("model");
              }}
              onClientPaired={() => {
                setUsageMode("client");
                goToStep("charter");
              }}
            />
          )}

          {step === "storage" && (
            <div className="space-y-6">
              <StepHeader
                icon={FolderOpen}
                title="Stockage"
                subtitle="Vos affaires et vos pièces restent chiffrées dans le dossier choisi."
              />
              <Card>
                <CardContent className="space-y-3 p-4">
                  {/* Chemin et bouton sur une seule ligne : la page tient sans défiler à 1024×700. */}
                  <div className="flex items-center gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-2 text-sm">
                    <HardDrive className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                    {storage?.configured && storage.dataRoot ? (
                      <span className="min-w-0 break-words" data-testid="storage-path">{withPathBreaks(storage.dataRoot)}</span>
                    ) : (
                      <span className="text-muted-foreground" data-testid="storage-empty">Aucun dossier de données choisi.</span>
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-3">
                    {/* Jamais « Configuré » en vert sur un dossier refusé (espace insuffisant ou risque iCloud non confirmé). */}
                    {storage?.configured && (storageSpaceShort || (storageCloudWarning && !storageRiskAccepted)) ? (
                      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground" data-testid="storage-status">
                        <TriangleAlert className="size-4 text-warning" strokeWidth={1.5} aria-hidden />
                        {storageSpaceShort ? "Refusé" : "À confirmer"}
                      </span>
                    ) : storage?.configured ? (
                      <span className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground" data-testid="storage-status">
                        <CheckCircle2 className="size-4 text-success" strokeWidth={1.5} aria-hidden />
                        Configuré
                      </span>
                    ) : null}
                    <Button
                      variant="outline"
                      data-testid="storage-choose"
                      onClick={() => void handleChooseStorage()}
                      disabled={storageBusy || storageLocked}
                    >
                      {storageBusy ? <Loader2 className="size-4 animate-spin" strokeWidth={1.5} /> : null}
                      {storage?.configured ? "Changer de dossier" : "Choisir un dossier"}
                    </Button>
                  </div>
                  </div>
                  {storageLocked ? (
                    <p className="flex items-start gap-2 text-sm text-muted-foreground" data-testid="storage-trial">
                      <Info className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} aria-hidden />
                      <span>{STORAGE_COPY.trialLocked}</span>
                    </p>
                  ) : null}
                  {storageError && !storageLocked ? (
                    <p className="flex items-start gap-2 text-sm text-destructive">
                      <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
                      <span>{storageError}</span>
                    </p>
                  ) : null}
                </CardContent>
              </Card>
              {storageDataRoot && (storageHealth || storageHealthLoading) ? (
                <StorageHealthCard
                  health={storageHealth}
                  requirement={storageRequirement}
                  loading={storageHealthLoading}
                />
              ) : null}
            </div>
          )}

          {step === "pack" && (
            <PackStep
              online={onlineLibrary}
              modelLocation={modelLocation}
              franceSelected={franceSelected}
              onFranceSelectedChange={setFranceSelected}
              licenseActivated={licenseActivated}
              selected={packSelected}
              onSelectedChange={setPackSelected}
              onBackToAccount={() => goToStep("account")}
              onHealthChange={setPackHealth}
              healthRetry={packHealthRetry}
            />
          )}

          {step === "model" && (
            <ModelStep
              choices={modelChoices}
              selectedSlug={selectedModelSlug}
              onSelect={setSelectedModelSlug}
              location={modelLocation}
              onLocationChange={setModelLocation}
              online={{ bridge: bridge?.onlineProviders, value: onlineConfig, onChange: setOnlineConfig }}
              contextLength={modelContextLength}
            />
          )}

          {step === "recovery" && (
            <div className="space-y-6">
              <StepHeader
                icon={KeyRound}
                title="Phrase de récupération"
                subtitle="Seule façon de récupérer votre coffre chiffré : notez-la sur papier."
              />

              {recoveryView.kind === "loading" ? (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
                  Chargement…
                </p>
              ) : recoveryView.kind === "error" ? (
                <Card className="border-destructive/40">
                  <CardContent className="space-y-3 p-4 text-sm text-muted-foreground">
                    <p className="flex items-center gap-2 font-medium text-destructive">
                      <TriangleAlert className="size-4" strokeWidth={1.5} />
                      Impossible d&apos;afficher la phrase
                    </p>
                    <p>
                      Le coffre n&apos;a pas pu démarrer. Vérifiez votre installation puis réessayez. L&apos;accueil
                      ne peut pas se terminer sans votre phrase de récupération.
                    </p>
                    <Button variant="outline" size="sm" onClick={retryRecovery}>
                      Réessayer
                    </Button>
                  </CardContent>
                </Card>
              ) : recoveryView.kind === "phrase" ? (
                <>
                  <Card>
                    <CardContent className="space-y-3 p-4">
                      {/* Copier / Enregistrer sur la ligne d'avertissement : toujours visibles avec la grille. */}
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="mr-auto flex items-center gap-2 text-sm font-medium text-foreground">
                          <TriangleAlert className="size-4 shrink-0 text-warning" strokeWidth={1.5} aria-hidden />
                          Après votre confirmation, elle ne pourra plus être réaffichée.
                        </p>
                        <Button variant="outline" size="sm" onClick={() => void copyMnemonic()}>
                          {phraseCopied ? (
                            <Check className="size-4" strokeWidth={1.5} />
                          ) : (
                            <Copy className="size-4" strokeWidth={1.5} />
                          )}
                          {phraseCopied ? "Copié" : "Copier"}
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => void downloadMnemonic()}>
                          <Download className="size-4" strokeWidth={1.5} />
                          Enregistrer
                        </Button>
                      </div>
                      <ol className="grid grid-cols-4 gap-1" data-testid="mnemonic-grid">
                        {recoveryView.phrase.split(/\s+/).map((word, i) => (
                          <li
                            key={`${i}-${word}`}
                            className="flex items-center gap-2 rounded-md border border-input px-2 py-0.5 text-sm"
                          >
                            <span className="w-5 text-right text-xs text-muted-foreground">{i + 1}</span>
                            <span className="font-mono text-sm">{word}</span>
                          </li>
                        ))}
                      </ol>
                    </CardContent>
                  </Card>

                  <div className="space-y-2">
                    {clipboardNotice ? (
                      <p role="status" className="flex items-start gap-2 text-xs text-muted-foreground">
                        <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-warning" strokeWidth={1.5} />
                        <span>
                          Phrase copiée : elle sera effacée du presse-papiers dans 60 s, ou à la fermeture de Praxia,
                          si vous n&apos;avez rien copié d&apos;autre. Avec le presse-papiers universel d&apos;Apple, elle peut aussi apparaître sur vos
                          autres appareils.
                        </span>
                      </p>
                    ) : null}
                    {phraseSavedPath ? (
                      <p className="flex items-start gap-2 text-xs text-foreground">
                        <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-success" strokeWidth={1.5} aria-hidden />
                        <span className="min-w-0 break-words">Enregistré : {withPathBreaks(phraseSavedPath)}</span>
                      </p>
                    ) : null}
                    <p className="text-xs text-muted-foreground">
                      Stockage propre : un <strong className="font-medium text-foreground">gestionnaire de mots de passe</strong>{" "}
                      (Copier → coller) ou <strong className="font-medium text-foreground">papier</strong>. Le fichier est
                      en clair : rangez-le sur un support chiffré (clé USB, dossier verrouillé) et évitez les
                      Téléchargements ou un cloud synchronisé.
                    </p>
                  </div>
                </>
              ) : recoveryView.kind === "confirmed" ? (
                <Card>
                  <CardContent className="space-y-2 p-4 text-sm text-muted-foreground">
                    <p className="flex items-center gap-2 font-medium text-foreground">
                      <CheckCircle2 className="size-4 text-primary" strokeWidth={1.5} />
                      Phrase déjà confirmée
                    </p>
                    <p>
                      Vous avez confirmé avoir noté votre phrase de récupération. Pour des raisons de sécurité, elle
                      n&apos;est plus conservée sur ce poste et ne peut plus être réaffichée.
                    </p>
                  </CardContent>
                </Card>
              ) : (
                <>
                  <Card className="border-warning/40">
                    <CardContent className="space-y-2 p-4 text-sm text-muted-foreground">
                      <p className="flex items-center gap-2 font-medium text-foreground">
                        <TriangleAlert className="size-4 text-warning" strokeWidth={1.5} />
                        Phrase de récupération indisponible
                      </p>
                      <p>
                        Ce coffre a été créé par une version précédente de Praxia : sa phrase de récupération a été
                        présentée une seule fois et n&apos;est plus conservée. Praxia ne peut pas en générer une
                        nouvelle pour ce coffre.
                      </p>
                      <p>
                        Si vous ne l&apos;avez pas notée, vos données restent accessibles tant que le trousseau de
                        cette session macOS est intact. S&apos;il est perdu, ce coffre ne pourra pas être rouvert.
                      </p>
                    </CardContent>
                  </Card>
                  {recoveryView.kind === "unavailable" && recoveryView.acknowledged ? (
                    <p className="text-sm text-muted-foreground">
                      Vous avez déjà pris acte que ce coffre n&apos;a pas de phrase de récupération disponible.
                    </p>
                  ) : null}
                </>
              )}
              {ackError ? (
                <p role="alert" className="flex items-start gap-2 text-sm text-destructive">
                  <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
                  <span>La confirmation n&apos;a pas pu être enregistrée. Réessayez.</span>
                </p>
              ) : null}
            </div>
          )}

          {(step === "pack" || step === "recovery") && modelLocation === "local" && modelDownload.kind === "failed" ? (
            <Card className="mt-4 border-destructive/40" data-testid="model-download-error" role="alert">
              {/* Compacte : tient avec la bibliothèque à 1024×700 sans faire défiler l'étape. */}
              <CardContent className="flex items-start gap-3 p-3 text-sm">
                <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" strokeWidth={1.5} aria-hidden />
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="font-medium text-destructive">Le modèle IA n&apos;a pas pu être téléchargé</p>
                  <p className="break-words text-muted-foreground">Détail : {modelDownload.detail}</p>
                </div>
                <div className="flex shrink-0 flex-wrap justify-end gap-2">
                  <Button variant="outline" size="sm" onClick={startSelectedModelDownload}>
                    Réessayer
                  </Button>
                  <Button variant="outline" size="sm" onClick={chooseOnlineAfterModelFailure}>
                    Choisir le mode en ligne
                  </Button>
                </div>
              </CardContent>
            </Card>
          ) : null}

          {step === "charter" && (
            <div className="flex h-full flex-col gap-6">
              <StepHeader
                icon={ScrollText}
                title="Charte d'usage et conditions"
                subtitle="Praxia vous assiste ; la responsabilité juridique reste la vôtre."
              />
              <CharterStep
                acceptance={charterAccepted}
                onAccept={acceptCharter}
                onCancel={() => void revokeCharter()}
                onSaveCopy={
                  bridge?.saveCharterCopy ? () => bridge.saveCharterCopy!({ sections: CHARTER_SECTIONS }) : undefined
                }
              />
            </div>
          )}

          {step === "ready" && (
            <ReadyStep
              onComplete={finish}
              onlineLibrary={onlineLibrary}
              modelLocation={isClient ? undefined : modelLocation}
              onlineProviderName={onlineTarget !== null && onlineConfig.providerId ? providerChoiceName(onlineConfig.providerId) : undefined}
              onlineError={onlineError}
              onRetryOnline={onlineTarget !== null ? () => void applyOnline() : undefined}
              onlineApplying={onlineApplying}
              checks={readyChecks}
              servicesError={servicesError}
              onRetryServices={() => void retryServices()}
              servicesRetrying={servicesRetrying}
            />
          )}
          </div>
          </FooterSlotContext.Provider>

          {/* Pied fixe commun : confirmation, Précédent, Passer, raison du blocage et action principale. */}
          <div className="mt-4 shrink-0 space-y-3 border-t pt-4" data-testid="onboarding-footer">
            {confirmation}
            <div className="flex items-center gap-2">
              {previousStep ? (
                <Button variant="outline" onClick={() => goToStep(previousStep.id)}>
                  <ArrowLeft className="size-4" strokeWidth={1.5} />
                  Précédent
                </Button>
              ) : null}
              {DevShortcutButton && canSkip ? (
                <DevShortcutButton
                  shortcut="skip"
                  variant="ghost"
                  onClick={() => {
                    if (step === "model") {
                      setModelPullWanted(false);
                      setModelSkipped(true);
                    }
                    advance();
                  }}
                />
              ) : null}
              <div className="ml-auto flex min-w-0 items-center justify-end gap-3">
                {stepOwnsPrimary ? null : (
                  <>
                    {blockedReason ? <BlockedReason>{blockedReason}</BlockedReason> : null}
                    {step === "welcome" ? (
                      <Button onClick={() => goToStep("account")}>
                        C&apos;est parti
                        <ArrowRight className="size-4" strokeWidth={1.5} />
                      </Button>
                    ) : step === "pack" && packAction === "retry" ? (
                      <Button data-testid="pack-retry" onClick={() => setPackHealthRetry((n) => n + 1)}>
                        Réessayer
                      </Button>
                    ) : (
                      <Button onClick={() => void handleNext()} disabled={nextBlocked}>
                        {step === "pack" && packAction === "continue-without" ? "Continuer sans bibliothèque" : "Suivant"}
                        <ArrowRight className="size-4" strokeWidth={1.5} />
                      </Button>
                    )}
                  </>
                )}
                {/* Emplacement de l'action principale des étapes Compte, Mode et Prêt (portail). */}
                <div ref={setFooterSlot} className="contents" />
              </div>
            </div>
          </div>
        </main>
      </div>
      </div>
    </div>
  );
}
