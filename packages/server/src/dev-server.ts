// Dev server Express — POC démo Praxia.
//
// Lance les handlers OpenAI-compat (Plan 27) et Praxia-specific (Plan 28)
// avec des MOCKS in-memory. Aucune DB, aucun Ollama requis. Pour lancer :
//
//   pnpm --filter @praxia/server dev
//
// Puis :
//   curl http://localhost:3001/health
//   PRAXIA_ALLOW_DEMO_AUTH=true curl http://localhost:3001/v1/models -H "Authorization: Bearer demo"
//   curl -X POST http://localhost:3001/v1/chat/completions \
//        -H "Authorization: Bearer $PRAXIA_BRIDGE_TOKEN" -H "Content-Type: application/json" \
//        -d '{"model":"mock","messages":[{"role":"user","content":"bonjour"}]}'
import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";
import { join } from "node:path";
import { z } from "zod";

import { createLegalIntegrityGuard } from "./api/v1/praxia/legal-library/integrity-guard.js";

import {
  handleChatCompletions,
  handleEmbeddings,
  handleListModels,
} from "./api/v1/openai/index.js";
import {
  buildLegalToolContext,
  JurisdictionIdSchema,
  legalKnowledgeRoot,
  listInstalledLegalPacks,
  searchLegalPack,
} from "@praxia/legal-knowledge";
import {
  handleCaseAudit,
  handleCaseIngestionStatus,
  handleCreateCase,
  handleCreateClient,
  handleGetClient,
  handleDeleteCase,
  handleDeleteCaseDocument,
  handleReorderPieces,
  handleUpdatePiece,
  handleGetCase,
  handleGetCaseDocumentContent,
  handleHealth,
  handleListClients,
  handleListMembers,
  handleCreateMember,
  handleGetCabinet,
  handleUpdateCabinet,
  handleGetProfile,
  handleUpdateProfile,
  handleGetWebSearchSettings,
  handlePutWebSearchSettings,
  handleGetAiModelSettings,
  handlePutAiModelSettings,
  handleTestAiModelConnection,
  handleAiModelModels,
  handlePutProviderSettings,
  handleListMessages,
  handleCreateMessage,
  handleListAgentThreads,
  handleCreateAgentThread,
  handleGetAgentThread,
  handlePatchAgentThread,
  handleGenerateAgentThreadTitle,
  handleDeleteAgentThread,
  handleListAgentThreadMessages,
  handleAppendAgentThreadMessage,
  handleSetAgentMessageFeedback,
  handleGetAgentThreadSummary,
  handleListAgentDefs,
  handleGetAgentDef,
  handleCreateAgentDef,
  handleUpdateAgentDef,
  handleListTasks,
  handleCreateTask,
  handleUpdateTask,
  handleDeleteTask,
  handleListDeadlines,
  handleCreateDeadline,
  handleDeleteDeadline,
  handleUpdateDeadline,
  handleListDeadlinesRange,
  handleListOverdueDeadlines,
  handleSuggestDeadlines,
  handleListCaseNotes,
  handleCreateCaseNote,
  handleUpdateCaseNote,
  handleDeleteCaseNote,
  handleListTimeEntries,
  handleCreateTimeEntry,
  handleDeleteTimeEntry,
  handleGetFeeAgreement,
  handlePutFeeAgreement,
  handleListTemplates,
  handleCreateTemplate,
  handleUpdateTemplate,
  handleDeleteTemplate,
  handleFillTemplate,
  handleListCaseGenerations,
  handleExportDocx,
  handlePutCaseGeneration,
  handleImportCaseDocuments,
  handleUploadCaseDocument,
  handleRetryCaseDocument,
  handleGetCaseDocumentOriginal,
  handleGetCaseDocumentPageCount,
  handleGetCaseDocumentPage,
  handleCreateLegalLibrarySelectionContext,
  handleGetLegalLibraryDocument,
  handleGetLegalLibraryStats,
  handleGetLegalLibraryStatus,
  handleGetLegalLibraryToc,
  handleGetLegalLibraryTocChildren,
  handleGetLegalLibraryTocRoots,
  handleGetLegalKnowledgeStatus,
  handleListAgents,
  handleExportBackup,
  handleListCases,
  handleSearchPiecesRoute,
  handleCheckConflictsRoute,
  handleListCaseDocuments,
  handleRunAgent,
  handleTestAgent,
  handleListRuns,
  handleSearchLegalLibrary,
  handleSearchLegalKnowledge,
  handleGetScore,
  handleUpdateCase,
  handleUpdateClient,
  handleConnectImap,
  handleConnectMicrosoft,
  handleConnectGmail,
  handleListAccounts,
  handleDisconnectAccount,
  handleSyncAccount,
  handleListFolders,
  handleListThreads,
  handleGetThread,
  handleSendMail,
  handleMarkThreadSeen,
  handleLinkThreadToCase,
  handleListThreadsByCase,
  handleListThreadsByClient,
  handleSummarizeThread,
  handleDraftReply,
  handleListContacts,
  handleSearchThreads,
  handleGetAttachmentContent,
  handleAttachToCase,
  LegalLibrarySearchQuery,
  LegalLibrarySelectionContextRequest,
  LegalKnowledgeSearchRequest,
} from "./api/v1/praxia/index.js";
import {
  handleMicrosoftOAuthConfigured,
  handleMicrosoftOAuthStart,
  handleMicrosoftOAuthCallback,
  handleGoogleOAuthConfigured,
  handleGoogleOAuthStart,
  handleGoogleOAuthCallback,
} from "./api/v1/praxia/mail/oauth-handlers.js";
import {
  handleListNotifications,
  handleMarkNotificationRead,
  handleMarkAllNotificationsRead,
  handleReportLegalPackUpdate,
} from "./api/v1/praxia/notifications/handlers.js";
import { emitIngestionNotification } from "./api/v1/praxia/notifications/emit.js";
import { DEFAULT_CABINET_ID } from "./persistence/schema.js";
import { createCaseDocumentEvidence } from "./api/v1/praxia/cases/document-evidence.js";
import { createCaseReranker } from "./api/v1/praxia/cases/case-reranker.js";
import { createTextReranker } from "./api/v1/praxia/rerank/text-reranker.js";
import { createCaseDocumentFacts } from "./api/v1/praxia/cases/document-facts.js";
import {
  createImportGrantStore,
  isImportGrantIssuerAuthorized,
} from "./api/v1/praxia/cases/import-grants.js";
import { createIngestionWorker } from "./api/v1/praxia/cases/ingestion-worker.js";
import { readCaseDocumentManifest } from "./api/v1/praxia/cases/manifest.js";
import { encryptLegacyCaseFiles } from "./api/v1/praxia/cases/legacy-encryption-sweep.js";
import { runAgentRoute, runAgentResumeRoute, runAgentStopRoute } from "./api/v1/praxia/agent/route.js";
import { createOllamaEmbeddingClient } from "./api/v1/praxia/cases/embedding-client.js";
import { createVectorIndex } from "./api/v1/praxia/cases/vector-index.js";
import { resolveVectorSearchMode } from "./api/v1/praxia/cases/model-runtime.js";
import { makeLocalLlmClient, makeProductionContext, makeProductionPraxiaContext } from "./context/production-context.js";
import { createLegalDenseSearch } from "./context/legal-dense-search.js";
import { runWithRequestAuth } from "./auth/request-auth.js";
import {
  handleApproveLinkHostDevice,
  handleEnableLinkHost,
  handleGetLinkHostStatus,
  handleLinkPair,
  handleLinkPing,
  handleListLinkHostAudit,
  handleListLinkHostDevices,
  handlePatchLinkHostChannels,
  handleRegenerateLinkHostInvite,
  handleRevokeLinkHostDevice,
  handleUnlinkClient,
} from "./api/v1/praxia/link/handlers.js";
import { LINK_PROXIED_HEADER, pairRateLimitMiddleware } from "./api/v1/praxia/link/pair-rate-limit.js";
import { DEFAULT_ALLOWED_ORIGINS } from "./cors-origins.js";
import { asyncRoute, corsOptions, type RouteOutcome } from "./http-outcome.js";
import { registerBackendGlinerDetector, warmBackendGlinerDetector } from "./pii-bootstrap.js";
import { localPackAllowed } from "./api/v1/praxia/agent/legal-search-mode.js";
import { exitAfterIpcFlush } from "./exit-after-ipc.js";
import { localOllamaBaseUrl } from "./llm/loopback-url.js";
import {
  citingDecisionsCapabilityOnline,
  citingDecisionsOnline,
  notAvailableOnline,
  readLegalLibraryDocumentOnline,
  searchLegalLibraryOnline,
} from "./api/v1/praxia/legal-library/online.js";

