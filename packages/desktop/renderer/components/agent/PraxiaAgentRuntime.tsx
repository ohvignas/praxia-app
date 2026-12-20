import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject,
  type ReactNode,
} from "react";
import {
  AssistantRuntimeProvider,
  useRemoteThreadListRuntime,
  useAui,
  useAuiState,
  type AssistantClient,
} from "@assistant-ui/react";
import {
  lastAssistantMessageIsCompleteWithToolCalls,
  lastAssistantMessageIsCompleteWithApprovalResponses,
  type UIMessage,
} from "ai";
import type { ResumableClientStorage } from "@assistant-ui/react-ai-sdk";
import { resolveBridge } from "@/lib/api/client";
import { useReportGeneration } from "@/lib/generation-activity";
import { buildAgentTransport, resumeStorageKey, type BridgeAuth } from "@/lib/agent/transport";
import { createThreadScopedResumeStorage, threadResumeKey } from "@/lib/agent/resume-storage";
import { caseAttachmentAdapter } from "@/lib/agent/attachment-adapter";
import { caseThreadListAdapter, lastThreadKey } from "@/lib/agent/thread-list-adapter";
import { appendMessage, setMessageFeedback } from "@/lib/agent/threads-api";
import { truncateTitle } from "@/lib/agent/thread-list-adapter";
import { parseAgentError } from "@/lib/agent/agent-error";
import { persistUserMessageEarly, type EarlyPersistDeps } from "@/lib/agent/early-persist";
import { useAgentChatThreadRuntime } from "@/lib/agent/use-agent-chat-thread-runtime";
import { CaseToolsUI } from "@/components/assistant-ui/tools/CaseToolsUI";
import { SearchDossiersToolUI } from "@/components/assistant-ui/tools/SearchDossiersToolUI";
import { SearchLegalLibraryToolUI } from "@/components/assistant-ui/tools/SearchLegalLibraryToolUI";
import { CreateDossierToolUI } from "@/components/assistant-ui/tools/CreateDossierToolUI";
import { CreateDocumentToolUI } from "@/components/assistant-ui/tools/CreateDocumentToolUI";
import { SendEmailToolUI } from "@/components/assistant-ui/tools/SendEmailToolUI";
import { WebSearchToolUI } from "@/components/assistant-ui/tools/WebSearchToolUI";
import { DeepResearchToolUI } from "@/components/assistant-ui/tools/DeepResearchToolUI";
import { FrontendTools } from "@/components/agent/frontend-tools";
import { ModeInstructions } from "@/components/agent/ModeInstructions";
import { CompetenceInstructions } from "@/components/agent/CompetenceInstructions";

/**
 * Portée de la surface agent courante : `caseId` du dossier ouvert, ou
 * `undefined` en portée cabinet. Consommé par le chat (ex : suggestions de
 * l'état vide, cf. thread.tsx) sans propager une prop à chaque composant.
 */
const AgentScopeContext = createContext<string | undefined>(undefined);

/** `caseId` de la surface agent englobante (`undefined` = portée cabinet). */
export function useAgentScopeCaseId(): string | undefined {
  return useContext(AgentScopeContext);
}

/**
 * `jurisdictionId` de la surface englobante — défini UNIQUEMENT en portée
 * « bibliothèque juridique » (onglet Assistant de la Bibliothèque). Permet au
 * chat d'adapter son état vide : questions de droit pur, pas de suggestions
 * cabinet/dossiers (l'agent garde ses outils, seul l'affichage change).
 */
const AgentJurisdictionContext = createContext<string | undefined>(undefined);

export function useAgentScopeJurisdictionId(): string | undefined {
  return useContext(AgentJurisdictionContext);
}

/**
 * Runtime agent partagé : provider assistant-ui + UI génératif des outils.
 * Utilisé par les surfaces (panneau global + onglet dossier + bibliothèque).
 * `caseId` absent = portée cabinet ; présent = portée dossier. `jurisdictionId`
 * (sans `caseId`) = portée « bibliothèque juridique » : RAG sur le pack installé.
 */
export function PraxiaAgentRuntime({
  caseId,
  jurisdictionId,
  children,
}: {
  caseId?: string;
  jurisdictionId?: string;
  children: ReactNode;
}) {
  const [bridge, setBridge] = useState<BridgeAuth | null>(null);

  useEffect(() => {
    let active = true;
    void resolveBridge().then((b) => {
      if (active) setBridge({ baseUrl: b.baseUrl, token: b.token });
    });
    return () => {
      active = false;
    };
  }, []);

  if (!bridge) {
    return <div className="p-4 text-sm text-muted-foreground">Connexion au moteur local…</div>;
  }
  return (
    <Inner
      bridge={bridge}
      {...(caseId !== undefined ? { caseId } : {})}
      {...(jurisdictionId !== undefined ? { jurisdictionId } : {})}
    >
      {children}
    </Inner>
  );
}

