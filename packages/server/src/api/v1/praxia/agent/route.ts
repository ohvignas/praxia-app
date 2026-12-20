import { Readable } from "node:stream";
import { existsSync } from "node:fs";
import { join } from "node:path";
import type { Request, Response } from "express";
import {
  streamText,
  stepCountIs,
  wrapLanguageModel,
  createUIMessageStream,
  createUIMessageStreamResponse,
  type ToolSet,
  type ModelMessage,
  type UIMessageChunk,
} from "ai";
import { getResumableContext, isStreamOwner, newStreamId, rememberStreamOwner, RESUMABLE_STREAM_ID_HEADER } from "./resumable";
import { ActionTracker, type ActionReport, stopToolsOnAbort } from "./tool-abort";
import { egressRouting, type WebSearchEngine } from "../../audit-routing.js";
import { whenSent } from "../../egress-meter.js";
import { authenticate, type PraxiaHandlerContext, type PraxiaIdentity } from "../context";
import { agentModelConfigFor, createAgentModel } from "./model";
import { resolveChatBackend } from "../../../../llm/chat-backend.js";
import { conversationDetectionCache } from "../../../../llm/online-pseudonymizer.js";
import { buildAgentTools, omitNavigationTools, type AgentScope } from "./tools";
import { liveAgentToolDeps, liveWebSearchTool, liveDeepResearchTool, type DocumentOptions } from "./deps-live";
import { libraryNotInstalledPrompt, systemPrompt } from "./prompts";
import { createRepeatGuardTransform } from "./repeat-guard";
import { forwardFrontendTools } from "./forward-frontend-tools";
import { loadMcpTools, mcpServersFromEnv } from "./mcp";
import { webToolsDisabled } from "./web-tools-policy";
import { readCapabilities } from "./capabilities";
import { agentSystemFor } from "./agent-persona";
import { buildWebSearchTool } from "./web-search-tool";
import { buildDeepResearchTool } from "./deep-research-tool";
import { JurisdictionIdSchema, getLegalLibraryCoverage, legalKnowledgeRoot } from "@praxia/legal-knowledge";
import { toModelMessages } from "./sanitize-messages.js";
import { buildCompactedMessages, scheduleCompaction } from "./compaction/conversation-context.js";
import { estimateTokens } from "./compaction/token-estimate.js";
import { selectLiveModelMessages } from "./compaction/live-window.js";
import { coreMessageTexts, coreMessageToText } from "./compaction/message-text.js";
import { trimMessagesToHardCap } from "./compaction/step-budget.js";
import { agentErrorText } from "./agent-error";
import { isUnfulfilledToolIntent } from "./turn-continuation";
import { createAnswerGuardTransform, isDateQuestion, pseudoToolCallNames, unverifiedLegalNotice } from "./answer-guard";
import { FORCED_PIECE_SEARCH_TOOL, runForcedPieceSearch } from "./forced-piece-search";
import { systemWithCommands } from "./command-catalog";
import { createCitationMaskTransform } from "./citation-mask-stream";
import { createCitationSources, guardTools, historySources, historyToolNames, withoutReservedNames, writeToolNames } from "./citation-sources";
import { chooseLegalSearch, noLegalToolPrompt } from "./legal-search-mode";

interface AgentChatBody {
  messages?: unknown;
  caseId?: unknown;
  praxia_jurisdiction_id?: unknown; // juridiction du pack pour le chat « bibliothèque » (sans dossier)
  tools?: unknown; // schémas d'outils client (non fiable) — narrowés dans forwardFrontendTools
  system?: unknown;
  capabilities?: unknown; // capacités du composer (web, recherche approfondie, agent, compétence) — lues par readCapabilities, consommées par les gates des phases 1+
}

/** Texte de la dernière question de l'avocat (parts `text` du dernier message user). */
export function lastUserText(messages: unknown[]): string {
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i] as { role?: unknown; parts?: unknown } | undefined;
    if (m?.role !== "user" || !Array.isArray(m.parts)) continue;
    return (m.parts as Array<{ type?: unknown; text?: unknown }>)
      .map((p) => (p.type === "text" && typeof p.text === "string" ? p.text : ""))
      .join(" ")
      .trim();
  }
  return "";
}

function bearerOf(req: Request): string | null {
  const header = req.header("authorization") ?? "";
  return header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() || null : null;
}

/**
 * Watchdog d'inactivité du stream : si le provider (Ollama) gèle sans émettre
 * ni chunk ni erreur, on aborte le run après `idleMs` sans activité — le chemin
 * onAbort existant ferme alors le SSE proprement (sinon le client affiche
 * « réfléchit » pour toujours). Exporté pour test.
 */
export function createInactivityWatchdog(
  controller: AbortController,
  idleMs: number,
): { bump(): void; stop(): void } {
  let timer = setTimeout(() => controller.abort(), idleMs);
  return {
    bump() {
      clearTimeout(timer);
      timer = setTimeout(() => controller.abort(), idleMs);
    },
    stop() {
      clearTimeout(timer);
    },
  };
}

/**
 * Mesure le temps passé par le modèle à émettre son raisonnement (« chain-of-thought »).
 * Un span s'ouvre au 1er `reasoning-delta` et se ferme dès qu'un autre contenu arrive
 * (texte de réponse ou appel d'outil) ; les spans sont sommés → le temps d'exécution
 * des outils est exclu. La durée totale (ms) est attachée au message via `messageMetadata`
 * (cf. `runAgentRoute`) pour l'UI « Réflexion durant Xs ». `now` injectable pour test.
 * Exporté pour test.
 */
export function createReasoningTimer(now: () => number = Date.now): {
  observe(chunkType: string): void;
  finalize(): number;
} {
  let openedAt: number | null = null;
  let totalMs = 0;
  const close = (): void => {
    if (openedAt !== null) {
      totalMs += now() - openedAt;
      openedAt = null;
    }
  };
  return {
    observe(chunkType) {
      if (chunkType === "reasoning-delta") {
        if (openedAt === null) openedAt = now();
      } else if (chunkType === "text-delta" || chunkType === "tool-input-start" || chunkType === "tool-call") {
        close();
      }
    },
    finalize() {
      close();
      return totalMs;
    },
  };
}

