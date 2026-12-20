import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, fireEvent, within, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { CasesRoute } from "../CasesRoute";
import type { CasesListResponse } from "@/lib/api/cases";

// Real API response served by the backend (mapped through mapCaseDtoToFixture).
// No runtime fixture: the table renders ONLY what the backend returns.
const RESPONSE: CasesListResponse = {
  data: [
    { id: "1", reference: "2024/0147", client_name: "Rousseau, Jean", matter: "Rupture de contrat", sensitivity: "high", jurisdiction_id: "FR", created_at: new Date(Date.now() - 3_600_000).toISOString(), pieces_count: 0, workflow_status: "hearing" },
    { id: "2", reference: "2024/0152", client_name: "SAS Méridien", matter: "Recouvrement", sensitivity: "medium", jurisdiction_id: "FR", created_at: new Date(Date.now() - 7_200_000).toISOString(), pieces_count: 0 },
    { id: "3", reference: "2024/0163", client_name: "Tessier, Marie", matter: "Succession", sensitivity: "low", jurisdiction_id: "FR", created_at: new Date(Date.now() - 86_400_000).toISOString(), pieces_count: 0 },
  ],
  next_cursor: null,
};

beforeEach(() => {
  localStorage.clear();
  vi.spyOn(global, "fetch").mockImplementation((input) => {
    const url = String(input);
    if (url.includes("/v1/clients")) {
      return Promise.resolve(
        new Response(JSON.stringify({ data: [] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
      );
    }
    return Promise.resolve(
      new Response(JSON.stringify(RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderCasesRoute() {
  return render(
    <MemoryRouter>
      <CasesRoute />
    </MemoryRouter>,
  );
}

function renderCasesRouteAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CasesRoute />
    </MemoryRouter>,
  );
}

describe("CasesRoute — serveur injoignable", () => {
  it("affiche une erreur explicite avec « Réessayer », sans « Aucune affaire » ni compteurs à 0", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    vi.spyOn(global, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    renderCasesRoute();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Impossible de charger les affaires. Vérifiez que Praxia est bien lancé, puis réessayez.");
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeTruthy();
    expect(screen.queryByText("Aucune affaire")).toBeNull();
    expect(screen.queryByText("Aucune affaire pour le moment.")).toBeNull();
    expect(screen.queryByText("0")).toBeNull();
  });

  it("« Réessayer » relance le chargement et affiche les affaires", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const fetchSpy = vi.spyOn(global, "fetch").mockRejectedValueOnce(new TypeError("Failed to fetch"));
    fetchSpy.mockImplementation(() =>
      Promise.resolve(new Response(JSON.stringify(RESPONSE), { status: 200, headers: { "Content-Type": "application/json" } })),
    );
    renderCasesRoute();
    fireEvent.click(await screen.findByRole("button", { name: "Réessayer" }));
    expect((await screen.findAllByText("Rousseau, Jean")).length).toBeGreaterThan(0);
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("CasesRoute", () => {
  it("renders the page title 'Affaires'", () => {
    const { container } = renderCasesRoute();
    expect(within(container).getAllByText("Affaires").length).toBeGreaterThan(0);
  });

  it("renders the two honest KPI cards: Affaires and Pièces prêtes", () => {
    const { container } = renderCasesRoute();
    const q = within(container);
    expect(q.getAllByText("Pièces prêtes").length).toBeGreaterThan(0);
    expect(q.getAllByText("Affaires").length).toBeGreaterThan(0);
  });

  it("does NOT render status filter tabs (À traiter / Archivés)", () => {
    const { container } = renderCasesRoute();
    const q = within(container);
    expect(q.queryByText("À traiter")).toBeNull();
    expect(q.queryByText("Archivés")).toBeNull();
    expect(q.queryByText("Actifs")).toBeNull();
  });

  it("renders the search input", () => {
    const { container } = renderCasesRoute();
    expect(
      within(container).getAllByPlaceholderText("Rechercher une affaire, un client…").length,
    ).toBeGreaterThan(0);
  });

  it("renders client names returned by the backend", async () => {
    const { container } = renderCasesRoute();
    const q = within(container);
    await q.findByText("Rousseau, Jean");
    expect(q.getAllByText("SAS Méridien").length).toBeGreaterThan(0);
    expect(q.getAllByText("Tessier, Marie").length).toBeGreaterThan(0);
  });

  it("renders the case references returned by the backend", async () => {
    const { container } = renderCasesRoute();
    const q = within(container);
    await q.findAllByText("2024/0147");
    expect(q.getAllByText("2024/0152").length).toBeGreaterThan(0);
    expect(q.getAllByText("2024/0163").length).toBeGreaterThan(0);
  });

  it("live-filters the table by the search query", async () => {
    const { container } = renderCasesRoute();
    const q = within(container);
    await q.findByText("Rousseau, Jean");

    const search = q.getByLabelText("Rechercher une affaire ou un client");
    fireEvent.change(search, { target: { value: "tessier" } });

    expect(q.getAllByText("Tessier, Marie").length).toBeGreaterThan(0);
    expect(q.queryByText("Rousseau, Jean")).toBeNull();
    expect(q.queryByText("SAS Méridien")).toBeNull();
  });

  it("shows an empty state when no case matches the search", async () => {
    const { container } = renderCasesRoute();
    const q = within(container);
    await q.findByText("Rousseau, Jean");

    const search = q.getByLabelText("Rechercher une affaire ou un client");
    fireEvent.change(search, { target: { value: "zzz-no-match" } });

    expect(q.getByText("Aucune affaire")).toBeTruthy();
    expect(q.queryByText("Rousseau, Jean")).toBeNull();
  });

  it("onglet Clôturées vide sans recherche : dit « Aucune affaire clôturée. », pas « critères de recherche »", async () => {
    const { container } = renderCasesRoute();
    const q = within(container);
    await q.findByText("Rousseau, Jean");
    fireEvent.mouseDown(q.getByRole("tab", { name: "Clôturées" }));
    expect(q.getByText("Aucune affaire clôturée.")).toBeTruthy();
    expect(q.queryByText(/critères de recherche/)).toBeNull();
  });

  it("recherche sans résultat : garde la formule « critères de recherche »", async () => {
    const { container } = renderCasesRoute();
    const q = within(container);
    await q.findByText("Rousseau, Jean");
    fireEvent.change(q.getByLabelText("Rechercher une affaire ou un client"), {
      target: { value: "zzz-no-match" },
    });
    expect(q.getByText("Aucune affaire ne correspond à vos critères de recherche.")).toBeTruthy();
  });

  // Régression : le CTA « Nouveau dossier » de la sidebar navigue vers /cases/new.
  // Sans la route dédiée + l'ouverture auto, /cases/new tombait sur cases/:id (id="new")
  // → détail introuvable → redirection vers la liste, et le bouton paraissait mort.
  it("n'ouvre PAS le dialog de création sur /cases", () => {
    renderCasesRouteAt("/cases");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("ouvre le dialog « Nouvelle affaire » sur /cases/new (CTA sidebar)", () => {
    renderCasesRouteAt("/cases/new");
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByLabelText("Référence")).toBeTruthy();
  });

  it("renders the list/kanban toggle", async () => {
    const { container } = renderCasesRoute();
    await within(container).findByText("Rousseau, Jean");
    expect(within(container).getByLabelText("Vue liste")).toBeTruthy();
    expect(within(container).getByLabelText("Vue kanban")).toBeTruthy();
  });

  it("shows the étape in list view", async () => {
    const { container } = renderCasesRoute();
    expect(await within(container).findByText("Audience")).toBeTruthy();
  });

  it("switches to kanban and shows the Ouverture column", async () => {
    const { container } = renderCasesRoute();
    await within(container).findByText("Rousseau, Jean");
    fireEvent.click(within(container).getByLabelText("Vue kanban"));
    expect(within(container).getByText("Ouverture")).toBeTruthy();
    expect(within(container).getByText("Instruction")).toBeTruthy();
  });

  it("onglets Toutes / En cours / Clôturées filtrent la liste", async () => {
    const { container } = renderCasesRoute();
    const q = within(container);
    await q.findByText("Rousseau, Jean");
    expect(q.getByRole("tab", { name: "Toutes" })).toBeTruthy();
    expect(q.getByRole("tab", { name: "En cours" })).toBeTruthy();
    // Aucune affaire clôturée dans la réponse : la liste est vide.
    fireEvent.mouseDown(q.getByRole("tab", { name: "Clôturées" }));
    expect(q.queryByText("Rousseau, Jean")).toBeNull();
    fireEvent.mouseDown(q.getByRole("tab", { name: "En cours" }));
    expect(q.getAllByText("Tessier, Marie").length).toBeGreaterThan(0);
  });

  it("un seul bouton principal « Nouvelle affaire » à l'écran", async () => {
    const { container } = renderCasesRoute();
    await within(container).findByText("Rousseau, Jean");
    const primaries = screen
      .getAllByRole("button", { name: "Nouvelle affaire" })
      .filter((b) => b.className.includes("bg-primary"));
    expect(primaries).toHaveLength(1);
  });
});