/** Texte d'une question (parts `text`), pour le titre provisoire du fil. */
function userText(message: UIMessage): string {
  return message.parts
    .map((p) => (p.type === "text" ? p.text : ""))
    .join(" ")
    .trim();
}

/**
 * Runtime de chat par fil (consommé par `runtimeHook` ci-dessous).
 *
 * Persistance immédiate (en plus de celle de fin de run de la lib, idempotente par id) :
 * - la question est écrite dès l'envoi (`onBeforeSend` du transport) : un rechargement
 *   en plein run la garde ; sur un fil neuf, le titre provisoire (question tronquée) est
 *   posé tout de suite au lieu de « Nouvelle conversation » ;
 * - l'échec d'un tour est porté par le message assistant du tour
 *   (`metadata.custom.error`, cf. `useAgentChatThreadRuntime`), écrit par la lib en fin
 *   de run, relu et réaffiché au rechargement avec « Réessayer ».
 * `aui` est celui du fil qui envoie (on est dans son `runtimeHook`).
 */
function useCaseChatRuntime(
  bridge: BridgeAuth,
  resumeStorage: ResumableClientStorage,
  caseId?: string,
  jurisdictionId?: string,
) {
  const aui = useAui();
  const deps: EarlyPersistDeps = {
    initialize: () => aui.threadListItem().initialize(),
    append: appendMessage,
  };

  const onBeforeSend = (lastUser: UIMessage, parentId: string | null) => {
    void persistUserMessageEarly(deps, lastUser, parentId)
      .then(() => {
        const title = parentId === null ? truncateTitle(userText(lastUser)) : null;
        const item = aui.threadListItem();
        // Valeur renvoyée : un échec de renommage tombe dans le `.catch` ci-dessous.
        return title && !item.getState().title ? item.rename(title) : undefined;
      })
      .catch((err: unknown) => console.warn("[agent] question non enregistrée:", err));
  };

  const { runtime } = useAgentChatThreadRuntime({
    transport: buildAgentTransport(bridge, resumeStorage, {
      ...(caseId ? { caseId } : {}),
      ...(jurisdictionId ? { jurisdictionId } : {}),
      onBeforeSend,
    }),
    // Après l'exécution d'un outil CLIENT (ex: ouvrir_dossier), relance
    // automatiquement le tour pour que le modèle poursuive sa réponse.
    // Composé avec le prédicat d'approbation HITL : sans lui, valider un outil
    // d'écriture (needsApproval) ne reprendrait JAMAIS le run (no-op silencieux).
    sendAutomaticallyWhen: (options) =>
      lastAssistantMessageIsCompleteWithToolCalls(options) ||
      lastAssistantMessageIsCompleteWithApprovalResponses(options),
    adapters: {
      // En portée dossier, déposer un fichier l'ajoute comme pièce du dossier.
      // En portée cabinet (pas de caseId), aucune pièce à classer : pas d'adapter.
      ...(caseId ? { attachments: caseAttachmentAdapter(caseId) } : {}),
      // Feedback 👍👎 persisté sur le backend local (les deux portées). Le
      // `remoteId` du fil actif vient du localStorage tenu à jour par
      // ActiveThreadTracker. Fire-and-forget : un échec réseau ne casse pas l'UI.
      feedback: {
        submit: ({ message, type }) => {
          const remoteId = readLastThread(caseId);
          if (!remoteId) return;
          void setMessageFeedback(remoteId, message.id, type).catch((err) =>
            console.warn("[agent] feedback non persisté:", err),
          );
        },
      },
    },
    describeError: (err) => {
      const { code, message } = parseAgentError(err.message);
      return { code, message };
    },
  });
  return runtime;
}

/** Dernier fil ouvert de la surface (clé scopée : cf. `lastThreadKey`, adapter). */
function readLastThread(caseId?: string): string | undefined {
  try {
    return window.localStorage.getItem(lastThreadKey(caseId)) ?? undefined;
  } catch {
    return undefined;
  }
}

