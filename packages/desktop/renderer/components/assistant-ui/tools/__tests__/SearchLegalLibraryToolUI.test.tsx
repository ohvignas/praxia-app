import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { SearchLegalLibraryResultCard } from "../SearchLegalLibraryToolUI";

beforeEach(() => {
  cleanup();
});

describe("SearchLegalLibraryResultCard — sources juridiques visibles", () => {
  it("affiche chaque source avec sa référence officielle (citation) + extrait", () => {
    render(
      <SearchLegalLibraryResultCard
        result={{
          count: 2,
          results: [
            { title: "Résiliation du bail commercial", citation: "Code de commerce · Article L145-9", snippet: "Le bailleur peut donner congé…" },
            { title: "Renouvellement", citation: "Code de commerce · Article L145-8", snippet: "Le droit au renouvellement…" },
          ],
        }}
      />,
    );

    expect(screen.getByText("2 sources juridiques")).toBeTruthy();
    expect(screen.getByText("Résiliation du bail commercial")).toBeTruthy();
    expect(screen.getByText("Code de commerce · Article L145-9")).toBeTruthy();
    expect(screen.getByText(/Le bailleur peut donner congé/)).toBeTruthy();
    expect(screen.getByText("Code de commerce · Article L145-8")).toBeTruthy();
  });

  it("0 source → message explicite (pas de carte vide trompeuse)", () => {
    render(<SearchLegalLibraryResultCard result={{ count: 0, results: [] }} />);
    expect(screen.getByText(/Aucune source trouvée dans la bibliothèque juridique/)).toBeTruthy();
  });

  it("requête refusée (trop longue, rien envoyé) → message discret, pas de plantage", () => {
    render(
      <SearchLegalLibraryResultCard
        result={{
          error: "requete_trop_longue",
          message: "Reformule en quelques termes juridiques (notion, article, arrêt), 120 caractères au plus, sans fait du dossier.",
        }}
      />,
    );
    expect(screen.getByText(/Requête trop longue : l'assistant reformule en termes de recherche/)).toBeTruthy();
    expect(screen.queryByText(/source juridique/)).toBeNull();
  });

  it("requête vide refusée → message propre, pas « trop longue »", () => {
    render(<SearchLegalLibraryResultCard result={{ error: "requete_vide", message: "Donne quelques termes juridiques à chercher (notion, article, arrêt)." }} />);
    expect(screen.getByText(/Requête vide : l'assistant reformule en termes de recherche/)).toBeTruthy();
    expect(screen.queryByText(/trop longue/)).toBeNull();
  });

  it("singulier « 1 source juridique » quand un seul résultat", () => {
    render(
      <SearchLegalLibraryResultCard
        result={{ count: 1, results: [{ title: "T", citation: "C", snippet: "" }] }}
      />,
    );
    expect(screen.getByText("1 source juridique")).toBeTruthy();
  });

  it("chaque source a un bouton « Ouvrir l'article » vers la bibliothèque", () => {
    function Where() {
      const loc = useLocation();
      return <p data-testid="where">{loc.pathname + loc.search}</p>;
    }
    render(
      <MemoryRouter initialEntries={["/cases/c1"]}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <SearchLegalLibraryResultCard
                  result={{
                    count: 1,
                    results: [{ title: "Congé", citation: "Code de commerce · Article L145-9", snippet: "" }],
                  }}
                />
                <Where />
              </>
            }
          />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Ouvrir l'article « Code de commerce · Article L145-9 » dans la bibliothèque" }),
    );
    expect(screen.getByTestId("where").textContent).toBe(
      `/library?article=${encodeURIComponent("article L145-9 du Code de commerce")}`,
    );
  });

  it("source sans citation, décision ou version passée : aucun bouton, aucun plantage", () => {
    const results = [
      { title: "Sans citation", citation: null as unknown as string, snippet: "" },
      { title: "Décision", citation: "Cass. soc., 11 mai 2022, n° 21-14.490", snippet: "" },
      { title: "Version passée", citation: "Code civil, art. 1382 (modifié le 2016-10-01)", snippet: "" },
    ];
    render(
      <MemoryRouter>
        <SearchLegalLibraryResultCard result={{ count: 3, results }} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getAllByText("(version à vérifier, non ouvert)")).toHaveLength(1);
  });
});
