import { Building2, History } from "lucide-react";
import { BrandLogo } from "@/assets/brand/BrandLogo";
import { useEffect, useRef, useState } from "react";
import { useMatch } from "react-router-dom";
import { useAui, useAuiState } from "@assistant-ui/react";
import { useAlia } from "./useAlia";
import { useModels } from "@/hooks/useModels";
import { useAiModelSettings } from "@/hooks/useAiModelSettings";
import { aiLocationLabel, aiStatusChip, modelStatusTitle } from "@/lib/ai-model-copy";
import { useEffectiveContextLength } from "@/hooks/useEffectiveContextLength";
import { formatContextLabel } from "@/components/assistant-ui/context-label";
import { PraxiaAgentRuntime } from "@/components/agent/PraxiaAgentRuntime";
import { AgentThreadList } from "@/components/agent/AgentThreadList";
import { Thread } from "@/components/assistant-ui/thread";
import { ErrorBoundary } from "@/components/common/ErrorBoundary";

/** Pré-remplit le champ de l'assistant avec le texte demandé (ex. depuis la recherche ⌘K). */
function DraftPrefill({ visible }: { visible: boolean }) {
  const { draft, clearDraft } = useAlia();
  const aui = useAui();
  // Le runtime ouvre d'abord un fil vierge puis bascule (asynchrone) sur le dernier fil
  // enregistré : écrire avant la fin de ce chargement perdrait le texte avec le fil abandonné.
  const settled = useAuiState((s) => !s.threads.isLoading && !s.thread.isLoading);
  const injected = useRef<string | null>(null);
  useEffect(() => {
    if (draft === null || !visible || !settled) return;
    aui.composer().setText(draft);
    injected.current = draft;
    clearDraft();
  }, [draft, visible, settled, aui, clearDraft]);
  // Page quittée sans envoyer : le brouillon injecté ne doit pas rester dans le composer
  // (sauf si l'avocat l'a retouché : ce texte est le sien).
  useEffect(() => {
    if (visible || injected.current === null) return;
    if (aui.composer().getState().text === injected.current) aui.composer().setText("");
    injected.current = null;
  }, [visible, aui]);
  return null;
}

/** Ouvre un fil neuf quand une autre page l'a demandé (ex. « Discuter avec l'IA » des réglages). */
function NewThreadOnOpen({ visible }: { visible: boolean }) {
  const { newThreadRequested, clearNewThreadRequest } = useAlia();
  const aui = useAui();
  // Même garde que le brouillon : attendre la fin du chargement des fils, sinon la bascule
  // automatique vers le dernier fil enregistré écraserait le fil neuf.
  const settled = useAuiState((s) => !s.threads.isLoading && !s.thread.isLoading);
  useEffect(() => {
    if (!newThreadRequested || !visible || !settled) return;
    // Échec improbable : on reste sur le fil courant (jamais de rejet non géré).
    void Promise.resolve(aui.threads().switchToNewThread()).catch(() => {});
    clearNewThreadRequest();
  }, [newThreadRequested, visible, settled, aui, clearNewThreadRequest]);
  return null;
}

