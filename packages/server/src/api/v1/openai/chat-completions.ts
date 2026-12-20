// Handler /v1/chat/completions — drop-in OpenAI.
//
// Pipeline :
//   1. Auth Bearer (sauf override test)
//   2. Validation Zod du body
//   3. PII scan sur la concaténation des messages → count pour audit
//   4. Appel LLM local via ctx.llm.chat
//   5. PII scan sur la réponse
//   6. Audit log avec routing_decision="local"
//   7. Si stream:true → AsyncIterable<string> SSE
//      sinon → ChatCompletionsResponse JSON
import { randomBytes } from "node:crypto";

import { egressRouting, type EgressRouting } from "../audit-routing.js";
import { whenSent } from "../egress-meter.js";
import { agentErrorMessage } from "../praxia/agent/agent-error.js";
import { ChatCompletionsRequest } from "./openai-types.js";
import type {
  ChatCompletionsResponse,
  PraxiaResearchStep,
  PraxiaSource,
} from "./openai-types.js";
import {
  finishReasonOf,
  type HandlerContext,
  type HandlerOutcome,
  type LlmStreamEnd,
  type ServerLlmClient,
} from "./handler-context.js";
import {
  CASE_LEGAL_FULL_TEXT_CHARS,
  CASE_LEGAL_FULL_TEXTS,
  CASE_LEGAL_SOURCES_LIMIT,
  caseJurisdictionId,
  legalLibraryNotConsulted,
  maybeRetrieveCaseLegalSources,
  retrieveCaseLegalSourcesOnline,
  retrieveLegalSourcesForJurisdiction,
} from "./legal-context.js";
import { buildSystemPrompt, LEGAL_SEARCH_MISS_NOTICES, type LegalSearchMiss } from "./system-persona.js";
import { unverifiedLegalNotice } from "../praxia/agent/answer-guard.js";
import { estimateWholeCaseTokens, UNREAD_LABEL, wholeCaseBudgetTokens } from "./whole-case-context.js";
import { hitsToSources, runDeepResearch } from "../praxia/research/research-orchestrator.js";
import {
  formatStatusEvent,
  sseDeltaChunk,
  sseErrorEvent,
  sseFromCompleteResponse,
  sseRoleChunk,
  sseSourcesChunk,
  sseStopChunks,
  sseStepChunk,
  sseWithActivity,
  type PraxiaActivityStatus,
} from "./streaming.js";

/** Message affiché quand le moteur s'arrête en erreur ou sans motif de fin : la réponse n'est pas complète. */
const STREAM_INTERRUPTED_MESSAGE = "La réponse a été interrompue avant la fin.";

/** Fin de flux sans « stop » ni motif connu : traitée comme une interruption. */
class StreamEndedWithoutStop extends Error {}
/** Client parti pendant la préparation (recherche, textes de loi) : les étapes suivantes ne partent pas. */
class PreparationStopped extends Error {}

/** Ce qui est réellement parti pendant la requête, pour l'audit (routage, tailles). */
export interface Egress {
  /** Le modèle de chat a été appelé pour la réponse. */
  modelCalled: boolean;
  /** Un appel du modèle a eu lieu pendant la préparation (recherche approfondie), vers un moteur en ligne. */
  preparationOnline: boolean;
  /** Une recherche de textes de loi est partie vers le serveur juridique en ligne. */
  legalOnline: boolean;
}

/** Build the "what the assistant is doing" activity trail for a streamed answer. */
function buildActivityStatuses(opts: {
  hasImages: boolean;
  isCase: boolean;
  sources: { label: string }[];
}): PraxiaActivityStatus[] {
  const statuses: PraxiaActivityStatus[] = [];
  if (opts.hasImages) {
    statuses.push({ phase: "analyze", label: "Analyse de l'image (vision)…" });
  }
  if (opts.isCase) {
    statuses.push({ phase: "search", label: "Recherche dans les pièces du dossier…" });
    if (opts.sources.length > 0) {
      const docs = Array.from(new Set(opts.sources.map((s) => s.label)));
      const nExtraits = opts.sources.length;
      statuses.push({
        phase: "read",
        label: `Lecture de ${nExtraits} extrait${nExtraits > 1 ? "s" : ""} · ${docs.length} pièce${docs.length > 1 ? "s" : ""}`,
        detail: docs.slice(0, 6),
      });
    }
  }
  statuses.push({ phase: "generate", label: "Rédaction de la réponse…" });
  return statuses;
}

