// TEST-ONLY mocks. Do not import from production code (dev-server.ts,
// index.ts). All exports here exist solely for use in *.test.ts files.
// Production code MUST use ../src/context/production-context.ts.
import { join } from "node:path";

import { detectSync } from "@praxia/pii-detector";

import type {
  HandlerContext,
  ServerAuditLogger,
  ServerAuth,
  ServerLlmClient,
  ServerPiiDetector,
} from "../src/api/v1/openai/handler-context.js";
import type {
  AgentRegistry,
  CaseStore,
  HealthChecker,
  PraxiaHandlerContext,
  ScoreProvider,
} from "../src/api/v1/praxia/context.js";
import type {
  AgentRunStartedResponse,
  AgentSummary,
  CaseSummary,
  HealthCheck,
  HealthResponse,
  ScoreResponse,
} from "../src/api/v1/praxia/types.js";
import { makeFileAuditLogger } from "../src/audit/file-audit-logger.js";

// ---- Auth démo : Bearer "demo" → user 42 / cab-1 ---------------

const demoAuth: ServerAuth = {
  // eslint-disable-next-line @typescript-eslint/require-await
  verifyBearer: async (token) => {
    if (process.env.PRAXIA_ALLOW_DEMO_AUTH === "true" && (token === "demo" || token === "valid-token")) {
      return { userId: 42, cabinetId: "cab-1" };
    }
    return null;
  },
};

// ---- LLM mock : retourne du texte hardcodé --------------------

const mockLlm: ServerLlmClient = {
  // eslint-disable-next-line @typescript-eslint/require-await
  chat: async ({ messages }) => {
    const last = messages[messages.length - 1];
    const userInput = last?.content ?? "";
    return {
      message: {
        role: "assistant",
        content: `Réponse mock de Praxia.\n\nQuestion reçue: "${userInput.slice(0, 80)}${userInput.length > 80 ? "…" : ""}"\n\nEn prod, ce sera Qwen2.5 / Mistral via Ollama local.`,
      },
      done: true,
      eval_count: 42,
      prompt_eval_count: 24,
    };
  },
  // eslint-disable-next-line @typescript-eslint/require-await
  embed: async ({ input }) => {
    // Mock: hash → 384-dim vector déterministe
    const h = simpleHash(input);
    const embedding: number[] = [];
    for (let i = 0; i < 384; i++) embedding.push(Math.sin(h + i) / 2 + 0.5);
    return { embedding };
  },
  // eslint-disable-next-line @typescript-eslint/require-await
  listModels: async () => [
    { name: "qwen2.5:7b", size: 4_000_000_000 },
    { name: "mistral:7b", size: 4_100_000_000 },
    { name: "nomic-embed-text:latest", size: 274_000_000 },
  ],
};

function simpleHash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return h;
}

// ---- PII detector mock : 0 PII -------------------------------

const mockPii: ServerPiiDetector = {
  // eslint-disable-next-line @typescript-eslint/require-await
  countPii: async () => 0,
};

function makePiiDetector(): ServerPiiDetector {
  if (process.env.PRAXIA_ENABLE_REAL_SECURITY !== "true") return mockPii;
  return {
    // eslint-disable-next-line @typescript-eslint/require-await
    countPii: async (input) => detectSync(input, { enableGliner: false }).entities.length,
  };
}

// ---- Audit logger mock : console -----------------------------

const mockAudit: ServerAuditLogger = {
  // eslint-disable-next-line @typescript-eslint/require-await
  log: async (entry) => {
    process.stdout.write(
      `  ↳ audit_log ${entry.action_type} user=${entry.user_id ?? "-"} routing=${entry.routing_decision} status=${entry.status}\n`,
    );
  },
};

function makeAuditLogger(): ServerAuditLogger {
  if (process.env.PRAXIA_ENABLE_REAL_SECURITY !== "true" || !process.env.PRAXIA_DATA_DIR) return mockAudit;
  return makeFileAuditLogger(join(process.env.PRAXIA_DATA_DIR, "audit"));
}


export function makeMockContext(overrides: Partial<HandlerContext> = {}): HandlerContext {
  return {
    auth: overrides.auth ?? demoAuth,
    llm: overrides.llm ?? mockLlm,
    pii: overrides.pii ?? makePiiDetector(),
    audit: overrides.audit ?? makeAuditLogger(),
    ...(overrides.cases ? { cases: overrides.cases } : {}),
    ...(overrides.caseDocumentFacts ? { caseDocumentFacts: overrides.caseDocumentFacts } : {}),
    ...(overrides.requireAuth !== undefined ? { requireAuth: overrides.requireAuth } : {}),
  };
}

// ---- Praxia-specific mocks -----------------------------------
// Démarre vide : pas de seed data. L'utilisateur crée ses dossiers via POST.

const mockCases: CaseSummary[] = [];

