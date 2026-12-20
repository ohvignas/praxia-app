import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";

// Écran Bibliothèque, navigation (plan 02 t2, PR 5) : référence exacte en carte unique, mention de période à part,
// « Décisions qui citent cet article » avec dégradation propre (serveur plus ancien, base sans index).

type Hit = { id: string; documentId?: string | null; title: string; citation: string; text: string; exactReference?: boolean; notice?: string };
let searchHits: Hit[] = [];
vi.mock("@/hooks/useLegalLibrarySearch", () => ({
  useLegalLibrarySearch: () => ({ hits: searchHits, loading: false, error: null, notice: null }),
}));
vi.mock("@/hooks/useRecents", () => ({
  useRecents: () => ({ searches: [], articles: [], recordSearch: vi.fn(), recordArticle: vi.fn() }),
}));
vi.mock("../LibraryStatsHeader", () => ({ LibraryStatsHeader: () => null }));
vi.mock("../LibraryReader", () => ({
  LibraryReader: ({ documentId }: { documentId: string }) => <div data-testid="reader-doc">{documentId}</div>,
}));

const citingSpy = vi.fn();
vi.mock("@/lib/api/legal-library", async (orig) => ({
  ...(await orig<Record<string, unknown>>()),
  getCitingDecisions: (...args: unknown[]) => citingSpy(...args) as unknown,
}));

import { ApiError } from "@/lib/api/client";
import { LibrarySearchTab } from "../LibrarySearchTab";

afterEach(() => cleanup());
beforeEach(() => {
  searchHits = [];
  citingSpy.mockReset();
});

const EXACT: Hit = {
  id: "legi:LEGIARTI000006900848",
  documentId: "legi:LEGIARTI000006900848",
  title: "Article L1234-5",
  citation: "C. trav., art. L1234-5",
  text: "Lorsque le salarié n'exécute pas le préavis…",
  exactReference: true,
};

function search(online = true) {
  const r = render(<LibrarySearchTab jurisdictionId="FR" online={online} />);
  fireEvent.change(r.getByLabelText("Rechercher dans la bibliothèque"), { target: { value: "L1234-5" } });
  return r;
}