/**
 * Suit le fil actif et persiste son `remoteId` dès qu'il existe. On lit l'id
 * LOCAL actif (`threads.mainThreadId`) puis on récupère le `remoteId`
 * correspondant dans `threads.threadItems`. Tant qu'un nouveau fil n'a pas de
 * message (pas encore de `remoteId`), on N'écrase PAS la dernière valeur réelle
 * — évite qu'un fil vide jetable écrase un vrai fil au rechargement.
 *
 * Annule aussi le run du fil SORTANT au changement de fil (changement de
 * conversation ou suppression du fil actif pendant « réfléchit ») : sans ça, le
 * run continue en arrière-plan et le spinner peut hanter le nouveau fil. On
 * capture les méthodes du fil actif (`aui.thread()`) tant qu'il est courant,
 * puis on appelle `cancelRun()` sur cette capture quand `mainThreadId` change —
 * au moment de l'effet, `aui.thread()` pointe déjà sur le NOUVEAU fil.
 */
function ActiveThreadTracker({
  caseId,
  activeThreadIdRef,
}: {
  caseId?: string;
  activeThreadIdRef: MutableRefObject<string | undefined>;
}) {
  const aui = useAui();
  const mainThreadId = useAuiState((s) => s.threads.mainThreadId);
  const activeRemoteId = useAuiState((s) => {
    const item = s.threads.threadItems.find((t) => t.id === s.threads.mainThreadId);
    return item?.remoteId;
  });
  const previousThreadRef = useRef<{
    id: string;
    thread: ReturnType<AssistantClient["thread"]>;
  } | null>(null);

  // Synchroniser la ref AU RENDU : le runtime peut lire le stockage tres tot
  // quand le fil bascule ; un effet (apres rendu) arriverait trop tard.
  activeThreadIdRef.current = mainThreadId;

  useEffect(() => {
    const previous = previousThreadRef.current;
    if (previous && previous.id !== mainThreadId) {
      const wasRunning = previous.thread.getState().isRunning;
      // Log opt-in : activer via `window.__PRAXIA_AGENT_DEBUG = true` dans la console.
      if ((globalThis as { __PRAXIA_AGENT_DEBUG?: boolean }).__PRAXIA_AGENT_DEBUG) {
        console.debug("[switch]", { from: previous.id, to: mainThreadId, wasRunning });
      }
      try {
        if (wasRunning) previous.thread.cancelRun();
      } catch {
        /* fil sortant déjà détruit : plus rien à annuler. */
      }
      // Vide la reprise du fil SORTANT tout de suite (le storage par-thread est deja
      // isole, ceci retire le residu pour que rien ne puisse etre repris apres switch).
      try {
        window.sessionStorage.removeItem(threadResumeKey(resumeStorageKey(caseId), previous.id));
      } catch {
        /* sessionStorage indisponible : pas bloquant. */
      }
    }
    previousThreadRef.current = { id: mainThreadId, thread: aui.thread() };
  }, [mainThreadId, aui, caseId]);
  useEffect(() => {
    if (!activeRemoteId) return;
    try {
      window.localStorage.setItem(lastThreadKey(caseId), activeRemoteId);
    } catch {
      /* localStorage indisponible : la persistance DB reste, on perd juste la reprise auto. */
    }
  }, [activeRemoteId, caseId]);
  return null;
}

/**
 * Nettoie l'id de stream resumable dès qu'un run se termine ALORS QUE LA SURFACE EST
 * MONTÉE (fin naturelle, erreur, ou Stop), ET au démontage si un run est en cours
 * (navigation pendant un run). La lib ne le nettoie QUE sur le marqueur `finish` du
 * flux — pas sur erreur/abort/cancel → un id périmé traînait en sessionStorage et, à
 * chaque remount (changement de page), déclenchait une reprise fantôme qui créait un
 * fil VIDE (« Nouvelle conversation » à l'infini) + l'erreur « Response with null body
 * status cannot have body ».
 *
 * Comportements :
 * - `isRunning` true→false MONTÉ  → clear() (fin de run normale / erreur / Stop).
 * - Démontage avec run en cours    → clear() (navigation pendant un run : le run est
 *   annulé par `ActiveThreadTracker.cancelRun()` au changement de fil — l'id resume
 *   ne doit pas survivre pour éviter un phantom au remount).
 * - Démontage sans run en cours    → no-op (aucun stream actif, rien à nettoyer).
 */