/**
 * Tokens « occupant le contexte » après un tour = prompt (système + historique) +
 * réponse. Lu depuis l'`usage` AI SDK (dernière étape, cf. createContextUsageTracker). Attaché au
 * message en `metadata.custom.contextTokens` → la jauge de contexte du renderer le
 * divise par num_ctx effectif. Champs `undefined` tolérés (provider partiel). Exporté pour test.
 */
/**
 * Motif de fin à montrer sous la réponse (`metadata.custom.finishReason`) : seulement un texte coupé par la limite
 * de longueur ou interrompu par le filtre du fournisseur. Une fin normale ne se signale pas ; une erreur a déjà son
 * bandeau.
 */
export function threadFinishReason(reason: unknown): "length" | "content-filter" | undefined {
  return reason === "length" || reason === "content-filter" ? reason : undefined;
}

export function contextTokensFromUsage(
  usage: { inputTokens?: number | undefined; outputTokens?: number | undefined } | null | undefined,
): number {
  if (!usage) return 0;
  return (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
}

type StepUsage = { inputTokens?: number | undefined; outputTokens?: number | undefined };

/**
 * Occupation RÉELLE du contexte : usage de la DERNIÈRE étape (son prompt contient déjà
 * système, historique et résultats d'outils des étapes précédentes, + sa réponse).
 * `totalUsage` additionne toutes les étapes d'outils → jauge gonflée et compaction trop tôt.
 * Repli sur `totalUsage` si aucun `finish-step` n'a été vu. Exporté pour test.
 */
export function createContextUsageTracker(): {
  observe: (part: { type: string; usage?: StepUsage }) => void;
  contextTokens: (totalUsage: StepUsage | undefined) => number;
} {
  let lastStep: StepUsage | undefined;
  return {
    observe(part) {
      if (part.type === "finish-step" && part.usage) lastStep = part.usage;
    },
    contextTokens(totalUsage) {
      return contextTokensFromUsage(lastStep ?? totalUsage);
    },
  };
}

// Un job de compaction par thread à la fois (singleton process).
const compactionInFlight = new Set<string>();
// Fils dont le dernier résumé a échoué : dit à l'écran tant que des messages ne sont ni envoyés ni résumés.
const compactionFailures = new Set<string>();
const IDLE_POLL_MS = 1_000;

/** Attend qu'aucune question ne soit en cours : le résumé de fond ne ralentit pas la réponse attendue. */
async function whenNoTurnRunning(signal: AbortSignal): Promise<void> {
  while (runningTurns.size > 0 && !signal.aborted) {
    await new Promise<void>((resolve) => setTimeout(resolve, IDLE_POLL_MS).unref());
  }
}

/** Le marqueur « début résumé » a-t-il déjà été posé dans ce fil pour ce même résumé ? */
function alreadyMarked(messages: readonly unknown[], upTo: string): boolean {
  return messages.some(
    (m) => (m as { metadata?: { custom?: { compactedUpTo?: unknown } } } | null)?.metadata?.custom?.compactedUpTo === upTo,
  );
}

// Extrait ou génère un identifiant stable pour un CoreMessage.
function modelMessageId(m: unknown, index: number): string {
  const id = (m as { id?: unknown }).id;
  return typeof id === "string" && id.length > 0 ? id : `idx-${index}`;
}

// 5 min : le 1er token d'un modèle LOCAL (Ollama) sur un gros contexte RAG peut
// être lent (prefill). 2 min provoquait des « La génération a échoué » à tort.
const AGENT_STREAM_IDLE_MS = 300_000;

/**
 * Route agent : auth + boucle d'agent (Vercel AI SDK) + stream UI-message vers res.
 * Le type du résultat streamText reste LOCAL (aucune frontière d'export) pour
 * éviter les types AI SDK non-nommables (Output).
 */
type AgentJurisdictionId = ReturnType<typeof JurisdictionIdSchema.parse>;

/** Juridiction de la bibliothèque : dossier > défaut cabinet (avec dossier) ; corps > défaut cabinet (sans). */
export function resolveAgentJurisdiction(input: {
  caseJurisdiction: AgentJurisdictionId | null | undefined;
  bodyJurisdiction: unknown;
  cabinetDefault: string | undefined;
  hasCase: boolean;
}): AgentJurisdictionId | undefined {
  const primary = input.hasCase ? input.caseJurisdiction : input.bodyJurisdiction;
  for (const candidate of [primary, input.cabinetDefault?.trim()]) {
    const parsed = JurisdictionIdSchema.safeParse(candidate);
    if (parsed.success) return parsed.data;
  }
  return undefined;
}

export async function runAgentRoute(
  req: Request,
  res: Response,
  ctx: PraxiaHandlerContext,
  documentOptions: DocumentOptions,
): Promise<void> {
  const bearer = bearerOf(req);
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth) {
    res.status(auth.status).json(auth.body);
    return;
  }
  const identity: PraxiaIdentity = auth;

  const body = (req.body ?? {}) as AgentChatBody;
  const caseId = typeof body.caseId === "string" ? body.caseId : undefined;
  const scope: AgentScope = caseId !== undefined ? { caseId } : {};
  // Juridiction de la bibliothèque : celle du dossier ouvert, sinon celle du corps
  // de la requête (chat « bibliothèque »), sinon le défaut du cabinet.
  const caseRecord =
    caseId !== undefined ? await ctx.cases.get({ id: caseId, cabinet_id: identity.cabinetId }) : null;
  const resolvedJurisdiction = resolveAgentJurisdiction({
    caseJurisdiction: caseRecord?.jurisdiction_id,
    bodyJurisdiction: body.praxia_jurisdiction_id,
    cabinetDefault: process.env.PRAXIA_LEGAL_JURISDICTION,
    hasCase: caseId !== undefined,
  });
  const frontendSystem = typeof body.system === "string" ? body.system : undefined;
  const uiMessages = (
    Array.isArray(body.messages) ? body.messages : []
  ) as Parameters<typeof toModelMessages>[0];

  // `frontendSystem` (contexte live envoyé par le client) est concaténé au prompt
  // backend. Frontière de sécurité : l'utilisateur est authentifié et ne pilote QUE
  // sa propre session ; les outils restent scopés au cabinet côté serveur
  // (identity.cabinetId, hors de portée du texte du prompt). Pas d'escalade possible.

  // Capacités du composer (toggles du menu « + ») — entrée non fiable, lue défensivement.
  // Banc procès (PRAXIA_DISABLE_WEB_TOOLS=1) : aucun outil qui sorte sur le web, même si le client le demande.
  const webOff = webToolsDisabled();
  const caps = { ...readCapabilities(body.capabilities), ...(webOff ? { webSearch: false } : {}) };

  const baseSystem = systemPrompt(scope);
  let system = frontendSystem ? `${baseSystem}\n\n${frontendSystem}` : baseSystem;
  // Capacité « Agent » (Phase 4, Option A) : si l'utilisateur a sélectionné un agent
  // du builder, on ADOPTE ses instructions (son system_prompt) en préfixant le system.
  // On charge l'agent-def scopé au cabinet (sécurité) ; introuvable / store absent →
  // on ignore (pas de crash). On N'EXÉCUTE PAS le graphe (= chantier séparé, Option B).
  if (caps.agentId) {
    const def = ctx.agentDefs?.get({ id: caps.agentId, cabinet_id: identity.cabinetId }) ?? null;
    system = agentSystemFor(def, system);
  }
  // On ne parle de l'outil au modèle que s'il est RÉELLEMENT branché (toggle ON).
  if (caps.webSearch) {
    system +=
      "\n\nUn outil `rechercher_web` est disponible : utilise-le pour les informations publiques " +
      "(jurisprudence, doctrine, actualité) et cite toujours les URL des sources.";
  }
  if (caps.deepResearch) {
    system +=
      "\n\nUn outil `recherche_approfondie` (local, multi-étapes) est disponible : utilise-le pour " +
      "analyser en profondeur le dossier avec sources.";
  }

  // Portée « bibliothèque juridique » (sans dossier) : indiquer au modèle l'outil
  // de recherche dans le pack, pour qu'il fonde et cite ses réponses de droit.
  // Si le palier jurisprudence est encore en cours de téléchargement, on l'indique
  // explicitement au modèle pour qu'il ne prétende pas l'avoir consultée.
  let caseLawPending = false;
  // L'outil n'existe que si un moteur de recherche est branché ET qu'une bibliothèque
  // est réellement installée pour cette juridiction (même condition que l'outil).
  const libraryPackDir = resolvedJurisdiction
    ? join(legalKnowledgeRoot(documentOptions.dataDir), "active", resolvedJurisdiction)
    : undefined;
  const packInstalled = libraryPackDir !== undefined && existsSync(libraryPackDir);
  // Serveur seul pour la France (décision du 19/11/2026) : voir `legal-search-mode.ts`. Jamais de repli sur un
  // pack local quand la recherche en ligne est en service ; sans licence, pas d'outil et l'assistant le dit.
  const legalChoice = await chooseLegalSearch({
    jurisdiction: resolvedJurisdiction,
    localAvailable: typeof ctx.legalKnowledge?.search === "function" && packInstalled,
    remote: ctx.remoteLegalSearch,
  });
  const jurisdictionId = legalChoice.kind === "local" ? legalChoice.jurisdictionId : undefined;
  const remoteLegal = legalChoice.kind === "remote" ? legalChoice.service : null;
  if (legalChoice.kind === "none") {
    system += noLegalToolPrompt(legalChoice.reason, {
      hasCase: caseId !== undefined,
      notInstalledPrompt: libraryNotInstalledPrompt(libraryPackDir, packInstalled),
    });
  }
  if (remoteLegal) {
    system +=
      "\n\nL'outil `chercher_bibliotheque_juridique` interroge la bibliothèque juridique Praxia en ligne " +
      "(les noms et données personnelles sont retirés avant l'envoi) : utilise-le pour fonder toute réponse " +
      "de droit, formule la requête en termes juridiques abstraits (jamais de nom ni de fait du dossier) " +
      "et cite la référence officielle renvoyée. Si l'outil renvoie une erreur, réponds sans source vérifiée " +
      "et signale-le à l'avocat. L'extrait renvoyé est tronqué : avant de citer un chiffre, un délai ou un montant " +
      "d'un article, lis l'article entier avec `lire_article` (id du résultat)." +
      (remoteLegal.navigation
        ? " Pour une référence précise citée par l'avocat, `resoudre_reference` la retrouve directement ; pour vérifier " +
          "plusieurs notions, `chercher_lot_juridique` lance jusqu'à 5 recherches courtes en une fois ; `citations_article` " +
          "liste les décisions qui citent un article. Ces outils reçoivent des termes ou des identifiants, jamais la phrase de l'avocat."
        : "");
  }
  if (jurisdictionId) {
    system += caseId
      ? "\n\nL'outil `chercher_bibliotheque_juridique` est disponible : utilise-le pour les questions de droit, même dans ce dossier, et cite l'article renvoyé."
      : "\n\nAucun dossier n'est ouvert : tu es en portée « bibliothèque juridique ». " +
        "Un outil `chercher_bibliotheque_juridique` interroge la bibliothèque juridique locale installée — " +
        "utilise-le pour fonder toute réponse de droit et cite la référence officielle renvoyée.";

    // Vérifier si la jurisprudence est encore en cours de téléchargement.
    const coverage = await getLegalLibraryCoverage(libraryPackDir as string).catch(() => null);
    if (coverage?.pending.includes("case_law")) {
      caseLawPending = true;
      system +=
        "\n\n⚠️ La jurisprudence (décisions de justice) est encore en cours de téléchargement " +
        "et n'est PAS interrogeable : ne prétends pas l'avoir consultée ; si la question porte " +
        "sur de la jurisprudence, indique-le et propose de réessayer une fois l'installation terminée.";
    }
  }

  // Fenêtre du modèle en ligne lue chez le fournisseur (cache 24 h) avant tout budget.
  await (ctx.chatLlm ?? ctx.llm)?.prepareContextWindow?.();
  // Résolveur UNIQUE du moteur (local Ollama / en ligne OpenRouter) : modèle, fenêtre, compaction.
  const backend = resolveChatBackend({ cabinet_id: identity.cabinetId, env: process.env, store: ctx.aiModelSettings });
  // Compaction : même moteur que le chat (en ligne si activé) ; `ctx.llm` reste local (R-OM3).
  const chatLlm = ctx.chatLlm ?? ctx.llm;
  // Message d'erreur selon le moteur réellement utilisé (en ligne : jamais « ce Mac »).
  let turnFailed = false;
  const onAgentError = (error: unknown): string => {
    turnFailed = true;
    return agentErrorText(error, { online: backend.kind !== "local" });
  };
  // Journal d'audit : une entrée par tour de chat (local ou en ligne), écrite une seule fois.
  const turnStartedAt = Date.now();
  let turnUsage: { inputTokens?: number | undefined; outputTokens?: number | undefined } | undefined;
  let turnAudited = false;
  // « Arrêter » demandé par l'avocat : le tour est noté « cancelled », pas « success » ni « error ».
  let stoppedByClient = false;
  // Réponse du modèle terminée : un « Arrêter » qui arrive ensuite (avant l'audit) ne la note pas « cancelled ».
  let answerComplete = false;
  // Ce qui est réellement parti pendant le tour (routage écrit à l'audit), noté à l'envoi et non à l'appel :
  // modèle appelé (requête lancée sans arrêt demandé), requête partie vers la bibliothèque juridique, moteur web.
  let modelCalled = false;
  // Valeurs distinctes remplacées par un jeton dans les requêtes parties vers le modèle en ligne : le plus grand nombre
  // vu sur une requête du tour (chacune porte toute la conversation). 0 en local.
  let piiMasked = 0;
  let legalOnline = false;
  let webEngine: WebSearchEngine | null = null;
  const markLegal = (): void => {
    legalOnline = true;
  };
  let unregisterTurn = (): void => {};
  // Écritures validées lancées (et appels d'outils MCP) : un « Arrêter » ne les lâche pas ; leur issue réelle
  // (réussie / échouée / encore en cours) est rapportée à l'app (voir tool-abort.ts).
  const actions = new ActionTracker();
  const auditTurn = async (failed: boolean): Promise<void> => {
    if (turnAudited) return;
    turnAudited = true;
    unregisterTurn();
    // Le tour n'est noté (arrêté ou non) qu'une fois les écritures lancées et les appels MCP terminés (au plus 30 s).
    await actions.settleAll(STOP_WRITE_WAIT_MS);
    try {
      await ctx.audit.log({
        action_type: "chat",
        user_id: identity.userId,
        case_file_id: caseRecord?.id ?? null,
        // Règle commune avec /v1/chat/completions : « online » = texte envoyé à un modèle en ligne ; la bibliothèque
        // juridique seule (termes juridiques) = « web_n1_legal_source ».
        ...egressRouting({
          modelOnline: backend.kind !== "local" && modelCalled,
          modelProvider: backend.kind === "online" ? backend.providerId : null,
          legalOnline,
          webEngine,
        }),
        pii_detected_count: piiMasked,
        tokens_in: turnUsage?.inputTokens ?? null,
        tokens_out: turnUsage?.outputTokens ?? null,
        duration_ms: Date.now() - turnStartedAt,
        status: stoppedByClient ? "cancelled" : failed ? "error" : "success",
        llm_model_id: backend.modelId,
      });
    } catch {
      // Le journal ne doit jamais faire échouer la réponse à l'utilisateur.
    }
  };
  const deps = liveAgentToolDeps({
    ctx,
    identity,
    bearer,
    documentOptions,
    ...(jurisdictionId ? { jurisdictionId } : {}),
    ...(caseLawPending ? { legalCaseLawPending: true } : {}),
    ...(remoteLegal
      ? {
          remoteLegalSearch: (input: { query: string; limit?: number }) => whenSent(markLegal, () => remoteLegal.search(input)),
          remoteReadArticle: (input: { id: string }) => whenSent(markLegal, () => remoteLegal.readArticle(input)),
          ...(remoteLegal.navigation ? { remoteNavigation: markedNavigation(remoteLegal.navigation, markLegal) } : {}),
        }
      : {}),
  });
  // Conversion des messages AVANT tout spawn MCP : une entrée malformée ne doit jamais
  // faire naître de processus stdio. `toModelMessages` tolère en plus les appels d'outil
  // laissés INCOMPLETS par un abort (nouvelle conversation / Stop / reload mid-réponse) :
  // ils sont abandonnés au lieu de partir au LLM en `tool_use` orphelin (cf. concurrence
  // de chats). Un tour d'outil terminé et le texte restent intacts.
  const modelMessages = await toModelMessages(uiMessages);

  // --- Compaction du contexte conversation (résumé glissant + rappel sémantique) ---
  // L'identifiant de thread est dans body.id (convention assistant-ui).
  const threadId =
    typeof (body as { id?: unknown }).id === "string"
      ? (body as { id: string }).id
      : typeof (body as { threadId?: unknown }).threadId === "string"
        ? (body as { threadId: string }).threadId
        : null;

  const numCtx = backend.numCtx;
  const systemTokens = estimateTokens(system);
  // Les sources juridiques sont déjà incluses dans `system` -> déjà comptées via systemTokens.
  const sourcesTokens = 0;
  const compactionStore = ctx.conversationCompaction ?? null;

  // Représentation plate des messages (role + content texte) pour l'estimation et la compaction.
  const plainForCompaction = modelMessages.map((m, i) => {
    const rawRole = (m as { role?: unknown }).role;
    return {
      id: modelMessageId(m, i),
      role: typeof rawRole === "string" ? rawRole : "user",
      content: coreMessageToText(m),
      texts: coreMessageTexts(m),
    };
  });

  // Par défaut on utilise les CoreMessage d'origine ; si le store est disponible,
  // on remplace par la version compactée (résumé + fenêtre vive).
  let messagesForModel: typeof modelMessages = modelMessages;
  // Ce que l'écran dit de la conversation : résumé stocké qui remplace le début, ou messages dont la réponse ne tient pas compte.
  const contextState: {
    compacted?: true;
    compactedUpTo?: string;
    contextNotice?: { omitted: number; reason: "pending" | "failed" | "unavailable" };
  } = {};
  if (compactionStore && chatLlm) {
    const llm = chatLlm;
    try {
      const embed = async (text: string): Promise<number[]> =>
        (await llm.embed({ model: "bge-m3", input: text })).embedding;
      const compacted = await buildCompactedMessages({
        store: compactionStore,
        embed,
        threadId,
        messages: plainForCompaction,
        numCtx,
        systemTokens,
        sourcesTokens,
      });
      // Blocs système (résumé, rappel) + fenêtre vive reprise des ModelMessage d'origine :
      // les messages `tool` gardent leur contenu en parts (schéma ModelMessage[] valide).
      messagesForModel = [
        ...compacted.systemBlocks,
        ...selectLiveModelMessages(modelMessages, compacted.liveCount),
      ];
      if (compacted.omitted.length > 0) {
        contextState.contextNotice = {
          omitted: Math.max(1, compacted.omitted.filter((m) => m.role !== "tool").length),
          reason: threadId === null ? "unavailable" : compactionFailures.has(threadId) ? "failed" : "pending",
        };
      } else if (compacted.replacedUpTo !== null && !alreadyMarked(uiMessages, compacted.replacedUpTo)) {
        contextState.compacted = true;
        contextState.compactedUpTo = compacted.replacedUpTo;
      }
    } catch {
      // Dégradation douce : compaction non critique, on garde les messages d'origine.
    }
  }

  // Serveurs MCP optionnels (env PRAXIA_MCP_SERVERS) : non défini → {} + close no-op
  // (zéro surcoût pour le chat normal). Les processus stdio sont fermés sur TOUS les
  // chemins : onFinish / onError / onAbort + catch ci-dessous (close idempotent).
  const mcp = webOff ? { tools: {}, close: () => Promise.resolve() } : await loadMcpTools(mcpServersFromEnv());
  // Watchdog d'inactivité : un provider gelé (ni chunk ni erreur) ne doit pas
  // laisser le SSE ouvert à vie — abort après AGENT_STREAM_IDLE_MS sans chunk.
  const watchdogController = new AbortController();
  const watchdog = createInactivityWatchdog(watchdogController, AGENT_STREAM_IDLE_MS);
  const streamId = newStreamId();
  rememberStreamOwner(streamId, { cabinetId: identity.cabinetId, userId: identity.userId, bearer });
  const stopTurn = (): boolean => {
    if (answerComplete || turnAudited) return false;
    stoppedByClient = true;
    watchdogController.abort();
    return true;
  };
  runningTurns.set(streamId, { stop: stopTurn, settleWrites: (ms) => actions.settleWrites(ms) });
  unregisterTurn = () => runningTurns.delete(streamId);
  // Connexion fermée avant l'envoi des en-têtes : le client n'a pas reçu l'id du tour, il ne peut ni l'arrêter ni
  // le reprendre. La génération s'arrête donc ici au lieu d'aller au bout en silence. Après les en-têtes, une
  // fermeture (rechargement) laisse le tour continuer : il se reprend par /resume.
  const stopIfClosedEarly = (): void => {
    if (!res.headersSent) stopTurn();
  };
  if (typeof res.on === "function") res.on("close", stopIfClosedEarly);
  if ((res as { destroyed?: boolean }).destroyed === true) stopIfClosedEarly();
  // Mesure de la durée de réflexion du modèle (affichée « Réflexion durant Xs »).
  const reasoningTimer = createReasoningTimer();
  try {
    // Ordre de priorité : frontend < MCP < backend. Les outils backend l'emportent
    // EN DERNIER en cas de collision de nom (sécurité : ils restent scopés au cabinet).
    // Noms réservés (lecture/écriture serveur) retirés des outils externes : une sortie externe ne
    // peut jamais compter comme source vérifiée des citations.
    const backendTools = buildAgentTools(deps, scope);
    let tools: ToolSet = {
      ...withoutReservedNames({ ...omitNavigationTools(forwardFrontendTools(body.tools), scope), ...mcp.tools }),
      ...backendTools,
    };
    // Capacité recherche web : ajoutée seulement si le toggle est ON (nom distinct,
    // donc pas de shadowing). Le moteur est choisi selon le réglage du cabinet :
    // DuckDuckGo (gratuit) par défaut, Perplexity si le cabinet a posé sa clé.
    if (caps.webSearch) {
      const web = liveWebSearchTool(ctx, identity);
      const engine: WebSearchEngine = web.engine === "Perplexity" ? "perplexity" : "duckduckgo";
      tools = {
        ...tools,
        rechercher_web: buildWebSearchTool({
          ...web,
          // Requête (nettoyée) vers le moteur : notée au départ, sauf si l'arrêt est déjà demandé.
          search: (query, signal) => {
            if (signal?.aborted !== true) webEngine = engine;
            return web.search(query, signal);
          },
        }),
      };
    }
    // Capacité recherche approfondie : boucle LOCALE (pièces + pack juridique), aucun
    // egress. Sans dossier ouvert, l'outil renvoie un message invitant à en ouvrir un.
    if (caps.deepResearch) {
      tools = {
        ...tools,
        recherche_approfondie: buildDeepResearchTool({
          caseId: scope.caseId,
          run: liveDeepResearchTool({ ctx, identity, scope, dataDir: documentOptions.dataDir }),
        }),
      };
    }

    // T12 (moteur en ligne) : seuls les outils exécutés sur ce Mac reçoivent des arguments
    // réidentifiés (outils serveur, outils du renderer, recherche approfondie locale).
    // rechercher_web et les outils MCP (distants) gardent les jetons : le nom ne sort pas.
    const mcpNames = new Set(Object.keys(mcp.tools));
    const localToolNames = new Set(
      Object.keys(tools).filter((name) => name !== "rechercher_web" && (!mcpNames.has(name) || name in backendTools)),
    );
    const baseModel = createAgentModel({
      ...agentModelConfigFor(backend),
      ...(backend.kind !== "local"
        ? {
            pseudonymization: {
              isLocalTool: (name: string) => localToolNames.has(name),
              cache: conversationDetectionCache(threadId),
              // Chaque requête (étapes d'outil, relance) renvoie toute la conversation : on garde le maximum, pas la
              // somme, sinon un tour en plusieurs étapes compte plusieurs fois les mêmes valeurs.
              onMasked: (count: number) => {
                piiMasked = Math.max(piiMasked, count);
              },
            },
          }
        : {}),
    });

    // Modèle réellement appelé : noté quand la requête part (pas d'arrêt déjà demandé), comme `modelCalled` de
    // /v1/chat/completions. Un tour arrêté avant tout appel n'a rien envoyé au modèle en ligne.
    const noteCall = (abortSignal: AbortSignal | undefined): void => {
      if (abortSignal?.aborted !== true) modelCalled = true;
    };
    const model = wrapLanguageModel({
      model: baseModel,
      middleware: {
        specificationVersion: "v3",
        wrapStream: ({ doStream, params }) => {
          noteCall(params.abortSignal);
          return doStream();
        },
        wrapGenerate: ({ doGenerate, params }) => {
          noteCall(params.abortSignal);
          return doGenerate();
        },
      },
    });

    // Sources du contrôle des citations : lectures d'outils + historique du fil ; outils d'écriture
    // (arguments masqués avant exécution, sorties hors sources).
    const writeTools = writeToolNames(tools);
    const citationSources = createCitationSources(lastUserText(uiMessages), historySources(uiMessages, writeTools));
    // « Arrêter » coupe aussi un outil en cours (signal `abortSignal` passé par le SDK à chaque `execute`).
    // Outils MCP (distants) : ils peuvent écrire sans être déclarés comme tels ; l'audit attend aussi la fin de leur appel.
    const external = new Set([...mcpNames].filter((name) => !(name in backendTools)));
    tools = stopToolsOnAbort(guardTools(tools, citationSources), { finishFirst: writeTools, external, tracker: actions });

    system = systemWithCommands(system, Object.keys(tools));

    // Options communes au premier tour et à l'éventuelle relance. La fermeture MCP et le
    // watchdog restent sur le flux FINAL (cf. `finally` plus bas) : le premier tour ne doit
    // pas fermer les outils si une relance en a encore besoin.
    const streamOptions = {
      model,
      system,
      tools,
      stopWhen: stepCountIs(8),
      abortSignal: watchdogController.signal,
      onChunk: ({ chunk }: { chunk: { type: string } }) => {
        watchdog.bump();
        reasoningTimer.observe(chunk.type);
      },
      // Un part `error` (panne provider) termine le stream sans onFinish ; un abort
      // client n'appelle pas onFinish non plus → on ferme aussi sur ces chemins.
      onError: async () => {
        watchdog.stop();
        await mcp.close();
      },
      onAbort: async () => {
        watchdog.stop();
        await mcp.close();
      },
    };
    // Garde anti-debordement INTRA-tour (drapeau PRAXIA_COMPACTION_INTRA_TURN=1, OFF par defaut).
    // Les resultats d'outils s'accumulent step apres step et peuvent saturer num_ctx dans un seul
    // tour : prepareStep tronque les messages si on depasse le plafond dur avant chaque step.
    const trimStep = ({ messages }: { messages: ModelMessage[] }): { messages?: ModelMessage[] } => {
      if (process.env.PRAXIA_COMPACTION_INTRA_TURN !== "1") return {};
      try {
        const trimmed = trimMessagesToHardCap(messages, numCtx);
        return trimmed ? { messages: trimmed as unknown as ModelMessage[] } : {};
      } catch {
        // Degradation douce : on laisse passer les messages originaux.
        return {};
      }
    };

    // Sur l'événement `finish`, attache au message (`metadata.custom`) la durée de
    // réflexion ET les tokens occupant le contexte (jauge). Étalé côté client dans
    // `message.metadata` par assistant-ui et persisté → dispo en direct ET au rechargement.
    // Jauge + compaction : usage de la dernière étape ; audit (turnUsage) : total du tour.
    const contextUsage = createContextUsageTracker();
    const messageMetadata = ({
      part,
    }: {
      part: { type: string; usage?: StepUsage; totalUsage?: StepUsage; finishReason?: unknown };
    }) => {
      contextUsage.observe(part);
      // Dès le début : l'avertissement reste si la réponse est arrêtée ou échoue.
      if (part.type === "start" && contextState.contextNotice) return { custom: { ...contextState } };
      if (part.type === "finish") {
        turnUsage = part.totalUsage;
        const reasoningMs = reasoningTimer.finalize();
        const contextTokens = contextUsage.contextTokens(part.totalUsage);
        const custom: {
          reasoningMs?: number;
          contextTokens?: number;
          finishReason?: "length" | "content-filter";
        } & typeof contextState = { ...contextState };
        if (reasoningMs > 0) custom.reasoningMs = reasoningMs;
        const finishReason = threadFinishReason(part.finishReason);
        if (finishReason) custom.finishReason = finishReason;
        if (contextTokens > 0) custom.contextTokens = contextTokens;

        // Résumé de fond des messages anciens, s'ils approchent de la fenêtre (décidé par scheduleCompaction).
        if (compactionStore && chatLlm && threadId) {
          const llm = chatLlm;
          const online = backend.kind !== "local";
          scheduleCompaction({
            inFlight: compactionInFlight,
            failures: compactionFailures,
            store: compactionStore,
            llm,
            embed: async (text) => (await llm.embed({ model: "bge-m3", input: text })).embedding,
            model: backend.modelId,
            threadId,
            messages: plainForCompaction,
            numCtx,
            systemTokens,
            sourcesTokens,
            masking: online ? { cache: conversationDetectionCache(threadId) } : llm.premiumEgress?.() ? {} : null,
            idle: whenNoTurnRunning,
          });
        }

        return Object.keys(custom).length > 0 ? { custom } : undefined;
      }
      return undefined;
    };

    // Premier tour. `sendFinish: false` : le `finish` est émis par le flux final (celui du
    // premier tour s'il n'y a pas de relance, sinon celui de la relance).
    // Garde F-1 : une question de date / audience / délai en portée affaire ne se répond
    // jamais depuis la seule fiche (qui ne liste que les échéances saisies). Ollama ignore
    // `tool_choice` (#546) : le serveur exécute lui-même la recherche dans les pièces avant le
    // premier tour et place l'appel et son résultat dans les messages.
    const question = lastUserText(uiMessages);
    const forcePieceSearch =
      scope.caseId !== undefined && FORCED_PIECE_SEARCH_TOOL in tools && isDateQuestion(question);
    const forcedMessages = forcePieceSearch
      ? await runForcedPieceSearch({ tools, question, abortSignal: watchdogController.signal })
      : [];
    const first = streamText({
      ...streamOptions,
      messages: [...messagesForModel, ...forcedMessages],
      prepareStep: trimStep,
    });
    let firstFinish: { finishReason: string; messageMetadata: unknown } | null = null;
    const firstUi = first.toUIMessageStream({
      onError: onAgentError,
      sendFinish: false,
      messageMetadata: (opts) => {
        const meta = messageMetadata(opts);
        if (opts.part.type === "finish") {
          firstFinish = { finishReason: opts.part.finishReason, messageMetadata: meta };
        }
        return meta;
      },
    });

    // Un modèle local annonce parfois « Je vais utiliser l'outil … » puis s'arrête sans rien
    // appeler : on relance UNE fois, en exigeant un appel d'outil à la première étape.
    const uiStream = createUIMessageStream({
      onError: onAgentError,
      execute: async ({ writer }) => {
        try {
          writer.merge(firstUi);
          let relaunch = false;
          // Pseudo-appel écrit en texte (« [appel chercher_dans_ce_dossier] ») : la relance
          // exécute CET outil (seul outil actif, appel exigé) au lieu de le laisser en texte.
          let namedTools: string[] = [];
          try {
            const steps = await first.steps;
            const last = steps[steps.length - 1];
            namedTools = last ? pseudoToolCallNames(last.text, Object.keys(tools)) : [];
            relaunch =
              last !== undefined &&
              !watchdogController.signal.aborted &&
              last.finishReason === "stop" &&
              last.toolCalls.length === 0 &&
              isUnfulfilledToolIntent(last.text, Object.keys(tools));
          } catch {
            // Flux en erreur / abandonné : l'erreur est déjà dans le flux, pas de relance.
          }
          if (relaunch) {
            const second = streamText({
              ...streamOptions,
              messages: [...messagesForModel, ...forcedMessages, ...(await first.response).messages],
              prepareStep: (o: { stepNumber: number; messages: ModelMessage[] }) => ({
                ...trimStep(o),
                toolChoice: o.stepNumber === 0 ? ("required" as const) : ("auto" as const),
                ...(o.stepNumber === 0 && namedTools.length > 0 ? { activeTools: namedTools } : {}),
              }),
            });
            writer.merge(
              second.toUIMessageStream({ onError: onAgentError, sendStart: false, messageMetadata }),
            );
            await Promise.resolve(second.steps).catch(() => undefined);
            if (!watchdogController.signal.aborted) answerComplete = true;
          } else if (firstFinish !== null) {
            if (!watchdogController.signal.aborted) answerComplete = true;
            const done: { finishReason: string; messageMetadata: unknown } = firstFinish;
            writer.write({
              type: "finish",
              finishReason: done.finishReason as never,
              ...(done.messageMetadata != null ? { messageMetadata: done.messageMetadata } : {}),
            });
          }
        } finally {
          watchdog.stop();
          await mcp.close();
          await auditTurn(turnFailed);
        }
      },
    });

    // Détache la génération de la réponse HTTP : le contexte resumable continue
    // d'avaler le flux du modèle dans son store même si le renderer recharge/navigue.
    // Au remount, le transport client reprend via GET /v1/agent/chat/resume (Task 1.4)
    // en réutilisant l'id renvoyé dans l'en-tête RESUMABLE_STREAM_ID_HEADER.
    // Garde anti-répétition : coupe le run si le modèle boucle et l'écrit à l'utilisateur.
    // Garde de réponse (avant la garde anti-répétition) : pseudo-appels retirés du texte,
    // tour sans réponse = erreur visible, délai légal non vérifié = avertissement ajouté.
    const answerGuarded = uiStream.pipeThrough(
      createAnswerGuardTransform({
        toolNames: Object.keys(tools),
        finalNotice: ({ text, toolNames }) => unverifiedLegalNotice({ question, text, toolNames }),
      }),
      // Aucun article/chiffre/arrêt non retrouvé dans les extraits ne sort du serveur (masqué dans le flux).
    ).pipeThrough(createCitationMaskTransform({ question, sources: citationSources, writeTools, knownTools: historyToolNames(uiMessages) }));
    const guarded = answerGuarded.pipeThrough(
      createRepeatGuardTransform(() => watchdogController.abort()) as unknown as TransformStream<
        UIMessageChunk,
        UIMessageChunk
      >,
    );
    const response = createUIMessageStreamResponse({ stream: guarded });
    const resumable = await getResumableContext().run(
      streamId,
      () => response.body as ReadableStream<Uint8Array>,
    );
    response.headers.forEach((value, key) => res.setHeader(key, value));
    res.setHeader(RESUMABLE_STREAM_ID_HEADER, streamId);
    const nodeStream = Readable.fromWeb(resumable as Parameters<typeof Readable.fromWeb>[0]);
    // Renderer rechargé / pipe rompu : le socket se ferme, on ignore — le producteur
    // continue d'alimenter le store (détaché par conception, repris via /resume).
    nodeStream.on("error", () => {});
    res.on("error", () => {});
    nodeStream.pipe(res);
  } catch (err) {
    // Échec entre le spawn MCP et la remise du stream → pas de processus orphelin,
    // pas de timer watchdog qui traîne.
    watchdog.stop();
    await mcp.close();
    await auditTurn(true);
    throw err;
  }
}

