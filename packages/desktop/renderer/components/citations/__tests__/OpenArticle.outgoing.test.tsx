import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useSearchParams } from "react-router-dom";

// « Ouvrir l'article » de bout en bout, sans mock de l'appel réseau du renderer : on capture la requête réellement
// envoyée au backend local (`fetch`), qui la relaie au service juridique en ligne. Règle du projet : seuls des termes
// (≤ 120 caractères) quittent le poste, jamais la phrase de l'avocat ni un nom.

vi.mock("@/hooks/useRecents", () => ({
  useRecents: () => ({ searches: [], articles: [], recordSearch: vi.fn(), recordArticle: vi.fn() }),
}));
vi.mock("@/components/library/LibraryStatsHeader", () => ({ LibraryStatsHeader: () => null }));
vi.mock("@/components/library/LibraryReader", () => ({ LibraryReader: () => null }));

import { SourcedMarkdown } from "../SourcedMarkdown";
import { LibrarySearchTab } from "@/components/library/LibrarySearchTab";
import { libraryArticleFromParam } from "@/lib/legal-library/remark-legal-citations";

const fetchSpy = vi.fn();

beforeEach(() => {
  fetchSpy.mockReset();
  fetchSpy.mockImplementation(() =>
    Promise.resolve(new Response(JSON.stringify({ data: [] }), { status: 200, headers: { "Content-Type": "application/json" } })),
  );
  vi.stubGlobal("fetch", fetchSpy);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** Même lecture du paramètre que l'écran Bibliothèque. */
function LibraryProbe() {
  const [params] = useSearchParams();
  const article = libraryArticleFromParam(params.get("article"));
  return <LibrarySearchTab jurisdictionId="FR" online {...(article ? { initialArticle: article } : {})} />;
}

function renderAt(text: string, path = "/cases/c1") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/cases/c1" element={<SourcedMarkdown text={text} sources={[]} caseId="c1" />} />
        <Route path="/library" element={<LibraryProbe />} />
      </Routes>
    </MemoryRouter>,
  );
}

function searchUrls(): URL[] {
  return fetchSpy.mock.calls
    .map((c) => new URL(String(c[0])))
    .filter((u) => u.pathname.endsWith("/search"));
}

describe("« Ouvrir l'article » : ce qui part réellement", () => {
  it.each([
    "Le Code du travail protège Monsieur Durand contre ce licenciement article L1235-3",
    "l'emploi du salarié Martin art. L1235-3",
  ])("« %s » : aucun bouton, aucune requête", async (sentence) => {
    renderAt(sentence);
    expect(screen.queryByRole("button", { name: /Ouvrir l'article/ })).toBeNull();
    await new Promise((r) => setTimeout(r, 50));
    expect(searchUrls()).toEqual([]);
  });

  it("vraie référence entourée de noms : la requête ne porte que « article L1235-3 du Code du travail »", async () => {
    renderAt("Monsieur Durand invoque le Code du travail, art. L1235-3 contre la société Martin.");
    fireEvent.click(screen.getByRole("button", { name: /Ouvrir l'article/ }));
    await waitFor(() => expect(searchUrls()).toHaveLength(1));
    const q = searchUrls()[0]!.searchParams.get("q")!;
    expect(q).toBe("article L1235-3 du Code du travail");
    expect(q.length).toBeLessThanOrEqual(120);
    expect(searchUrls()[0]!.search).not.toMatch(/Durand|Martin/);
  });

  // Forme lue par le serveur juridique comme une référence exacte (« article <numéro> du <code> ») : avec l'ancienne
  // (« Code du travail L1234-1 »), L1234-1 manquait aux résultats et L1234-5 ne s'ouvrait que par chance de classement.
  it.each([
    ["Code du travail, art. L1234-1", "article L1234-1 du Code du travail"],
    ["Code du travail, art. L. 1234-5", "article L1234-5 du Code du travail"],
    ["article R. 1234-2 du code du travail", "article R1234-2 du Code du travail"],
    ["Code du travail, art. D3171-8", "article D3171-8 du Code du travail"],
    ["Code de commerce, art. A. 444-32", "article A444-32 du Code de commerce"],
    ["article 1240 du code civil", "article 1240 du Code civil"],
    ["Code de commerce, art. L145-46-1", "article L145-46-1 du Code de commerce"],
    ["Code général des impôts, art. 289 A", "article 289 A du Code général des impôts"],
    ["Code civil, art. 1231\u20111", "article 1231-1 du Code civil"],
    ["Code général des impôts, art. 235 ter ZD", "article 235 ter ZD du Code général des impôts"],
    ["Code général des impôts, art. 209 II", "article 209 du Code général des impôts"],
  ])("« %s » → « %s »", async (citation, sent) => {
    renderAt(`Voir ${citation}.`);
    fireEvent.click(screen.getByRole("button", { name: /Ouvrir l'article/ }));
    await waitFor(() => expect(searchUrls()).toHaveLength(1));
    expect(searchUrls()[0]!.searchParams.get("q")).toBe(sent);
  });

  // Aucune lettre isolée ne sort si elle n'est pas sûrement un suffixe d'article.
  it.each([
    "Code du travail, art. L1235-3 A contre la société B",
    "Code du travail, art. L1235-3\nB, salarié",
    "Code du travail, art. L1235-3  \nB, salarié",
    "Code du travail, art. L1235-3 B.",
    "Code général des impôts, art. 209 D, gérant",
    "Code général des impôts, art. 209 B, gérant",
    "Code général des impôts, art. 209 B conteste",
    "Code général des impôts, art. 209\nB",
  ])("initiale après le numéro « %s » : elle ne part jamais", async (text) => {
    renderAt(text);
    for (const button of screen.queryAllByRole("button", { name: /Ouvrir/ })) fireEvent.click(button);
    await new Promise((r) => setTimeout(r, 350));
    for (const u of searchUrls()) {
      expect(["article L1235-3 du Code du travail", "article 209 du Code général des impôts"]).toContain(u.searchParams.get("q"));
    }
  });

  it.each([
    "Le Code du travail protège Monsieur Durand contre ce licenciement article L1235-3",
    "l'emploi du salarié Martin art. L1235-3",
    "Monsieur Durand, Code du travail, art. L1235-3",
  ])("adresse de la bibliothèque forgée avec « %s » : aucune requête", async (sentence) => {
    renderAt("", `/library?article=${encodeURIComponent(sentence)}`);
    await new Promise((r) => setTimeout(r, 400));
    expect(searchUrls()).toEqual([]);
  });
});
