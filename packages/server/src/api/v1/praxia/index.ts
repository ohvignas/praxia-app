export {
  handleCaseAudit,
  handleCaseIngestionStatus,
  handleCreateCase,
  handleDeleteCase,
  handleDeleteCaseDocument,
  handleGetCase,
  handleGetCaseDocumentContent,
  handleImportCaseDocuments,
  handleUploadCaseDocument,
  handleRetryCaseDocument,
  handleGetCaseDocumentOriginal,
  handleGetCaseDocumentPageCount,
  handleGetCaseDocumentPage,
  handleListCases,
  handleListCaseDocuments,
  handleUpdateCase,
  handleUpdatePiece,
  handleReorderPieces,
} from "./cases/handlers.js";
export { handleExportDocx } from "./exports/handlers.js";
export { handleCheckConflicts, handleCheckConflictsRoute } from "./conflicts/handlers.js";
export { ConflictHitSchema, type ConflictHit } from "./conflicts/types.js";
export { handleSearchPieces, handleSearchPiecesRoute, type PieceSearchHit } from "./search/handlers.js";
export {
  handleCreateClient,
  handleGetClient,
  handleListClients,
  handleUpdateClient,
} from "./clients/handlers.js";
export { handleCreateMember, handleListMembers } from "./members/handlers.js";
export { handleGetCabinet, handleUpdateCabinet } from "./cabinet/handlers.js";
export { CabinetUpdateRequest, type CabinetView } from "./cabinet/types.js";
export { handleGetProfile, handleUpdateProfile } from "./profile/handlers.js";
export { ProfileUpdateRequest, type ProfileView } from "./profile/types.js";
export { handleGetWebSearchSettings, handlePutWebSearchSettings } from "./settings/web-search-handlers.js";
export { WebSearchSettingsUpdateRequest, type WebSearchSettingsView } from "./settings/types.js";
export {
  handleGetAiModelSettings,
  handlePutAiModelSettings,
  handleTestAiModelConnection,
  handleAiModelModels,
  handlePutProviderSettings,
} from "./settings/ai-model-handlers.js";
export {
  AiModelSettingsUpdateRequest,
  aiModelSettingsUpdateRequest,
  ProviderSettingsUpdateRequest,
  type AiModelSettingsView,
  type AiModelConnectionTestResult,
  type AiModelModelsResult,
  type OnlineModelView,
  type ProviderStatusView,
} from "./settings/types.js";
export { handleCreateMessage, handleListMessages } from "./messages/handlers.js";
export {
  handleListThreads as handleListAgentThreads,
  handleCreateThread as handleCreateAgentThread,
  handleGetThread as handleGetAgentThread,
  handlePatchThread as handlePatchAgentThread,
  handleGenerateThreadTitle as handleGenerateAgentThreadTitle,
  handleDeleteThread as handleDeleteAgentThread,
  handleListMessages as handleListAgentThreadMessages,
  handleAppendMessage as handleAppendAgentThreadMessage,
  handleSetMessageFeedback as handleSetAgentMessageFeedback,
  handleGetAgentThreadSummary,
} from "./agent-threads/handlers.js";
export {
  ThreadCreateRequest,
  ThreadUpdateRequest,
  ThreadMessageAppendRequest,
  type ThreadView,
  type ThreadListResponse,
  type ThreadMessageView,
  type ThreadMessageListResponse,
} from "./agent-threads/types.js";
export {
  handleListAgentDefs,
  handleGetAgentDef,
  handleCreateAgentDef,
  handleUpdateAgentDef,
} from "./agent-defs/handlers.js";
export {
  handleListTasks,
  handleCreateTask,
  handleUpdateTask,
  handleDeleteTask,
} from "./case-tasks/handlers.js";
export {
  handleListDeadlines,
  handleCreateDeadline,
  handleDeleteDeadline,
  handleUpdateDeadline,
  handleListDeadlinesRange,
  handleListOverdueDeadlines,
  handleSuggestDeadlines,
} from "./case-deadlines/handlers.js";
export {
  handleListCaseNotes,
  handleCreateCaseNote,
  handleUpdateCaseNote,
  handleDeleteCaseNote,
} from "./case-notes/handlers.js";
export {
  handleListTimeEntries,
  handleCreateTimeEntry,
  handleDeleteTimeEntry,
  handleGetFeeAgreement,
  handlePutFeeAgreement,
} from "./case-fees/handlers.js";
export {
  handleListTemplates,
  handleCreateTemplate,
  handleUpdateTemplate,
  handleDeleteTemplate,
  handleFillTemplate,
} from "./templates/handlers.js";
export {
  handleListCaseGenerations,
  handlePutCaseGeneration,
} from "./case-generations/handlers.js";
export {
  ClientCreateRequest,
  type ClientListResponse,
  type ClientSummary,
} from "./clients/types.js";
export { handleListAgents, handleRunAgent, handleTestAgent, handleListRuns } from "./agents/handlers.js";
export { handleExportBackup } from "./backup/handlers.js";
export {
  handleGetLegalKnowledgeStatus,
  handleSearchLegalKnowledge,
} from "./legal-knowledge/handlers.js";
export {
  handleCreateLegalLibrarySelectionContext,
  handleGetLegalLibraryDocument,
  handleGetLegalLibraryStats,
  handleGetLegalLibraryStatus,
  handleGetLegalLibraryToc,
  handleGetLegalLibraryTocChildren,
  handleGetLegalLibraryTocRoots,
  handleSearchLegalLibrary,
} from "./legal-library/handlers.js";
export {
  LegalKnowledgeSearchRequest,
  type LegalKnowledgeSearchResponse,
  type LegalKnowledgeStatusResponse,
} from "./legal-knowledge/types.js";
export {
  LegalLibrarySearchQuery,
  LegalLibrarySelectionContextRequest,
  type LegalLibraryDocumentResponse,
  type LegalLibrarySearchResponse,
  type LegalLibrarySelectionContextResponse,
  type LegalLibraryStatsResponse,
  type LegalLibraryStatusResponse,
  type LegalLibraryTocResponse,
} from "./legal-library/types.js";
export {
  handleConnectImap, handleConnectMicrosoft, handleConnectGmail, handleListAccounts, handleDisconnectAccount, handleSyncAccount,
  handleListFolders, handleListThreads, handleGetThread, handleSendMail, handleMarkThreadSeen,
  handleLinkThreadToCase, handleListThreadsByCase, handleListThreadsByClient, handleSummarizeThread, handleDraftReply, handleListContacts,
  handleSearchThreads, handleGetAttachmentContent, handleAttachToCase,
} from "./mail/handlers.js";
export {
  ImapConnectRequest, MicrosoftConnectRequest, GmailConnectRequest, MailSendRequest, LinkThreadRequest, DraftReplyRequest, AttachToCaseRequest,
  type MailAccountDto, type MailFolderDto, type MailThreadDto, type MailMessageDto, type MailAttachmentDto,
  type MailAccountsResponse, type MailFoldersResponse, type MailThreadsResponse, type MailThreadDetailResponse,
} from "./mail/types.js";
export { handleGetScore } from "./score.js";
export { handleHealth } from "./health.js";
export {
  authenticate,
  praxiaError,
  type AgentRegistry,
  type CaseStore,
  type HealthChecker,
  type PraxiaAuth,
  type PraxiaHandlerContext,
  type PraxiaIdentity,
  type PraxiaOutcome,
  type ScoreProvider,
} from "./context.js";
export {
  AgentRunRequest,
  CaseCreateRequest,
  CaseDocumentImportRequest,
  CaseListQuery,
  Sensitivity,
  type CaseDocumentListResponse,
  type CaseDocumentSummary,
  type CaseDocumentStatus,
  type AgentRunStartedResponse,
  type AgentSummary,
  type CaseListResponse,
  type CaseSummary,
  type HealthCheck,
  type HealthResponse,
  type ScoreResponse,
} from "./types.js";