function ResumeStreamCleaner({ storage }: { storage: ResumableClientStorage }) {
  const isRunning = useAuiState((s) => s.thread.isRunning);
  const wasRunning = useRef(false);

  // Effet 1 : nettoie l'id dès qu'un run se termine monté (true→false).
  useEffect(() => {
    if (wasRunning.current && !isRunning) storage.clear();
    wasRunning.current = isRunning;
  }, [isRunning, storage]);

  // Effet 2 : nettoie au démontage SI un run était en cours.
  // Dépend de `storage` seulement → re-crée uniquement si `storage` change
  // (jamais en pratique). La ref `wasRunning` est lue à la fermeture du cleanup,
  // donc elle porte toujours la valeur courante au moment du démontage.
  useEffect(() => {
    return () => {
      if (wasRunning.current) storage.clear();
    };
  }, [storage]);

  return null;
}

/**
 * Export limité aux tests unitaires (WS2 Task 2.1) — permet de tester
 * ResumeStreamCleaner isolément sans monter tout le runtime assistant-ui.
 * @internal
 */
export { ResumeStreamCleaner as ResumeStreamCleanerForTest };

/**
 * Une réponse de l'assistant en cours d'écriture compte comme une rédaction en
 * cours : « Ouvrir l'article » demande alors « Rester / Ouvrir quand même ».
 */
function ThreadGenerationReporter() {
  const isRunning = useAuiState((s) => s.thread.isRunning);
  useReportGeneration(isRunning);
  return null;
}

export { ThreadGenerationReporter as ThreadGenerationReporterForTest };

function Inner({
  bridge,
  caseId,
  jurisdictionId,
  children,
}: {
  bridge: BridgeAuth;
  caseId?: string;
  jurisdictionId?: string;
  children: ReactNode;
}) {
  // Reprise : `remoteId` (id DB) du dernier fil ouvert sur cette surface. Passé
  // en `initialThreadId`, le runtime résout le fil (via la liste chargée ou
  // `adapter.fetch`) et l'OUVRE au montage — sinon il démarre un fil neuf.
  const [initialThreadId] = useState<string | undefined>(() => readLastThread(caseId));

  // Adapter MÉMOÏSÉ par scope : une nouvelle identité d'adapter à chaque render
  // ferait réinitialiser la liste côté assistant-ui (+ re-fetch des fils à
  // chaque re-render parent, ex. toggle de l'historique).
  const adapter = useMemo(() => caseThreadListAdapter(caseId), [caseId]);

  // Id du fil ACTIF, tenu a jour par ActiveThreadTracker pour scoper la reprise par conversation.
  const activeThreadIdRef = useRef<string | undefined>(undefined);

  // Stockage de l'id resumable PAR THREAD : chaque conversation lit/ecrit SA propre case
  // `${baseKey}.${threadId}`. Une conversation neuve lit du vide et ne reprend donc JAMAIS
  // le flux d'une autre conversation du meme espace (anti-fuite inter-conversation).
  const resumeStorage = useMemo(
    () => createThreadScopedResumeStorage(resumeStorageKey(caseId), () => activeThreadIdRef.current),
    [caseId],
  );

  // Persistance : `useRemoteThreadListRuntime` enveloppe le runtime de chat par fil. Le
  // thread-list adapter (scopé cabinet ou dossier) charge/sauvegarde les fils et
  // leurs messages sur le backend local chiffré, donc les conversations
  // survivent au changement de page/dossier et au rechargement.
  const runtime = useRemoteThreadListRuntime({
    // `runtimeHook` est appelé comme un hook par useRemoteThreadListRuntime
    // (contrat assistant-ui) — la règle rules-of-hooks ne le détecte pas ici.
    // eslint-disable-next-line react-hooks/rules-of-hooks
    runtimeHook: () => useCaseChatRuntime(bridge, resumeStorage, caseId, jurisdictionId),
    adapter,
    ...(initialThreadId ? { initialThreadId } : {}),
  });
  return (
    <AgentScopeContext.Provider value={caseId}>
    <AgentJurisdictionContext.Provider value={jurisdictionId}>
      <AssistantRuntimeProvider runtime={runtime}>
        <ActiveThreadTracker
          activeThreadIdRef={activeThreadIdRef}
          {...(caseId !== undefined ? { caseId } : {})}
        />
        <ResumeStreamCleaner storage={resumeStorage} />
        <ThreadGenerationReporter />
        <SearchDossiersToolUI />
        <CaseToolsUI />
        <SearchLegalLibraryToolUI />
        <CreateDossierToolUI />
        <CreateDocumentToolUI />
        <SendEmailToolUI />
        <WebSearchToolUI />
        <DeepResearchToolUI />
        <FrontendTools />
        <ModeInstructions />
        <CompetenceInstructions />
        {children}
      </AssistantRuntimeProvider>
    </AgentJurisdictionContext.Provider>
    </AgentScopeContext.Provider>
  );
}