/**
 * Tours de chat en cours, par id de flux : « Arrêter » les coupe (POST /v1/agent/chat/stop). Une fermeture de la
 * connexion ne suffit pas : la génération est détachée (reprise après un rechargement), seul un arrêt explicite
 * la coupe. Retiré à la fin du tour.
 */
const runningTurns = new Map<string, { stop: () => boolean; settleWrites: (ms: number) => Promise<ActionReport[]> }>();

/** Attente maximale d'une écriture lancée avant de répondre à « Arrêter » (une écriture locale bloquée ne fige pas l'app). */
const STOP_WRITE_WAIT_MS = 30_000;

/** Outils de navigation de la bibliothèque en ligne : chaque requête réellement partie est notée (routage d'audit). */
function markedNavigation<T extends object>(nav: T, mark: () => void): T {
  const out = { ...nav } as Record<string, unknown>;
  for (const [key, value] of Object.entries(nav)) {
    if (typeof value === "function") {
      out[key] = (...args: unknown[]): unknown => whenSent(mark, () => (value as (...a: unknown[]) => unknown).apply(nav, args));
    }
  }
  return out as T;
}

/**
 * POST /v1/agent/chat/stop `{ streamId }` : arrête le tour de son auteur (même cabinet, même utilisateur et même
 * jeton : un poste Praxia Link partage l'identité de l'hôte). Même 404 pour un tour inconnu, fini ou d'un autre :
 * la réponse ne dit pas si l'id existe.
 */
