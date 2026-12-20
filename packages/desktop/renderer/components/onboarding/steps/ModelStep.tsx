import * as React from "react";
import {
  Brain,
  Cpu,
  Download,
  Eye,
  FileText,
  Gauge,
  Info,
  Loader2,
  Scale,
  Zap,
  type LucideIcon,
} from "lucide-react";
import { approxContextPages, visibleModelCards } from "@praxia/model-selector/public";
import type { LocalModel, TierModelChoices } from "@praxia/model-selector/public";
import { cn } from "@/lib/cn";
import { modelCardRagLine } from "@/lib/model-cards";
import { Badge } from "@/components/ui/badge";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { formatBytes } from "../../../../electron/format-units";
import { MODEL_COPY } from "../onboarding-copy";
import { OnlineProviderPanel, type OnlineConfig } from "./OnlineProviderPanel";
import type { OnlineProvidersBridge } from "../../../praxia-bridge.d";

export type ModelLocation = "local" | "online";

type ChoiceKind = "fast" | "balanced" | "powerful";

/** Habillage vulgarisé des cartes — titres courts, UNE ligne, jamais de jargon. */
const CARD_META: Record<ChoiceKind, { title: string; line: string; icon: LucideIcon }> = {
  fast: { title: "Rapide", line: "Répond très vite.", icon: Zap },
  balanced: { title: "Équilibré", line: "Le bon compromis.", icon: Scale },
  powerful: { title: "Puissant", line: "Réfléchit plus loin.", icon: Brain },
};

/** Notation 1–5 façon sélecteur de modèles : ●●●○○ */
function ratingDots(rating: number | undefined): string {
  const n = Math.min(5, Math.max(0, rating ?? 0));
  return "●".repeat(n) + "○".repeat(5 - n);
}

/** Contexte (fenêtre) ramené à une note 1–5 — affiché en points, pas en chiffres. */
function contextRating(contextWindow: number): number {
  if (contextWindow >= 262_000) return 5;
  if (contextWindow >= 131_000) return 4;
  if (contextWindow >= 64_000) return 3;
  if (contextWindow >= 32_000) return 2;
  return 1;
}

/** Indicateur compact du panneau de détails (libellé + valeur sur une ligne, à la suite des autres). */
function InfoRow({ icon: Icon, label, value, hint }: { icon: LucideIcon; label: string; value: string; hint?: string | undefined }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={hint}>
      <Icon className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.5} />
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium tracking-wider text-foreground">{value}</span>
    </span>
  );
}

/**
 * « ≈ N pages d'un coup » sur le contexte RÉELLEMENT utilisé sur ce Mac (num_ctx Ollama,
 * borné par la fenêtre du modèle) — pas la fenêtre du catalogue (256k → « 400 pages »).
 * Contexte inconnu : pas d'annonce chiffrée.
 */
export function contextPagesHint(modelWindow: number, contextLength: number | null | undefined): string | undefined {
  if (!contextLength || contextLength <= 0) return undefined;
  return `≈ ${approxContextPages(Math.min(modelWindow, contextLength))} pages de texte d'un coup`;
}

