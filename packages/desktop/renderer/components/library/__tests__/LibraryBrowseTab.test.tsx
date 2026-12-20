import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";
import type { LazyNode } from "@/lib/legal-library/lazy-tree";

// Sommaire mocké : 1 racine (conteneur) + 1 feuille (article), racine déjà
// dépliée pour que la feuille soit visible sans clic d'expansion.
const leaf: LazyNode = {
  id: "doc-leaf",
  title: "Article L1234-1",
  depth: 1,
  pathKey: "k-leaf",
  hasChildren: false,
  articleNumber: "L1234-1",
  expanded: false,
  children: undefined,
};
const root: LazyNode = {
  id: "root-1",
  title: "Titre Ier",
  depth: 0,
  pathKey: "k-root",
  hasChildren: true,
  articleNumber: null,
  expanded: true,
  children: [leaf],
};
const onToggle = vi.fn();
vi.mock("@/hooks/useLazyToc", () => ({
  useLazyToc: () => ({ nodes: [root], onToggle }),
}));

// Lecteur stubé : expose le documentId ouvert.
vi.mock("../LibraryReader", () => ({
  LibraryReader: ({ documentId, onClose }: { documentId: string; onClose: () => void }) => (
    <div data-testid="reader">
      <span data-testid="reader-doc">{documentId}</span>
      <button type="button" onClick={onClose}>
        fermer
      </button>
    </div>
  ),
}));

// Accueil du lecteur stubé (le vrai composant fetch les stats du pack).
vi.mock("../LibraryBrowseWelcome", () => ({
  LibraryBrowseWelcome: ({ onOpenArticle }: { onOpenArticle: (id: string) => void }) => (
    <div data-testid="browse-welcome">
      <button type="button" onClick={() => onOpenArticle("doc-recent")}>
        ouvrir-récent
      </button>
    </div>
  ),
}));

import { LibraryBrowseTab } from "../LibraryBrowseTab";

afterEach(() => cleanup());

describe("LibraryBrowseTab", () => {
  it("affiche le sommaire ; clic sur une feuille ouvre le lecteur sur l'article", () => {
    const { getByText, getByTestId, queryByTestId } = render(<LibraryBrowseTab jurisdictionId="FR" />);
    // Sommaire monté : racine + feuille visibles.
    expect(getByText("Titre Ier")).toBeTruthy();
    expect(getByText("Article L1234-1")).toBeTruthy();
    // Aucun lecteur tant qu'aucune feuille n'est cliquée.
    expect(queryByTestId("reader")).toBeNull();

    fireEvent.click(getByText("Article L1234-1"));
    expect(getByTestId("reader-doc").textContent).toBe("doc-leaf");
  });

  it("sans sélection : panneau d'accueil ; un récent cliqué ouvre le lecteur", () => {
    const { getByText, getByTestId, queryByTestId } = render(<LibraryBrowseTab jurisdictionId="FR" />);
    expect(getByTestId("browse-welcome")).toBeTruthy();

    fireEvent.click(getByText("ouvrir-récent"));
    expect(getByTestId("reader-doc").textContent).toBe("doc-recent");
    expect(queryByTestId("browse-welcome")).toBeNull();
  });
});
