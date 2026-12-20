import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import type { PraxiaBridge } from "../../praxia-bridge.d";

const apiMocks = vi.hoisted(() => ({
  createAgentDef: vi.fn(),
  updateAgentDef: vi.fn(),
}));

const mockPremium = vi.hoisted(() => vi.fn(() => ({ premium: false, loading: false })));
const reloadMock = vi.hoisted(() => vi.fn());

vi.mock("@/hooks/useAgentDefs", () => ({
  useAgentDefs: () => ({
    data: [{
      id: "ag-1", cabinet_id: "cab-1", name: "Sentinelle", description: "Veille",
      system_prompt: "p", model: "praxia-local", status: "active",
      graph: { nodes: [
        { id: "t", kind: "trigger", type: "cron", position: { x: 0, y: 0 }, data: { label: "Vendredi 7h" } },
        { id: "a", kind: "agent", type: "agent", position: { x: 0, y: 0 }, data: { label: "Sentinelle" } },
      ], edges: [] },
    }],
    loading: false, error: null, reload: reloadMock,
  }),
}));

vi.mock("@/lib/api/agents", () => ({
  createAgentDef: apiMocks.createAgentDef,
  updateAgentDef: apiMocks.updateAgentDef,
}));

vi.mock("@/hooks/usePremium", () => ({
  usePremium: () => mockPremium(),
}));

import { TeamRoute } from "../TeamRoute";

beforeEach(() => {
  apiMocks.createAgentDef.mockReset();
  apiMocks.updateAgentDef.mockReset();
  mockPremium.mockReset();
  mockPremium.mockReturnValue({ premium: false, loading: false });
  reloadMock.mockReset();
  delete (window as { praxia?: PraxiaBridge }).praxia;
});

afterEach(() => {
  cleanup();
  delete (window as { praxia?: PraxiaBridge }).praxia;
});

describe("TeamRoute cards", () => {
  it("shows status + trigger + step count, no fabricated metrics", () => {
    render(<MemoryRouter><TeamRoute /></MemoryRouter>);
    expect(screen.getByText("Sentinelle")).toBeTruthy();
    expect(screen.getByText(/Vendredi 7h/)).toBeTruthy();
    expect(screen.getByText(/2 étapes/)).toBeTruthy();
    expect(screen.queryByText(/%/)).toBeNull(); // pas de taux de réussite fabriqué
  });

  it("opens the portal instead of creating a locked premium template for standard tier", () => {
    const openPortal = vi.fn(() => Promise.resolve({ opened: true as const }));
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = { openPortal };

    render(<MemoryRouter><TeamRoute /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /Nouvel assistant/i }));
    fireEvent.click(screen.getByRole("button", { name: /Relance pièces manquantes/i }));

    expect(openPortal).toHaveBeenCalledWith("/compte");
    expect(apiMocks.createAgentDef).not.toHaveBeenCalled();
  });

  it("allows premium tier to create a premium template", async () => {
    mockPremium.mockReturnValue({ premium: true, loading: false });
    apiMocks.createAgentDef.mockResolvedValueOnce({ id: "ag-premium" });
    apiMocks.updateAgentDef.mockResolvedValueOnce({});

    render(<MemoryRouter><TeamRoute /></MemoryRouter>);
    fireEvent.click(screen.getByRole("button", { name: /Nouvel assistant/i }));
    fireEvent.click(screen.getByRole("button", { name: /Relance pièces manquantes/i }));

    await waitFor(() => expect(apiMocks.createAgentDef).toHaveBeenCalled());
    expect(apiMocks.updateAgentDef).toHaveBeenCalledWith(
      "ag-premium",
      expect.objectContaining({
        name: "Relance pièces manquantes",
        status: "draft",
      }),
    );
  });
});
