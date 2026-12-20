import { join } from "node:path";
import { resolveChatModelId } from "../api/v1/praxia/agent/resolve-model";

import { providerSheet } from "@praxia/model-selector";
import { detectSync } from "@praxia/pii-detector";

import type { HandlerContext, ServerAuth, ServerLlmClient } from "../api/v1/openai/handler-context.js";
import type {
  AgentRegistry,
  HealthChecker,
  PraxiaAuth,
  PraxiaHandlerContext,
  ScoreProvider,
} from "../api/v1/praxia/context.js";
import type { HealthCheck, HealthResponse } from "../api/v1/praxia/types.js";
import { toAgentSummary } from "../api/v1/praxia/agents/to-summary.js";
import { createDesktopTokenAuth } from "../auth/desktop-token.js";
import { createProductionPraxiaAuth } from "../auth/request-auth.js";
import { LinkStore } from "../persistence/link-store.js";
import { searchLegalPack, type JurisdictionId } from "@praxia/legal-knowledge";
import { makeFileAuditLogger } from "../audit/file-audit-logger.js";
import type { CaseStore } from "../api/v1/praxia/context.js";
import { openPraxiaDb, ensureDesktopCabinet } from "../persistence/db.js";
import { SqlCipherCaseStore } from "../persistence/case-store.js";
import { ClientStore } from "../persistence/client-store.js";
import { MemberStore } from "../persistence/member-store.js";
import { CabinetStore } from "../persistence/cabinet-store.js";
import { ProfileStore } from "../persistence/profile-store.js";
import { MessageStore } from "../persistence/message-store.js";
import { MailStore } from "../persistence/mail-store.js";
import { createRemoteLegalSearchService } from "../legal-remote/remote-search.js";
import { meteredFetch } from "../api/v1/egress-meter.js";
import { makeProvider } from "../email/factory.js";
import { AgentStore } from "../persistence/agent-store.js";
import { RunStore } from "../persistence/run-store.js";
import { SqlCipherTaskStore } from "../persistence/case-task-store.js";
import { SqlCipherCaseGenerationStore } from "../persistence/case-generation-store.js";
import { SqlCipherDeadlineStore } from "../persistence/case-deadline-store.js";
import { SqlCipherCaseNoteStore } from "../persistence/case-note-store.js";
import { SqlCipherTimeEntryStore } from "../persistence/time-entry-store.js";
import { SqlCipherFeeAgreementStore } from "../persistence/fee-agreement-store.js";
import { SqlCipherDocumentTemplateStore } from "../persistence/document-template-store.js";
import { WebSearchSettingsStore } from "../persistence/web-search-settings-store.js";
import { AiModelSettingsStore, type AiModelSettingsStoreApi } from "../persistence/ai-model-settings-store.js";
import { DEFAULT_CABINET_ID } from "../persistence/schema.js";
import { resolveChatBackend } from "../llm/chat-backend.js";
import { refreshOnlineWindows } from "../llm/online-context-window.js";
import { premiumChatConsented } from "../llm/premium-egress.js";
import { RoutingLlmClient } from "../llm/routing-llm-client.js";
import { localOllamaBaseUrl } from "../llm/loopback-url.js";
import { AgentThreadStore } from "../persistence/agent-thread-store.js";
import { NotificationStore } from "../persistence/notification-store.js";
import { ConversationSummaryStore } from "../api/v1/praxia/agent/compaction/conversation-summary-store.js";
import { computeComplianceScore } from "../scoring/compliance-score.js";
import { OllamaLlmClient } from "../ollama/llm-client.js";
import { loadWholeCaseSources } from "../api/v1/openai/whole-case-context.js";
import { createCaseDocumentEvidence } from "../api/v1/praxia/cases/document-evidence.js";
import { createCaseReranker, type CaseReranker } from "../api/v1/praxia/cases/case-reranker.js";
import { createTextReranker } from "../api/v1/praxia/rerank/text-reranker.js";
import { LEGAL_RERANK_CANDIDATES, rerankLegalHits } from "../api/v1/praxia/legal-library/rerank-legal-hits.js";
import { createOllamaEmbeddingClient } from "../api/v1/praxia/cases/embedding-client.js";
import { createVectorIndex } from "../api/v1/praxia/cases/vector-index.js";
import { resolveVectorSearchMode } from "../api/v1/praxia/cases/model-runtime.js";
import type { CaseVectorRetriever } from "../api/v1/praxia/cases/vector-retrieval.js";
import type {
  ClientStoreApi,
  MemberStoreApi,
  CabinetStoreApi,
  ProfileStoreApi,
  MessageStoreApi,
  MailStoreApi,
  AgentDefStoreApi,
  TaskStore,
  CaseGenerationStore,
  CaseNoteStore,
  DeadlineStore,
  DocumentTemplateStore,
  TimeEntryStore,
  FeeAgreementStore,
} from "../api/v1/praxia/context.js";
import type { WebSearchSettingsStoreApi } from "../persistence/web-search-settings-store.js";
import type { AgentThreadStoreApi } from "../persistence/agent-thread-store.js";
import { createLegalDenseSearch } from "./legal-dense-search.js";

