import { premiumConsentDescription, premiumConsentNote, premiumIntro, premiumOptionalNote } from "@/lib/ai-model-copy";
import * as React from "react";
import {
  Sparkles,
  Cpu,
  Database,
  Cloud,
  Check,
  ShieldCheck,
  Zap,
  Scale,
  Brain,
  Loader2,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import {
  modelChoicesForTier,
  resolveTierFromRamGb,
  visibleModelCards,
} from "@praxia/model-selector/public";
import type { LocalModel, TierModelChoices } from "@praxia/model-selector/public";
import type { ModelInstallProgress, ContextLengthState } from "../../praxia-bridge.d";
import { contextLengthStops, nearestStop, formatCtxK } from "@/lib/context-length-stops";
import { cn } from "@/lib/cn";
import { modelCardRagLine } from "@/lib/model-cards";
import { EmptyState } from "@/components/common/EmptyState";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { RowToggle } from "@/components/settings/RowToggle";
import { useModels } from "@/hooks/useModels";
import { listModels } from "@/lib/api/models";
import { usePremium } from "@/hooks/usePremium";
import { usePremiumLlm } from "@/hooks/usePremiumLlm";
import { OnlineContextSetting } from "./OnlineContextSetting";
import { OnlineModelSection } from "./OnlineModelSection";
import { OnlineKeyFailures } from "@/components/online/OnlineKeyFailures";
import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { notifyStorageInfoChanged } from "@/hooks/useStorageInfo";
import { messageUtilisateur } from "@/lib/api/user-message";
import { formatBytes } from "../../../electron/format-units";

/** Un modèle choisi n'est « Actuel » que s'il est réellement présent dans l'Ollama local
 *  (Ollama ajoute « :latest » aux tags sans version). */
export function isInstalledModel(modelId: string, installedIds: readonly string[]): boolean {
  const norm = (id: string) => (id.includes(":") ? id : `${id}:latest`);
  return installedIds.some((id) => norm(id) === norm(modelId));
}

// Heuristic: embedding models vs chat models, by name.
function isEmbedding(id: string): boolean {
  return /bge|embed|nomic|minilm/i.test(id);
}

/** Liste des modèles installés sur ce Mac (le défaut gratuit, 100 % local). */
function LocalModels() {
  const models = useModels();

  if (models.loading) {
    return <p className="text-sm text-muted-foreground">Chargement des modèles locaux…</p>;
  }

  if (models.error || models.data.length === 0) {
    return (
      <EmptyState
        icon={Sparkles}
        title="Aucun modèle local détecté"
        description="Aucun modèle d'IA n'est disponible sur ce Mac pour l'instant. Redémarrez Praxia, ou installez un modèle ci-dessous, pour activer l'assistant et la recherche dans vos pièces."
      />
    );
  }

  return (
    <div className="space-y-4">
      <p className="text-[13.5px] text-muted-foreground">
        Modèles d'IA installés localement, sur votre Mac.
      </p>
      <div className="overflow-hidden rounded-lg border border-border">
        <table className="w-full text-sm">
          <thead className="bg-muted/40 text-[11px] uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 text-left font-medium">Usage</th>
            </tr>
          </thead>
          <tbody>
            {models.data.map((m) => {
              const embedding = isEmbedding(m.id);
              return (
                <tr key={m.id} className="border-t border-border">
                  <td className="px-4 py-2.5">
                    <span className="inline-flex items-center gap-2 font-medium text-foreground">
                      {embedding ? (
                        <Database className="size-4 text-muted-foreground" strokeWidth={1.5} />
                      ) : (
                        <Cpu className="size-4 text-muted-foreground" strokeWidth={1.5} />
                      )}
                      <Badge variant="secondary">
                        {embedding ? "Recherche dans les pièces" : "Conversation"}
                      </Badge>
                    </span>
                    <p className="mt-1 font-mono text-xs text-muted-foreground">{m.id}</p>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/** Habillage des cartes — même vulgarisation que l'onboarding (ModelStep). */
const SWITCH_CARD_META: Record<
  "fast" | "balanced" | "powerful",
  { title: string; icon: LucideIcon }
> = {
  fast: { title: "Rapide", icon: Zap },
  balanced: { title: "Équilibré", icon: Scale },
  powerful: { title: "Puissant", icon: Brain },
};

/** Relecture de la liste des modèles tant qu'elle est vide (Ollama qui démarre). */
const MODELS_RETRY_MS = 3000;

type SwitchPhase = "idle" | "installing" | "removing" | "done" | "error";

/**
 * Changer de modèle de chat, comme à l'onboarding : 3 cartes (Rapide / Équilibré /
 * Puissant) toutes exécutables sur ce Mac, confirmation explicite, puis bascule —
 * le nouveau modèle est téléchargé EN PREMIER (l'assistant reste utilisable), et
 * l'ancien est supprimé ensuite pour libérer l'espace disque.
 */
function ModelSwitcher({ onModelChanged }: { onModelChanged: () => void }) {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const [choices, setChoices] = React.useState<TierModelChoices | null>(null);
  const [currentId, setCurrentId] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState<LocalModel | null>(null);
  const [phase, setPhase] = React.useState<SwitchPhase>("idle");
  const [progress, setProgress] = React.useState<ModelInstallProgress | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const { status: aiStatus } = useAiModelSettings();
  // Modèles RÉELLEMENT présents (GET /v1/models) : chat-model.json seul ne prouve rien.
  // Liste vide = Ollama qui démarre le plus souvent : on relit jusqu'à la voir remplie.
  const installed = useModels({ retryMs: MODELS_RETRY_MS });
  // Modèle installé pendant cette visite, en attendant la relecture de la liste.
  const [installedNow, setInstalledNow] = React.useState<string | null>(null);
  const installedIds = installed.data.map((m) => m.id).concat(installedNow ? [installedNow] : []);
  // Liste en chargement, illisible ou encore vide : on ne sait pas ce qui est sur le disque.
  // Le modèle sélectionné reste alors traité comme courant (pas de réinstallation proposée).
  const listUnknown = installed.loading || installed.error !== null || installedIds.length === 0;

  React.useEffect(() => {
    if (!bridge?.getStorageInfo) return;
    let cancelled = false;
    void bridge
      .getStorageInfo()
      .then((info) => {
        if (cancelled) return;
        const tier = resolveTierFromRamGb(info.totalRamGb ?? 0) ?? "standard";
        setChoices(modelChoicesForTier(tier));
        setCurrentId(info.modelId ?? null);
      })
      .catch(() => {
        // Pont absent ou en échec : la section reste masquée, jamais de fausses cartes.
      });
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  // Pont natif requis (absent en dev navigateur / jsdom) : pas de section.
  if (!bridge?.installModel || choices === null) return null;

  const busy = phase === "installing" || phase === "removing";
  // L'ancien modèle n'est supprimé (et annoncé) que s'il est RÉELLEMENT sur le disque
  // et différent de la cible : sinon « sera supprimé » serait faux.
  const previousIsInstalledOther = (previous: string | null, targetId: string) =>
    !!previous && previous !== targetId && isInstalledModel(previous, installedIds);
  const reinstall = pending !== null && pending.ollamaPullId === currentId;
  const announceRemoval = pending !== null && previousIsInstalledOther(currentId, pending.ollamaPullId);
  // Liste inconnue : la suppression est décidée sur la liste relue à la confirmation.
  const announceMaybeRemoval =
    pending !== null && listUnknown && !!currentId && currentId !== pending.ollamaPullId;
  const online = aiStatus === "online";

  /** Liste relue au moment de la confirmation (celle de l'écran peut être vide ou périmée). */
  async function freshInstalledIds(): Promise<readonly string[]> {
    try {
      return (await listModels()).data.map((m) => m.id);
    } catch {
      return installedIds;
    }
  }

  async function confirmSwitch() {
    if (!pending || !bridge?.installModel) return;
    const target = pending;
    const previous = currentId;
    // Phase posée avant la relecture de la liste : pas de second clic pendant l'attente.
    setPhase("installing");
    setError(null);
    const ids = await freshInstalledIds();
    const removePrevious = !!previous && previous !== target.ollamaPullId && isInstalledModel(previous, ids);
    const unsubscribe = bridge.onModelInstallProgress((p) => {
      if (p.model === target.ollamaPullId) setProgress(p);
    });
    try {
      await bridge.installModel(target.ollamaPullId);
      // L'ancien modèle n'est supprimé QU'APRÈS l'installation réussie du nouveau
      // (jamais de Mac sans modèle). Best-effort : son absence n'est pas une erreur.
      if (previous && removePrevious && bridge.removeModel) {
        setPhase("removing");
        try {
          await bridge.removeModel(previous);
        } catch {
          // Déjà absent, ou refus du main (modèle actif) : on n'échoue pas la bascule.
        }
      }
      setCurrentId(target.ollamaPullId);
      setInstalledNow(target.ollamaPullId);
      setPending(null);
      setPhase("done");
      installed.reload?.();
      // Stockage (modèle de conversation, tailles) suit le nouveau modèle sans remontage.
      notifyStorageInfoChanged();
      onModelChanged();
    } catch (err) {
      setPhase("error");
      setError(messageUtilisateur(err, "Le modèle n'a pas pu être changé. Réessayez."));
    } finally {
      unsubscribe();
      setProgress(null);
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
          Changer de modèle
        </h2>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Les choix ci-dessous fonctionnent sur votre Mac. Changer télécharge le nouveau
          modèle, puis supprime l&apos;ancien pour libérer l&apos;espace disque.
        </p>
      </div>

      <div
        className={cn(
          "grid gap-3",
          visibleModelCards(choices).length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3",
        )}
      >
        {visibleModelCards(choices).map(({ kind, model }) => {
          const { title, icon: IconCmp } = SWITCH_CARD_META[kind];
          const ragLine = modelCardRagLine({ kind, model });
          const isSelected = currentId === model.ollamaPullId;
          const isInstalled = isInstalledModel(model.ollamaPullId, installedIds);
          const isCurrent = isSelected && isInstalled;
          // Liste inconnue : carte sélectionnée non cliquable, sans badge (rien d'affirmé).
          const locked = isCurrent || (isSelected && listUnknown);
          const isReco = choices.recommended === kind;
          const isPending = pending?.ollamaPullId === model.ollamaPullId;
          return (
            <button
              key={kind}
              type="button"
              disabled={busy || locked}
              aria-pressed={isPending}
              data-model-card={model.ollamaPullId}
              onClick={() => {
                setPhase("idle");
                setError(null);
                setPending(model);
              }}
              className={cn(
                "relative flex w-full min-w-0 flex-col items-start gap-1.5 rounded-lg border p-4 text-left text-sm transition-colors",
                isPending
                  ? "border-primary ring-2 ring-primary/30 bg-muted/40"
                  : "border-input",
                locked ? "opacity-100" : busy ? "opacity-60" : "hover:bg-muted/30",
              )}
            >
              <span className="flex w-full min-w-0 items-center gap-2 font-semibold">
                <IconCmp className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
                <span className="truncate">{title}</span>
              </span>
              <span className="w-full min-w-0 text-xs text-muted-foreground">{ragLine}</span>
              <span className="w-full min-w-0 truncate font-mono text-[11px] text-muted-foreground">
                {model.ollamaPullId} · ≈ {formatBytes(model.sizeGb * 1024 ** 3)}
              </span>
              <span className="flex flex-wrap gap-1.5">
                {isCurrent ? (
                  <Badge className="gap-1 whitespace-nowrap text-[10px] font-normal">
                    <Check className="size-3 shrink-0" strokeWidth={1.5} />
                    Actuel
                  </Badge>
                ) : isSelected && !listUnknown ? (
                  <StatusBadge tone="warning" icon={TriangleAlert}>
                    Sélectionné, non installé
                  </StatusBadge>
                ) : null}
                {isReco ? (
                  <Badge variant="secondary" className="gap-1 whitespace-nowrap text-[10px] font-normal">
                    <Sparkles className="size-3 shrink-0" strokeWidth={1.5} />
                    Recommandé
                  </Badge>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>

      {pending && !busy ? (
        <div className="space-y-3 rounded-lg border border-input bg-muted/20 p-4">
          <div className="flex items-start gap-2.5">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-muted-foreground" strokeWidth={1.5} />
            <p className="text-[13px] leading-relaxed text-foreground">
              Vous êtes sûr ? <span className="font-medium">{pending.displayName}</span> (≈{" "}
              {formatBytes(pending.sizeGb * 1024 ** 3)}) sera téléchargé
              {reinstall
                ? " et installé sur votre Mac."
                : online
                  ? " et installé sur votre Mac. L'assistant utilise en ce moment le modèle en ligne : ce modèle servira quand vous le désactiverez."
                  : " et deviendra le modèle de l'assistant."}
              {announceRemoval ? " Le modèle actuel sera ensuite supprimé de votre Mac." : null}
              {!announceRemoval && announceMaybeRemoval
                ? " Le modèle actuel sera ensuite supprimé de votre Mac s'il y est installé."
                : null}
            </p>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => void confirmSwitch()}>
              {reinstall ? "Installer" : "Changer de modèle"}
            </Button>
            <Button size="sm" variant="outline" onClick={() => setPending(null)}>
              Annuler
            </Button>
          </div>
        </div>
      ) : null}

      {busy ? (
        <div className="space-y-2 rounded-lg border border-input bg-muted/20 p-4">
          <p className="flex items-center gap-2 text-[13px] text-foreground">
            <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
            {phase === "removing"
              ? "Suppression de l'ancien modèle…"
              : (progress?.status ?? "Téléchargement du nouveau modèle…")}
          </p>
          {phase === "installing" && typeof progress?.percent === "number" ? (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
              <div
                className="h-full rounded-full bg-primary transition-all"
                style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }}
              />
            </div>
          ) : null}
          <p className="text-[11.5px] text-muted-foreground">
            Le téléchargement se fait en arrière-plan, vous pouvez continuer à utiliser Praxia.
          </p>
        </div>
      ) : null}

      {phase === "done" ? (
        <p className="flex items-center gap-2 text-[13px] text-foreground">
          <Check className="size-4 text-primary" strokeWidth={1.5} />
          {online
            ? "Modèle installé. L'assistant utilise toujours le modèle en ligne ; ce modèle servira quand vous le désactiverez."
            : "Modèle changé. L'assistant utilise désormais le nouveau modèle."}
        </p>
      ) : null}

      {phase === "error" && error ? (
        <p className="flex items-start gap-2 text-[13px] text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
          <span>Le changement a échoué : {error} Le modèle actuel reste en service.</span>
        </p>
      ) : null}
    </div>
  );
}

/**
 * Réglage de la TAILLE DE CONTEXTE (num_ctx) du modèle. Curseur borné au palier
 * « sûr-RAM » par défaut ; un interrupteur « débloquer » l'étend jusqu'au max (à
 * risque). Appliquer relance le moteur local (contexte figé au spawn) ; si la
 * valeur fait échouer le démarrage d'Ollama, le main rétablit le réglage précédent.
 */
function ContextLengthControl() {
  const bridge = typeof window !== "undefined" ? window.praxia : undefined;
  const { status: aiStatus, data: aiView } = useAiModelSettings();
  const online = aiStatus === "online";
  // Mode inconnu : on ne laisse pas relancer le moteur local pour un réglage peut-être inopérant.
  const modeUnknown = aiStatus === "unknown";
  const locked = online || modeUnknown;
  const onlineWindow = aiView?.contextWindow;
  const [state, setState] = React.useState<ContextLengthState | null>(null);
  const [value, setValue] = React.useState(0);
  const [unlocked, setUnlocked] = React.useState(false);
  const [phase, setPhase] = React.useState<"idle" | "applying" | "done" | "error">("idle");
  const [error, setError] = React.useState<string | null>(null);
  const [confirming, setConfirming] = React.useState(false);

  React.useEffect(() => {
    if (!bridge?.getContextLengthState) return;
    let cancelled = false;
    void bridge
      .getContextLengthState()
      .then((s) => {
        if (cancelled) return;
        setState(s);
        setValue(s.contextLength);
        setUnlocked(s.contextLength > s.maxSafe);
      })
      .catch(() => {
        // Pont absent (dev navigateur) : section masquée, jamais de faux réglage.
      });
    return () => {
      cancelled = true;
    };
  }, [bridge]);

  // Pont natif requis (le contexte = relance du moteur, impossible hors Electron).
  if (!bridge?.setContextLength || state === null) return null;

  const safeMax = state.maxSafe;
  const cap = unlocked ? state.absoluteMax : safeMax;
  const stops = contextLengthStops(state.floor, cap);
  const snapped = nearestStop(value, stops);
  const idx = Math.max(0, stops.indexOf(snapped));
  const changed = snapped !== state.contextLength;
  const beyondSafe = snapped > state.maxSafe;
  const applying = phase === "applying";

  async function apply() {
    if (!bridge?.setContextLength) return;
    setConfirming(false);
    setPhase("applying");
    setError(null);
    try {
      const res = await bridge.setContextLength(snapped);
      setState((prev) => (prev ? { ...prev, contextLength: res.contextLength } : prev));
      setValue(res.contextLength);
      setUnlocked(res.contextLength > safeMax);
      setPhase("done");
      // Jauge et en-têtes de l'assistant lisent le contexte via useStorageInfo.
      notifyStorageInfoChanged();
      if (res.reverted) setError("Valeur refusée par le moteur — réglage précédent rétabli.");
    } catch (e) {
      setPhase("error");
      setError(messageUtilisateur(e, "Le réglage n'a pas pu être appliqué. Réessayez."));
    }
  }

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[15px] font-semibold tracking-tight text-foreground">Taille du contexte</h2>
        <p className="mt-1 text-[13px] text-muted-foreground">
          Combien de texte l&apos;IA garde en mémoire pendant une conversation. Plus c&apos;est grand,
          mieux elle suit les longues affaires — mais plus c&apos;est lent et gourmand en RAM.
          {online ? null : (
            <span data-testid="context-reco">
              {" "}Recommandé pour votre Mac :{" "}
              <span className="font-medium text-foreground">{formatCtxK(state.recommended)}</span>.
            </span>
          )}
        </p>
        {online ? (
          <p className="mt-2 text-[13px] text-foreground" data-testid="context-online-note">
            {onlineWindow
              ? `En ligne : contexte de ${formatCtxK(onlineWindow)}${aiView?.contextLimit ? "" : " géré automatiquement"}.`
              : "En ligne : contexte géré automatiquement."}{" "}
            Ce réglage ne s&apos;applique qu&apos;au modèle local.
          </p>
        ) : null}
      </div>

      <div className="space-y-3 rounded-lg border border-input p-4">
        <div className="flex items-baseline justify-between">
          <span className="text-[15px] font-semibold tabular-nums text-foreground">{formatCtxK(snapped)}</span>
          <span className="text-[11px] tabular-nums text-muted-foreground">
            Actuel : {formatCtxK(state.contextLength)} · reco {formatCtxK(state.recommended)}
          </span>
        </div>
        <input
          type="range"
          min={0}
          max={Math.max(0, stops.length - 1)}
          step={1}
          value={idx}
          disabled={applying || locked}
          onChange={(e) => setValue(stops[Number(e.target.value)] ?? state.floor)}
          className="w-full accent-primary"
          aria-label="Taille du contexte du modèle"
        />
        <div className="flex justify-between text-[10px] tabular-nums text-muted-foreground">
          <span>{formatCtxK(stops[0] ?? state.floor)}</span>
          <span>{formatCtxK(cap)}</span>
        </div>
      </div>

      <label className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
        <input
          type="checkbox"
          checked={unlocked}
          disabled={applying || locked}
          onChange={(e) => {
            const on = e.target.checked;
            setUnlocked(on);
            if (!on && value > state.maxSafe) setValue(state.maxSafe);
          }}
          className="size-3.5 accent-primary"
        />
        Débloquer au-delà du palier sûr ({formatCtxK(state.maxSafe)}) — déconseillé
      </label>

      {beyondSafe ? (
        <p className="flex items-start gap-2 text-[12.5px] text-amber-600">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
          <span>
            Au-delà du palier sûr : réponses nettement plus lentes et risque de saturation mémoire.
            Si le moteur refuse de démarrer, le réglage précédent est rétabli automatiquement.
          </span>
        </p>
      ) : null}

      {changed && !applying && !locked ? (
        confirming ? (
          <div className="space-y-3 rounded-lg border border-input bg-muted/20 p-4">
            <p className="text-[13px] leading-relaxed text-foreground">
              Appliquer <span className="font-medium">{formatCtxK(snapped)}</span> ? Le moteur local va
              redémarrer (quelques secondes) ; l&apos;assistant se reconnecte ensuite.
            </p>
            <div className="flex gap-2">
              <Button size="sm" onClick={() => void apply()}>
                Appliquer
              </Button>
              <Button size="sm" variant="outline" onClick={() => setConfirming(false)}>
                Annuler
              </Button>
            </div>
          </div>
        ) : (
          <Button size="sm" onClick={() => setConfirming(true)}>
            Appliquer (relance le moteur)
          </Button>
        )
      ) : null}

      {applying ? (
        <p className="flex items-center gap-2 text-[13px] text-foreground">
          <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
          Relance du moteur local avec le nouveau contexte…
        </p>
      ) : null}

      {phase === "done" && !error ? (
        <p className="flex items-center gap-2 text-[13px] text-foreground">
          <Check className="size-4 text-primary" strokeWidth={1.5} />
          {online
            ? `Contexte de ${formatCtxK(state.contextLength)} appliqué au modèle local. L'assistant utilise en ce moment le modèle en ligne.`
            : `Contexte appliqué. L'assistant utilise désormais ${formatCtxK(state.contextLength)}.`}
        </p>
      ) : null}

      {error ? (
        <p className="flex items-start gap-2 text-[13px] text-amber-600">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" strokeWidth={1.5} />
          <span>{error}</span>
        </p>
      ) : null}
    </div>
  );
}

// Garanties réelles du cloud souverain. PAS « chiffré de bout en bout » : un serveur
// d'inférence doit déchiffrer pour calculer. On affiche donc ce qui est vrai et tenable.
const LOCAL_STAYS_DEFAULT = "Le 100 % local reste le défaut, activable et révocable à tout instant.";
const PREMIUM_GUARANTEES: readonly string[] = [
  "Des modèles nettement plus puissants pour les affaires lourdes et le raisonnement long.",
  "Cloud souverain hébergé dans l'UE, conforme RGPD.",
  "Chiffré en transit (TLS 1.3) et pseudonymisé avant tout envoi.",
  "Zéro-rétention : vos données ne sont ni conservées ni utilisées pour entraîner un modèle.",
];

/** Bloc Premium : argumentaire + CTA (palier standard) ou consentement réel (palier premium). */
function PremiumBlock() {
  const { premium, loading: premiumLoading } = usePremium();
  const { consent, loading: llmLoading, setConsent } = usePremiumLlm();
  const { status: aiStatus, providerName } = useAiModelSettings();

  if (premiumLoading) return null;

  // Quand l'IA effective n'est pas locale, « le 100 % local reste le défaut » serait faux à l'écran.
  const guarantees =
    aiStatus === "local" ? [...PREMIUM_GUARANTEES, LOCAL_STAYS_DEFAULT] : PREMIUM_GUARANTEES;

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
          Besoin de plus de puissance ?
        </h2>
        <p className="mt-1 text-[13px] text-muted-foreground">
          {premiumIntro(aiStatus)}
        </p>
        <p className="mt-1 text-[13px] text-muted-foreground">{premiumOptionalNote(aiStatus, providerName)}</p>
      </div>

      {!premium ? (
        // ── Palier standard : argumentaire + appel à l'abonnement ──
        <Card className="overflow-hidden">
          <div className="flex items-start gap-4 px-5 py-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <Cloud size={18} strokeWidth={1.5} />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-medium text-foreground">
                Praxia Premium · IA cloud souveraine
              </p>
              <ul className="mt-3 space-y-2">
                {guarantees.map((g) => (
                  <li key={g} className="flex items-start gap-2 text-[12.5px] text-muted-foreground">
                    <Check className="mt-0.5 size-4 shrink-0 text-primary" strokeWidth={1.5} />
                    <span>{g}</span>
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={() => void window.praxia?.openPortal?.("/compte")}
                className="mt-4 inline-flex h-9 items-center gap-1.5 rounded-md bg-primary px-4 text-[13px] font-medium text-primary-foreground hover:bg-primary/90"
              >
                Passer à Premium
              </button>
            </div>
          </div>
        </Card>
      ) : (
        // ── Palier premium : consentement réel, désactivé par défaut ──
        <Card className="overflow-hidden p-0">
          <RowToggle
            icon={Sparkles}
            tone="zinc"
            title="Activer l'IA du cloud souverain Praxia"
            description={premiumConsentDescription(aiStatus)}
            value={consent}
            onToggle={() => void setConsent(!consent)}
          />
          <div className="flex items-start gap-2.5 bg-muted/40 px-5 py-3">
            <ShieldCheck
              size={14}
              strokeWidth={1.5}
              className="mt-0.5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <p className="text-[11.5px] leading-relaxed text-muted-foreground">
              {llmLoading
                ? "Lecture de votre choix de consentement…"
                : premiumConsentNote(aiStatus, consent, providerName)}
            </p>
          </div>
        </Card>
      )}
    </div>
  );
}

/** Page « Modèle IA » unifiée : modèles locaux (défaut gratuit) + changement de modèle + offre Premium cloud. */
export function ModelSection() {
  // Après une bascule de modèle, la liste des modèles installés est rechargée
  // (remontage de LocalModels — useModels ne fetch qu'au mount).
  const [refreshKey, setRefreshKey] = React.useState(0);
  return (
    <div className="space-y-10">
      {/* Où tourne l'assistant (en ligne, Premium) AVANT les cartes locales, dont un clic
          prépare un téléchargement de plusieurs Go. */}
      <div data-testid="model-page-online-failures" className="empty:hidden">
        <OnlineKeyFailures bridge={typeof window !== "undefined" ? window.praxia?.onlineProviders : undefined} />
      </div>
      <div data-testid="model-page-online" className="empty:hidden">
        <OnlineModelSection />
      </div>
      <div data-testid="model-page-online-context" className="empty:hidden">
        <OnlineContextSetting />
      </div>
      <div data-testid="model-page-premium" className="empty:hidden">
        <PremiumBlock />
      </div>
      <LocalModels key={refreshKey} />
      <div data-testid="model-page-switcher" className="empty:hidden">
        <ModelSwitcher onModelChanged={() => setRefreshKey((k) => k + 1)} />
      </div>
      <ContextLengthControl />
    </div>
  );
}
