// Contexte injecté aux handlers OpenAI-compat.
//
// Les handlers SONT PURS : pas d'Express/Fastify ici. C'est l'adapteur HTTP
// (server.ts, Plan 28) qui mappe req→input et output→res. Cela permet de
// tester chaque handler sans monter de serveur.
import type { AuditActionType } from "@praxia/audit";
import type { DetectionCache } from "@praxia/pii-detector";
import type { OllamaChatResponse, OllamaMessage, OnlineProviderRef } from "@praxia/model-selector";
import type { JurisdictionId, LegalPackCoverage, LegalSearchHit } from "@praxia/legal-knowledge";
import type { PraxiaSource } from "./system-persona.js";
import type { PraxiaEvidenceHit } from "../praxia/cases/document-model.js";
import type { RemoteLegalSearchService } from "../../../legal-remote/remote-search.js";
import type { RoutingDecision, RoutingReason } from "../audit-routing.js";

/** Sous-ensemble du PII detector consommé par les handlers. */
export interface ServerPiiDetector {
  /** Détecte les PII et retourne leur nombre (utilisé pour audit). */
  countPii(text: string): Promise<number>;
}

/**
 * Fin d'un flux de chat. Seul `stop` est une fin normale : `length` = texte coupé par la limite de longueur ou de
 * contexte, `content_filter` = texte arrêté par le filtre du fournisseur, `error` = flux en erreur ou fin sans motif.
 */
export interface LlmStreamEnd {
  finishReason: "stop" | "length" | "content_filter" | "error";
  /** Avec `error` : motif brut du fournisseur (texte court, jamais de contenu), pour le journal. */
  rawReason?: string;
}

/** Motif de fin lu sur la valeur de retour d'un flux. Motif absent ou inconnu : `error`, jamais une fin normale. */
export function finishReasonOf(end: unknown): LlmStreamEnd["finishReason"] {
  const reason = typeof end === "object" && end !== null ? (end as { finishReason?: unknown }).finishReason : undefined;
  return reason === "stop" || reason === "length" || reason === "content_filter" ? reason : "error";
}

/** Réglages d'un appel du modèle en ligne ; sans effet sur le moteur local. */
export interface OnlineChatOptions {
  /** Analyses de masquage déjà faites pour la conversation (le masquage reste obligatoire). */
  detectionCache?: DetectionCache;
  /** Longueur maximale de la réponse, en jetons. */
  maxTokens?: number;
  /** Sans réflexion, si le modèle l'accepte. */
  reasoning?: "none";
}

/** Sous-ensemble du LLM client local (Ollama) consommé par les handlers. */
export interface ServerLlmClient {
  chat(input: {
    model: string;
    /** `parts` (en ligne) : le même texte que `content`, envoyé en parties masquées une à une. */
    messages: ReadonlyArray<OllamaMessage & { parts?: readonly string[] }>;
    workspaceSlug?: string;
    /** « Arrêter » : coupe la requête vers le modèle (en ligne ou Ollama). */
    signal?: AbortSignal;
    online?: OnlineChatOptions;
  }): Promise<OllamaChatResponse>;
  /**
   * Flux de deltas de texte (Ollama `stream: true`). Absent → réponse complète puis re-tronçonnée.
   * La valeur de retour du générateur est un `LlmStreamEnd`. Sans elle, la fin est traitée comme une erreur.
   */
  chatStream?(input: {
    model: string;
    messages: readonly OllamaMessage[];
    workspaceSlug?: string;
    /** Annulé quand le client ferme la connexion : la requête vers le modèle est coupée. */
    signal?: AbortSignal;
  }): AsyncIterable<string>;
  embed(input: { model: string; input: string }): Promise<{ embedding: number[] }>;
  listModels(): Promise<Array<{ name: string; size?: number }>>;
  /** Fenêtre de contexte du moteur de chat courant (absent → num_ctx Ollama). */
  contextWindow?(): number;
  /** Lit la fenêtre du modèle en ligne chez le fournisseur si besoin (absent ou local → rien). Ne lève pas. */
  prepareContextWindow?(): Promise<void>;
  /** Destination du prochain appel de chat (absent → local). Sert au journal d'audit. */
  routingDecision?(): "local" | "online";
  /** Fournisseur (fiche) du prochain appel en ligne, pour la raison écrite à l'audit ; null en local. */
  routingProvider?(): OnlineProviderRef | null;
  /** Chat « local » relayé au portail Premium par le proxy du desktop (absent → non). Journal d'audit. */
  premiumEgress?(): boolean;
}