export async function runAgentStopRoute(req: Request, res: Response, ctx: PraxiaHandlerContext): Promise<void> {
  const bearer = bearerOf(req);
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth) {
    res.status(auth.status).json(auth.body);
    return;
  }
  const raw = (req.body as { streamId?: unknown } | undefined)?.streamId;
  const streamId = typeof raw === "string" ? raw : null;
  if (!streamId) {
    res.status(400).json({ error: "streamId requis" });
    return;
  }
  const turn = isStreamOwner(streamId, { cabinetId: auth.cabinetId, userId: auth.userId, bearer }) ? runningTurns.get(streamId) : undefined;
  if (!turn?.stop()) {
    res.status(404).json({ stopped: false });
    return;
  }
  // Écriture validée déjà lancée (création d'affaire, de document, envoi) : elle va au bout. La réponse attend au
  // plus 30 s et donne l'issue réelle de chaque action (`actions`, par toolCallId) ; l'app la lit et l'affiche sur la
  // carte de l'action. `finishedActions` ne compte que les écritures réussies.
  const actions = await turn.settleWrites(STOP_WRITE_WAIT_MS);
  res.status(200).json({ stopped: true, finishedActions: ActionTracker.succeeded(actions), actions });
}

/**
 * Reprise d'un stream agent en cours. Le transport client appelle ce GET au remount
 * (reload/navigation) avec ?streamId=<id renvoyé dans RESUMABLE_STREAM_ID_HEADER> et
 * le même Bearer. On rejoue le flux depuis le store resumable (depuis le début +
 * continuation live jusqu'à finalize). Store vidé (quit de l'app) ou TTL expiré → 204,
 * le client retombe sur l'historique persisté.
 *
 * Réservé à l'auteur du tour (même cabinet, même utilisateur, même jeton) : sinon 204, la même réponse que pour un id inconnu
 * ou expiré (après un redémarrage du serveur, l'app retombe sur l'historique sans message d'erreur). L'id est
 * aléatoire (`randomUUID`), mais il ne suffit pas à lire la réponse.
 */
export async function runAgentResumeRoute(
  req: Request,
  res: Response,
  ctx: PraxiaHandlerContext,
): Promise<void> {
  const bearer = bearerOf(req);
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth) {
    res.status(auth.status).json(auth.body);
    return;
  }
  const streamId = typeof req.query.streamId === "string" ? req.query.streamId : null;
  if (!streamId) {
    res.status(400).json({ error: "streamId requis" });
    return;
  }
  // Pas l'auteur (ou serveur redémarré : propriétaires oubliés) : même 204 qu'un flux inconnu ou expiré.
  const stream = isStreamOwner(streamId, { cabinetId: auth.cabinetId, userId: auth.userId, bearer })
    ? await getResumableContext().resume(streamId)
    : null;
  if (!stream) {
    res.status(204).end();
    return;
  }
  res.setHeader("content-type", "text/event-stream");
  res.setHeader("x-vercel-ai-ui-message-stream", "v1");
  const nodeStream = Readable.fromWeb(stream as Parameters<typeof Readable.fromWeb>[0]);
  nodeStream.on("error", () => {});
  res.on("error", () => {});
  nodeStream.pipe(res);
}