/** Place réservée par extrait du serveur juridique : 300 caractères d'extrait, citation, titre, adresse officielle. */
const ONLINE_LEGAL_SOURCE_TOKENS = 250;

function errorOutcome(
  status: 400 | 401 | 403 | 500,
  type: string,
  message: string,
  code?: string,
): HandlerOutcome<ChatCompletionsResponse> {
  const error: { message: string; type: string; code?: string } = { message, type };
  if (code !== undefined) error.code = code;
  return { ok: false, status, body: { error } };
}

function newId(): string {
  return `chatcmpl-${randomBytes(12).toString("hex")}`;
}

export async function handleChatCompletions(
  rawBody: unknown,
  bearerToken: string | null,
  ctx: HandlerContext,
  /** `signal` : annulé quand le client ferme la connexion (« Arrêter ») ; transmis au modèle pour l'arrêter. */
  options: { signal?: AbortSignal } = {},
): Promise<HandlerOutcome<ChatCompletionsResponse>> {
  const requireAuth = ctx.requireAuth ?? true;
  let identity: { userId: number; cabinetId: string } | null = null;
  if (requireAuth) {
    identity = await ctx.auth.verifyBearer(bearerToken);
    if (identity === null) {
      return errorOutcome(401, "authentication_error", "Invalid or missing Bearer token");
    }
  }

  const parsed = ChatCompletionsRequest.safeParse(rawBody);
  if (!parsed.success) {
    return errorOutcome(400, "invalid_request_error", parsed.error.message);
  }
  const req = parsed.data;
  const hasImages = (req.praxia_images?.length ?? 0) > 0;
  let authorizedCase: unknown = null;

  if (req.praxia_case_id) {
    if (identity === null || !ctx.cases) {
      return errorOutcome(403, "permission_error", "Case access cannot be verified");
    }
    authorizedCase = await ctx.cases.get({
      id: req.praxia_case_id,
      cabinet_id: identity.cabinetId,
    });
    if (authorizedCase === null) {
      return errorOutcome(403, "permission_error", "Case is not available for this cabinet");
    }
  }

  const startedAt = Date.now();
  const concatenated = req.messages.map((m) => m.content).join("\n");
  const piiCount = await ctx.pii.countPii(concatenated);
  const lastUserMessage = [...req.messages].reverse().find((message) => message.role === "user");
  // Générations « dossier entier » (conclusions, enjeux, analyses) : règles de droit + « à confirmer » en fin de texte.
  const wholeCase = req.praxia_whole_case === true && Boolean(req.praxia_case_id);
  // Affaire française, recherche en ligne en service : ces générations tirent leurs textes du serveur juridique.
  // La recherche approfondie garde son propre parcours (aucun envoi) : elle reste « bibliothèque non consultée ».
  const deepResearch = Boolean(
    req.praxia_case_id && req.praxia_deep_research === true && lastUserMessage && ctx.caseDocumentEvidence,
  );
  const onlineLegal =
    wholeCase && !deepResearch && caseJurisdictionId(authorizedCase) === "FR" && ctx.remoteLegalSearch
      ? ctx.remoteLegalSearch
      : null;
  let legalSearchMiss: LegalSearchMiss | undefined;
  const egress: Egress = { modelCalled: false, preparationOnline: false, legalOnline: false };
  const stopIfGone = (): void => {
    if (options.signal?.aborted) throw new PreparationStopped();
  };
  // Serveur juridique en ligne : chaque envoi vérifie d'abord que le client est encore là ; il est noté quand la
  // requête part réellement (fetch compté), pas à l'appel.
  const markLegal = (): void => {
    egress.legalOnline = true;
  };
  const remoteLegal = onlineLegal
    ? Object.assign(Object.create(onlineLegal) as typeof onlineLegal, {
        available: () => onlineLegal.available(),
        searchRaw: (input: Parameters<typeof onlineLegal.searchRaw>[0]) => {
          stopIfGone();
          return whenSent(markLegal, () => onlineLegal.searchRaw(input));
        },
        readArticle: (input: Parameters<typeof onlineLegal.readArticle>[0]) => {
          stopIfGone();
          return whenSent(markLegal, () => onlineLegal.readArticle(input));
        },
      })
    : null;
  const legalNoticeFor = (text: string): string | null =>
    legalSearchMiss !== undefined
      ? `\n\n${LEGAL_SEARCH_MISS_NOTICES[legalSearchMiss]}`
      : wholeCase
        ? unverifiedLegalNotice({ question: lastUserMessage?.content ?? "", text, toolNames: [] })
        : null;

  // Raccourci factuel rapide — sauté si image jointe (vision) ou recherche approfondie.
  if (
    !hasImages &&
    req.praxia_case_id &&
    req.praxia_deep_research !== true &&
    lastUserMessage &&
    ctx.caseDocumentFacts
  ) {
    const documentaryAnswer = await ctx.caseDocumentFacts.answerQuestion({
      caseId: req.praxia_case_id,
      question: lastUserMessage.content,
    });
    if (documentaryAnswer !== null) {
      const outPii = await ctx.pii.countPii(documentaryAnswer);
      const totalPii = piiCount + outPii;
      const promptTokens = estimateTokens(concatenated);
      const completionTokens = estimateTokens(documentaryAnswer);
      await safeAudit(
        ctx,
        identity,
        req,
        totalPii,
        promptTokens,
        completionTokens,
        Date.now() - startedAt,
        "success",
      );

      const id = newId();
      if (req.stream === true) {
        const statuses: PraxiaActivityStatus[] = [
          { phase: "search", label: "Recherche dans les pièces du dossier…" },
          { phase: "read", label: "Information trouvée dans les pièces" },
          { phase: "generate", label: "Rédaction de la réponse…" },
        ];
        return {
          ok: true,
          status: 200,
          stream: sseWithActivity(statuses, id, req.model, documentaryAnswer),
        };
      }
      return {
        ok: true,
        status: 200,
        body: {
          id,
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model: req.model,
          choices: [
            {
              index: 0,
              message: { role: "assistant", content: documentaryAnswer },
              finish_reason: "stop",
            },
          ],
          usage: {
            prompt_tokens: promptTokens,
            completion_tokens: completionTokens,
            total_tokens: promptTokens + completionTokens,
          },
        },
      };
    }
  }

  let llmRes: { message: { role: "assistant"; content: string }; eval_count?: number; prompt_eval_count?: number } | undefined;
  let streamingInput: Parameters<NonNullable<ServerLlmClient["chatStream"]>>[0] | undefined;
  let sources: PraxiaSource[] = [];
  const researchSteps: PraxiaResearchStep[] = [];
  try {
    if (
      req.praxia_case_id &&
      req.praxia_deep_research === true &&
      lastUserMessage &&
      ctx.caseDocumentEvidence
    ) {
      // Recherche approfondie : boucle agent locale (plan → retrievals → sources).
      const caseId = req.praxia_case_id;
      const evidence = ctx.caseDocumentEvidence;
      const research = await runDeepResearch({
        question: lastUserMessage.content,
        caseFile: authorizedCase,
        // Chaque étape s'arrête au prochain point d'attente si le client est parti ; les appels du modèle sont notés.
        llm: {
          chat: async (input) => {
            stopIfGone();
            if (ctx.llm.routingDecision?.() === "online") egress.preparationOnline = true;
            const res = await ctx.llm.chat({ ...input, ...(options.signal ? { signal: options.signal } : {}) });
            stopIfGone();
            return res;
          },
        },
        retrieveDocs: (query) => {
          stopIfGone();
          return evidence.retrieve({ caseId, question: query, limit: 5 });
        },
        retrieveLegal: (query) => {
          stopIfGone();
          return maybeRetrieveCaseLegalSources({ caseFile: authorizedCase, userMessage: query, ctx });
        },
        onStep: (step) => researchSteps.push(step),
      });
      sources = research.sources;
    } else {
      // Legal RAG : path dossier (juridiction déduite du dossier) OU, sans dossier,
      // chat « bibliothèque » scopé à une juridiction explicite (praxia_jurisdiction_id).
      const legalHits = req.praxia_case_id
        ? await maybeRetrieveCaseLegalSources({
            caseFile: authorizedCase,
            userMessage: lastUserMessage?.content ?? "",
            ctx,
          })
        : req.praxia_jurisdiction_id
          ? await retrieveLegalSourcesForJurisdiction({
              jurisdictionId: req.praxia_jurisdiction_id,
              userMessage: lastUserMessage?.content ?? "",
              ctx,
            })
          : [];
      // Générations « dossier entier » : toutes les pièces lues en entier (dans un budget),
      // au lieu de quelques extraits retrouvés par recherche. Le budget laisse la place
      // aux consignes, aux sources juridiques, à la question et à la réponse.
      let wholeCaseSources: PraxiaSource[] | null = null;
      if (req.praxia_whole_case === true && req.praxia_case_id && identity !== null && ctx.loadWholeCaseSources) {
        const legalOnly = hitsToSources([], legalHits);
        const reservedTokens =
          estimateWholeCaseTokens(buildSystemPrompt({ caseFile: authorizedCase, sources: legalOnly, legalRules: true })) +
          // Les textes du serveur arrivent après la lecture des pièces : leur place est réservée d'avance.
          (onlineLegal
            ? CASE_LEGAL_SOURCES_LIMIT * ONLINE_LEGAL_SOURCE_TOKENS +
              CASE_LEGAL_FULL_TEXTS * estimateWholeCaseTokens("x".repeat(CASE_LEGAL_FULL_TEXT_CHARS))
            : 0) +
          req.messages.reduce((n, m) => n + estimateWholeCaseTokens(m.content), 0);
        await ctx.llm.prepareContextWindow?.();
        wholeCaseSources = await ctx.loadWholeCaseSources({
          caseId: req.praxia_case_id,
          cabinetId: identity.cabinetId,
          budgetTokens: wholeCaseBudgetTokens(reservedTokens, ctx.llm.contextWindow?.()),
        });
      }
      const docHits =
        wholeCaseSources === null && req.praxia_case_id && lastUserMessage && ctx.caseDocumentEvidence
          ? await ctx.caseDocumentEvidence.retrieve({
              caseId: req.praxia_case_id,
              question: lastUserMessage.content,
              limit: 5,
            })
          : [];
      sources = hitsToSources(docHits, legalHits);
      if (wholeCaseSources !== null) {
        const wholeCount = wholeCaseSources.length;
        const legalSources = hitsToSources([], legalHits).map((s) => ({ ...s, n: s.n + wholeCount }));
        sources = [...wholeCaseSources, ...legalSources];
      }
      if (remoteLegal) {
        stopIfGone();
        const online = await retrieveCaseLegalSourcesOnline({
          caseFile: authorizedCase,
          // Pas la liste des pièces non lues : elle ne contient que des noms de fichiers.
          pieces: (wholeCaseSources ?? []).filter((s) => s.label !== UNREAD_LABEL).map((s) => s.snippet),
          remote: remoteLegal,
        });
        stopIfGone();
        if (online.found) sources = [...sources, ...online.sources.map((s, i) => ({ ...s, n: sources.length + i + 1 }))];
        else legalSearchMiss = online.miss;
      }
    }

    stopIfGone();
    const messages: Array<{
      role: "system" | "user" | "assistant";
      content: string;
      images?: readonly string[];
    }> = req.messages.map((m) => ({ role: roleToOllama(m.role), content: m.content }));
    // Serveur seul : le pack local n'a pas été lu. Le modèle doit le savoir, même sans dossier ni source.
    const libraryNotConsulted =
      !onlineLegal &&
      legalLibraryNotConsulted(ctx, req.praxia_case_id ? caseJurisdictionId(authorizedCase) : req.praxia_jurisdiction_id);
    if (sources.length > 0 || req.praxia_case_id || libraryNotConsulted) {
      messages.unshift({
        role: "system",
        content: buildSystemPrompt({
          caseFile: authorizedCase,
          sources,
          legalRules: wholeCase,
          legalLibraryNotConsulted: libraryNotConsulted,
          ...(legalSearchMiss !== undefined ? { legalSearchMiss } : {}),
        }),
      });
    }

    // Attach images to the latest user message — Ollama vision models read them
    // from the `images` field (base64, no data: prefix).
    if (hasImages && req.praxia_images) {
      const base64Images = req.praxia_images.map(stripDataUrlPrefix);
      for (let i = messages.length - 1; i >= 0; i -= 1) {
        if (messages[i]?.role === "user") {
          messages[i] = { ...messages[i]!, images: base64Images };
          break;
        }
      }
    }

    const chatInput: {
      model: string;
      messages: Array<{ role: "system" | "user" | "assistant"; content: string; images?: readonly string[] }>;
      workspaceSlug?: string;
    } = {
      model: req.model,
      messages,
    };
    if (req.praxia_case_id) chatInput.workspaceSlug = req.praxia_case_id;
    if (req.stream === true && ctx.llm.chatStream) {
      // Vrai flux : le texte part au client au fil de la génération, l'audit suit la fin du flux.
      streamingInput = { ...chatInput, ...(options.signal ? { signal: options.signal } : {}) };
    } else {
      // Réponse sans flux : le signal coupe aussi l'appel du modèle ; un arrêt déjà demandé n'envoie rien.
      if (options.signal?.aborted !== true) egress.modelCalled = true;
      llmRes = await ctx.llm.chat({ ...chatInput, ...(options.signal ? { signal: options.signal } : {}) });
    }
  } catch (e) {
    if (e instanceof PreparationStopped || options.signal?.aborted) {
      // Client parti : arrêt voulu ; l'audit dit ce qui est parti avant (rien vers le modèle de la réponse).
      await safeAudit(ctx, identity, req, piiCount, null, null, Date.now() - startedAt, "cancelled", egress);
      return errorOutcome(500, "request_cancelled", "Requête arrêtée par le client.");
    }
    await safeAudit(ctx, identity, req, piiCount, null, null, Date.now() - startedAt, "error", egress);
    return errorOutcome(500, "server_error", agentErrorMessage(e, { online: routingOf(ctx, req).routing_decision === "online" }));
  }

  if (streamingInput !== undefined && ctx.llm.chatStream) {
    const input = streamingInput;
    const llmStream = ctx.llm.chatStream.bind(ctx.llm);
    const id = newId();
    const model = req.model;
    async function* realStream(): AsyncGenerator<string> {
      // Flux du modèle en cours de lecture : refermé si le client s'en va (« Arrêter »), pour couper la génération.
      let deltas: AsyncIterator<string> | undefined;
      let answer = "";
      let finish: LlmStreamEnd["finishReason"] = "error";
      let rawReason = "absent";
      // Issue du flux, écrite à l'audit dans le `finally` : une génération arrêtée (client parti pendant un
      // `yield` ou pendant l'attente du modèle) laisse toujours sa ligne, « cancelled », comme un succès.
      let outcome: "success" | "error" | "cancelled" = "cancelled";
      try {
        if (sources.length > 0) yield sseSourcesChunk(id, model, sources);
        if (researchSteps.length > 0) {
          for (const step of researchSteps) yield sseStepChunk(id, model, step);
        } else {
          const statuses = buildActivityStatuses({ hasImages, isCase: Boolean(req.praxia_case_id), sources });
          for (const status of statuses) yield formatStatusEvent(status);
        }
        yield sseRoleChunk(id, model);
        // Client déjà parti : le modèle n'est pas appelé (l'audit « cancelled » le dit).
        if (options.signal?.aborted) return;
        egress.modelCalled = true;
        // Lecture à la main : la valeur de retour du flux porte le motif de fin (texte coupé ou non).
        deltas = llmStream(input)[Symbol.asyncIterator]();
        for (let next = await deltas.next(); ; next = await deltas.next()) {
          if (next.done) {
            deltas = undefined;
            finish = finishReasonOf(next.value);
            const raw = (next.value as { rawReason?: unknown } | undefined)?.rawReason;
            // Une seule ligne au journal : les caractères de contrôle (saut de ligne…) deviennent une espace.
            // eslint-disable-next-line no-control-regex
            if (typeof raw === "string") rawReason = raw.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 40);
            break;
          }
          answer += next.value;
          yield sseDeltaChunk(id, model, next.value);
        }
        // Flux fermé sans motif parce que le client est parti : un arrêt (« cancelled »), pas une coupure.
        if (finish === "error" && options.signal?.aborted) return;
        // Flux en erreur ou terminé sans motif : jamais présenté comme une réponse complète.
        if (finish === "error") {
          // Motif brut seulement (texte court du fournisseur), jamais le contenu de la réponse.
          console.error(`[chat] fin de flux sans « stop » (motif : ${rawReason})`);
          throw new StreamEndedWithoutStop();
        }
        const notice = legalNoticeFor(answer);
        if (notice) {
          answer += notice;
          yield sseDeltaChunk(id, model, notice);
        }
        outcome = "success";
      } catch (e) {
        // Client parti : arrêt voulu, ni erreur au journal ni message (plus personne ne lit).
        if (options.signal?.aborted) return;
        outcome = "error";
        // Flux interrompu : message clair au client (jamais [DONE]) ; agentErrorMessage journalise l'erreur d'origine.
        yield sseErrorEvent(
          e instanceof StreamEndedWithoutStop
            ? STREAM_INTERRUPTED_MESSAGE
            : agentErrorMessage(e, { online: routingOf(ctx, req).routing_decision === "online" }),
        );
        return;
      } finally {
        void deltas?.return?.()?.catch(() => undefined);
        if (outcome === "error") {
          await safeAudit(ctx, identity, req, piiCount, null, null, Date.now() - startedAt, "error", egress);
        } else {
          // Succès ou arrêt : ce qui est parti (modèle, routage, tailles), texte partiel compris.
          const outPii = await ctx.pii.countPii(answer).catch(() => 0);
          await safeAudit(
            ctx,
            identity,
            req,
            piiCount + outPii,
            // Rien n'est parti vers le modèle : pas de taille d'entrée ni de sortie.
            egress.modelCalled ? estimateTokens(concatenated) : null,
            egress.modelCalled ? estimateTokens(answer) : null,
            Date.now() - startedAt,
            outcome,
            egress,
          );
        }
      }
      yield* sseStopChunks(id, model, finish);
    }
    return { ok: true, status: 200, stream: realStream() };
  }
  if (llmRes === undefined) {
    return errorOutcome(500, "server_error", agentErrorMessage(new Error("no llm response")));
  }

  // PII scan output (pour reporting, pas pour bloquer la réponse locale).
  const outPii = await ctx.pii.countPii(llmRes.message.content);
  const totalPii = piiCount + outPii;

  const promptTokens = llmRes.prompt_eval_count ?? estimateTokens(concatenated);
  const completionTokens = llmRes.eval_count ?? estimateTokens(llmRes.message.content);

  await safeAudit(
    ctx,
    identity,
    req,
    totalPii,
    promptTokens,
    completionTokens,
    Date.now() - startedAt,
    "success",
    egress,
  );

  const id = newId();

  const finalNotice = legalNoticeFor(llmRes.message.content);
  const finalContent = finalNotice ? `${llmRes.message.content}${finalNotice}` : llmRes.message.content;
  if (req.stream === true) {
    const answer = finalContent;
    const model = req.model;
    async function* praxiaStream(): AsyncGenerator<string> {
      // Sources (façon Perplexity) en tête de flux.
      if (sources.length > 0) yield sseSourcesChunk(id, model, sources);
      if (researchSteps.length > 0) {
        // Recherche approfondie : on a déjà les étapes réelles → on les émet puis le texte.
        for (const step of researchSteps) yield sseStepChunk(id, model, step);
        yield* sseFromCompleteResponse(id, model, answer);
      } else {
        // Réponse normale : fil d'activité cosmétique (search→read→generate) puis le texte.
        const statuses = buildActivityStatuses({
          hasImages,
          isCase: Boolean(req.praxia_case_id),
          sources,
        });
        yield* sseWithActivity(statuses, id, model, answer);
      }
    }
    return {
      ok: true,
      status: 200,
      stream: praxiaStream(),
    };
  }

  const body: ChatCompletionsResponse = {
    id,
    object: "chat.completion",
    created: Math.floor(Date.now() / 1000),
    model: req.model,
    choices: [
      {
        index: 0,
        message: finalNotice ? { ...llmRes.message, content: finalContent } : llmRes.message,
        finish_reason: "stop",
      },
    ],
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
    ...(sources.length > 0 ? { praxia_sources: sources } : {}),
  };
  return { ok: true, status: 200, body };
}

