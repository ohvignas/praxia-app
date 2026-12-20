import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";

// Mock the threads-api module before importing SummaryDialog
vi.mock("@/lib/agent/threads-api", () => ({
  getThreadSummary: vi.fn(),
}));

import { SummaryDialog } from "../SummaryDialog";
import { getThreadSummary } from "@/lib/agent/threads-api";

const mockGetThreadSummary = vi.mocked(getThreadSummary);

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("SummaryDialog", () => {
  it("n'est pas visible quand open=false", () => {
    mockGetThreadSummary.mockResolvedValue({ summary: "Résumé de test" });
    render(
      <SummaryDialog open={false} onOpenChange={() => {}} threadId="thread-1" />,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("affiche le résumé quand le fetch réussit", async () => {
    mockGetThreadSummary.mockResolvedValue({ summary: "Ceci est le résumé du fil." });
    render(
      <SummaryDialog open={true} onOpenChange={() => {}} threadId="thread-42" />,
    );
    await waitFor(() => {
      expect(screen.getByText("Ceci est le résumé du fil.")).toBeTruthy();
    });
    expect(mockGetThreadSummary).toHaveBeenCalledWith("thread-42");
  });

  it("affiche l'état de chargement puis le résumé", async () => {
    let resolve!: (v: { summary: string }) => void;
    mockGetThreadSummary.mockReturnValue(new Promise((r) => { resolve = r; }));
    render(
      <SummaryDialog open={true} onOpenChange={() => {}} threadId="thread-1" />,
    );
    // Pendant le chargement, le spinner/skeleton est présent et le résumé non
    expect(screen.queryByText(/Ceci est/)).toBeNull();
    resolve({ summary: "Ceci est le résumé." });
    await waitFor(() => {
      expect(screen.getByText("Ceci est le résumé.")).toBeTruthy();
    });
  });

  it("affiche 'Résumé indisponible' quand summary est null", async () => {
    mockGetThreadSummary.mockResolvedValue({ summary: null });
    render(
      <SummaryDialog open={true} onOpenChange={() => {}} threadId="thread-1" />,
    );
    await waitFor(() => {
      expect(screen.getByText(/indisponible/i)).toBeTruthy();
    });
  });

  it("affiche 'Résumé indisponible' en cas d'erreur fetch", async () => {
    mockGetThreadSummary.mockRejectedValue(new Error("network error"));
    render(
      <SummaryDialog open={true} onOpenChange={() => {}} threadId="thread-1" />,
    );
    await waitFor(() => {
      expect(screen.getByText(/indisponible/i)).toBeTruthy();
    });
  });

  it("affiche 'Résumé indisponible' quand threadId est undefined", async () => {
    render(
      <SummaryDialog open={true} onOpenChange={() => {}} threadId={undefined} />,
    );
    await waitFor(() => {
      expect(screen.getByText(/indisponible/i)).toBeTruthy();
    });
    expect(mockGetThreadSummary).not.toHaveBeenCalled();
  });

  it("appelle onOpenChange(false) quand on clique Fermer", async () => {
    mockGetThreadSummary.mockResolvedValue({ summary: "Résumé." });
    const onOpenChange = vi.fn();
    render(
      <SummaryDialog open={true} onOpenChange={onOpenChange} threadId="thread-1" />,
    );
    await waitFor(() => screen.getByText("Résumé."));
    // Click the footer "Fermer" button (targeted by testid to avoid collision
    // with the dialog's X close button which also has "Fermer" as sr-only text)
    fireEvent.click(screen.getByTestId("summary-dialog-close"));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("affiche le titre 'Résumé de la conversation'", async () => {
    mockGetThreadSummary.mockResolvedValue({ summary: "Résumé." });
    render(
      <SummaryDialog open={true} onOpenChange={() => {}} threadId="thread-1" />,
    );
    expect(screen.getByText("Résumé de la conversation")).toBeTruthy();
  });
});