export interface ProductionContextOptions {
  env?: NodeJS.ProcessEnv;
  /** Réglage « Modèle IA » du cabinet (base chiffrée) : bascule le chat local / en ligne. */
  aiModelSettings?: AiModelSettingsStoreApi | null;
}

function requireEnv(env: NodeJS.ProcessEnv, key: string): string {
  const value = env[key]?.trim();
  if (!value) {
    throw new Error(
      `${key} is required for production server. Set it in your environment (.env) or run via the desktop app.`,
    );
  }
  return value;
}

/**
 * Sélectionne le store de dossiers : la clé de chiffrement (PRAXIA_DB_KEY,
 * fournie par le desktop après déverrouillage Touch ID) est requise. On ouvre
 * alors la base chiffrée Praxia-owned.
 */
export function resolveCaseStore(env: NodeJS.ProcessEnv, dataDir: string): CaseStore {
  const keyHex = env.PRAXIA_DB_KEY?.trim();
  if (!keyHex) {
    throw new Error(
      "PRAXIA_DB_KEY is required to back the case store. Set it via the desktop app (Touch ID) or dev-local.",
    );
  }
  const key = Buffer.from(keyHex, "hex");
  const db = openPraxiaDb({ path: join(dataDir, "praxia.db"), key });
  ensureDesktopCabinet(db);
  return new SqlCipherCaseStore(db);
}

/**
 * Ouvre la base chiffrée une seule fois et construit les stores Praxia-owned
 * (cases + clients) sur la même connexion. La clé (PRAXIA_DB_KEY) est requise.
 */
export function resolvePraxiaStores(
  env: NodeJS.ProcessEnv,
  dataDir: string,
): {
  db: ReturnType<typeof openPraxiaDb>;
  cases: CaseStore;
  clients: ClientStoreApi | null;
  members: MemberStoreApi | null;
  cabinet: CabinetStoreApi | null;
  profile: ProfileStoreApi | null;
  messages: MessageStoreApi | null;
  mail: MailStoreApi | null;
  mailProviderFactory?: PraxiaHandlerContext["mailProviderFactory"];
  agentDefs: AgentDefStoreApi | null;
  runs: RunStore | null;
  tasks: TaskStore | null;
  deadlines: DeadlineStore | null;
  notes: CaseNoteStore | null;
  templates: DocumentTemplateStore | null;
  timeEntries: TimeEntryStore | null;
  feeAgreements: FeeAgreementStore | null;
  caseGenerations: CaseGenerationStore | null;
  webSearchSettings: WebSearchSettingsStoreApi | null;
  aiModelSettings: AiModelSettingsStoreApi;
  agentThreads: AgentThreadStoreApi | null;
  notifications: NotificationStore | null;
  conversationCompaction: ConversationSummaryStore;
} {
  const keyHex = env.PRAXIA_DB_KEY?.trim();
  if (!keyHex) {
    throw new Error(
      "PRAXIA_DB_KEY is required to back the case store. Set it via the desktop app (Touch ID) or dev-local.",
    );
  }
  const key = Buffer.from(keyHex, "hex");
  const db = openPraxiaDb({ path: join(dataDir, "praxia.db"), key });
  ensureDesktopCabinet(db);
  return {
    db,
    cases: new SqlCipherCaseStore(db),
    clients: new ClientStore(db),
    members: new MemberStore(db),
    cabinet: new CabinetStore(db),
    profile: new ProfileStore(db),
    messages: new MessageStore(db),
    mail: new MailStore(db),
    mailProviderFactory: makeProvider,
    agentDefs: new AgentStore(db),
    runs: new RunStore(db),
    tasks: new SqlCipherTaskStore(db),
    deadlines: new SqlCipherDeadlineStore(db),
    notes: new SqlCipherCaseNoteStore(db),
    templates: new SqlCipherDocumentTemplateStore(db),
    timeEntries: new SqlCipherTimeEntryStore(db),
    feeAgreements: new SqlCipherFeeAgreementStore(db),
    caseGenerations: new SqlCipherCaseGenerationStore(db),
    webSearchSettings: new WebSearchSettingsStore(db),
    aiModelSettings: new AiModelSettingsStore(db),
    agentThreads: new AgentThreadStore(db),
    notifications: new NotificationStore(db),
    conversationCompaction: new ConversationSummaryStore(db),
  };
}