function roleToOllama(role: "system" | "user" | "assistant" | "tool"): "system" | "user" | "assistant" {
  if (role === "tool") return "user";
  return role;
}

/** "data:image/png;base64,AAAA" → "AAAA" (Ollama wants bare base64). */
function stripDataUrlPrefix(dataUrl: string): string {
  const comma = dataUrl.indexOf(",");
  return dataUrl.startsWith("data:") && comma !== -1 ? dataUrl.slice(comma + 1) : dataUrl;
}

function estimateTokens(text: string): number {
  // Approximation Ollama-friendly : ~4 chars/token
  return Math.max(1, Math.round(text.length / 4));
}

/** Décision réelle : « online » + fournisseur (fiche) quand le chat est parti vers un modèle en ligne. */
function routingOf(ctx: HandlerContext, req: ChatCompletionsRequest): EgressRouting {
  // Une requête avec images est servie par le modèle de vision local, même en mode en ligne.
  const hasImages = (req.praxia_images?.length ?? 0) > 0;
  return egressRouting({
    modelOnline: !hasImages && ctx.llm.routingDecision?.() === "online",
    modelProvider: ctx.llm.routingProvider?.() ?? null,
    legalOnline: false,
  });
}

/**
 * Routage écrit à l'audit d'après ce qui est réellement parti (règle commune : `egressRouting`). Un modèle « local »
 * derrière le proxy Premium du desktop envoie le texte (masqué) au portail Praxia : `online`, raison `praxia-premium`
 * (images comprises : le proxy en retire les images mais envoie le texte).
 */
