import { useEffect, useState } from "react";
import {
  ThreadPrimitive,
  MessagePrimitive,
  ComposerPrimitive,
  AttachmentPrimitive,
  ActionBarPrimitive,
  AuiIf,
  useThread,
  useAuiState,
  useAui,
} from "@assistant-ui/react";
import {
  SendHorizontal,
  Square,
  Copy,
  RotateCcw,
  Paperclip,
  ThumbsUp,
  ThumbsDown,
  Pencil,
  X,
  Plus,
  Mic,
  ChevronDown,
  Loader2,
  Globe,
  Telescope,
  Plug,
  Bot,
  Sparkles,
  Check,
  Zap,
  AlignLeft,
  Brain,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuCheckboxItem,
  DropdownMenuSeparator,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
} from "@/components/ui/dropdown-menu";
import { useDictation } from "@/hooks/useDictation";
import { useElapsedSeconds } from "@/hooks/useElapsedSeconds";
import { useAgentDefs } from "@/hooks/useAgentDefs";
import {
  MODE_LABEL,
  useComposerPrefs,
  type AgentMode,
} from "@/lib/agent/composer-prefs";
import { useCapabilities } from "@/lib/agent/capabilities-store";
import { COMPETENCES, competenceById } from "@/lib/agent/competences";
import { parseAgentError } from "@/lib/agent/agent-error";
import { readPersistedError } from "@/lib/agent/early-persist";
import { isComposerLocked, useMainThreadResumePending } from "@/lib/agent/use-agent-chat-thread-runtime";
import { formatReasoningDuration, readReasoningMs } from "@/lib/agent/reasoning-duration";
import { latestContextTokens, contextPercent, readCompacted } from "@/lib/agent/context-usage";
import { formatCtxK } from "@/lib/context-length-stops";
import { useEffectiveContextLength } from "@/hooks/useEffectiveContextLength";
import { CompactionMarker } from "./CompactionMarker";
import { SummaryDialog } from "./SummaryDialog";
import { useAssistantReadiness, ASSISTANT_NOT_READY_MESSAGE } from "@/hooks/useAssistantReadiness";
import { useDownloadProgress, formatEta } from "@/hooks/useDownloadProgress";
import { useAgentScopeCaseId, useAgentScopeJurisdictionId } from "@/components/agent/PraxiaAgentRuntime";
import { MarkdownText } from "./markdown-text";
import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { LibraryMissingNotice } from "./LibraryMissingNotice";
import { CitationCheckBanner } from "./CitationCheckBanner";
import { readMaskedCounts } from "@/lib/agent/citation-check";
import { messageUtilisateur } from "@/lib/api/user-message";
import { formatPercent } from "../../../electron/format-units";
import { ContextNotice, FinishNotice, ThreadLiveStatus } from "./finish-notice";

/**
 * Suggestions de l'état vide selon la portée de la surface (lue via
 * `useAgentScopeCaseId`) : « ce dossier » n'a de sens QUE quand un dossier est
 * ouvert ; en portée cabinet, suggestions transverses.
 */
const SUGGESTIONS_DOSSIER = [
  "Résume cette affaire",
  "Liste les pièces de cette affaire",
  "Rédige une note de synthèse",
  "Cherche une affaire par client",
] as const;
const SUGGESTIONS_CABINET = [
  "Cherche une affaire par client",
  "Rédige une note de synthèse",
  "Quelles échéances cette semaine ?",
  "Résume l'activité récente du cabinet",
] as const;
// Portée bibliothèque juridique : questions de droit pur (trouver un texte
// précis, une solution juridique) — jamais de suggestions cabinet/dossiers,
// même si l'agent garde l'accès à ses outils.
const SUGGESTIONS_BIBLIOTHEQUE = [
  "Quelles sont les conditions de résiliation d'un bail commercial ?",
  "Trouve l'article du Code civil sur la prescription quinquennale",
  "Que prévoit le Code du travail pour le licenciement pour faute grave ?",
  "Jurisprudence récente sur la clause de non-concurrence",
] as const;

/** Choix de l'état vide selon la portée : dossier > bibliothèque > cabinet. */
export function pickEmptySuggestions(
  caseId: string | undefined,
  jurisdictionId: string | undefined,
): readonly string[] {
  if (caseId) return SUGGESTIONS_DOSSIER;
  if (jurisdictionId) return SUGGESTIONS_BIBLIOTHEQUE;
  return SUGGESTIONS_CABINET;
}

/** Un téléchargement de modèle local ne bloque la saisie qu'en mode local (en ligne, le chat n'en dépend pas). */
export function isModelDownloadBlocking(downloading: boolean, online: boolean): boolean {
  return downloading && !online;
}

