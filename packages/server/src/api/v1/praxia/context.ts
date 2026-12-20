import type { LinkStore } from "../../../persistence/link-store.js";
import type { ConversationSummaryStore } from "./agent/compaction/conversation-summary-store.js";
import type { AgentGraph, AgentStatus } from "../../../persistence/agent-store.js";
import type { ServerAuditLogger, ServerAuth, ServerLlmClient } from "../openai/handler-context.js";
import type { PraxiaEvidenceHit } from "./cases/document-model.js";
import type { RemoteLegalSearchService } from "../../../legal-remote/remote-search.js";
import type { RunStore } from "../../../persistence/run-store.js";
import type {
  MailAccount, MailFolder, MailThread, MailMessage, MailContact, MailProviderKind, MailAccountStatus,
  MailAttachmentMeta,
} from "../../../persistence/mail-store.js";
import type { MailProvider } from "../../../email/provider.js";
import type { WebSearchSettingsStoreApi } from "../../../persistence/web-search-settings-store.js";
import type { AiModelSettingsStoreApi } from "../../../persistence/ai-model-settings-store.js";
import type { TimeEntry } from "../../../persistence/time-entry-store.js";
import type { FeeAgreement, FeeAgreementInput } from "../../../persistence/fee-agreement-store.js";
import type { AgentThreadStoreApi } from "../../../persistence/agent-thread-store.js";
import type { NotificationStore } from "../../../persistence/notification-store.js";
import type {
  AgentRunRequest,
  AgentRunStartedResponse,
  AgentSummary,
  CaseClientRole,
  CaseCreateRequest,
  CaseListQuery,
  CaseListResponse,
  CaseSummary,
  HealthResponse,
  ScoreResponse,
} from "./types.js";

export interface CaseStore {
  create(input: CaseCreateRequest & { cabinet_id: string; created_by_id: number; client_id?: string }): Promise<CaseSummary>;
  list(query: CaseListQuery & { cabinet_id: string; user_id: number; isAdmin: boolean }): Promise<CaseListResponse>;
  get(args: { id: string; cabinet_id: string }): Promise<CaseSummary | null>;
  /** Toutes les affaires du cabinet, sans plafond (contrôle des conflits). */
  listAll?(args: { cabinet_id: string }): Promise<CaseSummary[]>;
  update(input: {
    id: string;
    cabinet_id: string;
    reference: string;
    client_name: string;
    matter: string;
    jurisdiction_id: string | null;
    client_role?: CaseClientRole | null;
    opposing_party?: string | null;
    court?: string | null;
    opposing_counsel?: string | null;
  }): Promise<CaseSummary | null>;
  updateWorkflowStatus?(args: {
    id: string;
    cabinet_id: string;
    workflow_status: string;
    /** Clôture uniquement : motif et date de conservation (AAAA-MM-JJ). */
    closure_reason?: string;
    retain_until?: string;
  }): Promise<CaseSummary | null>;
  delete(args: { id: string; cabinet_id: string }): Promise<boolean>;
  /** Récupère les N dernières entrées audit pour un case. */
  audit(args: { id: string; cabinet_id: string; limit: number }): Promise<Array<Record<string, unknown>>>;
  /**
   * Compteurs pour le score de conformité (total + dossiers avec juridiction).
   * Optionnel : seuls les stores SQLCipher l'implémentent ; sinon le score vaut 0.
   */
  complianceCounts?(args: { cabinet_id: string }): Promise<{ total: number; withJurisdiction: number }>;
}

export interface ClientSummaryRecord {
  id: string;
  cabinet_id: string;
  name: string;
  kind?: "person" | "company";
  contact: string | null;
  phone?: string | null;
  emails?: string[];
  address_line?: string | null;
  postal_code?: string | null;
  city?: string | null;
  siret?: string | null;
  notes?: string | null;
  kyc_id_type?: string | null;
  kyc_id_reference?: string | null;
  kyc_verified_at?: string | null;
  kyc_verified_by?: string | null;
  kyc_beneficial_owner?: string | null;
  kyc_risk?: "faible" | "normal" | "eleve" | null;
  kyc_notes?: string | null;
  created_at: string;
}

