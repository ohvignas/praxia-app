import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Sidebar } from "../Sidebar";
import { NAV_ITEMS } from "@/lib/nav";
import type { UseModelsResult } from "@/hooks/useModels";

// Mutable model state so each test drives the honest status dot deterministically.
const modelsState = vi.hoisted<{ current: UseModelsResult }>(() => ({
  current: { data: [], loading: false, error: null },
}));
vi.mock("@/hooks/useModels", () => ({ useModels: () => modelsState.current }));
const aiModelState = vi.hoisted<{ status: "local" | "online" | "unknown" }>(() => ({ status: "local" }));
vi.mock("@/hooks/useAiModelSettings", () => ({
  useAiModelSettings: () => ({
    data: null,
    loading: false,
    error: null,
    online: aiModelState.status === "online",
    status: aiModelState.status,
    reload: () => Promise.resolve(),
  }),
}));

beforeEach(() => {
  cleanup();
  modelsState.current = { data: [], loading: false, error: null };
  aiModelState.status = "local";
});

afterEach(() => {
  vi.restoreAllMocks();
});

function mockCases(cases: Array<{ reference: string; client_name: string; workflow_status?: string; closed_at?: string }>) {
  vi.spyOn(globalThis, "fetch").mockImplementation((input) => {
    const url = String(input);
    if (url.includes("/v1/cases")) {
      const data = cases.map((c, i) => ({
        id: `id-${i}`,
        reference: c.reference,
        client_name: c.client_name,
        matter: "Dossier client",
        sensitivity: "low",
        jurisdiction_id: null,
        created_at: "2026-05-01T00:00:00.000Z",
        pieces_count: 0,
        ...(c.workflow_status ? { workflow_status: c.workflow_status } : {}),
        ...(c.closed_at ? { closed_at: c.closed_at } : {}),
      }));
      return Promise.resolve(
        new Response(JSON.stringify({ data, next_cursor: null }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
    return Promise.reject(new TypeError("Failed to fetch"));
  });
}

function renderSidebar() {
  return render(
    <MemoryRouter>
      <Sidebar />
    </MemoryRouter>,
  );
}

describe("Sidebar", () => {
  it("expose l'entrée « Assistant » vers /assistant, active sur cette page", () => {
    mockCases([]);
    render(
      <MemoryRouter initialEntries={["/assistant"]}>
        <Sidebar />
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "Assistant" });
    expect(link.getAttribute("href")).toBe("/assistant");
    expect(link.className).toContain("font-medium");
    expect(NAV_ITEMS.find((i) => i.id === "assistant")?.to).toBe("/assistant");
  });

  it("derives the Dossiers badge from the real case count", async () => {
    mockCases([
      { reference: "DOSS-1", client_name: "Alpha" },
      { reference: "DOSS-2", client_name: "Beta" },
    ]);
    renderSidebar();
    // Two cases → badge "2" (not the old hardcoded "5").
    await screen.findByText("2");
    expect(screen.queryByText("5")).toBeNull();
  });

  it("le badge « Affaires » ne compte pas les affaires clôturées", async () => {
    mockCases([
      { reference: "DOSS-1", client_name: "Alpha" },
      { reference: "DOSS-2", client_name: "Beta", workflow_status: "closed" },
      { reference: "DOSS-3", client_name: "Delta" },
    ]);
    renderSidebar();
    await screen.findByText("Alpha");
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.queryByText("3")).toBeNull();
  });

  it("le badge suit la règle du tableau de bord : une affaire avec date de clôture ne compte pas", async () => {
    mockCases([
      { reference: "DOSS-1", client_name: "Alpha" },
      { reference: "DOSS-2", client_name: "Beta", closed_at: "2026-11-01T00:00:00.000Z" },
      { reference: "DOSS-3", client_name: "Delta" },
    ]);
    renderSidebar();
    await screen.findByText("Alpha");
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.queryByText("3")).toBeNull();
  });

  it("lists real recent cases and no longer renders the fixture list", async () => {
    mockCases([{ reference: "DOSS-9", client_name: "Gamma" }]);
    renderSidebar();
    await screen.findByText("Gamma");
    // Removed hardcoded fixture entries must not appear.
    expect(screen.queryByText("SAS Méridien · Acquisition")).toBeNull();
  });

  it("shows an honest empty label when there are no recent cases", async () => {
    mockCases([]);
    renderSidebar();
    await screen.findByText("Aucune affaire récente");
  });

  it("uses a generic model label, never a technical model name", () => {
    mockCases([]);
    renderSidebar();
    // Pour l'avocat : « IA locale », jamais le nom technique du modèle (qwen / gemma / bge…).
    expect(screen.getAllByText("Praxia · IA locale").length).toBeGreaterThan(0);
    expect(screen.queryByText(/Gemma|qwen|bge-m3/)).toBeNull();
  });

  it("removes the hardcoded Messages badge", async () => {
    mockCases([{ reference: "DOSS-1", client_name: "Alpha" }]);
    renderSidebar();
    await screen.findByText("Alpha");
    // The old static "2" Messages badge is gone.
    expect(screen.queryByText("2")).toBeNull();
  });

  it("shows a NEUTRAL gray status dot when no model is available (no fake green)", () => {
    mockCases([]);
    modelsState.current = { data: [], loading: false, error: null };
    renderSidebar();
    const dot = screen.getByLabelText("Modèle local indisponible");
    expect(dot.className).toContain("bg-muted-foreground/40");
    expect(dot.className).not.toContain("bg-emerald-500");
  });

  it("shows a green status dot only when the backend reports a model", () => {
    mockCases([]);
    modelsState.current = {
      data: [{ id: "llama3.2", object: "model", created: 0, owned_by: "ollama" }],
      loading: false,
      error: null,
    };
    renderSidebar();
    const dot = screen.getByLabelText("Praxia · IA locale");
    expect(dot.className).toContain("bg-emerald-500");
  });

  it("modèle en ligne activé : « Praxia · IA en ligne » (jamais « IA locale »)", () => {
    mockCases([]);
    aiModelState.status = "online";
    renderSidebar();
    expect(screen.getAllByText("Praxia · IA en ligne").length).toBeGreaterThan(0);
    expect(screen.queryByText("Praxia · IA locale")).toBeNull();
  });

  it("réglage du modèle inconnu : libellé neutre « Praxia », ni local ni en ligne", () => {
    mockCases([]);
    aiModelState.status = "unknown";
    renderSidebar();
    expect(screen.queryByText("Praxia · IA locale")).toBeNull();
    expect(screen.queryByText("Praxia · IA en ligne")).toBeNull();
  });

  it("le bouton « Nouvelle affaire » de la barre latérale n'est pas le bouton principal", () => {
    mockCases([]);
    render(<MemoryRouter><Sidebar /></MemoryRouter>);
    const btn = screen.getByRole("button", { name: "Nouvelle affaire" });
    expect(btn.className).not.toContain("bg-primary");
  });

  it("le menu propose « Agenda » entre « Affaires » et « Clients »", () => {
    mockCases([]);
    renderSidebar();
    const labels = NAV_ITEMS.map((i) => i.label);
    expect(labels.indexOf("Agenda")).toBe(labels.indexOf("Affaires") + 1);
    expect(labels.indexOf("Clients")).toBe(labels.indexOf("Agenda") + 1);
    expect(NAV_ITEMS.find((i) => i.id === "agenda")?.to).toBe("/agenda");
    expect(screen.getAllByRole("link", { name: /Agenda/ })[0]?.getAttribute("href")).toBe("/agenda");
  });
});
