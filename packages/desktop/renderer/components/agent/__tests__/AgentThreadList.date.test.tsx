/**
 * AgentThreadList — date rendering test (Task 2.3 WS2).
 *
 * We only test the ThreadItem sub-component in isolation by mocking the
 * @assistant-ui/react primitives (no real runtime needed).
 */

import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, screen, fireEvent, waitFor } from "@testing-library/react";
import type { ComponentProps } from "react";
import type { ThreadListPrimitive as ThreadListPrimitiveType } from "@assistant-ui/react";

const deleteThread = vi.hoisted(() => vi.fn());

// ─── Mock @assistant-ui/react ─────────────────────────────────────────────────
// We only need the primitives used by AgentThreadList. The render-prop pattern
// is reproduced by calling `children` with a mock item so we can control
// custom.updatedAt in each test.

type ItemsProps = ComponentProps<(typeof ThreadListPrimitiveType)["Items"]>;

vi.mock("@assistant-ui/react", () => ({
  ThreadListPrimitive: {
    Root: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="thread-list-root">{children}</div>
    ),
    New: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="thread-list-new">{children}</div>
    ),
    Items: ({ children }: ItemsProps & { archived?: boolean }) => {
      // Render is driven per-test via the mockItemsChild variable
      return (
        <div data-testid="thread-list-items">
          {typeof children === "function"
            ? children({ threadListItem: mockItemsChild })
            : children}
        </div>
      );
    },
  },
  ThreadListItemPrimitive: {
    Root: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <div data-testid="thread-list-item" className={className}>{children}</div>
    ),
    Trigger: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <button data-testid="thread-item-trigger" className={className}>{children}</button>
    ),
    Title: ({ fallback }: { fallback?: string }) => (
      <span data-testid="thread-item-title">{mockItemsChild.title ?? fallback}</span>
    ),
    Delete: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="thread-item-delete">{children}</div>
    ),
    Archive: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="thread-item-archive">{children}</div>
    ),
    Unarchive: ({ children }: { children: React.ReactNode }) => (
      <div data-testid="thread-item-unarchive">{children}</div>
    ),
  },
  useAui: () => ({
    threads: () => ({ reload: vi.fn() }),
    threadListItem: () => ({ delete: deleteThread }),
  }),
  useAuiState: (selector: (s: { threads: { archivedThreadIds: string[] } }) => unknown) =>
    selector({ threads: { archivedThreadIds: [] } }),
}));

// Mock threads-api (used by pin toggle — not exercised here but imported)
vi.mock("@/lib/agent/threads-api", () => ({
  patchThread: vi.fn(),
}));

// Default mock item — overridden per test
let mockItemsChild = {
  id: "t1",
  remoteId: "t1",
  title: "Test thread",
  status: "regular" as const,
  isMain: false,
  externalId: undefined,
  custom: {} as Record<string, unknown>,
};

import { AgentThreadList } from "../AgentThreadList";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AgentThreadList — date rendering (Task 2.3)", () => {
  it("renders a formatted date when custom.updatedAt is set", () => {
    mockItemsChild = {
      ...mockItemsChild,
      custom: { pinned: false, updatedAt: "2026-06-17T14:32:00.000Z" },
    };

    const { getByRole } = render(<AgentThreadList />);
    const timeEl = getByRole("time");
    expect(timeEl).toBeDefined();
    // French format: day + abbreviated month (e.g. "17 juin")
    expect(timeEl.textContent).toMatch(/\d{2}/); // has a day number
    expect(timeEl.getAttribute("dateTime")).toBe("2026-06-17T14:32:00.000Z");
  });

  it("does not render a date element when custom.updatedAt is absent", () => {
    mockItemsChild = {
      ...mockItemsChild,
      custom: { pinned: false },
    };

    const { queryByRole } = render(<AgentThreadList />);
    expect(queryByRole("time")).toBeNull();
  });

  it("does not render a date element when custom.updatedAt is an empty string", () => {
    mockItemsChild = {
      ...mockItemsChild,
      custom: { pinned: false, updatedAt: "" },
    };

    const { queryByRole } = render(<AgentThreadList />);
    expect(queryByRole("time")).toBeNull();
  });
});

describe("AgentThreadList — cibles tactiles (Task 18)", () => {
  it("épingler / archiver / supprimer : 32 px, zone 44 px, espacés de 8 px", () => {
    mockItemsChild = { ...mockItemsChild, custom: { pinned: false } };
    render(<AgentThreadList />);
    for (const name of ["Épingler", "Archiver la conversation", "Supprimer la conversation"]) {
      const b = screen.getByRole("button", { name });
      expect(b.classList.contains("size-8"), name).toBe(true);
      expect(b.classList.contains("hit-44"), name).toBe(true);
      expect(b.classList.contains("focus-visible:opacity-100"), name).toBe(true);
    }
    expect(screen.getByTestId("thread-list-item").classList.contains("gap-2")).toBe(true);
  });

  it("la date de la conversation fait au moins 12 px", () => {
    mockItemsChild = { ...mockItemsChild, custom: { updatedAt: "2026-06-17T14:32:00.000Z" } };
    render(<AgentThreadList />);
    expect(screen.getByRole("time").classList.contains("text-xs")).toBe(true);
  });
});

describe("AgentThreadList — suppression d'une conversation", () => {
  it("demande confirmation ; « Annuler » ne supprime rien", async () => {
    mockItemsChild = { ...mockItemsChild, title: "Rupture Martin", custom: {} };
    render(<AgentThreadList />);
    fireEvent.click(screen.getByRole("button", { name: "Supprimer la conversation" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("Supprimer cette conversation ?");
    expect(deleteThread).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(deleteThread).not.toHaveBeenCalled();
  });

  it("confirmer supprime la conversation", async () => {
    mockItemsChild = { ...mockItemsChild, custom: {} };
    render(<AgentThreadList />);
    fireEvent.click(screen.getByRole("button", { name: "Supprimer la conversation" }));
    await screen.findByRole("dialog");
    fireEvent.click(screen.getByRole("button", { name: "Supprimer" }));
    await waitFor(() => expect(deleteThread).toHaveBeenCalledTimes(1));
  });
});
