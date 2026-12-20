import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { AgentGraph } from "@/lib/agents/graph";

const defaultGraph = (): AgentGraph => ({
  nodes: [
    { id: "t1", kind: "trigger", type: "cron", position: { x: 0, y: 0 }, data: { label: "Vendredi 7h" } },
    { id: "o1", kind: "tool", type: "legifrance", position: { x: 0, y: 0 }, data: { label: "Légifrance", config: {} } },
  ],
  edges: [{ id: "e1", source: "t1", target: "o1" }],
});

let mockedGraph = defaultGraph();
const updateAgentDef = vi.fn().mockResolvedValue({ updated_at: "2026-06-01T07:00:00Z", published_version: 1 });
const testAgent = vi.fn().mockResolvedValue(undefined);
const listRuns = vi.fn().mockResolvedValue({ data: [] });
vi.mock("@/lib/api/agents", () => ({
  updateAgentDef: (...a: unknown[]) => updateAgentDef(...a),
  testAgent: (...a: unknown[]) => testAgent(...a),
  listRuns: (...a: unknown[]) => listRuns(...a),
}));
vi.mock("@/hooks/useAgentDefs", () => ({
  useAgentDef: () => ({
    data: {
      id: "ag-1", cabinet_id: "cab-1", name: "Sentinelle", description: "Veille",
      system_prompt: "Tu surveilles.", model: "praxia-local",
      status: "draft",
      graph: mockedGraph,
    },
    loading: false, error: null,
  }),
}));

import { AgentBuilderRoute } from "../AgentBuilderRoute";

beforeEach(() => {
  mockedGraph = defaultGraph();
  updateAgentDef.mockClear();
  testAgent.mockReset();
  testAgent.mockResolvedValue(undefined);
  listRuns.mockReset();
  listRuns.mockResolvedValue({ data: [] });
});
// No globals:true in this repo → RTL auto-cleanup is off; unmount between tests.
afterEach(() => cleanup());

function renderRoute() {
  return render(
    <MemoryRouter initialEntries={["/agent-builder/ag-1"]}>
      <Routes><Route path="/agent-builder/:id" element={<AgentBuilderRoute />} /></Routes>
    </MemoryRouter>,
  );
}

function toolbarButton(container: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(container.querySelectorAll("button")).find((item) => item.textContent?.includes(label));
  if (!(button instanceof HTMLButtonElement)) throw new Error(`Missing toolbar button: ${label}`);
  return button;
}