/** Panneau de détails TOUJOURS visible sous les cartes, pour le modèle sélectionné. */
function ModelDetails({
  model,
  headline,
  contextLength,
}: {
  model: LocalModel;
  headline: string;
  contextLength: number | null | undefined;
}) {
  return (
    <div
      data-testid="model-details"
      data-model-details={model.ollamaPullId}
      className="space-y-1.5 rounded-lg border border-input bg-muted/20 px-4 py-3"
    >
      <p className="text-sm font-semibold text-foreground">{headline}</p>
      {/* Détail compact : les indicateurs se suivent sur une ligne (deux au plus), jamais une liste qui défile. */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        <InfoRow icon={Eye} label="Vision (pièces scannées)" value={model.multimodal ? "oui" : "non"} />
        <InfoRow icon={Gauge} label="Vitesse" value={ratingDots(model.speedRating)} />
        <InfoRow icon={Brain} label="Raisonnement" value={ratingDots(model.reasoningRating)} />
        <InfoRow
          icon={FileText}
          label="Contexte"
          value={ratingDots(contextRating(model.contextWindow))}
          hint={contextPagesHint(model.contextWindow, contextLength)}
        />
        <InfoRow icon={Download} label="Téléchargement" value={`≈ ${formatBytes(model.sizeGb * 1024 ** 3)}`} />
      </div>
    </div>
  );
}

/**
 * Step « Modèle IA » : 3 cartes compactes (Rapide / Équilibré / Puissant),
 * TOUTES exécutables sur la machine détectée (modelChoicesForTier — étude
 * 2026-06-10). La reco (Gemma) est présélectionnée. Les détails (Vision,
 * Vitesse, Raisonnement, Contexte en points) sont affichés EN DESSOUS, en
 * permanence, pour la carte sélectionnée ; le ⓘ ne fait qu'afficher le nom du
 * modèle au survol. La navigation passe par le footer du wizard.
 */
export function ModelStep({
  choices,
  selectedSlug,
  onSelect,
  contextLength,
  location = "local",
  onLocationChange,
  online,
}: {
  /** Mode « En ligne » : fournisseur, clé, modèle (état gardé par l'assistant). */
  online?: { bridge: OnlineProvidersBridge | undefined; value: OnlineConfig; onChange: (next: OnlineConfig) => void };
  /** Modèle sur ce Mac (cartes) ou en ligne (fournisseur choisi, rien à télécharger). */
  location?: ModelLocation;
  onLocationChange?: (location: ModelLocation) => void;
  /** Choix du palier machine — null tant que la RAM n'est pas connue. */
  choices: TierModelChoices | null;
  selectedSlug: string | null;
  onSelect: (slug: string) => void;
  /** Contexte (num_ctx) réellement utilisé sur ce Mac ; absent = inconnu. */
  contextLength?: number | null;
}) {
  // Cartes effectivement affichées : dédoublonnées par slug (8 Go : fast===balanced
  // → 2 cartes). Le slot recommandé l'emporte sur la carte conservée.
  const visibleCards = choices ? visibleModelCards(choices) : [];
  const selectedModel =
    choices === null
      ? null
      : (visibleCards.find((c) => c.model.slug === selectedSlug)?.model ??
        choices[choices.recommended]);
  const selectedKind: ChoiceKind | null =
    selectedModel !== null
      ? (visibleCards.find((c) => c.model.slug === selectedModel.slug)?.kind ?? null)
      : null;
  const selectedMeta = selectedKind ? CARD_META[selectedKind] : undefined;
  const selectedHeadline = selectedMeta ? `En détail : ${selectedMeta.title}` : "";

  const locationChoice = onLocationChange ? (
    <div className="space-y-2" role="group" aria-label={MODEL_COPY.choiceLabel}>
      <p className="text-sm font-medium">{MODEL_COPY.choiceLabel}</p>
      {/* Contrôle segmenté, même gabarit que le choix « Se connecter / clé de licence » de l'étape Compte. */}
      <div className="inline-flex rounded-lg border border-input p-1">
        {(["local", "online"] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={location === value}
            data-testid={`model-location-${value}`}
            onClick={() => onLocationChange(value)}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm transition-colors",
              location === value ? "bg-muted font-medium text-foreground" : "text-muted-foreground",
            )}
          >
            {value === "local" ? MODEL_COPY.local : MODEL_COPY.online}
          </button>
        ))}
      </div>
    </div>
  ) : null;

  if (location === "online") {
    return (
      <div className="space-y-4">
        <div className="space-y-2">
          <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
            <Cpu className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
            Modèle IA
          </h1>
          {/* Une fois le fournisseur choisi, l'encart dit déjà où part quoi : on libère la hauteur. */}
          {online?.value.providerId ? null : (
            <p className="text-sm text-muted-foreground">{MODEL_COPY.onlineSubtitle}</p>
          )}
        </div>
        {locationChoice}
        {online ? <OnlineProviderPanel bridge={online.bridge} value={online.value} onChange={online.onChange} /> : null}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Cpu className="size-5 shrink-0 text-muted-foreground" strokeWidth={1.5} aria-hidden />
          Modèle IA
        </h1>
        <p className="text-sm text-muted-foreground">
          {MODEL_COPY.localSubtitle}
        </p>
      </div>
      {locationChoice}

      {choices === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
          Analyse de votre Mac…
        </p>
      ) : (
        <div className="space-y-3" data-testid="model-list-scroll">
          <TooltipProvider delayDuration={150}>
          <div
            className={cn(
              "grid auto-rows-fr gap-3",
              visibleCards.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3",
            )}
          >
            {visibleCards.map(({ kind, model }) => {
              const { title, line, icon: IconCmp } = CARD_META[kind];
              // Une ligne propre à chaque carte : son caractère + son effet sur la recherche (« recommandé » = le badge).
              const cardLine = `${line} ${modelCardRagLine({ kind, model }).replace(/, recommandé/, "")}`;
              const isReco = choices.recommended === kind;
              const isSelected = selectedSlug === model.slug;
              return (
                <div key={kind} className="relative h-full min-w-0">
                <button
                  type="button"
                  aria-pressed={isSelected}
                  data-model-card={model.ollamaPullId}
                  onClick={() => onSelect(model.slug)}
                  className={cn(
                    "relative flex h-full w-full min-w-0 flex-col items-start justify-start gap-1.5 rounded-lg border p-4 text-left text-sm transition-colors",
                    isSelected
                      ? "border-primary ring-2 ring-primary/30 bg-muted/40"
                      : "border-input hover:bg-muted/30",
                  )}
                >
                  <span className="flex w-full min-w-0 items-center gap-2 pr-6 font-semibold">
                    <IconCmp className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                    <span className="truncate">{title}</span>
                  </span>
                  <span className="w-full min-w-0 pr-6 text-xs text-muted-foreground">{cardLine}</span>
                  {isReco ? (
                    <Badge variant="outline" className="whitespace-nowrap text-xs font-normal">
                      Recommandé
                    </Badge>
                  ) : null}
                </button>
                {/* ⓘ : vrai bouton (clavier, lecteur d'écran), hors du bouton de la carte. */}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      aria-label={`Nom du modèle : ${model.displayName} · ${model.ollamaPullId}`}
                      className="absolute right-1.5 top-1.5 inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <Info className="size-4" strokeWidth={1.5} aria-hidden />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {model.displayName} · <span className="font-mono">{model.ollamaPullId}</span>
                  </TooltipContent>
                </Tooltip>
                </div>
              );
            })}
          </div>
          </TooltipProvider>

          {selectedModel ? (
            <ModelDetails
              model={selectedModel}
              headline={selectedHeadline}
              contextLength={contextLength}
            />
          ) : null}
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Le modèle se télécharge en arrière-plan : vous pouvez continuer. Vous pourrez le changer dans Réglages › Modèle IA.
      </p>
    </div>
  );
}
