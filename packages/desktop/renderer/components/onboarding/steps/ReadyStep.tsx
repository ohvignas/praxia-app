import * as React from "react";
import { Rocket, Scale, CheckCircle2, CircleDashed, Download, Loader2, Lock, KeyRound, ScrollText, CircleAlert } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { aggregateInflightModels } from "../../../hooks/useDownloadProgress";
import { formatPercent } from "../../../../electron/format-units";
import { StepFooterActions } from "../onboarding-footer";
import { PRIVACY_COPY } from "../onboarding-copy";
import { OnlineKeyFailures } from "@/components/online/OnlineKeyFailures";

/**
 * État réel de chaque point de l'accueil, calculé par le wizard. « n/a » : sans objet sur ce poste
 * (poste client relié à l'hôte du cabinet). Une valeur absente compte comme « à faire ».
 */
export interface ReadyChecks {
  storage?: boolean | "n/a";
  library?: "installed" | "installing" | "online" | "none" | "n/a";
  /** `unavailable` : profil ancien, phrase plus conservée (prise d'acte, rien n'a été noté). */
  recovery?: "noted" | "not-noted" | "unavailable" | "n/a";
  charter?: boolean;
  /** Licence activée : sans elle, la bibliothèque n'est jamais cochée. `undefined` : non communiqué. */
  license?: boolean;
}

type LineState = "done" | "pending" | "todo";

function ReadyLine({
  icon: Icon,
  label,
  state,
  detail,
}: {
  icon: LucideIcon | null;
  label: React.ReactNode;
  state: LineState;
  detail?: string | undefined;
}) {
  return (
    <p className="flex items-center gap-2" data-ready-line data-state={state}>
      {Icon ? (
        <Icon className="size-4 text-primary" strokeWidth={1.5} />
      ) : (
        <Scale className="size-4 text-primary" strokeWidth={1.5} aria-hidden />
      )}
      <span className="flex-1">
        <span>{label}</span>
        {detail ? <span className="ml-1 text-muted-foreground">: {detail}</span> : null}
      </span>
      {state === "done" ? (
        <CheckCircle2 className="size-4 text-primary" strokeWidth={1.5} aria-label="Fait" />
      ) : state === "pending" ? (
        <Loader2 className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none" strokeWidth={1.5} aria-label="En cours" />
      ) : (
        <CircleDashed className="size-4 text-warning" strokeWidth={1.5} aria-label="À faire" />
      )}
    </p>
  );
}

/**
 * Step final « Prêt » : état réel de chaque point, téléchargements en arrière-plan et choix
 * tour guidé / exploration libre (dans le pied fixe de l'accueil).
 */
