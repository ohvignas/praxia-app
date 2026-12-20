import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";

// Bouton « Décisions qui citent cet article » masqué quand le serveur n'annonce pas la capacité (`citingDecisions`).
vi.mock("@/hooks/useLegalLibrarySearch", () => ({
  useLegalLibrarySearch: () => ({
    hits: [{ id: "legi:LEGIARTI000006900848", documentId: "legi:LEGIARTI000006900848", title: "Article L1234-5", citation: "C. trav., art. L1234-5", text: "…", exactReference: true }],
    loading: false, error: null, notice: null,
  }),
}));
vi.mock("@/hooks/useRecents", () => ({
  useRecents: () => ({ searches: [], articles: [], recordSearch: vi.fn(), recordArticle: vi.fn() }),
}));
vi.mock("../LibraryStatsHeader", () => ({ LibraryStatsHeader: () => null }));
vi.mock("../LibraryReader", () => ({ LibraryReader: () => null }));

import { LibrarySearchTab } from "../LibrarySearchTab";

afterEach(() => cleanup());

function search(citingDecisions: boolean) {
  const r = render(<LibrarySearchTab jurisdictionId="FR" online citingDecisions={citingDecisions} />);
  fireEvent.change(r.getByLabelText("Rechercher dans la bibliothèque"), { target: { value: "L1234-5" } });
  return r;
}

describe("LibrarySearchTab — capacité annoncée par le serveur", () => {
  it("capacité absente : référence exacte affichée, bouton des décisions masqué", () => {
    const r = search(false);
    expect(r.getByText("Référence exacte")).toBeTruthy();
    expect(r.queryByRole("button", { name: "Décisions qui citent cet article" })).toBeNull();
  });

  it("capacité annoncée : bouton présent", () => {
    expect(search(true).getByRole("button", { name: "Décisions qui citent cet article" })).toBeTruthy();
  });
});
