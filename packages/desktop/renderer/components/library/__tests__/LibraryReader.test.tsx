import { ApiError } from "@/lib/api/client";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { LibraryReader } from "../LibraryReader";

afterEach(() => cleanup());

// Document doc fixture renvoyé par le hook (cas nominal). Le 2e bloc de tests
// pilote l'échec via une mock mutable.
const mockState: {
  loading: boolean;
  document: unknown;
  fallbackToFixture: boolean;
  error: Error | null;
} = {
  loading: false,
  document: {
    id: "doc-1",
    title: "Accord collectif - Article",
    citation: "Code du travail · art. L2622-2",
    parent_path: ["Codes & lois", "Accord collectif"],
    effective_date: "2022-04-21",
    updated_at: "2022-04-21",
    text: "Article 1\nPremière clause.\nSeconde clause.",
  },
  fallbackToFixture: false,
  error: null,
};

vi.mock("@/hooks/useLegalLibraryDocument", () => ({
  useLegalLibraryDocument: () => mockState,
}));

describe("LibraryReader", () => {
  beforeEach(() => {
    mockState.loading = false;
    mockState.document = {
      id: "doc-1",
      title: "Accord collectif - Article",
      citation: "Code du travail · art. L2622-2",
      parent_path: ["Codes & lois", "Accord collectif"],
      effective_date: "2022-04-21",
      updated_at: "2022-04-21",
      text: "Article 1\nPremière clause.\nSeconde clause.",
    };
    mockState.error = null;
  });

  it("affiche le document + bouton Retour câblé + en-tête en sous-titre", () => {
    const onClose = vi.fn();
    const { getByText, getByRole } = render(
      <LibraryReader jurisdictionId="FR" documentId="doc-1" onClose={onClose} />,
    );
    // titre rendu en <h1> (apparaît aussi en toolbar, d'où le ciblage par rôle)
    expect(getByRole("heading", { name: "Accord collectif - Article", level: 1 })).toBeTruthy();
    // ligne « Article 1 » (en-tête légal court) rendue en <h2>
    expect(getByRole("heading", { name: "Article 1", level: 2 })).toBeTruthy();
    // badge « En vigueur » (effective_date passée)
    expect(getByText("En vigueur")).toBeTruthy();
    fireEvent.click(getByText("Bibliothèque"));
    expect(onClose).toHaveBeenCalled();
  });

  it("échec de chargement → message d'erreur + bouton Réessayer", () => {
    mockState.document = null;
    mockState.error = new Error("boom");
    const { getByText } = render(
      <LibraryReader jurisdictionId="FR" documentId="doc-1" onClose={vi.fn()} />,
    );
    expect(getByText("Impossible d'afficher ce document")).toBeTruthy();
    expect(getByText("Réessayer")).toBeTruthy();
  });

  it("panne du service : le dit, sans laisser croire que le document n'existe pas", () => {
    mockState.document = null;
    mockState.error = new ApiError(503, "503 Service Unavailable for /v1/legal-library/FR/documents/doc-1");
    const { getByText, queryByText } = render(
      <LibraryReader jurisdictionId="FR" documentId="doc-1" onClose={vi.fn()} />,
    );
    expect(getByText(/Le document n'a pas pu être chargé\. Praxia a rencontré un problème/)).toBeTruthy();
    expect(queryByText(/absent|503|\/v1/)).toBeNull();
  });

  it("document absent (404) : le dit clairement", () => {
    mockState.document = null;
    mockState.error = new ApiError(404, "404 Not Found for /v1/legal-library/FR/documents/doc-1", "not_found");
    const { getByText } = render(
      <LibraryReader jurisdictionId="FR" documentId="doc-1" onClose={vi.fn()} />,
    );
    expect(getByText("Ce document n'est pas disponible dans la bibliothèque juridique.")).toBeTruthy();
  });

  describe("article d'un code français : l'en-tête dit ce qui est montré", () => {
    const show = (doc: Record<string, unknown>): string => {
      mockState.document = {
        id: "a", jurisdiction_id: "FR", title: "Article 1240", citation: "Code civil, art. 1240", parent_path: [], effective_date: null, updated_at: "", text: "Texte.", ...doc,
      };
      const { getByRole } = render(<LibraryReader jurisdictionId="FR" documentId="a" onClose={vi.fn()} />);
      return getByRole("heading", { level: 1 }).nextElementSibling?.textContent ?? "";
    };

    it.each([
      ["en ligne, datée", { notice: null, updated_at: "2016-10-01" }, "Code françaisEn vigueurVersion en vigueur depuis le 01 octobre 2016"],
      ["en ligne, sans date", { notice: null }, "Code françaisEn vigueur"],
      ["en ligne, pas encore applicable", { notice: null, updated_at: "2999-01-01" }, "Code français"],
      ["en ligne, modifiée", { notice: "version modifiée le 2016-10-01", updated_at: "1804-02-19" }, "Code françaisversion modifiée le 2016-10-01"],
      ["hors ligne, datée", { effective_date: "2016-10-01", updated_at: "2026-01-01" }, "Code françaisEn vigueurVersion en vigueur depuis le 01 octobre 2016"],
      ["hors ligne, sans date : rien n'est affirmé", { updated_at: "2026-01-01" }, "Code français"],
      ["hors ligne, abrogée", { citation: "Code civil, art. 1240 (abrogé à compter du 2016-10-01)", effective_date: "1804-02-19" }, "Code françaisabrogé à compter du 2016-10-01"],
    ])("%s", (_cas, doc, expected) => {
      expect(show(doc)).toBe(expected);
    });

    it("décision ou autre pays : jamais « Code français »", () => {
      expect(show({ citation: "Cass. soc., 11 mai 2022, n° 21-14.490", notice: null, updated_at: "2022-05-11" })).toBe("Mis à jour le 11 mai 2022");
      cleanup();
      expect(show({ jurisdiction_id: "BE", notice: null, updated_at: "2016-10-01" })).not.toContain("français");
    });
  });
});