export interface ClientStoreApi {
  create(input: {
    cabinet_id: string;
    name: string;
    contact: string | null;
    kind?: "person" | "company";
    phone?: string | null;
    emails?: readonly string[];
    address_line?: string | null;
    postal_code?: string | null;
    city?: string | null;
    siret?: string | null;
    notes?: string | null;
  }): ClientSummaryRecord;
  list(args: { cabinet_id: string }): ClientSummaryRecord[];
  get?(args: { id: string; cabinet_id: string }): ClientSummaryRecord | null;
  updateEmails?(args: { id: string; cabinet_id: string; emails: readonly string[] }): ClientSummaryRecord | null;
  update?(args: {
    id: string;
    cabinet_id: string;
    patch: Partial<
      Pick<
        ClientSummaryRecord,
        | "name"
        | "kind"
        | "contact"
        | "phone"
        | "emails"
        | "address_line"
        | "postal_code"
        | "city"
        | "siret"
        | "notes"
        | "kyc_id_type"
        | "kyc_id_reference"
        | "kyc_verified_at"
        | "kyc_verified_by"
        | "kyc_beneficial_owner"
        | "kyc_risk"
        | "kyc_notes"
      >
    >;
  }): ClientSummaryRecord | null;
  listAffaires?(args: { client_id: string; cabinet_id: string }): Array<{
    id: string;
    reference: string;
    matter: string;
    workflow_status: string;
    created_at: string;
  }>;
}

export interface MemberRecord {
  id: string;
  cabinet_id: string;
  name: string;
  email: string;
  role: "admin" | "lawyer" | "assistant";
  seat_status: "active" | "invited" | "suspended";
  created_at: string;
}

export interface MemberStoreApi {
  create(input: {
    cabinet_id: string;
    name: string;
    email: string;
    role: "admin" | "lawyer" | "assistant";
  }): MemberRecord;
  list(args: { cabinet_id: string }): MemberRecord[];
}

export interface CabinetRecord {
  id: string;
  name: string;
  jurisdiction_id: string | null;
  created_at: string;
}

export interface CabinetStoreApi {
  get(id: string): CabinetRecord | null;
  update(input: { id: string; name: string; jurisdiction_id: string | null }): CabinetRecord | null;
}

export interface ProfileRecord {
  cabinet_id: string;
  display_name: string;
  barreau: string;
  toque: string;
  specialties: string[];
  phone: string;
  email: string;
  updated_at: string | null;
}

export interface ProfileStoreApi {
  get(args: { cabinet_id: string }): ProfileRecord;
  upsert(input: {
    cabinet_id: string;
    display_name: string;
    barreau: string;
    toque: string;
    specialties: string[];
    phone: string;
    email: string;
  }): ProfileRecord;
}

export interface MessageRecord {
  id: string;
  cabinet_id: string;
  author_name: string;
  body: string;
  case_id: string | null;
  read: boolean;
  created_at: string;
}

export interface MessageStoreApi {
  create(input: { cabinet_id: string; author_name: string; body: string; case_id?: string | null }): MessageRecord;
  list(args: { cabinet_id: string }): MessageRecord[];
}

