import { vi } from "vitest";

import type {
  HandlerContext,
  ServerAuditLogger,
  ServerAuth,
  ServerLlmClient,
  ServerPiiDetector,
} from "../../src/api/v1/openai/handler-context.js";

export function makeCtx(overrides: Partial<HandlerContext> = {}): HandlerContext & {
  audit: ServerAuditLogger & { log: ReturnType<typeof vi.fn> };
  llm: ServerLlmClient & { chat: ReturnType<typeof vi.fn>; embed: ReturnType<typeof vi.fn>; listModels: ReturnType<typeof vi.fn> };
  auth: ServerAuth & { verifyBearer: ReturnType<typeof vi.fn> };
  pii: ServerPiiDetector & { countPii: ReturnType<typeof vi.fn> };
} {
  const audit = { log: vi.fn(() => Promise.resolve()) };
  const llm = {
    chat: vi.fn(() =>
      Promise.resolve({
        message: { role: "assistant" as const, content: "Bonjour cher confrère." },
        eval_count: 12,
        prompt_eval_count: 24,
      }),
    ),
    embed: vi.fn(() => Promise.resolve({ embedding: [0.1, 0.2, 0.3] })),
    listModels: vi.fn(() => Promise.resolve([{ name: "qwen2.5:7b", size: 4_000_000_000 }])),
  };
  const auth = {
    verifyBearer: vi.fn((token: string | null) =>
      Promise.resolve(token === "valid-token" ? { userId: 42, cabinetId: "cab-1" } : null),
    ),
  };
  const pii = { countPii: vi.fn(() => Promise.resolve(0)) };
  return { audit, llm, auth, pii, ...overrides } as never;
}
