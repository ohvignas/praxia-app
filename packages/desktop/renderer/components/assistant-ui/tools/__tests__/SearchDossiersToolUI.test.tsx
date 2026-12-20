import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { SearchDossiersResultCard } from "../SearchDossiersToolUI";

beforeEach(() => {
  cleanup();
});

describe("SearchDossiersResultCard — pièces citables", () => {
  it("affiche « sourceLabel · p. pageRange » pour chaque pièce trouvée", () => {
    render(
      <SearchDossiersResultCard
        result={{
          count: 1,
          results: [
            {
              id: "case-1",
              title: "DUP-2026-001",
              clientName: "Dupont",
              pieces: [
                { sourceLabel: "Bail commercial.pdf", pageRange: "3-5" },
                { sourceLabel: "Note interne.md", pageRange: null },
              ],
            },
          ],
        }}
      />,
    );

    // Pièce avec page : libellé + « p. 3-5 » visibles.
    expect(screen.getByText("Bail commercial.pdf")).toBeTruthy();
    expect(screen.getByText(/p\.\s*3-5/)).toBeTruthy();
    // Pièce sans page : libellé seul, AUCUN « p. » fantôme.
    expect(screen.getByText("Note interne.md")).toBeTruthy();
    expect(screen.getAllByText(/p\.\s/)).toHaveLength(1);
  });

  it("sans pièces : rendu dossier inchangé, aucune mention de page", () => {
    render(
      <SearchDossiersResultCard
        result={{ count: 1, results: [{ id: "case-2", title: "MAR-2026-002", clientName: "Martin" }] }}
      />,
    );

    expect(screen.getByText("MAR-2026-002")).toBeTruthy();
    expect(screen.queryByText(/p\.\s/)).toBeNull();
  });
});