export interface MailStoreApi {
  createAccount(input: { cabinet_id: string; provider: MailProviderKind; email: string; display_name: string | null; auth_blob: string }): MailAccount;
  listAccounts(args: { cabinet_id: string }): MailAccount[];
  getAccountAuth(args: { id: string; cabinet_id: string }): string | null;
  updateAccountStatus(args: { id: string; cabinet_id: string; status: MailAccountStatus }): void;
  updateSyncCursor(args: { id: string; cabinet_id: string; cursor: string }): void;
  deleteAccount(args: { id: string; cabinet_id: string }): boolean;
  upsertFolder(input: { account_id: string; remote_id: string; name: string; role: string; unread_count: number }): MailFolder;
  listFolders(args: { account_id: string }): MailFolder[];
  upsertThread(input: { account_id: string; folder_id: string; remote_id: string; subject: string; snippet: string | null; last_message_at: string; unread: boolean; has_attachments: boolean }): MailThread;
  listThreads(args: { account_id: string; folder_id: string }): MailThread[];
  getThread(args: { id: string; cabinet_id: string }): MailThread | null;
  listThreadsByCase(args: { cabinet_id: string; case_id: string }): MailThread[];
  listThreadsByClient(args: { cabinet_id: string; client_id: string }): MailThread[];
  markThreadSeen(args: { id: string; account_id: string }): void;
  linkThreadToCase(args: { id: string; account_id: string; case_id: string | null }): void;
  linkThreadToClient(args: { id: string; account_id: string; client_id: string }): void;
  resolveAutoLinkClientId?(args: { cabinet_id: string; from_addr: string }): string | null;
  upsertMessage(input: { thread_id: string; account_id: string; remote_id: string; from_name: string | null; from_addr: string; to_addrs: string[]; cc_addrs: string[]; date: string; body_html: string | null; body_text: string | null; seen: boolean }): MailMessage;
  listMessages(args: { thread_id: string; account_id: string }): MailMessage[];
  upsertAttachment(input: { message_id: string; remote_id: string; filename: string; mime: string; size: number }): MailAttachmentMeta;
  listAttachments(args: { message_id: string }): MailAttachmentMeta[];
  getAttachment(args: { id: string; cabinet_id: string }): (MailAttachmentMeta & { content: Buffer | null; account_id: string; message_remote_id: string }) | null;
  setAttachmentContent(args: { id: string; content: Buffer }): void;
  setThreadHasAttachments(args: { id: string; value: boolean }): void;
  listContacts(args: { cabinet_id: string }): MailContact[];
  searchThreads(args: { cabinet_id: string; query: string; account_id?: string; unreadOnly?: boolean; case_id?: string; limit?: number }): MailThread[];
}

export interface AgentDefRecord {
  id: string;
  cabinet_id: string;
  name: string;
  description: string;
  system_prompt: string;
  model: string;
  graph: AgentGraph;
  status: AgentStatus;
  updated_at: string | null;
  published_version: number;
  created_at: string;
}

export interface AgentDefStoreApi {
  create(input: { cabinet_id: string; name: string; description: string; system_prompt: string; model?: string; graph?: AgentGraph; status?: AgentStatus }): AgentDefRecord;
  update(input: { id: string; cabinet_id: string; name: string; description: string; system_prompt: string; model: string; graph?: AgentGraph; status?: AgentStatus }): AgentDefRecord | null;
  get(args: { id: string; cabinet_id: string }): AgentDefRecord | null;
  list(args: { cabinet_id: string }): AgentDefRecord[];
}

export interface TaskRecord {
  id: string;
  cabinet_id: string;
  case_id: string;
  title: string;
  done: boolean;
  created_at: string;
}

export interface TaskStore {
  list(args: { cabinet_id: string; case_id: string }): TaskRecord[];
  create(input: { cabinet_id: string; case_id: string; title: string }): TaskRecord;
  setDone(args: { id: string; cabinet_id: string; case_id: string; done: boolean }): TaskRecord | null;
  delete(args: { id: string; cabinet_id: string; case_id: string }): boolean;
}

export interface CaseGenerationRecord {
  kind: "synthesis" | "strengths" | "financial" | "conclusions";
  content: string;
  sources: Array<{
    n: number;
    type: "document" | "legal";
    label: string;
    documentId?: string;
    page?: string;
    url?: string;
    snippet: string;
  }>;
  generated_at: string;
  updated_at: string;
}

export interface CaseGenerationStore {
  list(args: { cabinet_id: string; case_id: string }): CaseGenerationRecord[];
  put(input: {
    cabinet_id: string;
    case_id: string;
    kind: CaseGenerationRecord["kind"];
    content: string;
    sources: CaseGenerationRecord["sources"];
    generated_at: string;
  }): CaseGenerationRecord;
}

export interface DeadlineRecord {
  id: string;
  cabinet_id: string;
  case_id: string;
  label: string;
  due_date: string;
  created_at: string;
  kind: "audience" | "echeance" | "rdv";
  source_document_id: string | null;
  source_excerpt: string | null;
  done_at: string | null;
}

export interface DeadlineWithCaseRecord extends DeadlineRecord {
  case_reference: string;
  client_name: string;
  /** Affaire clôturée : ses délais restent affichés, avec la mention « affaire clôturée ». */
  case_closed_at: string | null;
}