/** Chat « façon Claude » de l'agent Praxia, habillé aux tokens DESIGN.md. */
export function Thread({ stealFocus = true }: { stealFocus?: boolean } = {}) {
  const caseId = useAgentScopeCaseId();
  const jurisdictionId = useAgentScopeJurisdictionId();
  const suggestions = pickEmptySuggestions(caseId, jurisdictionId);
  // Modèle local pas encore prêt (téléchargement en cours) : on verrouille la
  // saisie partout où l'on discute avec l'agent et on affiche le temps restant —
  // envoyer un message échouerait tant que le modèle n'est pas installé.
  const { model: modelLoading } = useDownloadProgress();
  // En ligne, la conversation ne dépend pas du modèle local en cours de téléchargement.
  const { online } = useAiModelSettings();
  const modelBusy = isModelDownloadBlocking(modelLoading !== null, online);
  // Assistant pas prêt (démarrage, moteur injoignable, modèle absent) : saisie
  // verrouillée et bandeau explicatif au lieu d'un envoi qui échouerait en silence.
  const { ready, reason: notReadyReason } = useAssistantReadiness();
  // Saisie verrouillée aussi pendant une réponse ou la reprise d'un flux après
  // rechargement : un second envoi ouvrirait une requête concurrente.
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const resumePending = useMainThreadResumePending();
  // Historique pas encore chargé : une question partirait sans parent et masquerait la conversation.
  const historyLoading = useAuiState((s) => s.thread.isLoading);
  const composerLocked = isComposerLocked({ isRunning, resumePending, modelBusy: modelBusy || !ready, historyLoading });
  return (
    <ThreadPrimitive.Root className="flex h-full min-h-0 flex-col bg-background">
      <ThreadPrimitive.Viewport className="flex-1 overflow-y-auto px-4 py-4">
        <ThreadPrimitive.Empty>
          <div className="flex h-full flex-col items-center justify-center gap-3 px-6 text-center">
            <p className="text-sm text-muted-foreground">
              {jurisdictionId && !caseId
                ? "Posez une question de droit, ou commencez par :"
                : "Demandez à Praxia, ou commencez par :"}
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {suggestions.map((p) => (
                <ThreadPrimitive.Suggestion key={p} prompt={p} send asChild>
                  <button
                    disabled={modelBusy || !ready}
                    className="rounded-full border border-border bg-card px-3 py-1.5 text-xs text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {p}
                  </button>
                </ThreadPrimitive.Suggestion>
              ))}
            </div>
          </div>
        </ThreadPrimitive.Empty>
        <ThreadPrimitive.Messages components={{ UserMessage, AssistantMessage }} />
        <RunningIndicator />
      </ThreadPrimitive.Viewport>
      {/* Début et fin de réponse annoncés aux lecteurs d'écran (le texte lui-même n'y passe pas). */}
      <ThreadLiveStatus />

      <ComposerPrimitive.Root className="flex flex-col gap-2 border-t border-border bg-background p-3">
        {/* Assistant pas prêt : on l'annonce avant l'envoi. Le téléchargement du
            modèle a son propre bandeau (ci-dessous), on n'affiche pas les deux. */}
        {notReadyReason && !modelBusy && (
          <div
            role="status"
            className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-[13px] text-muted-foreground"
          >
            {notReadyReason === "starting" && (
              <Loader2 size={14} strokeWidth={1.5} className="shrink-0 animate-spin" />
            )}
            <span className="flex-1 text-left">{ASSISTANT_NOT_READY_MESSAGE[notReadyReason]}</span>
          </div>
        )}
        {!notReadyReason && (
          <LibraryMissingNotice
            {...(caseId !== undefined ? { caseId } : {})}
            {...(jurisdictionId !== undefined ? { jurisdictionId } : {})}
          />
        )}
        {/* Modèle local en téléchargement : bandeau + temps restant. Tant qu'il
            n'est pas prêt, la saisie est verrouillée (envoyer échouerait). */}
        {modelLoading && (
          <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-[13px] text-muted-foreground">
            <Loader2 size={14} strokeWidth={1.5} className="shrink-0 animate-spin" />
            <span className="flex-1 text-left">
              Modèle local en téléchargement… {formatPercent(modelLoading.percent)}
              {modelLoading.etaSec !== undefined
                ? ` · ${formatEta(modelLoading.etaSec)} restant`
                : ""}
            </span>
          </div>
        )}
        {/* Jauge d'occupation du contexte du modèle, façon Claude (mise à jour à chaque tour). */}
        <ContextGauge />
        {/* Chips des pièces en attente (visible seulement quand un fichier est déposé). */}
        <AuiIf condition={({ composer }) => composer.attachments.length > 0}>
          <ComposerPrimitive.Attachments
            components={{ Attachment: ComposerAttachment }}
          />
        </AuiIf>
        <ActiveCapabilityChips />
        <div className="flex items-end gap-2">
          <ComposerPlusMenu />
          <ComposerPrimitive.Input
            rows={1}
            autoFocus={stealFocus}
            unstable_focusOnThreadSwitched={stealFocus}
            unstable_focusOnScrollToBottom={stealFocus}
            aria-label="Votre question à Praxia"
            disabled={composerLocked}
            placeholder={modelBusy ? "Modèle en cours de téléchargement…" : "Demandez à Praxia…"}
            className={cn(
              "flex-1 resize-none rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-1 focus-visible:ring-ring",
              composerLocked && "cursor-not-allowed opacity-60",
            )}
          />
          <ModeSelector />
          <DictationButton />
          <ComposerSendOrStop />
        </div>
      </ComposerPrimitive.Root>
    </ThreadPrimitive.Root>
  );
}

