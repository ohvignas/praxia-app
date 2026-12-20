/**
 * ResumeStreamCleaner — unit tests (Task 2.1 WS2).
 *
 * Tests the two behaviours:
 * 1. isRunning true→false while mounted → storage.clear() called.
 * 2. Unmount while isRunning is true → storage.clear() called (navigation-during-run).
 * 3. Unmount while NOT running → storage.clear() NOT called (no phantom needed).
 *
 * We test the COMPONENT in jsdom. Since ResumeStreamCleaner is an internal
 * function, we export a test-only wrapper from the module under test.
 * Rather than exporting internals, we test it indirectly via the exported
 * test helper below — but since the component is not exported from the module,
 * we reproduce the component logic in isolation here to keep the test
 * self-contained and verifiable.
 *
 * Actually: we import the NAMED export `ResumeStreamCleanerForTest` from
 * PraxiaAgentRuntime — the implementation must export it for testing.
 * If that is undesirable, we test via a re-implemented copy that must match.
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, act } from "@testing-library/react";
import type { ResumableClientStorage } from "@assistant-ui/react-ai-sdk";

// ─── We need to control useAuiState return value per-test ─────────────────────
let mockIsRunning = false;

vi.mock("@assistant-ui/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@assistant-ui/react")>();  // eslint-disable-line @typescript-eslint/consistent-type-imports
  return {
    ...actual,
    // Override only the hook used by ResumeStreamCleaner
    useAuiState: (selector: (s: { thread: { isRunning: boolean } }) => unknown) =>
      selector({ thread: { isRunning: mockIsRunning } }),
  };
});

// Import after the mock is set up
import { ResumeStreamCleanerForTest } from "../PraxiaAgentRuntime";

afterEach(() => {
  cleanup();
  mockIsRunning = false;
  vi.clearAllMocks();
});

function makeStorage(): ResumableClientStorage & { clearCallCount: number } {
  let n = 0;
  return {
    getStreamId: () => null,
    setStreamId: () => {},
    clear: () => { n++; },
    get clearCallCount() { return n; },
  };
}

describe("ResumeStreamCleaner — Task 2.1", () => {
  it("clears storage when isRunning transitions true→false while mounted", () => {
    const storage = makeStorage();
    mockIsRunning = true;

    const { rerender } = render(<ResumeStreamCleanerForTest storage={storage} />);
    expect(storage.clearCallCount).toBe(0);

    // Simulate run finishing
    mockIsRunning = false;
    rerender(<ResumeStreamCleanerForTest storage={storage} />);

    expect(storage.clearCallCount).toBe(1);
  });

  it("does NOT clear storage when isRunning stays false (idle mount)", () => {
    const storage = makeStorage();
    mockIsRunning = false;

    const { rerender } = render(<ResumeStreamCleanerForTest storage={storage} />);
    rerender(<ResumeStreamCleanerForTest storage={storage} />);

    expect(storage.clearCallCount).toBe(0);
  });

  it("clears storage on unmount when a run IS in progress (navigation-during-run)", () => {
    const storage = makeStorage();
    mockIsRunning = true;

    const { unmount } = render(<ResumeStreamCleanerForTest storage={storage} />);
    expect(storage.clearCallCount).toBe(0);

    // Unmount while run is still active (navigation)
    act(() => { unmount(); });

    expect(storage.clearCallCount).toBe(1);
  });

  it("does NOT clear storage on unmount when no run is in progress", () => {
    const storage = makeStorage();
    mockIsRunning = false;

    const { unmount } = render(<ResumeStreamCleanerForTest storage={storage} />);
    act(() => { unmount(); });

    expect(storage.clearCallCount).toBe(0);
  });
});