const PORT = Number.parseInt(process.env.PORT ?? "3001", 10);
const allowedOrigins = new Set(DEFAULT_ALLOWED_ORIGINS);
// Workflow multi-worktree (CLAUDE.md §6) : un worktree secondaire lance le
// renderer sur un autre port. `PRAXIA_DEV_EXTRA_ORIGINS` (CSV) ajoute ces
// origines au dev-server. Vide par défaut → comportement inchangé.
for (const extra of (process.env.PRAXIA_DEV_EXTRA_ORIGINS ?? "")
  .split(",")
  .map((o) => o.trim())
  .filter((o) => o.length > 0)) {
  allowedOrigins.add(extra);
}

// GLiNER dans CE processus (T12) : pseudonymisation stricte des envois vers OpenRouter et
// le serveur juridique. Chargement paresseux, coût de démarrage nul.
registerBackendGlinerDetector();

const app = express();
app.use(
  // Origines admises et en-têtes lisibles par le renderer (id de stream resumable, Retry-After) : cf. http-outcome.
  cors(corsOptions(allowedOrigins)),
);
app.use(express.json({ limit: "10mb" }));

// Les réponses portent des données de dossiers (secret professionnel) : aucune
// ne doit finir dans le cache disque de Chromium. Une route peut surcharger.
app.set("etag", false);
app.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

app.use((req, _res, next) => {
  process.stdout.write(`[${new Date().toISOString()}] ${req.method} ${req.path}\n`);
  next();
});

// Praxia Link : la gateway LAN de l'hôte proxie les requêtes client vers ce
// serveur en loopback. Le contexte (IP réelle du client + marqueur "proxied")
// est propagé via AsyncLocalStorage pour que createProductionPraxiaAuth sache
// distinguer un vrai appel localhost (bridge desktop) d'un appel relayé (LAN).
app.use((req, _res, next) => {
  runWithRequestAuth(
    {
      ...(req.socket.remoteAddress !== undefined ? { remoteAddress: req.socket.remoteAddress } : {}),
      linkProxied: req.headers[LINK_PROXIED_HEADER] === "1",
    },
    next,
  );
});

const praxiaCtx = makeProductionPraxiaContext();
const praxiaDataDir = process.env.PRAXIA_DATA_DIR?.trim() || process.cwd();
// Garde-fou anti-altération : re-vérifie signature + SHA-256 du pack avant de servir
// le RAG/bibliothèque. Clé absente (dev) → désactivé. Cf. integrity-guard.ts.
const legalIntegrityGuard = createLegalIntegrityGuard(
  process.env.PRAXIA_LEGAL_PACK_PUBLIC_KEY?.trim() ?? "",
  praxiaDataDir,
);
const vectorMode = resolveVectorSearchMode(process.env);
const ollamaBase = localOllamaBaseUrl(process.env);
const embeddingClient = vectorMode === "bge-m3"
  ? createOllamaEmbeddingClient({ baseUrl: ollamaBase, model: "bge-m3" })
  : undefined;
// Lazy vector retriever — created on first use (async init)
const vectorRetrieverPromise = embeddingClient
  ? createVectorIndex({ dataDir: praxiaDataDir, embeddingClient })
  : Promise.resolve(undefined);
// Même réglage « Modèle IA » que le contexte Praxia : analyses / conclusions suivent le mode choisi.
const openAiCtx = makeProductionContext({ aiModelSettings: praxiaCtx.aiModelSettings ?? null });
openAiCtx.caseDocumentFacts = createCaseDocumentFacts({ dataDir: praxiaDataDir });
// Parité prod : si l'extension vec0 est posée (PRAXIA_SQLITE_VEC_PATH), câble la
// recherche dense hybride en dev aussi (sinon undefined → FTS-only, comportement inchangé).
const legalDenseSearch = createLegalDenseSearch(process.env);
// Evidence wired below after async vector retriever init
// Même règle « serveur seul » que l'assistant : ce chat ne lit pas le pack local quand la recherche en ligne est en service.
openAiCtx.remoteLegalSearch = praxiaCtx.remoteLegalSearch ?? null;
// Le détecteur de noms se précharge à l'ouverture d'une affaire française (si la recherche en ligne y est proposée).
praxiaCtx.warmLegalNameDetector = warmBackendGlinerDetector;
openAiCtx.legalKnowledge = {
  search: async ({ jurisdictionId, query, limit }) => {
    // Pack altéré → on refuse de servir le contenu au RAG (0 extrait, jamais de fausse loi).
    if ((await legalIntegrityGuard.tamperReason(jurisdictionId)) !== null) return [];
    return searchLegalPack({
      dataRoot: praxiaDataDir,
      jurisdictionId,
      query,
      limit,
      ...(legalDenseSearch !== undefined ? { denseSearch: legalDenseSearch } : {}),
    });
  },
  buildToolContext: async ({ jurisdictionId, query, limit }) => {
    if ((await legalIntegrityGuard.tamperReason(jurisdictionId)) !== null) return "";
    return buildLegalToolContext({
      packDir: join(legalKnowledgeRoot(praxiaDataDir), "active", jurisdictionId),
      jurisdictionId,
      query,
      limit,
    });
  },
  getCoverage: async ({ jurisdictionId }) => {
    const pack = (await listInstalledLegalPacks(praxiaDataDir)).find((entry) => entry.jurisdictionId === jurisdictionId);
    return pack?.coverage ?? null;
  },
};
const importGrants = createImportGrantStore();
const importGrantIssuerToken = process.env.PRAXIA_IMPORT_GRANT_TOKEN?.trim();
const ingestionWorker = createIngestionWorker({
  dataDir: praxiaDataDir,
  ...(embeddingClient ? { embeddingClient } : {}),
  // Contextual retrieval opt-in (PRAXIA_CONTEXTUAL_CHUNKS=1) : le worker n'appelle
  // le LLM local que si le flag est posé — passer le client est sans coût sinon.
  // R-OM3 : la contextualisation des extraits à l'import reste toujours locale.
  contextualizerLlm: makeLocalLlmClient(process.env),
  onProgress: (caseId, docId, status, error) => {
    process.stdout.write(`[ingestion] case=${caseId} doc=${docId.slice(0, 12)}… → ${status}${error ? ` (${error})` : ""}\n`);
    // Notif cloche sur statut terminal (indexed/failed). Desktop mono-tenant → cab par défaut.
    // Best-effort : ne jamais casser l'ingestion à cause de la notif.
    // La notif nomme la pièce et l'affaire : lecture du manifeste + de l'affaire (statuts terminaux seulement).
    if (status !== "indexed" && status !== "failed") return;
    void (async () => {
      const [manifest, caseFile] = await Promise.all([
        readCaseDocumentManifest(praxiaDataDir, caseId).catch(() => null),
        praxiaCtx.cases.get({ id: caseId, cabinet_id: DEFAULT_CABINET_ID }).catch(() => null),
      ]);
      const doc = manifest?.documents.find((d) => d.id === docId);
      emitIngestionNotification(praxiaCtx.notifications, {
        cabinet_id: DEFAULT_CABINET_ID,
        caseId,
        caseReference: caseFile?.reference ?? caseId,
        originalName: doc?.originalName ?? "Une pièce",
        documentId: docId,
        status,
        emptyText: doc?.chunkCount === 0,
      });
    })().catch(() => { /* best-effort */ });
  },
});
const caseDocumentOptions = () => ({
  dataDir: praxiaDataDir,
  importGrants,
  ingestionWorker,
});