/**
 * Jauge d'occupation du contexte du modèle (« X / Yk · Z % »), façon Claude.
 * X = tokens du dernier tour (prompt + réponse, via metadata.custom.contextTokens) ;
 * Y = fenêtre EFFECTIVE : en local num_ctx adaptatif RAM (StorageInfo.contextLength), en
 * ligne la fenêtre exposée par le serveur (`contextWindow`) — jamais le contextWindow du
 * catalogue. Masquée tant que le mode ou le contexte effectif est inconnu. Se met à jour à chaque fin de tour (l'usage AI SDK arrive sur `finish`).
 */
export function ContextGauge() {
  const { status: aiStatus, data: aiView } = useAiModelSettings();
  const contextLength = useEffectiveContextLength();
  const used = useAuiState((s) => latestContextTokens(s.thread.messages) ?? 0);
  if (!contextLength) return null;
  const pct = contextPercent(used, contextLength);
  // Santé du remplissage, DOUBLÉE en texte (aria-valuetext) : l'info n'est jamais
  // portée par la seule couleur. Palette emerald/amber/red alignée sur
  // PerformanceHealthBadge (les tokens sémantiques success/warning/error sont absents du thème).
  const health = pct >= 90 ? "critique" : pct >= 70 ? "tendu" : "optimal";
  const barColor = pct >= 90 ? "bg-red-500" : pct >= 70 ? "bg-amber-500" : "bg-primary";
  // « fenêtre effective » = num_ctx adaptatif RAM, pas le contextWindow du catalogue.
  const unknownSize = aiStatus === "online" && aiView?.contextWindowMax === null;
  const windowKind = unknownSize ? "taille inconnue, valeur prudente" : aiStatus === "online" ? "fenêtre du modèle en ligne" : "fenêtre effective, adaptée à la RAM";
  const label = `Contexte du modèle (${windowKind}) : ${used.toLocaleString("fr-FR")} / ${contextLength.toLocaleString("fr-FR")} jetons — ${formatPercent(pct)} (${health})`;
  return (
    <div className="flex items-center gap-2 px-1 text-[10.5px] text-muted-foreground" title={label}>
      <span className="shrink-0 tabular-nums">
        {formatCtxK(used)} / {formatCtxK(contextLength)}
        {unknownSize ? " (taille inconnue)" : null}
      </span>
      <div
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={contextLength}
        aria-valuenow={used}
        aria-valuetext={label}
        className="h-1 flex-1 overflow-hidden rounded-full bg-muted"
      >
        <div className={`h-full rounded-full ${barColor} transition-all`} style={{ width: `${pct}%` }} />
      </div>
      <span className="shrink-0 tabular-nums">{formatPercent(pct)}</span>
    </div>
  );
}

/** « Envoyer » au repos, « Arrêter » (annule la génération) pendant que Praxia travaille. */
function ComposerSendOrStop() {
  const isRunning = useThread((t) => t.isRunning);
  if (isRunning) {
    return (
      <ComposerPrimitive.Cancel asChild>
        <Button type="button" aria-label="Arrêter" variant="secondary" className="h-9 w-9 shrink-0 p-0">
          <Square className="size-3.5" strokeWidth={1.5} />
        </Button>
      </ComposerPrimitive.Cancel>
    );
  }
  return (
    <ComposerPrimitive.Send asChild>
      <Button type="submit" aria-label="Envoyer" className="h-9 w-9 shrink-0 p-0">
        <SendHorizontal className="size-4" strokeWidth={1.5} />
      </Button>
    </ComposerPrimitive.Send>
  );
}

/**
 * Chips des capacités ACTIVES (web, approfondie, agent, compétence), juste au-dessus
 * du champ : l'avocat VOIT ce qui est sélectionné, et c'est appliqué à CHAQUE message
 * (l'état part au backend via body.capabilities). Chaque chip se retire d'un clic.
 */