/** Audit logger minimal. */
export interface ServerAuditLogger {
  log(entry: {
    action_type: AuditActionType;
    user_id: number | null;
    case_file_id?: string | null;
    /**
     * « online » : texte envoyé à un modèle en ligne ; « web_n2_search_api » : modèle local, requête nettoyée vers un
     * moteur web ; « web_n1_legal_source » : base juridique seule (termes). Voir `audit-routing.ts`.
     */
    routing_decision: RoutingDecision;
    /** Ce qui est parti en ligne (ex. « openrouter », « legal-api », « openrouter+legal-api »). */
    routing_reason?: RoutingReason | null;
    pii_detected_count: number;
    tokens_in: number | null;
    tokens_out: number | null;
    duration_ms: number | null;
    /** « cancelled » : génération arrêtée par le client (« Arrêter », fenêtre fermée). */
    status: "success" | "error" | "cancelled";
    llm_model_id?: string;
  }): Promise<void>;
}

/** Auth vérifie un token Bearer et retourne l'identité ou null. */
export interface ServerAuth {
  verifyBearer(token: string | null): Promise<{ userId: number; cabinetId: string } | null>;
}

export interface HandlerContext {
  pii: ServerPiiDetector;
  llm: ServerLlmClient;
  audit: ServerAuditLogger;
  auth: ServerAuth;
  cases?: {
    get(args: { id: string; cabinet_id: string }): Promise<unknown>;
  };
  caseDocumentFacts?: {
    answerQuestion(args: { caseId: string; question: string }): Promise<string | null>;
  };
  caseDocumentEvidence?: {
    buildContext(args: { caseId: string; question: string; limit: number }): Promise<{
      context: string;
      sources: { label: string; pageRange: string | null }[];
    }>;
    retrieve(args: { caseId: string; question: string; limit: number }): Promise<PraxiaEvidenceHit[]>;
  };
  /** Pièces du dossier lues en entier (praxia_whole_case), dans le budget de jetons donné. */
  loadWholeCaseSources?(args: {
    caseId: string;
    cabinetId: string;
    budgetTokens: number;
  }): Promise<PraxiaSource[]>;
  legalKnowledge?: {
    search(args: { jurisdictionId: JurisdictionId; query: string; limit: number }): Promise<LegalSearchHit[]>;
    getCoverage?(args: { jurisdictionId: JurisdictionId }): Promise<LegalPackCoverage | null>;
    buildToolContext?(args: { jurisdictionId: JurisdictionId; query: string; limit: number }): Promise<string>;
  };
  /**
   * Recherche juridique en ligne. Présente : « serveur seul » pour la France, ce chat ne lit plus le pack local
   * (même règle que l'assistant, `localPackAllowed`). `null` ou absente : pack local, comme avant.
   */
  remoteLegalSearch?: RemoteLegalSearchService | null;
  /** Si vrai (défaut prod) : on rejette si Bearer absent. */
  requireAuth?: boolean;
}

export interface HandlerOutcomeOk<T> {
  ok: true;
  status: 200;
  body: T;
}
export interface HandlerOutcomeStream {
  ok: true;
  status: 200;
  stream: AsyncIterable<string>;
}
export interface HandlerOutcomeError {
  ok: false;
  status: 400 | 401 | 403 | 429 | 500 | 503;
  body: { error: { message: string; type: string; code?: string } };
}
export type HandlerOutcome<T> = HandlerOutcomeOk<T> | HandlerOutcomeStream | HandlerOutcomeError;
