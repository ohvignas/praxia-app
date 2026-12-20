import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

/**
 * Unit tests for thread-list-adapter.ts (WS2).
 *
 * Tests are isolated: they mock the threads-api module so no network
 * call escapes. The jsdom setup already stubs fetch to reject, but
 * we mock at the module level for clarity.
 */

// --- Mock threads-api before importing the adapter ---
vi.mock("@/lib/agent/threads-api", () => ({
  listThreads: vi.fn(),
  getThread: vi.fn(),
  createThread: vi.fn(),
  deleteThread: vi.fn(),
  patchThread: vi.fn(),
  generateThreadTitle: vi.fn(),
}));

// Mock assistant-stream so generateTitle can call createAssistantStream
vi.mock("assistant-stream", () => ({
  createAssistantStream: vi.fn((cb: (ctrl: { appendText: (t: string) => void }) => void) => {
    const collected: string[] = [];
    cb({ appendText: (t: string) => collected.push(t) });
    return collected.join("");
  }),
}));

// Mock the thread history adapter provider (unstable_Provider dep)
vi.mock("@/lib/agent/thread-history-adapter", () => ({
  AgentThreadHistoryProvider: () => null,
}));

import {
  listThreads,
  getThread,
  patchThread,
  generateThreadTitle,
} from "@/lib/agent/threads-api";
import type { ThreadView } from "@/lib/agent/threads-api";
import type { ThreadMessage } from "@assistant-ui/react";
import { caseThreadListAdapter } from "../thread-list-adapter";

const mockListThreads = vi.mocked(listThreads);
const mockGetThread = vi.mocked(getThread);
const mockPatchThread = vi.mocked(patchThread);
const mockGenerateThreadTitle = vi.mocked(generateThreadTitle);

beforeEach(() => {
  vi.clearAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

/** Minimal ThreadMessage fixture for tests — only the fields the adapter reads. */
function makeUserMessage(text: string): ThreadMessage {
  return { role: "user", content: [{ type: "text", text }] } as unknown as ThreadMessage;
}
function makeAssistantMessage(text: string): ThreadMessage {
  return { role: "assistant", content: [{ type: "text", text }] } as unknown as ThreadMessage;
}

const makeThread = (overrides: Partial<ThreadView> = {}): ThreadView => ({
  id: "t1",
  title: "Test thread",
  status: "regular",
  pinned: false,
  updated_at: "2026-06-17T14:32:00.000Z",
  ...overrides,
});

// ─────────────────────────────────────────────────────────────────────────────
// Task 2.3 — date mapping in list() and fetch()
// ─────────────────────────────────────────────────────────────────────────────

describe("caseThreadListAdapter.list() — Task 2.3", () => {
  it("maps custom.updatedAt from updated_at", async () => {
    const thread = makeThread({ updated_at: "2026-06-17T14:32:00.000Z" });
    mockListThreads.mockResolvedValue({ data: [thread] });

    const adapter = caseThreadListAdapter();
    const result = await adapter.list();

    expect(result.threads).toHaveLength(1);
    expect(result.threads.at(0)?.custom).toMatchObject({
      pinned: false,
      updatedAt: "2026-06-17T14:32:00.000Z",
    });
  });

  it("preserves pinned=true alongside updatedAt", async () => {
    const thread = makeThread({ pinned: true, updated_at: "2026-01-01T00:00:00.000Z" });
    mockListThreads.mockResolvedValue({ data: [thread] });

    const adapter = caseThreadListAdapter();
    const result = await adapter.list();

    expect(result.threads.at(0)?.custom).toEqual({
      pinned: true,
      updatedAt: "2026-01-01T00:00:00.000Z",
    });
  });
});

describe("caseThreadListAdapter.fetch() — Task 2.3", () => {
  it("maps custom.updatedAt from updated_at", async () => {
    const thread = makeThread({ id: "t99", updated_at: "2026-05-01T10:00:00.000Z" });
    mockGetThread.mockResolvedValue(thread);

    const adapter = caseThreadListAdapter();
    const result = await adapter.fetch("t99");

    expect(result.custom).toMatchObject({
      pinned: false,
      updatedAt: "2026-05-01T10:00:00.000Z",
    });
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Task 2.2 — generateTitle keeps provisional title when LLM call rejects
// ─────────────────────────────────────────────────────────────────────────────

describe("caseThreadListAdapter.generateTitle() — Task 2.2", () => {
  it("patches the provisional title before calling the LLM", async () => {
    mockPatchThread.mockResolvedValue(makeThread({ title: "Mon premier message" }));
    mockGenerateThreadTitle.mockResolvedValue(makeThread({ title: "Titre LLM généré" }));

    const adapter = caseThreadListAdapter();
    await adapter.generateTitle?.("t1", [makeUserMessage("Mon premier message long ici")]);

    // patchThread called at least once with the provisional title (truncated)
    expect(mockPatchThread).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ title: expect.stringContaining("Mon premier message") }),
    );
  });

  it("resolves even when LLM call (generateThreadTitle) rejects — provisional title is kept", async () => {
    mockPatchThread.mockResolvedValue(makeThread());
    mockGenerateThreadTitle.mockRejectedValue(new Error("model not found"));

    const adapter = caseThreadListAdapter();

    // Should NOT throw
    await expect(
      adapter.generateTitle?.("t1", [makeUserMessage("Question de droit")]),
    ).resolves.toBeDefined();

    // patchThread was called with the provisional title (before the LLM failure)
    expect(mockPatchThread).toHaveBeenCalledWith(
      "t1",
      expect.objectContaining({ title: expect.any(String) }),
    );
  });

  it("does not call patchThread when there are no user messages", async () => {
    mockPatchThread.mockResolvedValue(makeThread());
    mockGenerateThreadTitle.mockResolvedValue(makeThread({ title: "" }));

    const adapter = caseThreadListAdapter();
    await adapter.generateTitle?.("t1", [
      // only an assistant message, no user text
      makeAssistantMessage("Bonjour"),
    ]);

    // deriveTitle returns null → no provisional patch
    expect(mockPatchThread).not.toHaveBeenCalled();
  });
});