// Sweep de migration au boot : chiffre les pièces héritées (importées avant le
// chiffrement au repos). Non-bloquant, idempotent. Nécessite PRAXIA_DB_KEY.
if (process.env.PRAXIA_DB_KEY?.trim()) {
  void encryptLegacyCaseFiles(praxiaDataDir)
    .then(({ migrated, failed }) => {
      if (migrated > 0 || failed > 0) {
        process.stdout.write(`[vault] sweep héritage: ${migrated} fichier(s) chiffré(s), ${failed} échec(s)\n`);
      }
    })
    .catch((err) => process.stderr.write(`[vault] sweep héritage KO: ${String(err)}\n`));
}

function selectedLegalJurisdiction(): z.infer<typeof JurisdictionIdSchema> | null {
  const configured = process.env.PRAXIA_LEGAL_JURISDICTION?.trim();
  if (!configured) return null;
  const parsed = JurisdictionIdSchema.safeParse(configured);
  return parsed.success ? parsed.data : null;
}

function bearerOf(req: Request): string | null {
  const h = req.header("authorization") ?? "";
  if (!h.startsWith("Bearer ")) return null;
  return h.slice("Bearer ".length).trim() || null;
}

function paramId(req: Request): string {
  const v = req.params.id;
  return typeof v === "string" ? v : "";
}

function queryLimit(req: Request, def: number): number {
  const q = req.query.limit;
  if (typeof q !== "string") return def;
  const n = Number.parseInt(q, 10);
  return Number.isFinite(n) ? n : def;
}

function paramDocumentId(req: Request): string {
  const v = req.params.documentId;
  return typeof v === "string" ? v : "";
}

function paramTaskId(req: Request): string {
  const v = req.params.taskId;
  return typeof v === "string" ? v : "";
}

function paramDeadlineId(req: Request): string {
  const v = req.params.deadlineId;
  return typeof v === "string" ? v : "";
}

function paramNoteId(req: Request): string {
  const v = req.params.noteId;
  return typeof v === "string" ? v : "";
}

function paramTemplateId(req: Request): string {
  const v = req.params.templateId;
  return typeof v === "string" ? v : "";
}

function paramEntryId(req: Request): string {
  const v = req.params.entryId;
  return typeof v === "string" ? v : "";
}

function paramJurisdictionId(req: Request): z.infer<typeof JurisdictionIdSchema> | null {
  const parsed = JurisdictionIdSchema.safeParse(req.params.jurisdictionId);
  return parsed.success ? parsed.data : null;
}

async function requirePraxiaAuth(req: Request): Promise<RouteOutcome | null> {
  const auth = await praxiaCtx.auth.verifyBearer(bearerOf(req));
  if (auth !== null) return null;
  return {
    status: 401,
    body: { error: { message: "Invalid or missing Bearer token", type: "authentication_error" } },
  };
}

// ---- Health (pas d'auth) ---------------------------------------

app.get("/health", asyncRoute((_req) => handleHealth(praxiaCtx)));

// ---- OpenAI-compat ---------------------------------------------

app.get("/v1/models", asyncRoute((req) => handleListModels(bearerOf(req), openAiCtx)));
app.post(
  "/v1/chat/completions",
  asyncRoute((req, { signal }) => handleChatCompletions(req.body as unknown, bearerOf(req), openAiCtx, { signal })),
);
app.post(
  "/v1/embeddings",
  asyncRoute((req) => handleEmbeddings(req.body as unknown, bearerOf(req), openAiCtx)),
);

// ---- Agent (tool-calling, stream UI-message pour assistant-ui) --
app.post("/v1/agent/chat", (req, res) => {
  void runAgentRoute(req, res, praxiaCtx, caseDocumentOptions()).catch((err: unknown) => {
    process.stderr.write(`[agent] ${String(err)}\n`);
    if (!res.headersSent) {
      res.status(500).json({ error: { message: "agent_error", type: "server_error" } });
    }
  });
});
app.post("/v1/agent/chat/stop", (req, res) => {
  void runAgentStopRoute(req, res, praxiaCtx).catch((err: unknown) => {
    process.stderr.write(`[agent] stop ${String(err)}\n`);
    if (!res.headersSent) res.status(500).json({ error: { message: "agent_error", type: "server_error" } });
  });
});
app.get("/v1/agent/chat/resume", (req, res) => {
  void runAgentResumeRoute(req, res, praxiaCtx).catch((err: unknown) => {
    process.stderr.write(`[agent] resume ${String(err)}\n`);
    if (!res.headersSent) {
      res.status(500).json({ error: { message: "agent_error", type: "server_error" } });
    }
  });
});

// ---- Praxia-specific -------------------------------------------