export interface DeadlineStore {
  list(args: { cabinet_id: string; case_id: string }): DeadlineRecord[];
  listRange(args: { cabinet_id: string; from: string; to: string }): DeadlineWithCaseRecord[];
  /** Non faites, strictement avant `before`, sans limite d'ancienneté. */
  listOverdue(args: { cabinet_id: string; before: string }): DeadlineWithCaseRecord[];
  create(input: {
    cabinet_id: string;
    case_id: string;
    label: string;
    due_date: string;
    kind?: DeadlineRecord["kind"] | undefined;
    source_document_id?: string | null | undefined;
    source_excerpt?: string | null | undefined;
  }): DeadlineRecord;
  update(args: {
    id: string;
    cabinet_id: string;
    case_id: string;
    label?: string | undefined;
    due_date?: string | undefined;
    kind?: DeadlineRecord["kind"] | undefined;
    done?: boolean | undefined;
  }): DeadlineRecord | null;
  delete(args: { id: string; cabinet_id: string; case_id: string }): boolean;
}

export interface CaseNoteRecord {
  id: string;
  cabinet_id: string;
  case_id: string;
  title: string;
  body: string;
  met_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface CaseNoteStore {
  list(args: { cabinet_id: string; case_id: string }): CaseNoteRecord[];
  create(input: {
    cabinet_id: string;
    case_id: string;
    title: string;
    body?: string | undefined;
    met_at?: string | null | undefined;
  }): CaseNoteRecord;
  update(args: {
    id: string;
    cabinet_id: string;
    case_id: string;
    title?: string | undefined;
    body?: string | undefined;
    met_at?: string | null | undefined;
  }): CaseNoteRecord | null;
  delete(args: { id: string; cabinet_id: string; case_id: string }): boolean;
}

export interface DocumentTemplateRecord {
  id: string;
  cabinet_id: string;
  name: string;
  kind: "courrier" | "acte" | "convention";
  body: string;
  is_builtin: boolean;
  created_at: string;
  updated_at: string;
}

export interface TimeEntryStore {
  list(args: { cabinet_id: string; case_id: string }): TimeEntry[];
  create(input: {
    cabinet_id: string;
    case_id: string;
    work_date: string;
    minutes: number;
    description: string;
    billable: boolean;
  }): TimeEntry;
  delete(args: { id: string; cabinet_id: string; case_id: string }): boolean;
}

export interface FeeAgreementStore {
  get(args: { cabinet_id: string; case_id: string }): FeeAgreement | null;
  /** Une seule convention par affaire : crée ou remplace. */
  upsert(input: FeeAgreementInput): FeeAgreement;
}

export interface DocumentTemplateStore {
  /** Insère au besoin les modèles intégrés du cabinet, puis les liste. */
  list(args: { cabinet_id: string }): DocumentTemplateRecord[];
  get(args: { id: string; cabinet_id: string }): DocumentTemplateRecord | null;
  create(input: {
    cabinet_id: string;
    name: string;
    kind: DocumentTemplateRecord["kind"];
    body: string;
  }): DocumentTemplateRecord;
  /** null si introuvable dans ce cabinet ou intégré. */
  update(args: {
    id: string;
    cabinet_id: string;
    name?: string | undefined;
    kind?: DocumentTemplateRecord["kind"] | undefined;
    body?: string | undefined;
  }): DocumentTemplateRecord | null;
  /** false si introuvable dans ce cabinet ou intégré. */
  delete(args: { id: string; cabinet_id: string }): boolean;
}

export interface AgentRegistry {
  /** Liste les agents disponibles pour ce cabinet/user. */
  list(args: { cabinet_id: string; user_id: number }): Promise<AgentSummary[]>;
  /** Démarre un run d'agent — async, retourne l'ID immédiatement. */
  startRun(args: {
    agent_id: string;
    cabinet_id: string;
    user_id: number;
    request: AgentRunRequest;
  }): Promise<AgentRunStartedResponse>;
}

export interface ScoreProvider {
  computeCurrent(args: { cabinet_id: string }): Promise<ScoreResponse>;
}

export interface HealthChecker {
  check(): Promise<HealthResponse>;
}

export interface PraxiaIdentity {
  userId: number;
  cabinetId: string;
  /** RBAC : true si rôle admin. */
  isAdmin: boolean;
  /**
   * Origine du jeton qui a authentifié. `"link"` = poste secondaire appairé par Praxia Link :
   * accès aux dossiers, mais jamais aux actions d'administration de l'hôte (cf. requireHostIdentity).
   * Absent = poste hôte (jeton pont local) ou auth de test.
   */
  source?: "link";
}

/** Variante étendue de ServerAuth qui inclut le rôle. */
export interface PraxiaAuth {
  verifyBearer(token: string | null): Promise<PraxiaIdentity | null>;
}

export interface PraxiaHandlerContext {
  auth: PraxiaAuth | ServerAuth;
  audit: ServerAuditLogger;
  cases: CaseStore;
  /** Store clients du cabinet. null si la base chiffrée n'est pas montée (dev sans clé). */
  clients?: ClientStoreApi | null;
  /** Store membres (Équipe). null si la base chiffrée n'est pas montée. */
  members?: MemberStoreApi | null;
  /** Store cabinet (réglages Cabinet). null si la base chiffrée n'est pas montée. */
  cabinet?: CabinetStoreApi | null;
  /** Store profil avocat (réglages Profil). null si la base chiffrée n'est pas montée. */
  profile?: ProfileStoreApi | null;
  /** Store messages (Messagerie). null si la base chiffrée n'est pas montée. */
  messages?: MessageStoreApi | null;
  /** Store mail (comptes/dossiers/threads/messages email). null si la base chiffrée n'est pas montée. */
  mail?: MailStoreApi | null;
  /** Fabrique un MailProvider depuis (provider, authBlob). null en l'absence de mail. */
  mailProviderFactory?: (kind: MailProviderKind, authBlob: string) => MailProvider;
  /** Store définitions d'agents (Équipe IA). null si la base chiffrée n'est pas montée. */
  agentDefs?: AgentDefStoreApi | null;
  /** Store runs d'agent. null si la base chiffrée n'est pas montée. */
  runs?: RunStore | null;
  /** Store tâches de dossier. null si la base chiffrée n'est pas montée. */
  tasks?: TaskStore | null;
  /** Store échéances procédurales. null si la base chiffrée n'est pas montée. */
  deadlines?: DeadlineStore | null;
  /** Notes d'entretien des affaires. null si la base chiffrée n'est pas montée. */
  notes?: CaseNoteStore | null;
  /** Temps passé par affaire. null si la base chiffrée n'est pas montée. */
  timeEntries?: TimeEntryStore | null;
  /** Convention d'honoraires par affaire. null si la base chiffrée n'est pas montée. */
  feeAgreements?: FeeAgreementStore | null;
  /** Modèles de courriers et d'actes du cabinet. null si la base chiffrée n'est pas montée. */
  templates?: DocumentTemplateStore | null;
  /** Analyses et conclusions générées par affaire. null si la base chiffrée n'est pas montée. */
  caseGenerations?: CaseGenerationStore | null;
  /** Réglage recherche web du cabinet (moteur + clé Perplexity). null si la base chiffrée n'est pas montée. */
  webSearchSettings?: WebSearchSettingsStoreApi | null;
  /** Réglage « Modèle IA » (local / en ligne OpenRouter). Clé jamais exposée au renderer. */
  aiModelSettings?: AiModelSettingsStoreApi | null;
  /** Historique des conversations de l'agent (fils + messages, scopé cabinet/dossier). null si la base chiffrée n'est pas montée. */
  agentThreads?: AgentThreadStoreApi | null;
  /** Store résumé de conversation + vecteurs de messages (compaction de contexte). null si non monté. */
  conversationCompaction?: ConversationSummaryStore | null;
  /** Store Praxia Link (appairage postes clients). null si non monté. */
  linkStore?: LinkStore | null;
  /** Résout la clé licence hôte (mode Link). Optionnel — fourni par Electron en prod. */
  resolveHostLicenseKey?: () => string | null;
  /** Store notifications (cloche). null si la base chiffrée n'est pas montée. */
  notifications?: NotificationStore | null;
  /** LLM client (Ollama). null si non configuré (dev sans moteur). */
  llm?: ServerLlmClient | null;
  /**
   * Client aiguillé local / en ligne (réglage « Modèle en ligne ») : chat d'affaire et
   * mail (résumé, brouillon — R-OM5). Absent → `llm`. Les agents du constructeur
   * n'utilisent JAMAIS ce client (R-OM3).
   */
  chatLlm?: ServerLlmClient | null;
  /** Recherche dans la bibliothèque légale locale. null si non montée. */
  legalKnowledge?: {
    search(args: { jurisdictionId: string; query: string; limit: number }): Promise<unknown>;
  } | null;
  /**
   * Repli quand le pack juridique local est absent : serveur `praxia-legal-api` (FR).
   * Question pseudonymisée avant envoi (`prepareLegalQuery`). Absent/null → pas de repli.
   */
  remoteLegalSearch?: RemoteLegalSearchService | null;
  /**
   * Charge à l'avance le détecteur de noms qui garde tout envoi au serveur juridique. Appelé en tâche de fond à
   * l'ouverture d'une affaire française ; local, sans réseau. Absent : pas de préchauffage.
   */
  warmLegalNameDetector?: () => Promise<boolean>;
  /**
   * Évidence documentaire des dossiers (RAG sur les pièces), branchée en prod sur
   * l'hybride FTS5+vecteurs+reranker (buildCaseRetrievalDeps). Absente → les outils
   * agent replient sur une évidence FTS5 locale construite depuis dataDir.
   */
  caseDocumentEvidence?: {
    retrieve(args: { caseId: string; question: string; limit: number }): Promise<PraxiaEvidenceHit[]>;
  } | null;
  agents: AgentRegistry;
  score: ScoreProvider;
  health: HealthChecker;
  /** Si vrai (défaut) : Bearer obligatoire. */
  requireAuth?: boolean;
}

export type PraxiaOutcome<T> =
  | { ok: true; status: 200 | 201 | 204; body: T }
  | {
      ok: false;
      status: 400 | 401 | 403 | 404 | 429 | 500 | 503;
      body: { error: { message: string; type: string } };
      /** En-têtes de la réponse (ex. `Retry-After` sur un 429). */
      headers?: Record<string, string>;
    };

export function praxiaError(
  status: 400 | 401 | 403 | 404 | 500 | 503,
  type: string,
  message: string,
): PraxiaOutcome<never> {
  return { ok: false, status, body: { error: { message, type } } };
}

export async function authenticate(
  ctx: PraxiaHandlerContext,
  bearer: string | null,
): Promise<PraxiaIdentity | { ok: false; status: 401; body: { error: { message: string; type: string } } }> {
  if (ctx.requireAuth === false) {
    return { userId: 0, cabinetId: "test-cabinet", isAdmin: true };
  }
  const result = await ctx.auth.verifyBearer(bearer);
  if (result === null) {
    return praxiaError(401, "authentication_error", "Invalid or missing Bearer token") as {
      ok: false;
      status: 401;
      body: { error: { message: string; type: string } };
    };
  }
  // Si l'auth ne retourne pas isAdmin, on assume non-admin.
  const adminField = (result as unknown as { isAdmin?: unknown }).isAdmin;
  const isAdmin = typeof adminField === "boolean" ? adminField : false;
  const source = (result as unknown as { source?: unknown }).source === "link" ? "link" : undefined;
  return {
    userId: result.userId,
    cabinetId: result.cabinetId,
    isAdmin,
    ...(source ? { source } : {}),
  };
}

/**
 * Comme `authenticate`, mais refuse (403) un poste appairé par Praxia Link : approbation /
 * révocation d'appareils, réglages du modèle en ligne et des clés, export de la sauvegarde,
 * comptes mail du cabinet restent réservés au poste hôte. Décidé par le jeton, jamais par
 * un en-tête (sur Tailscale, la requête d'un poste Link arrive en boucle locale).
 */
export async function requireHostIdentity(
  ctx: PraxiaHandlerContext,
  bearer: string | null,
): Promise<PraxiaIdentity | PraxiaOutcome<never>> {
  const auth = await authenticate(ctx, bearer);
  if ("ok" in auth) return auth;
  if (auth.source === "link") {
    return praxiaError(403, "permission_error", "Action réservée au poste hôte du cabinet.");
  }
  return auth;
}