export function ReadyStep({
  onComplete,
  onlineLibrary = false,
  modelLocation,
  onlineProviderName,
  onlineError = null,
  onRetryOnline,
  servicesError = null,
  onRetryServices,
  servicesRetrying = false,
  onlineApplying = false,
  checks = {},
}: {
  /** Relance l'activation du fournisseur en ligne après un refus. */
  onRetryOnline?: (() => void) | undefined;
  /** Activation en cours : les sorties attendent la réponse du serveur. */
  onlineApplying?: boolean;
  /** Fournisseur en ligne choisi (nom affiché) ; absent en local. */
  onlineProviderName?: string | undefined;
  /** Activation du fournisseur en ligne refusée à la fin de l'accueil (message lisible). */
  onlineError?: string | null;
  /** Démarrage des services en échec à la fin de l'accueil : l'accueil ne se termine pas tant qu'ils ne tournent pas. */
  servicesError?: string | null;
  onRetryServices?: (() => void) | undefined;
  servicesRetrying?: boolean;
  /** Où tourne le modèle IA choisi ; absent sur un poste client (l'IA est celle du cabinet). */
  modelLocation?: "local" | "online" | undefined;
  onComplete: (next: "tour" | "none") => void;
  /** État réel des étapes : une coche n'apparaît que pour ce qui est vraiment fait. */
  checks?: ReadyChecks;
  /** Bibliothèque juridique en ligne : on ne dit plus que « tout reste sur votre Mac ». */
  onlineLibrary?: boolean;
}) {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;

  const [packPercent, setPackPercent] = React.useState<number | null>(null);
  const [packVersion, setPackVersion] = React.useState<string | null>(null);
  const [modelPercent, setModelPercent] = React.useState<number | null>(null);
  // Modèles encore en pull (chat + embed bge-m3 peuvent télécharger ensemble) ->
  // on agrège en une progression stable au lieu de faire vibrer le pourcentage.
  const inflightModels = React.useRef<Map<string, number>>(new Map());

  React.useEffect(() => {
    const unsubPack = bridge?.onLegalPackInstallProgress?.((p) => {
      setPackPercent(p.percent);
      if (p.version) setPackVersion(p.version);
    });
    const unsubModel = bridge?.onModelInstallProgress?.((p) => {
      const map = inflightModels.current;
      const done = p.status === "success" || (typeof p.percent === "number" && p.percent >= 100);
      if (done) map.delete(p.model);
      else map.set(p.model, typeof p.percent === "number" ? p.percent : 0);
      const agg = aggregateInflightModels(map);
      setModelPercent(agg ? agg.percent : 100);
    });
    return () => {
      unsubPack?.();
      unsubModel?.();
    };
  }, [bridge]);

  const packActive = packPercent != null && packPercent < 100;
  const modelActive = modelPercent != null && modelPercent < 100;
  const downloadsActive = packActive || modelActive;

  const storageState: LineState = checks.storage === true ? "done" : "todo";
  const library = checks.library === "installing" && packPercent != null && packPercent >= 100 ? "installed" : checks.library;
  const noLicense = checks.license === false;
  const libraryState: LineState = noLicense
    ? "todo"
    : library === "installed" || library === "online"
      ? "done"
      : library === "installing"
        ? "pending"
        : "todo";
  const libraryDetail = noLicense
    ? "licence à activer"
    : library === "installing"
      ? "téléchargement en cours"
      : library === "none" || library === undefined
        ? "à installer depuis les Réglages"
        : undefined;
  const recoveryState: LineState = checks.recovery === "noted" ? "done" : "todo";
  const charterState: LineState = checks.charter === true ? "done" : "todo";
  const lines: LineState[] = [
    ...(checks.storage === "n/a" ? [] : [storageState]),
    ...(library === "n/a" ? [] : [libraryState]),
    ...(checks.recovery === "n/a" ? [] : [recoveryState]),
    charterState,
  ];
  const allReady = !lines.includes("todo");

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Rocket className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
          Prêt
        </h1>
        <p className="text-sm text-muted-foreground">
          {allReady
            ? "Posez votre première question juridique ou créez une affaire."
            : "Il reste des points à régler ci-dessous ; Praxia est déjà utilisable."}
        </p>
        <p className="text-xs text-muted-foreground">
          {[
            modelLocation ? PRIVACY_COPY.readyModel(modelLocation, onlineProviderName) : null,
            onlineLibrary ? PRIVACY_COPY.readyLibrary : null,
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      </div>

      <Card>
        <CardContent className="space-y-2 p-4 text-sm">
          {checks.storage === "n/a" ? null : (
            <ReadyLine
              icon={Lock}
              // Base SQLCipher (AES-256) et fichiers en AES-256-GCM ; coché quand le dossier de données est en place.
              label="Stockage local chiffré (AES-256)"
              state={storageState}
              detail={storageState === "todo" ? "emplacement à choisir" : undefined}
            />
          )}
          {library === "n/a" ? null : (
            <ReadyLine
              icon={null}
              label={onlineLibrary || library === "online" ? "Bibliothèque juridique France, en ligne" : "Bibliothèque juridique France"}
              state={libraryState}
              detail={libraryDetail}
            />
          )}
          {checks.recovery === "n/a" ? null : (
            <ReadyLine
              icon={KeyRound}
              label="Phrase de récupération"
              state={recoveryState}
              detail={
                checks.recovery === "unavailable"
                  ? "aucune phrase disponible pour ce coffre"
                  : recoveryState === "todo"
                    ? "non notée"
                    : undefined
              }
            />
          )}
          <ReadyLine
            icon={ScrollText}
            label={charterState === "done" ? "Charte acceptée" : "Charte d'usage"}
            state={charterState}
            detail={charterState === "todo" ? "à accepter" : undefined}
          />
        </CardContent>
      </Card>

      {downloadsActive ? (
        <p className="flex items-start gap-2 text-sm text-muted-foreground">
          <Download className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
          <span>
            Téléchargements en cours :{" "}
            <span className="tabular-nums">
              {[
                packActive
                  ? `Bibliothèque${packVersion ? ` v${packVersion}` : ""} ${formatPercent(packPercent ?? 0)}`
                  : null,
                modelActive ? `IA locale ${formatPercent(modelPercent ?? 0)}` : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
            . Vous pouvez utiliser Praxia pendant ce temps.
          </span>
        </p>
      ) : null}

      {/* Clé de fournisseur en ligne non effacée ou non enregistrée : état réel et « Réessayer ». */}
      <OnlineKeyFailures bridge={bridge?.onlineProviders} />

      {onlineError ? (
        <div role="alert" data-testid="ready-online-error" className="flex items-start gap-1.5 text-sm text-foreground">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-error" strokeWidth={1.5} aria-hidden />
          <span className="min-w-0 flex-1">{onlineError}</span>
          {onRetryOnline ? (
            <Button variant="outline" size="sm" className="shrink-0" onClick={onRetryOnline} disabled={onlineApplying}>
              Réessayer
            </Button>
          ) : null}
        </div>
      ) : null}

      {servicesError ? (
        <div role="alert" data-testid="ready-services-error" className="flex items-start gap-1.5 text-sm text-foreground">
          <CircleAlert className="mt-0.5 size-4 shrink-0 text-error" strokeWidth={1.5} aria-hidden />
          <span className="min-w-0 flex-1">{servicesError}</span>
          {onRetryServices ? (
            <Button variant="outline" size="sm" className="shrink-0" onClick={onRetryServices} disabled={servicesRetrying}>
              {servicesRetrying ? "Démarrage…" : "Réessayer"}
            </Button>
          ) : null}
        </div>
      ) : null}

      <StepFooterActions>
        <Button variant="ghost" onClick={() => onComplete("none")} disabled={onlineApplying}>
          Explorer seul
        </Button>
        <Button onClick={() => onComplete("tour")} disabled={onlineApplying}>Découvrir Praxia (visite de 2 min)</Button>
      </StepFooterActions>
    </div>
  );
}