function AssistantSurface({ visible }: { visible: boolean }) {
  const { clearDraft } = useAlia();
  const models = useModels();
  const contextLength = useEffectiveContextLength();
  const { status: aiStatus, providerName } = useAiModelSettings();
  // Taille de contexte réellement utilisée (en ligne : celle du serveur) ; rien si inconnue.
  const ctxLabel = formatContextLabel(contextLength) || null;
  const [historyOpen, setHistoryOpen] = useState(true);
  const titleRef = useRef<HTMLHeadingElement>(null);

  // Arrivée sur la page : le focus va au titre (la page vient de changer pour le lecteur d'écran).
  useEffect(() => {
    if (visible) titleRef.current?.focus();
  }, [visible]);

  // Brouillon non consommé quand on quitte la page : on le jette (il ne doit pas ressurgir plus tard).
  const wasVisible = useRef(visible);
  useEffect(() => {
    if (wasVisible.current && !visible) clearDraft();
    wasVisible.current = visible;
  }, [visible, clearDraft]);

  // Statut honnête : vert SEULEMENT quand le backend annonce un modèle.
  const modelAvailable = aiStatus === "online" || models.data.length > 0;
  const statusDotClass = modelAvailable ? "bg-success" : "bg-muted-foreground/40";
  const statusTitle = modelStatusTitle(aiStatus, { available: models.data.length > 0, loading: models.loading }, providerName);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex min-h-14 shrink-0 items-center gap-3 border-b border-border px-4 py-2">
        <BrandLogo variant="mark" decorative className="size-7" />
        <div className="min-w-0">
          <h1
            ref={titleRef}
            tabIndex={-1}
            className="text-2xl font-semibold leading-none tracking-tight text-foreground focus:outline-none"
          >
            Assistant Praxia
          </h1>
          <p className="mt-1 text-xs leading-tight text-muted-foreground">
            {/* Pas de nom technique de modèle : où tourne l'IA, selon le réglage réel. */}
            {aiLocationLabel(aiStatus, providerName)}
            {ctxLabel ? ` · ${ctxLabel}` : ""}
          </p>
        </div>
        <span className="ml-2 inline-flex h-7 items-center gap-1.5 rounded-md border border-border bg-muted px-2 text-[12px] text-foreground">
          <Building2 size={11} strokeWidth={1.5} className="text-muted-foreground" />
          <span className="font-medium">Tout le cabinet</span>
        </span>
        <span className="ml-auto inline-flex items-center gap-1.5 text-xs text-muted-foreground" title={statusTitle}>
          <span className={`size-1.5 rounded-full ${statusDotClass}`} aria-label={statusTitle} /> {aiStatusChip(aiStatus)}
        </span>
        <button
          type="button"
          aria-label="Historique des conversations"
          aria-pressed={historyOpen}
          title="Historique"
          onClick={() => setHistoryOpen((v) => !v)}
          className={`grid size-8 place-items-center rounded-md hover:bg-muted ${
            historyOpen ? "bg-muted text-foreground" : "text-muted-foreground"
          }`}
        >
          <History size={14} strokeWidth={1.5} />
        </button>
      </header>

      <div className="min-h-0 flex-1">
        <PraxiaAgentRuntime>
          <NewThreadOnOpen visible={visible} />
          <DraftPrefill visible={visible} />
          <div className="flex h-full min-h-0">
            {historyOpen ? (
              <nav
                aria-label="Historique des conversations"
                className="w-[300px] shrink-0 border-r border-border bg-muted/20"
              >
                <AgentThreadList />
              </nav>
            ) : null}
            <div className="min-w-0 flex-1">
              {/* Colonne de lecture bornée : confortable sur grand écran. */}
              <div className="mx-auto h-full w-full max-w-[860px]">
                {/* Le focus reste là où l'arrivée l'a mis (titre) : le composer ne le reprend pas. */}
                <Thread stealFocus={false} />
              </div>
            </div>
          </div>
        </PraxiaAgentRuntime>
      </div>
    </div>
  );
}

/**
 * Page « Assistant » : l'agent Praxia (portée cabinet) en pleine page.
 *
 * Monté au niveau Layout (toujours en vie) et AFFICHÉ seulement sur /assistant : comme la
 * surface assistant d'un dossier, il est monté au 1er passage puis gardé monté (masqué en
 * CSS). Une navigation — y compris celle d'un outil de l'agent (`ouvrir_dossier`) — ne
 * démonte donc pas le runtime et ne coupe pas la réponse en cours.
 */
export function AssistantHost() {
  const visible = useMatch("/assistant") != null;
  const [mounted, setMounted] = useState(visible);
  useEffect(() => {
    if (visible) setMounted(true);
  }, [visible]);
  if (!mounted) return null;
  return (
    <div className={visible ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
      {/* Dans le conteneur masquable : une erreur en arrière-plan ne s'affiche pas sous les autres pages. */}
      <ErrorBoundary>
        <AssistantSurface visible={visible} />
      </ErrorBoundary>
    </div>
  );
}