const mockCaseStore: CaseStore = {
  // eslint-disable-next-line @typescript-eslint/require-await
  create: async (input) => {
    const c: CaseSummary = {
      id: globalThis.crypto.randomUUID(),
      reference: input.reference,
      client_name: input.client_name,
      matter: input.matter,
      sensitivity: input.sensitivity,
      jurisdiction_id: input.jurisdiction_id,
      client_role: input.client_role ?? null,
      opposing_party: input.opposing_party ?? null,
      court: input.court ?? null,
      opposing_counsel: input.opposing_counsel ?? null,
      closed_at: null,
      closure_reason: null,
      retain_until: null,
      conflict_checked_at: null,
      conflict_hits: null,
      created_at: new Date().toISOString(),
      pieces_count: 0,
    };
    mockCases.unshift(c);
    return c;
  },
  // eslint-disable-next-line @typescript-eslint/require-await
  list: async ({ limit }) => ({
    data: mockCases.slice(0, limit),
    next_cursor: null,
  }),
  // eslint-disable-next-line @typescript-eslint/require-await
  get: async ({ id }) => mockCases.find((c) => c.id === id) ?? null,
  // eslint-disable-next-line @typescript-eslint/require-await
  update: async () => null,
  // eslint-disable-next-line @typescript-eslint/require-await
  delete: async () => false,
  // eslint-disable-next-line @typescript-eslint/require-await
  audit: async () => [],
};


// Agents : démarre vide. L'utilisateur les active via le wizard initial.
const mockAgents: AgentSummary[] = [];

const agentRegistry: AgentRegistry = {
  // eslint-disable-next-line @typescript-eslint/require-await
  list: async () => mockAgents,
  // eslint-disable-next-line @typescript-eslint/require-await
  startRun: async (): Promise<AgentRunStartedResponse> => ({
    run_id: `run-${Date.now()}`,
    status: "queued",
    started_at: new Date().toISOString(),
  }),
};

const scoreProvider: ScoreProvider = {
  // eslint-disable-next-line @typescript-eslint/require-await
  computeCurrent: async (): Promise<ScoreResponse> => ({
    // Score calculé : démarre à 100 (rien n'a encore quitté la machine).
    score: 100,
    computed_at: new Date().toISOString(),
    period: "month",
    breakdown: {
      local_share: 100,
      audit_completeness: 100,
      pii_compliance: 100,
      charter_signed: 100,
    },
  }),
};

const healthChecker: HealthChecker = {
  check: async (): Promise<HealthResponse> => {
    const checks = [
      await httpHealthCheck({
        name: "ollama",
        url: `${(process.env.OLLAMA_BASE_URL?.trim() || "http://127.0.0.1:11434").replace(/\/$/, "")}/api/version`,
        okMessage: "Ollama local joignable",
      }),
      await storageHealthCheck(),
      cloudSyncHealthCheck(),
      auditHealthCheck(),
    ];

    return {
      status: rollupHealth(checks),
      checks,
      generated_at: new Date().toISOString(),
    };
  },
};

async function httpHealthCheck(input: {
  name: HealthCheck["name"];
  url: string;
  okMessage: string;
}): Promise<HealthCheck> {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const response = await fetch(input.url, { signal: controller.signal });
    const latency = Date.now() - started;
    if (!response.ok) {
      return {
        name: input.name,
        status: "down",
        latency_ms: latency,
        message: `HTTP ${response.status} sur ${input.url}`,
      };
    }
    return { name: input.name, status: "ok", latency_ms: latency, message: input.okMessage };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      name: input.name,
      status: "down",
      latency_ms: Date.now() - started,
      message,
    };
  } finally {
    clearTimeout(timer);
  }
}

async function storageHealthCheck(): Promise<HealthCheck> {
  const anythingLlmBase = process.env.ANYTHINGLLM_API_BASE?.trim();
  if (anythingLlmBase) {
    return httpHealthCheck({
      name: "db",
      url: `${anythingLlmBase.replace(/\/$/, "")}/ping`,
      okMessage: "AnythingLLM local et stockage joignables",
    });
  }

  return {
    name: "db",
    status: "degraded",
    message: "Mode dev sans AnythingLLM runtime configure",
  };
}

function cloudSyncHealthCheck(): HealthCheck {
  return {
    name: "bubble",
    status: "degraded",
    message: "Sync cloud desactivee dans l'app locale",
  };
}

function auditHealthCheck(): HealthCheck {
  if (process.env.PRAXIA_ENABLE_REAL_SECURITY === "true" && process.env.PRAXIA_DATA_DIR) {
    return { name: "audit_chain", status: "ok", message: "Audit local hash-chain active" };
  }
  return {
    name: "audit_chain",
    status: "degraded",
    message: "Audit persistant non configure pour ce mode dev",
  };
}

function rollupHealth(checks: HealthCheck[]): HealthResponse["status"] {
  if (checks.some((check) => check.status === "down")) return "down";
  if (checks.some((check) => check.status === "degraded")) return "degraded";
  return "ok";
}

export function makePraxiaMockContext(overrides: Partial<PraxiaHandlerContext> = {}): PraxiaHandlerContext {
  return {
    auth: overrides.auth ?? demoAuth,
    audit: overrides.audit ?? makeAuditLogger(),
    cases: overrides.cases ?? mockCaseStore,
    agents: overrides.agents ?? agentRegistry,
    score: overrides.score ?? scoreProvider,
    health: overrides.health ?? healthChecker,
    ...(overrides.requireAuth !== undefined ? { requireAuth: overrides.requireAuth } : {}),
  };
}

