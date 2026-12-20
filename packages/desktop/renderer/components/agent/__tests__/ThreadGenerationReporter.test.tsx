import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

// Fil de l'assistant : une réponse en cours d'écriture compte comme une rédaction en cours.
let mockIsRunning = false;
vi.mock("@assistant-ui/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@assistant-ui/react")>(); // eslint-disable-line @typescript-eslint/consistent-type-imports
  return {
    ...actual,
    useAuiState: (selector: (s: { thread: { isRunning: boolean } }) => unknown) =>
      selector({ thread: { isRunning: mockIsRunning } }),
  };
});

import { ThreadGenerationReporterForTest } from "../PraxiaAgentRuntime";
import { isGenerationRunning } from "@/lib/generation-activity";
import { SourcedMarkdown } from "@/components/citations/SourcedMarkdown";

afterEach(() => {
  cleanup();
  mockIsRunning = false;
});

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{loc.pathname + loc.search}</p>;
}

describe("fil de l'assistant : réponse en cours d'écriture", () => {
  it("signalée tant qu'elle s'écrit, plus après", () => {
    mockIsRunning = true;
    const { rerender } = render(<ThreadGenerationReporterForTest />);
    expect(isGenerationRunning()).toBe(true);
    mockIsRunning = false;
    rerender(<ThreadGenerationReporterForTest />);
    expect(isGenerationRunning()).toBe(false);
  });

  it("« Ouvrir l'article » pendant l'écriture : « Rester / Ouvrir quand même » avant de quitter le fil", async () => {
    mockIsRunning = true;
    render(
      <MemoryRouter initialEntries={["/assistant"]}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <ThreadGenerationReporterForTest />
                <SourcedMarkdown text="Voir Code civil, art. 1240." sources={[]} caseId={undefined} />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Ouvrir l'article/ }));
    await screen.findByRole("alertdialog");
    fireEvent.click(screen.getByRole("button", { name: "Rester" }));
    expect(screen.getByTestId("where").textContent).toBe("/assistant");
    fireEvent.click(screen.getByRole("button", { name: /Ouvrir l'article/ }));
    await screen.findByRole("alertdialog");
    fireEvent.click(screen.getByRole("button", { name: "Ouvrir quand même" }));
    await waitFor(() => expect(screen.getByTestId("where").textContent).toContain("/library?article="));
  });
});