describe("AgentBuilderRoute canvas", () => {
  it("renders the blocks library and the agent name", () => {
    renderRoute();
    expect(screen.getByText("Sentinelle")).toBeTruthy();
    expect(screen.getByText("Déclencheurs")).toBeTruthy();
  });

  it("Publier saves the graph with status active", async () => {
    renderRoute();
    fireEvent.click(screen.getByRole("button", { name: /Publier/i }));
    await waitFor(() => expect(updateAgentDef).toHaveBeenCalled());
    const [, payload] = updateAgentDef.mock.calls[0] as [string, { status: string; graph: { nodes: unknown[] } }];
    expect(payload.status).toBe("active");
    expect(payload.graph.nodes).toHaveLength(2);
  });

  it("opens config sheet on node click and persists config on Publier", async () => {
    const { container } = renderRoute(); // le mock useAgentDef du Lot 1 inclut un node tool 'legifrance' dans graph.nodes
    // "Légifrance" apparaît aussi dans la BlocksLibrary : on cible le node 'o1' du canvas (React Flow).
    const node = container.querySelector('.react-flow__node[data-id="o1"]')!;
    fireEvent.click(node);
    // Le champ "Recherche" (type text) est désormais rendu via ChipInput (sans
    // association label/for) : on le cible par son placeholder.
    const input = await screen.findByPlaceholderText("responsabilité du fait des produits");
    fireEvent.change(input, { target: { value: "RGPD" } });
    fireEvent.click(screen.getByRole("button", { name: /Appliquer/i }));
    fireEvent.click(screen.getByRole("button", { name: /Publier/i }));
    const [, payload] = updateAgentDef.mock.calls[updateAgentDef.mock.calls.length - 1] as [string, { graph: { nodes: Array<{ type: string; data: { config: { query: string } } }> } }];
    const tool = payload.graph.nodes.find((n) => n.type === "legifrance")!;
    expect(tool.data.config.query).toBe("RGPD");
  });

  it("config sheet of a downstream node offers data insertion", async () => {
    const { container } = renderRoute(); // mock graph : trigger t1 -> legifrance o1
    const node = container.querySelector('.react-flow__node[data-id="o1"]')!;
    fireEvent.click(node);
    expect(await screen.findByRole("button", { name: /Insérer une donnée/i })).toBeTruthy();
  });

  it("Tester sends unsaved node config in the draft graph override", async () => {
    const { container } = renderRoute();
    const node = container.querySelector('.react-flow__node[data-id="o1"]')!;
    fireEvent.click(node);
    const input = await screen.findByPlaceholderText("responsabilité du fait des produits");
    fireEvent.change(input, { target: { value: "RGPD" } });
    fireEvent.click(screen.getByRole("button", { name: /Appliquer/i }));

    fireEvent.click(screen.getByRole("button", { name: /Tester/i }));

    await waitFor(() => expect(testAgent).toHaveBeenCalled());
    const [, , options] = testAgent.mock.calls[0] as [
      string,
      unknown,
      { graph: { nodes: Array<{ type: string; data: { config?: { query?: string } } }> } },
    ];
    const tool = options.graph.nodes.find((n) => n.type === "legifrance")!;
    expect(tool.data.config?.query).toBe("RGPD");
    expect(updateAgentDef).not.toHaveBeenCalled();
  });

  it("Exécuter ce module sends the current canvas graph and untilNodeId", async () => {
    const { container } = renderRoute();
    const node = container.querySelector('.react-flow__node[data-id="o1"]')!;
    fireEvent.click(node);
    const input = await screen.findByPlaceholderText("responsabilité du fait des produits");
    fireEvent.change(input, { target: { value: "RGPD" } });
    fireEvent.click(screen.getByRole("button", { name: /Appliquer/i }));

    const runButton = container.querySelector('.react-flow__node[data-id="o1"] button[aria-label="Exécuter ce module"]')!;
    fireEvent.click(runButton);

    await waitFor(() => expect(testAgent).toHaveBeenCalled());
    const [, , options] = testAgent.mock.calls[0] as [
      string,
      unknown,
      { untilNodeId?: string; graph: { nodes: Array<{ type: string; data: { config?: { query?: string } } }> } },
    ];
    const tool = options.graph.nodes.find((n) => n.type === "legifrance")!;
    expect(options.untilNodeId).toBe("o1");
    expect(tool.data.config?.query).toBe("RGPD");
  });

  it("closes run history when Tester is launched", async () => {
    listRuns.mockResolvedValueOnce({
      data: [{ id: "r1", status: "success", started_at: "2026-06-01T07:00:00Z", finished_at: null, error: null, steps: [] }],
    });

    renderRoute();
    fireEvent.click(screen.getByRole("button", { name: /Historique/i }));
    expect(await screen.findByText("Historique des exécutions")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Tester/i }));

    await waitFor(() => expect(screen.queryByText("Historique des exécutions")).toBeNull());
    expect(testAgent).toHaveBeenCalled();
  });

  it("closes the test panel and node settings when opening run history", async () => {
    testAgent.mockImplementation((_id: string, onEvent: (e: unknown) => void) => {
      onEvent({ type: "node-done", nodeId: "t1", label: "Vendredi 7h", output: { trigger: "cron" } });
      onEvent({ type: "run-done", status: "success" });
      return Promise.resolve();
    });
    listRuns.mockResolvedValueOnce({
      data: [{ id: "r1", status: "success", started_at: "2026-06-01T07:00:00Z", finished_at: null, error: null, steps: [] }],
    });

    const { container } = renderRoute();
    fireEvent.click(screen.getByRole("button", { name: /Tester/i }));
    expect(await screen.findByText("Exécution de test")).toBeTruthy();
    fireEvent.click(container.querySelector('.react-flow__node[data-id="o1"]')!);
    expect(await screen.findByPlaceholderText("responsabilité du fait des produits")).toBeTruthy();

    fireEvent.click(toolbarButton(container, "Historique"));

    await screen.findByText("Historique des exécutions");
    expect(screen.queryByText("Exécution de test")).toBeNull();
    expect(screen.queryByPlaceholderText("responsabilité du fait des produits")).toBeNull();
  });

  it("disables Tester on an empty graph", () => {
    mockedGraph = { nodes: [], edges: [] };

    renderRoute();

    expect(screen.getByRole("button", { name: /Tester/i }).hasAttribute("disabled")).toBe(true);
    expect(screen.getByText("Ajoutez au moins un module avant de tester cet agent.")).toBeTruthy();
  });
});
