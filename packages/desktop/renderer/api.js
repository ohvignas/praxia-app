// Client minimal vers le bridge local @praxia/server (Plans 27 + 28).
//
// En Electron, la base URL et le token de session arrivent via preload/IPC.

const FALLBACK_BASE = import.meta.env.VITE_PRAXIA_API_BASE ?? "http://127.0.0.1:3001";
let cachedConfig = null;

async function bridgeConfig() {
  if (cachedConfig) return cachedConfig;
  if (!window.praxia?.getBridgeConfig) {
    cachedConfig = { baseUrl: FALLBACK_BASE, token: "dev-token-missing" };
    return cachedConfig;
  }
  cachedConfig = await window.praxia.getBridgeConfig();
  return cachedConfig;
}

async function headers() {
  const config = await bridgeConfig();
  return {
    Authorization: `Bearer ${config.token}`,
    "Content-Type": "application/json",
    Accept: "application/json",
  };
}

async function request(path, init = {}) {
  const config = await bridgeConfig();
  const res = await fetch(`${config.baseUrl}${path}`, {
    ...init,
    headers: { ...(await headers()), ...(init.headers ?? {}) },
  });
  if (!res.ok) throw new Error(`${path} → HTTP ${res.status}`);
  return res.json();
}

async function get(path) {
  return request(path);
}

async function post(path, body) {
  return request(path, {
    method: "POST",
    body: JSON.stringify(body),
  });
}

async function del(path) {
  return request(path, {
    method: "DELETE",
  });
}

export const PraxiaApi = {
  health: () => get("/health"),
  listModels: () => get("/v1/models"),
  chat: (messages, model = "gemma4:e4b", caseId = null) =>
    post("/v1/chat/completions", {
      model,
      messages,
      ...(caseId ? { praxia_case_id: caseId } : {}),
    }),
  listCases: () => get("/v1/cases"),
  createCase: ({ reference, clientName, jurisdictionId = null }) =>
    post("/v1/cases", {
      reference,
      client_name: clientName,
      ...(jurisdictionId ? { jurisdiction_id: jurisdictionId } : {}),
    }),
  getLegalKnowledgeStatus: () => get("/v1/legal-knowledge/status"),
  searchLegalKnowledge: ({ jurisdictionId, query }) =>
    post("/v1/legal-knowledge/search", {
      jurisdiction_id: jurisdictionId,
      query,
    }),
  getCase: (id) => get(`/v1/cases/${id}`),
  getCaseAudit: (id) => get(`/v1/cases/${id}/audit`),
  listCaseDocuments: (id) => get(`/v1/cases/${id}/documents`),
  importCaseDocuments: async (id, sourcePaths, importGrant) => {
    if (!importGrant) throw new Error("Import document non autorisé par le sélecteur natif.");
    return post(`/v1/cases/${id}/documents/import`, {
      source_paths: sourcePaths,
      import_grant: importGrant,
    });
  },
  removeCaseDocument: (caseId, documentId) => del(`/v1/cases/${caseId}/documents/${documentId}`),
  getCaseIngestionStatus: (id) => get(`/v1/cases/${id}/ingestion-status`),
  listAgents: () => get("/v1/agents"),
  runAgent: (id, input) => post(`/v1/agents/${id}/run`, { input }),
  getScore: () => get("/v1/score"),
};

export { FALLBACK_BASE as PRAXIA_API_BASE };