function ActiveCapabilityChips() {
  const webSearch = useCapabilities((s) => s.webSearch);
  const deepResearch = useCapabilities((s) => s.deepResearch);
  const agentId = useCapabilities((s) => s.agentId);
  const competenceId = useCapabilities((s) => s.competenceId);
  const { data: agents } = useAgentDefs();

  const chips: { key: string; Icon: LucideIcon; label: string; remove: () => void }[] = [];
  if (webSearch)
    chips.push({ key: "web", Icon: Globe, label: "Recherche web", remove: () => useCapabilities.getState().toggle("webSearch") });
  if (deepResearch)
    chips.push({ key: "deep", Icon: Telescope, label: "Recherche approfondie", remove: () => useCapabilities.getState().toggle("deepResearch") });
  if (agentId)
    chips.push({ key: "agent", Icon: Bot, label: agents.find((a) => a.id === agentId)?.name ?? "Agent", remove: () => useCapabilities.getState().setAgent(null) });
  if (competenceId)
    chips.push({ key: "comp", Icon: Sparkles, label: competenceById(competenceId)?.label ?? "Compétence", remove: () => useCapabilities.getState().setCompetence(null) });

  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {chips.map(({ key, Icon, label, remove }) => (
        <span
          key={key}
          className="inline-flex items-center gap-1 rounded-full border border-border bg-muted px-2 py-0.5 text-xs text-foreground"
        >
          <Icon className="size-3 text-muted-foreground" strokeWidth={1.5} />
          {label}
          <button
            type="button"
            onClick={remove}
            aria-label={`Retirer ${label}`}
            className="ml-0.5 grid size-3.5 place-items-center rounded-full text-muted-foreground hover:bg-background hover:text-foreground"
          >
            <X className="size-3" strokeWidth={1.5} />
          </button>
        </span>
      ))}
    </div>
  );
}

/**
 * Menu « + » (façon ChatGPT). Items RÉELS uniquement :
 * — « Joindre un fichier » réutilise le flux ComposerPrimitive.AddAttachment
 *   existant (l'item EST le déclencheur via asChild) ; désactivé hors dossier
 *   (aucun adapter de pièces en portée cabinet).
 * — Section « Capacités » : recherche web, recherche approfondie, connecteurs,
 *   agent, compétence. Un item sans contenu est désactivé avec la raison
 *   (« Aucun agent… »), jamais annoncé « bientôt ».
 */