export function routingOfEgress(ctx: HandlerContext, req: ChatCompletionsRequest, egress: Egress): EgressRouting {
  const modelOnline = egress.modelCalled && routingOf(ctx, req).routing_decision === "online";
  return egressRouting({
    modelOnline: modelOnline || egress.preparationOnline,
    modelProvider: ctx.llm.routingProvider?.() ?? null,
    modelPremium: egress.modelCalled && !modelOnline && ctx.llm.premiumEgress?.() === true,
    legalOnline: egress.legalOnline,
  });
}

/** Routage du moteur quand rien n'a encore été préparé : même règle Premium que `routingOfEgress`. */
function auditRoutingOf(ctx: HandlerContext, req: ChatCompletionsRequest): EgressRouting {
  const engine = routingOf(ctx, req);
  if (engine.routing_decision === "local" && ctx.llm.premiumEgress?.() === true) {
    return { routing_decision: "online", routing_reason: "praxia-premium" };
  }
  return engine;
}

async function safeAudit(
  ctx: HandlerContext,
  identity: { userId: number; cabinetId: string } | null,
  req: ChatCompletionsRequest,
  piiCount: number,
  tokensIn: number | null,
  tokensOut: number | null,
  durationMs: number,
  status: "success" | "error" | "cancelled",
  /** Ce qui est réellement parti ; absent = réponse servie avant toute préparation (routage du moteur). */
  egress?: Egress,
): Promise<void> {
  try {
    await ctx.audit.log({
      action_type: "chat",
      user_id: identity?.userId ?? null,
      ...(egress ? routingOfEgress(ctx, req, egress) : auditRoutingOf(ctx, req)),
      pii_detected_count: piiCount,
      tokens_in: tokensIn,
      tokens_out: tokensOut,
      duration_ms: durationMs,
      status,
      llm_model_id: req.model,
    });
  } catch {
    // Audit ne doit jamais empêcher la réponse — log côté caller au besoin.
  }
}