export interface CaseRetrievalDeps {
  vectorRetriever?: CaseVectorRetriever;
  reranker?: CaseReranker;
}

interface CaseRetrievalDepsFactories {
  createVectorRetriever?: (opts: { dataDir: string; ollamaUrl: string; embedModel: string }) => CaseVectorRetriever;
  createReranker?: () => CaseReranker;
}

/**
 * Construit les dépendances « premium » de la recherche dossier (hybride
 * FTS5 + vecteurs bge-m3 fusionnés par RRF, puis reranker cross-encoder),
 * ACTIVES PAR DÉFAUT en production — même contrat que le dev-server :
 * - `PRAXIA_CASE_VECTOR_SEARCH=off` → pas de vector retriever (FTS5 seul) ;
 * - `PRAXIA_RERANK=0` → pas de reranker ;
 * - échec de création du reranker → warn + recherche sans reranker (jamais bloquant).
 * Les factories injectables ne servent qu'aux tests (aucun vrai modèle chargé).
 */
export function buildCaseRetrievalDeps(
  env: NodeJS.ProcessEnv,
  factories: CaseRetrievalDepsFactories = {},
): CaseRetrievalDeps {
  const dataDir = requireEnv(env, "PRAXIA_DATA_DIR");
  const ollamaUrl = localOllamaBaseUrl(env);
  const embedModel = env.OLLAMA_EMBED_MODEL?.trim() || "bge-m3";

  const makeVectorRetriever = factories.createVectorRetriever ?? createLazyVectorRetriever;
  const vectorRetriever =
    resolveVectorSearchMode(env) === "off" ? undefined : makeVectorRetriever({ dataDir, ollamaUrl, embedModel });

  let reranker: CaseReranker | undefined;
  if (env.PRAXIA_RERANK !== "0") {
    try {
      reranker = (factories.createReranker ?? createCaseReranker)();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[retrieval] reranker indisponible — recherche sans reranker : ${message}`);
      reranker = undefined;
    }
  }

  return { ...(vectorRetriever ? { vectorRetriever } : {}), ...(reranker ? { reranker } : {}) };
}

/**
 * `createVectorIndex` est async (migration d'index au premier accès) : on
 * l'enrobe en retriever paresseux pour rester constructible de façon synchrone
 * au boot. Un échec d'init est rejoué à l'appel suivant (panne transitoire
 * d'Ollama) ; au moment de la requête, case-retrieval replie sur FTS5.
 */
function createLazyVectorRetriever(opts: { dataDir: string; ollamaUrl: string; embedModel: string }): CaseVectorRetriever {
  let indexPromise: Promise<CaseVectorRetriever> | null = null;
  function getIndex(): Promise<CaseVectorRetriever> {
    if (!indexPromise) {
      indexPromise = createVectorIndex({
        dataDir: opts.dataDir,
        embeddingClient: createOllamaEmbeddingClient({ baseUrl: opts.ollamaUrl, model: opts.embedModel }),
      }).catch((err: unknown) => {
        indexPromise = null;
        throw err;
      });
    }
    return indexPromise;
  }
  return {
    upsertChunks: (chunks) => getIndex().then((index) => index.upsertChunks(chunks)),
    search: (args) => getIndex().then((index) => index.search(args)),
  };
}

export function makeProductionContext(options?: ProductionContextOptions): HandlerContext {
  const env = options?.env ?? process.env;

  const dataDir = requireEnv(env, "PRAXIA_DATA_DIR");

  const pii = {
    // eslint-disable-next-line @typescript-eslint/require-await
    countPii: async (input: string) => detectSync(input, { enableGliner: false }).entities.length,
  };

  const audit = makeFileAuditLogger(join(dataDir, "audit"));

  const cases = resolveCaseStore(env, dataDir);

  const bridgeToken = env.PRAXIA_BRIDGE_TOKEN?.trim();
  const desktopAuth = createDesktopTokenAuth(bridgeToken);
  const denyAuth: ServerAuth = { verifyBearer: () => Promise.resolve(null) };
  const auth: ServerAuth = desktopAuth ?? denyAuth;

  // Recherche dossier premium par défaut (hybride RRF + reranker) — avant ça,
  // seul le dev-server l'injectait et l'app packagée tournait en FTS5 seul.
  const caseDocumentEvidence = createCaseDocumentEvidence({ dataDir, ...buildCaseRetrievalDeps(env) });

  return {
    llm: resolveLlm(env, options?.aiModelSettings ?? null),
    pii,
    audit,
    auth,
    cases,
    caseDocumentEvidence,
    loadWholeCaseSources: (args) => loadWholeCaseSources({ dataDir, cases, ...args }),
  };
}

/**
 * Moteur LLM : Ollama direct (100 % local, dès qu'Ollama tourne). Le desktop
 * passe OLLAMA_CHAT_MODEL = modèle réellement installé selon la RAM.
 * Le CHAT est aiguillé à chaque appel par resolveChatBackend (mode en ligne OpenRouter
 * si le cabinet l'a activé) ; les embeddings restent toujours locaux.
 */
/**
 * Client 100 % local (Ollama), quel que soit le réglage « Modèle en ligne ».
 * R-OM3 : agents du constructeur et contextualisation des extraits à l'import restent
 * TOUJOURS sur ce client (le mail suit le chat, R-OM5).
 */
export function makeLocalLlmClient(env: NodeJS.ProcessEnv = process.env): OllamaLlmClient {
  const ollamaBase = localOllamaBaseUrl(env);
  // Défaut multimodal raisonnable ; le desktop passe OLLAMA_CHAT_MODEL = modèle réellement installé selon la RAM (cf. ollama-model-catalog).
  // PRAXIA_CHAT_MODEL_FILE est lu à chaque requête (cache mtime) → changer de modèle prend effet sans restart.
  const chatModel = resolveChatModelId(env);
  const embedModel = env.OLLAMA_EMBED_MODEL?.trim() || "bge-m3";
  // llava:7b (~4.7 GB) fits a 16 GB machine alongside the text + embedding
  // models; llama3.2-vision (7.8 GB) OOM-crashes Ollama there.
  const visionModel = env.OLLAMA_VISION_MODEL?.trim() || "llava:7b";
  return new OllamaLlmClient({ baseUrl: ollamaBase, chatModel, embedModel, visionModel });
}

function resolveLlm(env: NodeJS.ProcessEnv, aiModelSettings: AiModelSettingsStoreApi | null): ServerLlmClient {
  return new RoutingLlmClient({
    local: makeLocalLlmClient(env),
    // Desktop mono-tenant : le réglage est celui du cabinet unique.
    resolve: () => resolveChatBackend({ cabinet_id: DEFAULT_CABINET_ID, env, store: aiModelSettings }),
    prepareOnline: async (backend) => {
      if (backend.providerId === "unverified") return;
      const productId = aiModelSettings?.get({ cabinet_id: DEFAULT_CABINET_ID })?.productId;
      await refreshOnlineWindows({
        providerId: backend.providerId,
        apiKey: backend.apiKey,
        euEndpoint: backend.baseUrl === providerSheet(backend.providerId).euBaseUrl,
        ...(productId ? { productId } : {}),
      });
    },
    // Proxy Premium du desktop : le chat « local » part au portail quand il y a consentement (audit).
    premiumEgress: () => premiumChatConsented(env),
  });
}

/**
 * Health check honnête : interroge réellement le sous-système le plus critique
 * (la base chiffrée Praxia-owned, via une requête de comptage en lecture seule).
 * - probe OK → `db: ok`, statut global `ok`.
 * - probe qui throw → `db: degraded` (message d'erreur joint), statut `degraded`.
 * - pas de base chiffrée montée (`complianceCounts` absent)
 *   → `db: degraded` honnête (rien de réel à vérifier), JAMAIS un `ok` fabriqué.
 *
 * On ne reporte QUE des sous-checks réellement exécutés : pas d'entrée fabriquée
 * pour un sous-système (Ollama/agents) qu'on ne sonde pas encore.
 */
export function makePraxiaHealthChecker(deps: { cases: CaseStore }): HealthChecker {
  return {
    check: async (): Promise<HealthResponse> => {
      const checks: HealthCheck[] = [];

      // db : sonde réelle de la base chiffrée (lecture seule, aucune écriture).
      if (typeof deps.cases.complianceCounts === "function") {
        const started = Date.now();
        try {
          await deps.cases.complianceCounts({ cabinet_id: "__healthcheck__" });
          checks.push({
            name: "db",
            status: "ok",
            latency_ms: Date.now() - started,
            message: "Base chiffrée jointe (SELECT de contrôle)",
          });
        } catch (e) {
          const message = e instanceof Error ? e.message : String(e);
          checks.push({
            name: "db",
            status: "degraded",
            latency_ms: Date.now() - started,
            message,
          });
        }
      } else {
        checks.push({
          name: "db",
          status: "degraded",
          message: "Base chiffrée non montée — sonde de stockage indisponible",
        });
      }

      return {
        status: rollupHealthStatus(checks),
        checks,
        generated_at: new Date().toISOString(),
      };
    },
  };
}

function rollupHealthStatus(checks: HealthCheck[]): HealthResponse["status"] {
  if (checks.some((c) => c.status === "down")) return "down";
  if (checks.some((c) => c.status === "degraded")) return "degraded";
  return "ok";
}

export function makeProductionPraxiaContext(options?: ProductionContextOptions): PraxiaHandlerContext {
  const env = options?.env ?? process.env;

  const dataDir = requireEnv(env, "PRAXIA_DATA_DIR");

  const audit = makeFileAuditLogger(join(dataDir, "audit"));
  const { db, cases, clients, members, cabinet, profile, messages, mail, mailProviderFactory, agentDefs, runs, tasks, deadlines, notes, templates, timeEntries, feeAgreements, caseGenerations, webSearchSettings, aiModelSettings, agentThreads, notifications, conversationCompaction } =
    resolvePraxiaStores(env, dataDir);
  const linkStore = new LinkStore(db);

  const agents: AgentRegistry = {
    list: ({ cabinet_id }) => {
      if (!agentDefs) return Promise.resolve([]);
      return Promise.resolve(agentDefs.list({ cabinet_id }).map(toAgentSummary));
    },
    startRun: () => Promise.reject(new Error("Agents not yet wired")),
  };

  const health = makePraxiaHealthChecker({ cases });

  const score: ScoreProvider = {
    // Real compliance score from the cabinet's own cases (jurisdiction coverage).
    // Stores without complianceCounts yield 0 honestly.
    async computeCurrent({ cabinet_id }) {
      const counts = cases.complianceCounts
        ? await cases.complianceCounts({ cabinet_id })
        : { total: 0, withJurisdiction: 0 };
      const { score: value, breakdown } = computeComplianceScore({
        totalCases: counts.total,
        casesWithJurisdiction: counts.withJurisdiction,
      });
      return {
        score: value,
        computed_at: new Date().toISOString(),
        period: "month",
        breakdown,
      };
    },
  };

  // Auth composite : Bearer bridge desktop (localhost, jamais via un proxy Link)
  // OU token d'appareil Praxia Link (poste client apparié à ce cabinet-hôte).
  const auth: PraxiaAuth = createProductionPraxiaAuth(env, { linkStore });

  // `llm` : toujours local (agents du constructeur — R-OM3).
  // `chatLlm` : aiguillé local / en ligne — chat d'affaire (compaction, recherche approfondie)
  // et mail (résumé, brouillon — R-OM5).
  const llm = makeLocalLlmClient(env);
  const chatLlm = resolveLlm(env, aiModelSettings);

  // Reranker bibliothèque DÉSACTIVÉ par défaut (opt-in `PRAXIA_LEGAL_RERANK=1`).
  // Le recall des bons articles est désormais porté par le match-query « termes-cœur
  // en AND » (cf. buildAndMatchQuery dans @praxia/legal-knowledge), pas par un
  // cross-encoder. Mesuré sur le pack FR réel : bge-reranker-base est (1) trop lent
  // sur le chemin agent (~50 s pour 100 candidats, CPU) et (2) ne discrimine pas le
  // juridique FR — scores saturés 0,92-0,99, il remonte des arrêtés/annexes au-dessus
  // des articles de Code. Un vrai reranker FR / index vectoriel du pack est un chantier
  // séparé. Fail-safe inchangé : reranker `undefined` → ordre FTS conservé.
  const legalLibraryReranker = env.PRAXIA_LEGAL_RERANK === "1" ? createTextReranker() : undefined;
  // Recherche dense (vec0 KNN) injectée si l'extension sqlite-vec est bundlée
  // (PRAXIA_SQLITE_VEC_PATH posé par le desktop) ; sinon undefined → FTS-only.
  const legalDenseSearch = createLegalDenseSearch(env);
  const legalKnowledge = {
    search: async ({
      jurisdictionId,
      query,
      limit,
    }: {
      jurisdictionId: string;
      query: string;
      limit: number;
    }): Promise<unknown> => {
      const candidateN = legalLibraryReranker ? Math.max(limit, LEGAL_RERANK_CANDIDATES) : limit;
      const hits = await searchLegalPack({
        dataRoot: dataDir,
        jurisdictionId: jurisdictionId as JurisdictionId,
        query,
        limit: candidateN,
        ...(legalDenseSearch !== undefined ? { denseSearch: legalDenseSearch } : {}),
      });
      return rerankLegalHits(legalLibraryReranker, query, hits, limit);
    },
  };

  // Évidence documentaire des outils agent (chercher_dossier, recherche approfondie) :
  // même moteur premium (hybride RRF + reranker) que le chat OpenAI — avant ça, les
  // outils agent reconstruisaient une évidence FTS5 seule depuis dataDir.
  const caseDocumentEvidence = createCaseDocumentEvidence({ dataDir, ...buildCaseRetrievalDeps(env) });

  return {
    auth,
    audit,
    cases,
    clients,
    members,
    cabinet,
    profile,
    messages,
    mail,
    ...(mailProviderFactory ? { mailProviderFactory } : {}),
    agentDefs,
    runs,
    tasks,
    deadlines,
    notes,
    templates,
    timeEntries,
    feeAgreements,
    caseGenerations,
    webSearchSettings,
    aiModelSettings,
    agentThreads,
    notifications,
    conversationCompaction,
    llm,
    chatLlm,
    legalKnowledge,
    // Repli serveur juridique quand le pack local est absent (URL : PRAXIA_LEGAL_API_URL). Jeton : remis par le
    // processus principal sur le canal IPC dans l'app construite (PRAXIA_LEGAL_API_TOKEN_SOURCE=ipc) ; en
    // développement, PRAXIA_LEGAL_API_TOKEN ou le fichier PRAXIA_LEGAL_API_TOKEN_FILE. Cf. docs/ops/legal-api-token.md.
    // Requêtes comptées (`meteredFetch`) : l'audit ne note la bibliothèque en ligne que si une requête est partie.
    remoteLegalSearch: createRemoteLegalSearchService(env, { fetchImpl: meteredFetch() }),
    caseDocumentEvidence,
    agents,
    health,
    score,
    linkStore,
    resolveHostLicenseKey: () => env.PRAXIA_LICENSE_KEY?.trim() || null,
  };
}