function ComposerPlusMenu() {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          aria-label="Ajouter"
          variant="outline"
          className="h-9 w-9 shrink-0 rounded-full p-0"
        >
          <Plus className="size-4" strokeWidth={1.5} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="min-w-[15rem]">
        <ComposerPrimitive.AddAttachment asChild>
          <DropdownMenuItem>
            <Paperclip strokeWidth={1.5} />
            Joindre un fichier
          </DropdownMenuItem>
        </ComposerPrimitive.AddAttachment>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Capacités
        </DropdownMenuLabel>
        <WebSearchToggle />
        <DeepResearchToggle />
        <ConnectorsSubmenu />
        <AgentSubmenu />
        <CompetenceSubmenu />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface McpConnectorRow {
  id: string;
  label: string;
  description: string;
}

/**
 * Sous-menu « Connecteurs » du menu « + » (ADR-020). Liste les connecteurs MCP curés
 * exposés par le pont Electron (`window.praxia.mcp`). Cocher/décocher persiste l'état
 * en main (ids validés là-bas) ; l'injection au backend se fait au DÉMARRAGE → un
 * changement prend effet « au prochain démarrage » (le toggle à chaud nécessiterait un
 * redémarrage du backend, hors scope). Hors app (navigateur dev) ou liste vide :
 * item désactivé honnête « Aucun connecteur disponible » (jamais « Bientôt »).
 */
function ConnectorsSubmenu() {
  const bridge = typeof window !== "undefined" ? window.praxia?.mcp : undefined;
  const [connectors, setConnectors] = useState<McpConnectorRow[]>([]);
  const [enabled, setEnabled] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);

  const refresh = () => {
    if (!bridge) return;
    void bridge.getSettings().then((s) => {
      setConnectors(s.connectors);
      setEnabled(s.enabled);
      setLoaded(true);
    });
  };

  useEffect(() => {
    if (!bridge) return;
    void bridge.getSettings().then((s) => {
      setConnectors(s.connectors);
      setEnabled(s.enabled);
      setLoaded(true);
    });
    // bridge est stable (exposé une fois par le preload) → effet au montage.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (id: string, on: boolean) => {
    if (!bridge) return;
    const next = on ? [...new Set([...enabled, id])] : enabled.filter((x) => x !== id);
    setEnabled(next);
    void bridge.setSettings({ enabled: next }).then((s) => {
      setConnectors(s.connectors);
      setEnabled(s.enabled);
    });
  };

  if (!bridge || (loaded && connectors.length === 0)) {
    return (
      <DropdownMenuItem disabled>
        <Plug strokeWidth={1.5} />
        Aucun connecteur disponible
      </DropdownMenuItem>
    );
  }

  return (
    <DropdownMenuSub onOpenChange={(open) => open && refresh()}>
      <DropdownMenuSubTrigger>
        <Plug strokeWidth={1.5} />
        Connecteurs
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        {connectors.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.id}
            checked={enabled.includes(c.id)}
            onCheckedChange={(value) => toggle(c.id, value === true)}
            onSelect={(e) => e.preventDefault()}
          >
            {c.label}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Actif au prochain démarrage
        </DropdownMenuLabel>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/**
 * Toggle « Recherche web » du menu « + ». Coché = capacité active (lue du store,
 * réactif) ; clic = bascule. L'état part au backend via body.capabilities
 * (transport réactif) → la route ajoute l'outil `rechercher_web` quand ON.
 */
function WebSearchToggle() {
  const checked = useCapabilities((s) => s.webSearch);
  return (
    <DropdownMenuItem
      onSelect={(e) => {
        e.preventDefault();
        useCapabilities.getState().toggle("webSearch");
      }}
    >
      <Globe strokeWidth={1.5} />
      Recherche web
      {checked ? <Check className="ml-auto size-4" strokeWidth={1.5} /> : null}
    </DropdownMenuItem>
  );
}

/**
 * Toggle « Recherche approfondie » du menu « + ». Coché = capacité active (réactif) ;
 * l'état part au backend via body.capabilities → la route ajoute l'outil
 * `recherche_approfondie` (boucle LOCALE pièces + pack juridique) quand ON.
 */
function DeepResearchToggle() {
  const checked = useCapabilities((s) => s.deepResearch);
  return (
    <DropdownMenuItem
      onSelect={(e) => {
        e.preventDefault();
        useCapabilities.getState().toggle("deepResearch");
      }}
    >
      <Telescope strokeWidth={1.5} />
      Recherche approfondie
      {checked ? <Check className="ml-auto size-4" strokeWidth={1.5} /> : null}
    </DropdownMenuItem>
  );
}

/**
 * Sous-menu « Agent » du menu « + » (Phase 4, Option A). Sélectionner un agent du
 * builder (/team) fait ADOPTER ses instructions (son system_prompt) au chat — PAS
 * exécuter son graphe complet. La sélection part au backend via body.capabilities
 * (agentId) → la route préfixe le system avec le system_prompt de l'agent.
 * « Aucun » remet à Praxia par défaut.
 */
function AgentSubmenu() {
  const agentId = useCapabilities((s) => s.agentId);
  const setAgent = (id: string | null) => useCapabilities.getState().setAgent(id);
  const { data, loading } = useAgentDefs();
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Bot strokeWidth={1.5} />
        Agent
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuCheckboxItem
          checked={agentId === null}
          onCheckedChange={() => setAgent(null)}
          onSelect={(e) => e.preventDefault()}
        >
          Aucun (Praxia par défaut)
        </DropdownMenuCheckboxItem>
        {loading ? (
          <DropdownMenuItem disabled>Chargement…</DropdownMenuItem>
        ) : data.length === 0 ? (
          <DropdownMenuItem disabled>Aucun agent (créez-en dans Assistants IA)</DropdownMenuItem>
        ) : (
          data.map((d) => (
            <DropdownMenuCheckboxItem
              key={d.id}
              checked={agentId === d.id}
              onCheckedChange={() => setAgent(d.id)}
              onSelect={(e) => e.preventDefault()}
            >
              {d.name}
            </DropdownMenuCheckboxItem>
          ))
        )}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/**
 * Sous-menu « Compétence » du menu « + ». Une compétence = un preset nommé
 * (instructions de style + capacités activées). « Aucune » remet à zéro. La
 * sélection part au backend via body.capabilities (competenceId) + injecte les
 * instructions de la compétence (CompetenceInstructions). Sélectionner une
 * compétence active aussi ses capacités (ex : Veille → recherche web).
 */
function CompetenceSubmenu() {
  const competenceId = useCapabilities((s) => s.competenceId);
  const setCompetence = (id: string | null) => useCapabilities.getState().setCompetence(id);
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <Sparkles strokeWidth={1.5} />
        Compétence
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuCheckboxItem
          checked={competenceId === null}
          onCheckedChange={() => setCompetence(null)}
          onSelect={(e) => e.preventDefault()}
        >
          Aucune
        </DropdownMenuCheckboxItem>
        {COMPETENCES.map((c) => (
          <DropdownMenuCheckboxItem
            key={c.id}
            checked={competenceId === c.id}
            onCheckedChange={() => setCompetence(c.id)}
            onSelect={(e) => e.preventDefault()}
          >
            {c.label}
          </DropdownMenuCheckboxItem>
        ))}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** Icône par mode : Concis = rapide/court · Standard = normal · Approfondi = réfléchi. */
const MODE_ICON: Record<AgentMode, LucideIcon> = {
  concis: Zap,
  standard: AlignLeft,
  approfondi: Brain,
};

/**
 * Sélecteur de mode de réponse (Concis / Standard / Approfondi), façon ChatGPT.
 * Le mode est RÉEL : il injecte une instruction de style dans le system prompt
 * (Concis → « va à l'essentiel » ; Approfondi → « raisonne étape par étape »).
 */
function ModeSelector() {
  const mode = useComposerPrefs((s) => s.mode);
  const setMode = useComposerPrefs((s) => s.setMode);
  const items: AgentMode[] = ["concis", "standard", "approfondi"];
  const ActiveIcon = MODE_ICON[mode];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="h-8 shrink-0 gap-1 px-1.5 text-muted-foreground"
          aria-label="Mode de réponse"
          title={`Mode de réponse : ${MODE_LABEL[mode]}`}
        >
          <ActiveIcon className="size-4" strokeWidth={1.5} />
          <ChevronDown className="size-3" strokeWidth={1.5} />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">
          Mode de réponse
        </DropdownMenuLabel>
        {items.map((m) => {
          const Icon = MODE_ICON[m];
          return (
            <DropdownMenuCheckboxItem
              key={m}
              checked={mode === m}
              onCheckedChange={() => setMode(m)}
              className="gap-2"
            >
              <Icon className="size-4" strokeWidth={1.5} />
              {MODE_LABEL[m]}
            </DropdownMenuCheckboxItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Dictée locale (Whisper, 100% sur l'appareil). Clic au repos → enregistre ;
 * re-clic → transcrit et AJOUTE le texte au composer. Pendant le chargement du
 * modèle (1ère utilisation) ou la transcription : spinner, désactivé, tooltip.
 */
function DictationButton() {
  const aui = useAui();
  const { status, recording, busy, error, start, stop } = useDictation();

  const handleClick = () => {
    void (async () => {
      if (recording) {
        const transcript = await stop();
        if (transcript) {
          const current = aui.composer().getState().text;
          const next = current ? `${current} ${transcript}` : transcript;
          aui.composer().setText(next);
        }
        return;
      }
      await start();
    })();
  };

  const title =
    status === "loading-model"
      ? "Chargement du modèle de dictée…"
      : status === "transcribing"
        ? "Transcription en cours…"
        : error
          ? messageUtilisateur(error, "Dictée indisponible. Réessayez.")
          : recording
            ? "Arrêter et insérer la dictée"
            : "Dicter (local)";

  return (
    <Button
      type="button"
      variant={recording ? "destructive" : "outline"}
      className={cn(
        "h-9 w-9 shrink-0 p-0",
        recording && "animate-pulse",
        error && !recording && !busy && "text-destructive",
      )}
      disabled={busy}
      onClick={handleClick}
      aria-label={title}
      title={title}
    >
      {busy ? (
        <Loader2 className="size-4 animate-spin" strokeWidth={1.5} />
      ) : (
        <Mic className="size-4" strokeWidth={1.5} />
      )}
    </Button>
  );
}

/** Puce d'une pièce déposée (en attente d'envoi) : nom + bouton retirer. */
function ComposerAttachment() {
  return (
    <AttachmentPrimitive.Root className="group flex max-w-[200px] items-center gap-1.5 rounded-md border border-border bg-muted px-2 py-1 text-xs text-foreground">
      <Paperclip className="size-3 shrink-0 text-muted-foreground" strokeWidth={1.5} />
      <span className="truncate">
        <AttachmentPrimitive.Name />
      </span>
      <AttachmentPrimitive.Remove
        className="ml-auto grid size-4 shrink-0 place-items-center rounded text-muted-foreground hover:bg-background hover:text-foreground"
        aria-label="Retirer la pièce"
      >
        <X className="size-3" strokeWidth={1.5} />
      </AttachmentPrimitive.Remove>
    </AttachmentPrimitive.Root>
  );
}

/** « Praxia réfléchit… » + points animés + secondes écoulées (preuve de vie). */
function ThinkingDots() {
  const elapsed = useElapsedSeconds(true); // démarre au montage de l'indicateur
  return (
    <div className="mb-3 flex items-center gap-2 px-1 text-sm text-muted-foreground">
      <span className="flex gap-1">
        <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:-0.3s]" />
        <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:-0.15s]" />
        <span className="size-1.5 animate-bounce rounded-full bg-muted-foreground/50" />
      </span>
      <span>Praxia réfléchit…</span>
      {elapsed >= 1 && (
        <span className="tabular-nums text-muted-foreground/70">{formatReasoningDuration(elapsed * 1000)}</span>
      )}
    </div>
  );
}

/**
 * Indicateur d'attente AVANT que l'agent commence à répondre (laps entre l'envoi
 * et le 1er token). Dès que le message assistant existe, c'est CE message qui
 * porte l'indicateur (cf. AssistantMessage) → jamais deux indicateurs à la fois.
 */
function RunningIndicator() {
  const showGap = useAuiState((s) => {
    if (!s.thread.isRunning) return false;
    const msgs = s.thread.messages;
    return msgs[msgs.length - 1]?.role === "user";
  });
  if (!showGap) return null;
  return <ThinkingDots />;
}

/**
 * Raisonnement « chain-of-thought » du modèle.
 * Toujours replié : l'avocat ne voit pas le texte s'écrire. Un clic sur le
 * libellé ouvre le détail (en cours ou terminé).
 */
export function ReasoningBlock({
  text,
  durationMs,
  live,
}: {
  text: string;
  durationMs: number | null;
  live: boolean;
}) {
  if (!text.trim()) return null;
  const label = live
    ? "Raisonnement en cours…"
    : durationMs !== null
      ? `Réflexion durant ${formatReasoningDuration(durationMs)}`
      : "Réflexion de Praxia";
  return (
    <details className="my-1 text-xs text-muted-foreground">
      <summary className="cursor-pointer select-none opacity-70 hover:opacity-100">
        {live ? (
          <span className="inline-flex items-center gap-1.5">
            <Brain size={12} strokeWidth={1.5} className="inline" />
            {label}
          </span>
        ) : (
          label
        )}
      </summary>
      <div className="mt-1 whitespace-pre-wrap border-l-2 border-border pl-2">{text}</div>
    </details>
  );
}

// Le modèle émet son raisonnement en PLUSIEURS parts `reasoning` (fragments du
// stream, segments entre appels d'outil). Rendu part par part, chacune devenait
// un dropdown « Réflexion de Praxia » distinct (vu en réel : « The » seul, puis
// le bloc, EN + FR séparés). On les FUSIONNE en un seul bloc : la part `reasoning`
// individuelle ne rend rien, et AssistantMessage rend un unique bloc concaténé.
function ReasoningPartSilent() {
  return null;
}

/**
 * Bandeau d'erreur d'un message assistant (présentational, exporté pour test).
 * Monté via MessagePrimitive.Error quand le run se termine en erreur (provider
 * injoignable, abort du watchdog d'inactivité…). `error` = erreur brute du statut
 * du message (JSON { code, message } envoyé par le serveur), lue par parseAgentError.
 * `retry` : bouton « Réessayer » qui relance le dernier tour (sans renvoyer la
 * question) — à n'activer que dans le contexte d'un message.
 */
export function AssistantErrorNotice({ error, retry = false }: { error?: unknown; retry?: boolean }) {
  const { message, advice } = parseAgentError(error);
  return (
    <div
      role="alert"
      className="mt-2 rounded-md border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive"
    >
      <p className="font-medium">La génération a échoué.</p>
      <p className="mt-0.5 text-xs opacity-80">{message}</p>
      <p className="mt-1 text-xs opacity-80">{advice}</p>
      {retry && (
        <ActionBarPrimitive.Reload asChild>
          <Button type="button" variant="outline" size="sm" className="mt-2 gap-1.5">
            <RotateCcw className="size-3.5" strokeWidth={1.5} />
            Réessayer
          </Button>
        </ActionBarPrimitive.Reload>
      )}
    </div>
  );
}

function UserMessage() {
  return (
    <MessagePrimitive.Root className="group mb-3 flex flex-col items-end">
      <div className="max-w-[80%] rounded-2xl bg-primary px-3 py-2 text-sm text-primary-foreground">
        <MessagePrimitive.Parts />
      </div>

      {/* Action au survol : éditer puis renvoyer son message. */}
      <ActionBarPrimitive.Root className="mt-1 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
        <ActionBarPrimitive.Edit
          className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="Modifier"
        >
          <Pencil className="size-3.5" strokeWidth={1.5} />
        </ActionBarPrimitive.Edit>
      </ActionBarPrimitive.Root>
    </MessagePrimitive.Root>
  );
}

function AssistantMessage() {
  // Le message est « en train de réfléchir » tant qu'il tourne SANS contenu
  // visible (ni texte, ni raisonnement, ni appel d'outil). On affiche alors un
  // seul indicateur, remplacé par la réponse dès qu'un contenu arrive.
  const isThinking = useAuiState((s) => {
    if (s.message.status?.type !== "running") return false;
    return !s.message.content.some(
      (p) =>
        (p.type === "text" && p.text.trim().length > 0) ||
        p.type === "tool-call" ||
        (p.type === "reasoning" && p.text.trim().length > 0),
    );
  });
  // Tout le raisonnement du message fusionné en UN bloc (cf. ReasoningPartSilent).
  const reasoningText = useAuiState((s) =>
    s.message.content
      .filter((p): p is { type: "reasoning"; text: string } => p.type === "reasoning")
      .map((p) => p.text)
      .join("")
      .trim(),
  );
  // Durée de réflexion mesurée par le serveur (metadata.custom.reasoningMs).
  const reasoningMs = useAuiState((s) => readReasoningMs(s.message.metadata));
  const isRunning = useAuiState((s) => s.message.status?.type === "running");
  // Motif de fin (texte coupé, filtre, « Arrêter ») : ligne neutre sous la réponse.
  const messageStatus = useAuiState((s) => s.message.status);
  // Éléments masqués par le serveur, non trouvés dans la bibliothèque (metadata.custom.citationCheck).
  const citationMetadata = useAuiState((s) => s.message.metadata);
  const maskedCounts = readMaskedCounts(citationMetadata);
  // Erreur brute du statut (JSON { code, message } du serveur) pour le bandeau d'erreur.
  const messageError = useAuiState((s) => {
    const st = s.message.status;
    return st?.type === "incomplete" && st.reason === "error" ? st.error : undefined;
  });
  // Erreur ENREGISTRÉE d'un tour (message relu au rechargement) : réaffichée sous la
  // réponse partielle éventuelle, seulement si c'est le dernier message du fil.
  const persistedError = useAuiState((s) => readPersistedError(s.message.metadata));
  const isLast = useAuiState((s) => s.message.isLast);
  const hasContent = useAuiState((s) => s.message.content.length > 0);
  // Drapeau de compaction : vrai quand une partie de la conversation a ete resumee
  // avant ce message pour tenir dans le contexte du modele local.
  const compacted = useAuiState((s) => readCompacted(s.message.metadata));
  // remoteId du fil actif — persiste dans threadItems via ActiveThreadTracker.
  // Utilisé pour fetcher le résumé glissant quand le dialog de compaction s'ouvre.
  const activeThreadId = useAuiState((s) => {
    const item = s.threads.threadItems.find((t) => t.id === s.threads.mainThreadId);
    return item?.remoteId;
  });
  const [summaryOpen, setSummaryOpen] = useState(false);
  const staleError = persistedError !== null && messageError === undefined;
  // Échec ancien sans contenu, suivi d'autres messages : rien à montrer.
  if (staleError && !isLast && !hasContent) return null;
  return (
    <>
      {compacted ? (
        <CompactionMarker onView={() => setSummaryOpen(true)} />
      ) : null}
      <SummaryDialog
        open={summaryOpen}
        onOpenChange={setSummaryOpen}
        threadId={activeThreadId}
      />
      <MessagePrimitive.Root className="group mb-4 flex justify-start">
      <div className="w-full max-w-[88%] text-foreground">
        {isThinking ? (
          <ThinkingDots />
        ) : (
          <div className="text-sm leading-relaxed">
            {/* Un seul bloc de réflexion regroupant TOUS les fragments (durée si connue). */}
            <ReasoningBlock text={reasoningText} durationMs={reasoningMs} live={isRunning} />
            <MessagePrimitive.Parts components={{ Text: MarkdownText, Reasoning: ReasoningPartSilent }} />
          </div>
        )}

        <FinishNotice metadata={citationMetadata} status={messageStatus} />
        <ContextNotice metadata={citationMetadata} />

        <CitationCheckBanner masked={maskedCounts} />

        {/* N'apparaît QUE si le message est en erreur (modèle injoignable, watchdog…) */}
        <MessagePrimitive.Error>
          <AssistantErrorNotice error={messageError} retry />
        </MessagePrimitive.Error>
        {staleError && isLast ? <AssistantErrorNotice error={persistedError} retry /> : null}

        {/* Actions au survol */}
        <ActionBarPrimitive.Root className="mt-1 flex gap-1 opacity-0 transition-opacity group-hover:opacity-100">
          <ActionBarPrimitive.Copy
            className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Copier"
          >
            <Copy className="size-3.5" strokeWidth={1.5} />
          </ActionBarPrimitive.Copy>
          <ActionBarPrimitive.Reload
            className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="Régénérer"
          >
            <RotateCcw className="size-3.5" strokeWidth={1.5} />
          </ActionBarPrimitive.Reload>
          <ActionBarPrimitive.FeedbackPositive
            className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground data-[active]:text-foreground"
            aria-label="Bonne réponse"
          >
            <ThumbsUp className="size-3.5" strokeWidth={1.5} />
          </ActionBarPrimitive.FeedbackPositive>
          <ActionBarPrimitive.FeedbackNegative
            className="grid size-7 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground data-[active]:text-foreground"
            aria-label="Mauvaise réponse"
          >
            <ThumbsDown className="size-3.5" strokeWidth={1.5} />
          </ActionBarPrimitive.FeedbackNegative>
        </ActionBarPrimitive.Root>
      </div>
    </MessagePrimitive.Root>
    </>
  );
}