describe("LibrarySearchTab — navigation en ligne", () => {
  it("référence exacte : une carte unique, marquée « Référence exacte », avec le bouton des décisions", () => {
    searchHits = [EXACT];
    const r = search();
    expect(r.getByText("Référence exacte")).toBeTruthy();
    expect(r.getByRole("button", { name: "Décisions qui citent cet article" })).toBeTruthy();
    expect(r.getAllByText("Article L1234-5")).toHaveLength(1);
  });

  it("le bouton liste les décisions ; un clic ouvre la décision dans le lecteur", async () => {
    searchHits = [EXACT];
    citingSpy.mockResolvedValue({ data: [{ id: "judilibre:D1", citation: "Cass. soc., 5 mai 2020" }], truncated: false });
    const r = search();
    fireEvent.click(r.getByRole("button", { name: "Décisions qui citent cet article" }));
    expect(citingSpy).toHaveBeenCalledWith("FR", "legi:LEGIARTI000006900848");
    fireEvent.click(await r.findByRole("button", { name: "Cass. soc., 5 mai 2020" }));
    expect(r.getByTestId("reader-doc").textContent).toBe("judilibre:D1");
  });

  it("serveur plus ancien ou base sans index : le message du serveur, jamais une liste vide trompeuse", async () => {
    searchHits = [EXACT];
    citingSpy.mockRejectedValue(new ApiError(503, "503", "La liste des décisions qui citent cet article n'est pas encore disponible sur la bibliothèque juridique en ligne."));
    const r = search();
    fireEvent.click(r.getByRole("button", { name: "Décisions qui citent cet article" }));
    expect((await r.findByRole("alert")).textContent).toMatch(/pas encore disponible/);
    expect(r.queryByText(/Aucune décision/)).toBeNull();
  });

  it("message technique du serveur (« Invalid or missing Bearer token ») : jamais affiché tel quel", async () => {
    searchHits = [EXACT];
    citingSpy.mockRejectedValue(new ApiError(401, "401", "Invalid or missing Bearer token"));
    const r = search();
    fireEvent.click(r.getByRole("button", { name: "Décisions qui citent cet article" }));
    const alert = await r.findByRole("alert");
    expect(alert.textContent).not.toMatch(/Bearer|token/i);
    expect(alert.textContent).toMatch(/n'a pas pu être chargée/);
  });

  it("aucune décision : le dit ; liste coupée : le dit", async () => {
    searchHits = [EXACT];
    citingSpy.mockResolvedValueOnce({ data: [], truncated: false });
    const r = search();
    fireEvent.click(r.getByRole("button", { name: "Décisions qui citent cet article" }));
    expect(await r.findByText(/Aucune décision de la bibliothèque en ligne ne cite cet article/)).toBeTruthy();
    cleanup();
    citingSpy.mockResolvedValueOnce({ data: [{ id: "judilibre:D1", citation: "Cass. soc., 5 mai 2020" }], truncated: true });
    const r2 = search();
    fireEvent.click(r2.getByRole("button", { name: "Décisions qui citent cet article" }));
    expect(await r2.findByText(/premières décisions/)).toBeTruthy();
  });

  it("liste coupée sans décision trouvée : ne dit pas « aucune décision ne cite »", async () => {
    searchHits = [EXACT];
    citingSpy.mockResolvedValueOnce({ data: [], truncated: true });
    const r = search();
    fireEvent.click(r.getByRole("button", { name: "Décisions qui citent cet article" }));
    expect(await r.findByText(/Aucune décision parmi les premières citations lues/)).toBeTruthy();
    expect(r.queryByText(/ne cite cet article/)).toBeNull();
  });

  it("plusieurs références exactes : une carte chacune ; bouton des décisions sur les articles seulement", () => {
    const DECISION: Hit = { id: "judilibre:5fca1c5b0a790c1ac7e3a5f1", documentId: "judilibre:5fca1c5b0a790c1ac7e3a5f1", title: "Cass. soc., 5 mai 2020", citation: "Cass. soc., 5 mai 2020", text: "t", exactReference: true };
    searchHits = [EXACT, DECISION];
    const r = search();
    expect(r.getAllByText("Référence exacte")).toHaveLength(2);
    expect(r.getAllByRole("button", { name: "Décisions qui citent cet article" })).toHaveLength(1);
  });

  it("identifiant qui contient un LEGIARTI sans être un article lisible : pas de bouton des décisions", () => {
    searchHits = [{ ...EXACT, id: "x LEGIARTI000006900848", documentId: "x LEGIARTI000006900848" }];
    const r = search();
    expect(r.queryByRole("button", { name: "Décisions qui citent cet article" })).toBeNull();
  });

  it("mention de période affichée à part, sur la carte comme dans la liste", () => {
    searchHits = [{ ...EXACT, notice: "Version en vigueur du 1er mai 2008 au 1er janvier 2020" }];
    const r = search();
    expect(r.getByText("Version en vigueur du 1er mai 2008 au 1er janvier 2020")).toBeTruthy();
    cleanup();
    searchHits = [{ id: "X", title: "Article X", citation: "c", text: "t", notice: "Version abrogée" }];
    const r2 = search();
    expect(r2.getByText("Version abrogée")).toBeTruthy();
  });

  it("résultats ordinaires et pack local : pas de carte « Référence exacte » ni de bouton des décisions", () => {
    searchHits = [{ id: "X", title: "Article X", citation: "c", text: "t" }];
    const r = search();
    expect(r.queryByText("Référence exacte")).toBeNull();
    cleanup();
    searchHits = [EXACT];
    const r2 = search(false);
    expect(r2.queryByRole("button", { name: "Décisions qui citent cet article" })).toBeNull();
  });
});