app.get("/v1/cases", asyncRoute((req) => handleListCases(req.query, bearerOf(req), praxiaCtx, { dataDir: caseDocumentOptions().dataDir })));
app.get("/v1/search/pieces", asyncRoute((req) => handleSearchPiecesRoute(req.query, bearerOf(req), praxiaCtx, { dataDir: caseDocumentOptions().dataDir })));
app.get("/v1/conflicts/check", asyncRoute((req) => handleCheckConflictsRoute(req.query, bearerOf(req), praxiaCtx, { dataDir: caseDocumentOptions().dataDir })));
app.post(
  "/v1/cases",
  asyncRoute((req) => handleCreateCase(req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.get("/v1/clients", asyncRoute((req) => handleListClients(bearerOf(req), praxiaCtx)));
app.post(
  "/v1/clients",
  asyncRoute((req) => handleCreateClient(req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.get(
  "/v1/clients/:id",
  asyncRoute((req) => handleGetClient(paramId(req), bearerOf(req), praxiaCtx)),
);
app.patch(
  "/v1/clients/:id",
  asyncRoute((req) =>
    handleUpdateClient(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx),
  ),
);
app.get("/v1/members", asyncRoute((req) => handleListMembers(bearerOf(req), praxiaCtx)));
app.post(
  "/v1/members",
  asyncRoute((req) => handleCreateMember(req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.get("/v1/cabinet", asyncRoute((req) => handleGetCabinet(bearerOf(req), praxiaCtx)));
app.patch(
  "/v1/cabinet",
  asyncRoute((req) => handleUpdateCabinet(req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.get("/v1/profile", asyncRoute((req) => handleGetProfile(bearerOf(req), praxiaCtx)));
app.put(
  "/v1/profile",
  asyncRoute((req) => handleUpdateProfile(req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.get("/v1/settings/web-search", asyncRoute((req) => handleGetWebSearchSettings(bearerOf(req), praxiaCtx)));
app.put(
  "/v1/settings/web-search",
  asyncRoute((req) => handlePutWebSearchSettings(req.body as unknown, bearerOf(req), praxiaCtx)),
);
// Réglages › Modèle IA (mode en ligne OpenRouter, clé du cabinet jamais renvoyée).
app.get("/v1/settings/ai-model", asyncRoute((req) => handleGetAiModelSettings(bearerOf(req), praxiaCtx)));
app.put(
  "/v1/settings/ai-model",
  asyncRoute((req) => handlePutAiModelSettings(req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.post(
  "/v1/settings/ai-model/test",
  asyncRoute((req) => handleTestAiModelConnection(bearerOf(req), praxiaCtx, undefined, (req.body ?? {}) as unknown)),
);
// Liste des modèles d'un fournisseur : rafraîchie par son API `/models`, ou modèle personnalisé vérifié contre elle.
app.post(
  "/v1/settings/ai-model/models",
  asyncRoute((req) => handleAiModelModels(req.body as unknown, bearerOf(req), praxiaCtx)),
);
// Réglage d'UN fournisseur (clé, cases d'accord, option UE) sans changer le mode ni le fournisseur actif.
app.put(
  "/v1/settings/ai-model/provider",
  asyncRoute((req) => handlePutProviderSettings(req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.get("/v1/messages", asyncRoute((req) => handleListMessages(bearerOf(req), praxiaCtx)));
app.post(
  "/v1/messages",
  asyncRoute((req) => handleCreateMessage(req.body as unknown, bearerOf(req), praxiaCtx)),
);

// ---- Agent — historique des conversations (fils + messages) ----
app.get(
  "/v1/agent/threads",
  asyncRoute((req) =>
    handleListAgentThreads(
      typeof req.query.caseId === "string" ? req.query.caseId : undefined,
      bearerOf(req),
      praxiaCtx,
    ),
  ),
);
app.post(
  "/v1/agent/threads",
  asyncRoute((req) => handleCreateAgentThread(req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.get("/v1/agent/threads/:id", asyncRoute((req) => handleGetAgentThread(paramId(req), bearerOf(req), praxiaCtx)));
app.patch(
  "/v1/agent/threads/:id",
  asyncRoute((req) => handlePatchAgentThread(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.post(
  "/v1/agent/threads/:id/title",
  asyncRoute((req) => handleGenerateAgentThreadTitle(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.delete("/v1/agent/threads/:id", asyncRoute((req) => handleDeleteAgentThread(paramId(req), bearerOf(req), praxiaCtx)));
app.get(
  "/v1/agent/threads/:id/messages",
  asyncRoute((req) => handleListAgentThreadMessages(paramId(req), bearerOf(req), praxiaCtx)),
);
app.get(
  "/v1/agent/threads/:id/summary",
  asyncRoute((req) => handleGetAgentThreadSummary(paramId(req), bearerOf(req), praxiaCtx)),
);
app.post(
  "/v1/agent/threads/:id/messages",
  asyncRoute((req) => handleAppendAgentThreadMessage(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.post(
  "/v1/agent/threads/:id/messages/:messageId/feedback",
  asyncRoute((req) =>
    handleSetAgentMessageFeedback(
      paramId(req),
      typeof req.params.messageId === "string" ? req.params.messageId : "",
      req.body as unknown,
      bearerOf(req),
      praxiaCtx,
    ),
  ),
);

app.get("/v1/mail/accounts", asyncRoute((req) => handleListAccounts(bearerOf(req), praxiaCtx)));
app.post("/v1/mail/accounts/imap", asyncRoute((req) => handleConnectImap(req.body, bearerOf(req), praxiaCtx)));
app.post("/v1/mail/accounts/microsoft", asyncRoute((req) => handleConnectMicrosoft(req.body, bearerOf(req), praxiaCtx)));
app.post("/v1/mail/accounts/gmail", asyncRoute((req) => handleConnectGmail(req.body, bearerOf(req), praxiaCtx)));
app.delete("/v1/mail/accounts/:id", asyncRoute((req) => handleDisconnectAccount(paramId(req), bearerOf(req), praxiaCtx)));
app.post("/v1/mail/accounts/:id/sync", asyncRoute((req) => handleSyncAccount(paramId(req), bearerOf(req), praxiaCtx)));
app.get("/v1/mail/accounts/:id/folders", asyncRoute((req) => handleListFolders(paramId(req), bearerOf(req), praxiaCtx)));
app.get("/v1/mail/folders/:id/threads", asyncRoute((req) => handleListThreads(typeof req.query.account_id === "string" ? req.query.account_id : "", paramId(req), bearerOf(req), praxiaCtx)));
app.get("/v1/mail/threads/:id", asyncRoute((req) => handleGetThread(paramId(req), bearerOf(req), praxiaCtx)));
app.post("/v1/mail/threads/:id/seen", asyncRoute((req) => handleMarkThreadSeen(paramId(req), bearerOf(req), praxiaCtx)));
app.post("/v1/mail/threads/:id/link", asyncRoute((req) => handleLinkThreadToCase(paramId(req), req.body, bearerOf(req), praxiaCtx)));
app.get("/v1/mail/cases/:id/threads", asyncRoute((req) => handleListThreadsByCase(paramId(req), bearerOf(req), praxiaCtx)));
app.get("/v1/mail/clients/:id/threads", asyncRoute((req) => handleListThreadsByClient(paramId(req), bearerOf(req), praxiaCtx)));
app.post("/v1/mail/threads/:id/summarize", asyncRoute((req) => handleSummarizeThread(paramId(req), bearerOf(req), praxiaCtx)));
app.post("/v1/mail/threads/:id/draft-reply", asyncRoute((req) => handleDraftReply(paramId(req), req.body, bearerOf(req), praxiaCtx)));
// Téléchargement binaire d'une pièce jointe (cache-or-fetch côté handler).
app.get("/v1/mail/attachments/:id/content", (req, res, next) => {
  handleGetAttachmentContent(paramId(req), bearerOf(req), praxiaCtx)
    .then((outcome) => {
      if (outcome.ok) {
        res.setHeader("Content-Type", outcome.body.mime);
        res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(outcome.body.filename)}`);
        res.end(outcome.body.content);
        return;
      }
      res.status(outcome.status).json(outcome.body);
    })
    .catch(next);
});
// Versement d'une pièce jointe au dossier d'un client (pipeline pièces : scan + vault + RAG).
app.post("/v1/mail/attachments/:id/attach-to-case", asyncRoute((req) => handleAttachToCase(paramId(req), req.body, bearerOf(req), praxiaCtx, caseDocumentOptions())));
app.post("/v1/mail/send", asyncRoute((req) => handleSendMail(req.body, bearerOf(req), praxiaCtx)));
app.get("/v1/mail/contacts", asyncRoute((req) => handleListContacts(bearerOf(req), praxiaCtx)));
app.get("/v1/mail/search", asyncRoute((req) => handleSearchThreads(req.query as Record<string, string>, bearerOf(req), praxiaCtx)));
// OAuth Microsoft 365 (flux web). `configured`/`start` authentifiés ; `callback`
// non authentifié mais lié au cabinet via le `state` opaque, puis redirige le navigateur.
app.get("/v1/mail/oauth/microsoft/configured", asyncRoute((req) => handleMicrosoftOAuthConfigured(bearerOf(req), praxiaCtx)));
app.get("/v1/mail/oauth/microsoft/start", asyncRoute((req) => handleMicrosoftOAuthStart(bearerOf(req), praxiaCtx)));
app.get("/v1/mail/oauth/microsoft/callback", (req, res, next) => {
  handleMicrosoftOAuthCallback(req.query as { code?: string; state?: string; error?: string }, praxiaCtx)
    .then((r) => res.redirect(r.redirectTo))
    .catch(next);
});
// OAuth Google (Gmail) — même schéma. Requiert PRAXIA_GOOGLE_CLIENT_ID + _SECRET.
app.get("/v1/mail/oauth/google/configured", asyncRoute((req) => handleGoogleOAuthConfigured(bearerOf(req), praxiaCtx)));
app.get("/v1/mail/oauth/google/start", asyncRoute((req) => handleGoogleOAuthStart(bearerOf(req), praxiaCtx)));
app.get("/v1/mail/oauth/google/callback", (req, res, next) => {
  handleGoogleOAuthCallback(req.query as { code?: string; state?: string; error?: string }, praxiaCtx)
    .then((r) => res.redirect(r.redirectTo))
    .catch(next);
});
app.get("/v1/agent-defs", asyncRoute((req) => handleListAgentDefs(bearerOf(req), praxiaCtx)));
app.post(
  "/v1/agent-defs",
  asyncRoute((req) => handleCreateAgentDef(req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.get("/v1/agent-defs/:id", asyncRoute((req) => handleGetAgentDef(paramId(req), bearerOf(req), praxiaCtx)));
app.put(
  "/v1/agent-defs/:id",
  asyncRoute((req) => handleUpdateAgentDef(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.post(
  "/v1/import-grants",
  asyncRoute(async (req) => {
    const auth = await praxiaCtx.auth.verifyBearer(bearerOf(req));
    if (auth === null) {
      return {
        status: 401,
        body: { error: { message: "Invalid or missing Bearer token", type: "authentication_error" } },
      };
    }
    if (!isImportGrantIssuerAuthorized(importGrantIssuerToken, req.header("x-praxia-import-grant-token") ?? null)) {
      return {
        status: 403,
        body: { error: { message: "document import grant issuer is not authorized", type: "permission_error" } },
      };
    }

    const parsed = z.object({ source_paths: z.array(z.string().min(1)).min(1) }).safeParse(req.body);
    if (!parsed.success) {
      return {
        status: 400,
        body: { error: { message: parsed.error.message, type: "invalid_request_error" } },
      };
    }

    return { status: 200, body: { import_grant: importGrants.issue(parsed.data.source_paths) } };
  }),
);
app.get("/v1/cases/:id", asyncRoute((req) => handleGetCase(paramId(req), bearerOf(req), praxiaCtx, { dataDir: caseDocumentOptions().dataDir })));
app.patch(
  "/v1/cases/:id",
  asyncRoute((req) => handleUpdateCase(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.delete(
  "/v1/cases/:id",
  asyncRoute((req) => handleDeleteCase(paramId(req), bearerOf(req), praxiaCtx)),
);
app.get(
  "/v1/cases/:id/documents",
  asyncRoute((req) =>
    handleListCaseDocuments(paramId(req), bearerOf(req), praxiaCtx, caseDocumentOptions()),
  ),
);
app.get(
  "/v1/cases/:id/documents/:documentId/content",
  asyncRoute((req) =>
    handleGetCaseDocumentContent(
      paramId(req),
      paramDocumentId(req),
      bearerOf(req),
      praxiaCtx,
      caseDocumentOptions(),
    ),
  ),
);
app.post(
  "/v1/cases/:id/documents/import",
  asyncRoute((req) =>
    handleImportCaseDocuments(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx, caseDocumentOptions()),
  ),
);
// Web upload — raw bytes (one file per request), filename in X-Praxia-Filename.
// Lets the browser import documents without the native Electron picker.
app.post(
  "/v1/cases/:id/documents/upload",
  express.raw({ type: "application/octet-stream", limit: "100mb" }),
  asyncRoute((req) => {
    const rawName = req.header("x-praxia-filename") ?? "";
    const filename = (() => {
      try {
        return decodeURIComponent(rawName);
      } catch {
        return rawName;
      }
    })();
    const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    return handleUploadCaseDocument(
      paramId(req),
      buffer,
      filename,
      bearerOf(req),
      praxiaCtx,
      caseDocumentOptions(),
    );
  }),
);
// Page count for the in-app viewer.
app.get(
  "/v1/cases/:id/documents/:documentId/page-count",
  asyncRoute((req) =>
    handleGetCaseDocumentPageCount(paramId(req), paramDocumentId(req), bearerOf(req), praxiaCtx, caseDocumentOptions()),
  ),
);
// Server-rendered page image (poppler) — works for scanned/JBIG2 PDFs too.
app.get("/v1/cases/:id/documents/:documentId/page/:n", (req, res, next) => {
  const n = Number.parseInt(req.params.n ?? "", 10);
  handleGetCaseDocumentPage(paramId(req), paramDocumentId(req), n, bearerOf(req), praxiaCtx, caseDocumentOptions())
    .then((outcome) => {
      if ("bytes" in outcome) {
        res.setHeader("Content-Type", outcome.bytes.contentType);
        res.setHeader("Cache-Control", outcome.bytes.cacheControl);
        res.end(outcome.bytes.data);
        return;
      }
      res.status(outcome.status).json(outcome.body);
    })
    .catch(next);
});
// Stream a document's ORIGINAL file (PDF/image) for download. The original is
// stored encrypted at rest (E3); the handler returns decrypted bytes.
app.get("/v1/cases/:id/documents/:documentId/original", (req, res, next) => {
  handleGetCaseDocumentOriginal(paramId(req), paramDocumentId(req), bearerOf(req), praxiaCtx, caseDocumentOptions())
    .then((outcome) => {
      if ("bytes" in outcome) {
        res.setHeader("Content-Type", outcome.bytes.contentType);
        res.setHeader("Content-Disposition", `inline; filename*=UTF-8''${encodeURIComponent(outcome.bytes.name)}`);
        res.setHeader("Cache-Control", "no-store");
        res.end(outcome.bytes.data);
        return;
      }
      res.status(outcome.status).json(outcome.body);
    })
    .catch(next);
});
app.post(
  "/v1/cases/:id/documents/:documentId/retry",
  asyncRoute((req) =>
    handleRetryCaseDocument(paramId(req), paramDocumentId(req), bearerOf(req), praxiaCtx, caseDocumentOptions()),
  ),
);
app.delete(
  "/v1/cases/:id/documents/:documentId",
  asyncRoute((req) =>
    handleDeleteCaseDocument(paramId(req), paramDocumentId(req), bearerOf(req), praxiaCtx, caseDocumentOptions()),
  ),
);
app.put(
  "/v1/cases/:id/documents/order",
  asyncRoute((req) =>
    handleReorderPieces(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx, caseDocumentOptions()),
  ),
);
app.patch(
  "/v1/cases/:id/documents/:documentId",
  asyncRoute((req) =>
    handleUpdatePiece(paramId(req), paramDocumentId(req), req.body as unknown, bearerOf(req), praxiaCtx, caseDocumentOptions()),
  ),
);
app.get(
  "/v1/cases/:id/audit",
  asyncRoute((req) => handleCaseAudit(paramId(req), queryLimit(req, 50), bearerOf(req), praxiaCtx)),
);
app.get(
  "/v1/cases/:id/ingestion-status",
  asyncRoute((req) =>
    handleCaseIngestionStatus(paramId(req), bearerOf(req), praxiaCtx, caseDocumentOptions()),
  ),
);

app.get("/v1/cases/:id/tasks", asyncRoute((req) => handleListTasks(paramId(req), bearerOf(req), praxiaCtx)));
app.post(
  "/v1/cases/:id/tasks",
  asyncRoute((req) => handleCreateTask(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.patch(
  "/v1/cases/:id/tasks/:taskId",
  asyncRoute((req) => handleUpdateTask(paramId(req), paramTaskId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.delete(
  "/v1/cases/:id/tasks/:taskId",
  asyncRoute((req) => handleDeleteTask(paramId(req), paramTaskId(req), bearerOf(req), praxiaCtx)),
);

app.get(
  "/v1/cases/:id/generations",
  asyncRoute((req) => handleListCaseGenerations(paramId(req), bearerOf(req), praxiaCtx)),
);
app.put(
  "/v1/cases/:id/generations/:kind",
  asyncRoute((req) =>
    handlePutCaseGeneration(paramId(req), String(req.params.kind ?? ""), req.body as unknown, bearerOf(req), praxiaCtx),
  ),
);

// Export Word (conclusions ou texte libre) : réponse binaire, nom de fichier en UTF-8.
app.post("/v1/cases/:id/exports/docx", (req, res, next) => {
  handleExportDocx(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx, { dataDir: caseDocumentOptions().dataDir })
    .then((outcome) => {
      if ("file" in outcome) {
        res.setHeader("Content-Type", outcome.file.contentType);
        res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(outcome.file.filename)}`);
        res.status(200).end(outcome.file.data);
        return;
      }
      res.status(outcome.status).json(outcome.body);
    })
    .catch(next);
});

app.get("/v1/cases/:id/deadlines", asyncRoute((req) => handleListDeadlines(paramId(req), bearerOf(req), praxiaCtx)));
app.post(
  "/v1/cases/:id/deadlines",
  asyncRoute((req) =>
    handleCreateDeadline(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx, { dataDir: praxiaDataDir }),
  ),
);
app.patch(
  "/v1/cases/:id/deadlines/:deadlineId",
  asyncRoute((req) => handleUpdateDeadline(paramId(req), paramDeadlineId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.post(
  "/v1/cases/:id/deadlines/suggest",
  asyncRoute((req) => handleSuggestDeadlines(paramId(req), bearerOf(req), praxiaCtx, { dataDir: praxiaDataDir })),
);
app.get(
  "/v1/deadlines/overdue",
  asyncRoute((req) => handleListOverdueDeadlines({ before: req.query.before }, bearerOf(req), praxiaCtx)),
);
app.get(
  "/v1/deadlines",
  asyncRoute((req) =>
    handleListDeadlinesRange({ from: req.query.from, to: req.query.to }, bearerOf(req), praxiaCtx),
  ),
);
app.delete(
  "/v1/cases/:id/deadlines/:deadlineId",
  asyncRoute((req) => handleDeleteDeadline(paramId(req), paramDeadlineId(req), bearerOf(req), praxiaCtx)),
);

app.get("/v1/cases/:id/notes", asyncRoute((req) => handleListCaseNotes(paramId(req), bearerOf(req), praxiaCtx)));
app.post(
  "/v1/cases/:id/notes",
  asyncRoute((req) => handleCreateCaseNote(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.patch(
  "/v1/cases/:id/notes/:noteId",
  asyncRoute((req) => handleUpdateCaseNote(paramId(req), paramNoteId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.delete(
  "/v1/cases/:id/notes/:noteId",
  asyncRoute((req) => handleDeleteCaseNote(paramId(req), paramNoteId(req), bearerOf(req), praxiaCtx)),
);

app.get("/v1/templates", asyncRoute((req) => handleListTemplates(bearerOf(req), praxiaCtx)));
app.post("/v1/templates", asyncRoute((req) => handleCreateTemplate(req.body as unknown, bearerOf(req), praxiaCtx)));
app.patch(
  "/v1/templates/:id",
  asyncRoute((req) => handleUpdateTemplate(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.delete("/v1/templates/:id", asyncRoute((req) => handleDeleteTemplate(paramId(req), bearerOf(req), praxiaCtx)));
app.get(
  "/v1/cases/:id/templates/:templateId/fill",
  asyncRoute((req) => handleFillTemplate(paramId(req), paramTemplateId(req), bearerOf(req), praxiaCtx)),
);

app.get("/v1/cases/:id/time-entries", asyncRoute((req) => handleListTimeEntries(paramId(req), bearerOf(req), praxiaCtx)));
app.post(
  "/v1/cases/:id/time-entries",
  asyncRoute((req) => handleCreateTimeEntry(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.delete(
  "/v1/cases/:id/time-entries/:entryId",
  asyncRoute((req) => handleDeleteTimeEntry(paramId(req), paramEntryId(req), bearerOf(req), praxiaCtx)),
);
app.get("/v1/cases/:id/fee-agreement", asyncRoute((req) => handleGetFeeAgreement(paramId(req), bearerOf(req), praxiaCtx)));
app.put(
  "/v1/cases/:id/fee-agreement",
  asyncRoute((req) => handlePutFeeAgreement(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);

app.get("/v1/notifications", asyncRoute((req) => handleListNotifications(bearerOf(req), praxiaCtx)));
app.post("/v1/notifications/read-all", asyncRoute((req) => handleMarkAllNotificationsRead(bearerOf(req), praxiaCtx)));
app.post("/v1/notifications/legal-pack", asyncRoute((req) => handleReportLegalPackUpdate(req.body, bearerOf(req), praxiaCtx)));
app.post("/v1/notifications/:id/read", asyncRoute((req) => handleMarkNotificationRead(paramId(req), bearerOf(req), praxiaCtx)));

app.get(
  "/v1/legal-knowledge/status",
  asyncRoute(async (req) => {
    const auth = await praxiaCtx.auth.verifyBearer(bearerOf(req));
    if (auth === null) {
      return {
        status: 401,
        body: { error: { message: "Invalid or missing Bearer token", type: "authentication_error" } },
      };
    }
    return handleGetLegalKnowledgeStatus({
      dataRoot: praxiaDataDir,
      selectedJurisdictionId: selectedLegalJurisdiction(),
    });
  }),
);
app.post(
  "/v1/legal-knowledge/search",
  asyncRoute(async (req) => {
    const auth = await praxiaCtx.auth.verifyBearer(bearerOf(req));
    if (auth === null) {
      return {
        status: 401,
        body: { error: { message: "Invalid or missing Bearer token", type: "authentication_error" } },
      };
    }
    const parsed = LegalKnowledgeSearchRequest.safeParse(req.body);
    if (!parsed.success) {
      return {
        status: 400,
        body: { error: { message: parsed.error.message, type: "invalid_request_error" } },
      };
    }
    return handleSearchLegalKnowledge({
      dataRoot: praxiaDataDir,
      jurisdictionId: parsed.data.jurisdiction_id,
      query: parsed.data.query,
    });
  }),
);

/**
 * Écran de la bibliothèque en « serveur seul » : pour la France, quand la recherche en ligne est en service, rend le
 * service distant ; sinon `null` (pack local, comme avant). Même règle que l'assistant (`localPackAllowed`).
 */
const onlineLibrary = (jurisdictionId: string) =>
  localPackAllowed(jurisdictionId, praxiaCtx.remoteLegalSearch) ? null : (praxiaCtx.remoteLegalSearch ?? null);

app.get(
  "/v1/legal-library/status",
  asyncRoute(async (req) => {
    const authError = await requirePraxiaAuth(req);
    if (authError !== null) return authError;
    const status = await handleGetLegalLibraryStatus({ dataRoot: praxiaDataDir });
    if (!status.ok) return status;
    // Juridictions servies par la bibliothèque en ligne : l'écran s'ouvre alors sans pack installé.
    return { ...status, body: { ...status.body, online: onlineLibrary("FR") ? ["FR"] : [] } };
  }),
);

app.get(
  "/v1/legal-library/:jurisdictionId/stats",
  asyncRoute(async (req) => {
    const authError = await requirePraxiaAuth(req);
    if (authError !== null) return authError;
    const jurisdictionId = paramJurisdictionId(req);
    if (jurisdictionId === null) {
      return {
        status: 400,
        body: { error: { message: "invalid jurisdictionId", type: "invalid_request_error" } },
      };
    }
    if (onlineLibrary(jurisdictionId)) return notAvailableOnline("statistiques");
    return handleGetLegalLibraryStats({ dataRoot: praxiaDataDir, jurisdictionId });
  }),
);

app.get(
  "/v1/legal-library/:jurisdictionId/toc/roots",
  asyncRoute(async (req) => {
    const authError = await requirePraxiaAuth(req);
    if (authError !== null) return authError;
    const jurisdictionId = paramJurisdictionId(req);
    if (jurisdictionId === null) {
      return {
        status: 400,
        body: { error: { message: "invalid jurisdictionId", type: "invalid_request_error" } },
      };
    }
    if (onlineLibrary(jurisdictionId)) return notAvailableOnline("sommaire");
    return handleGetLegalLibraryTocRoots({
      dataRoot: praxiaDataDir,
      jurisdictionId,
      limit: Math.min(queryLimit(req, 200), 500),
      ...(typeof req.query.cursor === "string" ? { cursor: req.query.cursor } : {}),
    });
  }),
);

app.get(
  "/v1/legal-library/:jurisdictionId/toc/children",
  asyncRoute(async (req) => {
    const authError = await requirePraxiaAuth(req);
    if (authError !== null) return authError;
    const jurisdictionId = paramJurisdictionId(req);
    if (jurisdictionId === null) {
      return {
        status: 400,
        body: { error: { message: "invalid jurisdictionId", type: "invalid_request_error" } },
      };
    }
    if (onlineLibrary(jurisdictionId)) return notAvailableOnline("sommaire");
    return handleGetLegalLibraryTocChildren({
      dataRoot: praxiaDataDir,
      jurisdictionId,
      parentKey: typeof req.query.parent === "string" ? req.query.parent : "",
      limit: Math.min(queryLimit(req, 200), 500),
      ...(typeof req.query.cursor === "string" ? { cursor: req.query.cursor } : {}),
    });
  }),
);

app.get(
  "/v1/legal-library/:jurisdictionId/toc",
  asyncRoute(async (req) => {
    const authError = await requirePraxiaAuth(req);
    if (authError !== null) return authError;
    const jurisdictionId = paramJurisdictionId(req);
    if (jurisdictionId === null) {
      return {
        status: 400,
        body: { error: { message: "invalid jurisdictionId", type: "invalid_request_error" } },
      };
    }
    if (req.query.full !== "1") {
      return {
        status: 400,
        body: { error: { message: "use /toc/roots", type: "invalid_request_error" } },
      };
    }
    if (onlineLibrary(jurisdictionId)) return notAvailableOnline("sommaire");
    return handleGetLegalLibraryToc({ dataRoot: praxiaDataDir, jurisdictionId });
  }),
);

app.get(
  "/v1/legal-library/:jurisdictionId/documents/:documentId",
  asyncRoute(async (req) => {
    const authError = await requirePraxiaAuth(req);
    if (authError !== null) return authError;
    const jurisdictionId = paramJurisdictionId(req);
    if (jurisdictionId === null) {
      return {
        status: 400,
        body: { error: { message: "invalid jurisdictionId", type: "invalid_request_error" } },
      };
    }
    const remoteLibrary = onlineLibrary(jurisdictionId);
    if (remoteLibrary) {
      return readLegalLibraryDocumentOnline({ remote: remoteLibrary, jurisdictionId, documentId: paramDocumentId(req) });
    }
    return handleGetLegalLibraryDocument({
      dataRoot: praxiaDataDir,
      jurisdictionId,
      documentId: paramDocumentId(req),
    });
  }),
);

// Le bouton « Décisions qui citent cet article » ne s'affiche que si le serveur juridique annonce la capacité (index des
// citations entrantes ET visas de décisions). Pack local : jamais (il ne porte pas les citations).
app.get(
  "/v1/legal-library/:jurisdictionId/capabilities",
  asyncRoute(async (req) => {
    const authError = await requirePraxiaAuth(req);
    if (authError !== null) return authError;
    const jurisdictionId = paramJurisdictionId(req);
    if (jurisdictionId === null) {
      return {
        status: 400,
        body: { error: { message: "invalid jurisdictionId", type: "invalid_request_error" } },
      };
    }
    const remoteLibrary = onlineLibrary(jurisdictionId);
    if (!remoteLibrary) return { status: 200, body: { data: { citingDecisions: false } } };
    return citingDecisionsCapabilityOnline({ remote: remoteLibrary });
  }),
);

// « Décisions qui citent cet article » : bibliothèque en ligne seulement (le pack local ne porte pas les citations).
app.get(
  "/v1/legal-library/:jurisdictionId/documents/:documentId/citations",
  asyncRoute(async (req) => {
    const authError = await requirePraxiaAuth(req);
    if (authError !== null) return authError;
    const jurisdictionId = paramJurisdictionId(req);
    if (jurisdictionId === null) {
      return {
        status: 400,
        body: { error: { message: "invalid jurisdictionId", type: "invalid_request_error" } },
      };
    }
    const remoteLibrary = onlineLibrary(jurisdictionId);
    if (!remoteLibrary) {
      return {
        status: 404,
        body: { error: { message: "Les décisions qui citent un article ne sont disponibles qu'avec la bibliothèque juridique en ligne.", type: "not_available_offline" } },
      };
    }
    return citingDecisionsOnline({ remote: remoteLibrary, documentId: paramDocumentId(req) });
  }),
);

// Reranker bibliothèque DÉSACTIVÉ par défaut (opt-in `PRAXIA_LEGAL_RERANK=1`) :
// le recall est porté par le match-query « termes-cœur en AND » (cf.
// buildAndMatchQuery). bge-reranker-base est trop lent (~50 s/100 candidats CPU)
// et ne discrimine pas le juridique FR (scores saturés) — cf. production-context.
const legalLibraryReranker =
  process.env.PRAXIA_LEGAL_RERANK === "1" ? createTextReranker() : undefined;

app.get(
  "/v1/legal-library/:jurisdictionId/search",
  asyncRoute(async (req) => {
    const authError = await requirePraxiaAuth(req);
    if (authError !== null) return authError;
    const jurisdictionId = paramJurisdictionId(req);
    if (jurisdictionId === null) {
      return {
        status: 400,
        body: { error: { message: "invalid jurisdictionId", type: "invalid_request_error" } },
      };
    }
    const parsed = LegalLibrarySearchQuery.safeParse(req.query);
    if (!parsed.success) {
      return {
        status: 400,
        body: { error: { message: parsed.error.message, type: "invalid_request_error" } },
      };
    }
    const sourceKind = parsed.data.source_kind;
    const filters = {
      ...(sourceKind !== undefined
        ? { sourceKinds: Array.isArray(sourceKind) ? sourceKind : [sourceKind] }
        : {}),
      ...(parsed.data.code_title !== undefined ? { codeTitle: parsed.data.code_title } : {}),
      ...(parsed.data.from_date !== undefined ? { fromDate: parsed.data.from_date } : {}),
      ...(parsed.data.to_date !== undefined ? { toDate: parsed.data.to_date } : {}),
    };
    const remoteLibrary = onlineLibrary(jurisdictionId);
    if (remoteLibrary) {
      // Serveur seul : seuls la question (pseudonymisée avant l'envoi), le nombre de résultats et les dates partent.
      return searchLegalLibraryOnline({
        remote: remoteLibrary,
        jurisdictionId,
        query: parsed.data.q,
        ...(parsed.data.limit !== undefined ? { limit: parsed.data.limit } : {}),
        ...(Object.keys(filters).length > 0 ? { filters } : {}),
      });
    }
    return handleSearchLegalLibrary({
      dataRoot: praxiaDataDir,
      jurisdictionId,
      query: parsed.data.q,
      ...(parsed.data.limit !== undefined ? { limit: parsed.data.limit } : {}),
      ...(Object.keys(filters).length > 0 ? { filters } : {}),
      ...(legalLibraryReranker ? { reranker: legalLibraryReranker } : {}),
      // Parité avec l'agent : la recherche Bibliothèque profite aussi du dense
      // (vec0 + classement domaine + HyDE). Absent (pas de vec0 bundlé) → FTS-only.
      ...(legalDenseSearch ? { denseSearch: legalDenseSearch } : {}),
    });
  }),
);

app.post(
  "/v1/legal-library/:jurisdictionId/selection-context",
  asyncRoute(async (req) => {
    const authError = await requirePraxiaAuth(req);
    if (authError !== null) return authError;
    const jurisdictionId = paramJurisdictionId(req);
    if (jurisdictionId === null) {
      return {
        status: 400,
        body: { error: { message: "invalid jurisdictionId", type: "invalid_request_error" } },
      };
    }
    // En ligne, cette route lirait le pack local : elle répond « pas disponible en ligne » (aucun appelant dans l'écran).
    if (onlineLibrary(jurisdictionId)) return notAvailableOnline("sommaire");
    const parsed = LegalLibrarySelectionContextRequest.safeParse(req.body);
    if (!parsed.success) {
      return {
        status: 400,
        body: { error: { message: parsed.error.message, type: "invalid_request_error" } },
      };
    }
    return handleCreateLegalLibrarySelectionContext({
      dataRoot: praxiaDataDir,
      jurisdictionId,
      request: parsed.data,
    });
  }),
);

app.get("/v1/backup/export", (req, res, next) => {
  handleExportBackup(bearerOf(req), praxiaCtx)
    .then((outcome) => {
      if (outcome.ok && "bytes" in outcome) {
        res.setHeader("Content-Type", outcome.contentType);
        res.setHeader("Content-Disposition", `attachment; filename="${outcome.filename}"`);
        res.status(200);
        res.end(outcome.bytes);
        return;
      }
      res.status(outcome.status).json(outcome.body);
    })
    .catch(next);
});
app.get("/v1/agents", asyncRoute((req) => handleListAgents(bearerOf(req), praxiaCtx)));
app.post(
  "/v1/agents/:id/run",
  asyncRoute((req) => handleRunAgent(paramId(req), req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.post("/v1/agent-defs/:id/test", asyncRoute(async (req) => {
  const out = await handleTestAgent(paramId(req), bearerOf(req), praxiaCtx, req.body);
  if (!out.ok || !out.stream) return { status: out.status, body: out.body };
  return { status: out.status, stream: out.stream };
}));
app.get("/v1/agent-defs/:id/runs", asyncRoute((req) => handleListRuns(paramId(req), bearerOf(req), praxiaCtx)));

app.get("/v1/score", asyncRoute((req) => handleGetScore(bearerOf(req), praxiaCtx)));

// ---- Praxia Link (hôte/client) ----------------------------------
// Appairage (invite à usage unique + preuve de licence) — 5 tentatives/min par adresse de socket
// + plafond global d'échecs (cf. pair-rate-limit.ts).
app.post(
  "/v1/link/pair",
  pairRateLimitMiddleware,
  asyncRoute((req) => Promise.resolve(handleLinkPair(req.body as unknown, praxiaCtx))),
);
app.get("/v1/link/ping", asyncRoute((req) => handleLinkPing(bearerOf(req), praxiaCtx)));
app.delete("/v1/link/client", asyncRoute((req) => handleUnlinkClient(bearerOf(req), praxiaCtx)));

app.get("/v1/link/host/status", asyncRoute((req) => handleGetLinkHostStatus(bearerOf(req), praxiaCtx)));
app.post(
  "/v1/link/host/enable",
  asyncRoute((req) => handleEnableLinkHost(req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.post(
  "/v1/link/host/invite",
  asyncRoute((req) => handleRegenerateLinkHostInvite(bearerOf(req), praxiaCtx)),
);
app.patch(
  "/v1/link/host/channels",
  asyncRoute((req) => handlePatchLinkHostChannels(req.body as unknown, bearerOf(req), praxiaCtx)),
);
app.get("/v1/link/host/devices", asyncRoute((req) => handleListLinkHostDevices(bearerOf(req), praxiaCtx)));
app.post(
  "/v1/link/host/devices/:id/approve",
  asyncRoute((req) => handleApproveLinkHostDevice(paramId(req), bearerOf(req), praxiaCtx)),
);
app.delete(
  "/v1/link/host/devices/:id",
  asyncRoute((req) => handleRevokeLinkHostDevice(paramId(req), bearerOf(req), praxiaCtx)),
);
app.get(
  "/v1/link/host/audit",
  asyncRoute((req) => handleListLinkHostAudit(bearerOf(req), praxiaCtx, queryLimit(req, 50))),
);

// ---- Fallback + error handler --------------------------------

app.use((_req, res) => {
  res.status(404).json({ error: { message: "not found", type: "not_found" } });
});

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  process.stderr.write(`[server] unhandled: ${String(err)}\n`);
  if (res.headersSent) return;
  res.status(500).json({ error: { message: "internal error", type: "server_error" } });
});

function loopbackHost(host: string | undefined): "127.0.0.1" | "::1" | "localhost" {
  if (host === "::1" || host === "localhost" || host === "127.0.0.1") return host;
  return "127.0.0.1";
}

const HOST = loopbackHost(process.env.HOST);

(async () => {
  const vectorRetriever = await vectorRetrieverPromise;
  // Premium retrieval: cross-encoder reranker over the hybrid candidate set.
  // Disable with PRAXIA_RERANK=0.
  const reranker = process.env.PRAXIA_RERANK === "0" ? undefined : createCaseReranker();
  openAiCtx.caseDocumentEvidence = createCaseDocumentEvidence({
    dataDir: praxiaDataDir,
    ...(vectorRetriever ? { vectorRetriever } : {}),
    ...(reranker ? { reranker } : {}),
  });
  if (vectorRetriever) {
    process.stdout.write(`  Vector search: bge-m3 via ${ollamaBase}\n`);
  }
  if (reranker) {
    process.stdout.write(`  Reranker: cross-encoder (bge-reranker) enabled\n`);
  }

  app.listen(PORT, HOST, () => {
    process.stdout.write(`\n  Praxia dev server ready → http://${HOST}:${PORT}\n`);
    process.stdout.write(`  Auth Bearer local : PRAXIA_BRIDGE_TOKEN\n`);
    process.stdout.write(`  Try:  curl http://localhost:${PORT}/health\n\n`);
  });
})().catch((err: unknown) => {
  process.stderr.write(`Fatal: ${err instanceof Error ? err.message : String(err)}\n`);
  // Ouverture de la base en échec (migration, accord d'un build d'essai) : son message IPC doit partir avant.
  exitAfterIpcFlush(1);
});
