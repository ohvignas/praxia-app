import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, cleanup, fireEvent } from "@testing-library/react";

// ── Mocks lourds ─────────────────────────────────────────────────────────────

// Recherche : pilotée par une variable mutable (hits) pour chaque cas.
let searchHits: { id: string; documentId?: string | null; title: string; citation: string; text: string; notice?: string }[] = [];
let searchError: string | null = null;
let searchLoading = false;
let searchNotice: string | null = null;
let searchRetryable = false;
let searchSubscribe = false;
const retrySpy = vi.fn();
const searchSpy = vi.fn();
vi.mock("@/hooks/useLegalLibrarySearch", () => ({
  useLegalLibrarySearch: (...args: unknown[]) => {
    searchSpy(...args);
    return { hits: searchHits, loading: searchLoading, error: searchError, notice: searchNotice, retryable: searchRetryable, subscribe: searchSubscribe, retry: retrySpy };
  },
}));

// Récents : recordSearch/recordArticle espionnés, listes pilotées.
const recordSearch = vi.fn();
const recordArticle = vi.fn();
let recents = { searches: [] as string[], articles: [] as { id: string; title: string; citation: string }[] };
vi.mock("@/hooks/useRecents", () => ({
  useRecents: () => ({ ...recents, recordSearch, recordArticle }),
}));

// En-tête stats : stub léger (le vrai composant fetch les stats du pack).
vi.mock("../LibraryStatsHeader", () => ({
  LibraryStatsHeader: ({ jurisdictionId }: { jurisdictionId: string }) => (
    <div data-testid="stats-header">{jurisdictionId}</div>
  ),
}));

// Lecteur : stub léger qui expose documentId + bouton de fermeture.
vi.mock("../LibraryReader", () => ({
  LibraryReader: ({ documentId, onClose }: { documentId: string; onClose: () => void }) => (
    <div data-testid="reader">
      <span data-testid="reader-doc">{documentId}</span>
      <button type="button" onClick={onClose}>
        fermer-lecteur
      </button>
    </div>
  ),
}));

import { LibrarySearchTab } from "../LibrarySearchTab";

afterEach(() => cleanup());
beforeEach(() => {
  searchHits = [];
  searchLoading = false;
  recents = { searches: [], articles: [] };
  searchSpy.mockClear();
  recordSearch.mockClear();
  recordArticle.mockClear();
});

describe("LibrarySearchTab", () => {
  it("query vide → affiche recherches récentes + articles consultés", () => {
    recents = {
      searches: ["bail commercial"],
      articles: [{ id: "doc-9", title: "Résiliation du bail", citation: "Code de commerce · L145-9" }],
    };
    const { getByText } = render(<LibrarySearchTab jurisdictionId="FR" />);
    expect(getByText("bail commercial")).toBeTruthy();
    expect(getByText("Résiliation du bail")).toBeTruthy();
  });

  it("clic sur une recherche récente relance la recherche (remplit l'input)", () => {
    recents = { searches: ["divorce"], articles: [] };
    const { getByText, getByLabelText } = render(<LibrarySearchTab jurisdictionId="FR" />);
    fireEvent.click(getByText("divorce"));
    const input = getByLabelText("Rechercher dans la bibliothèque") as HTMLInputElement;
    expect(input.value).toBe("divorce");
    // recordSearch est appelé lors de la (re)soumission d'une recherche récente.
    expect(recordSearch).toHaveBeenCalledWith("divorce");
  });

  it("≥2 caractères → liste de résultats, clic enregistre l'article + ouvre le lecteur", () => {
    searchHits = [
      {
        id: "chunk-1",
        documentId: "doc-42",
        title: "Bail commercial — résiliation",
        citation: "Code de commerce · L145-9",
        text: "extrait…",
      },
    ];
    const { getByLabelText, getByText, getByTestId } = render(<LibrarySearchTab jurisdictionId="FR" />);
    fireEvent.change(getByLabelText("Rechercher dans la bibliothèque"), { target: { value: "bail" } });

    const hit = getByText("Bail commercial — résiliation");
    fireEvent.click(hit);

    // L'article est enregistré (id du document, pas du chunk).
    expect(recordArticle).toHaveBeenCalledWith(
      expect.objectContaining({ id: "doc-42", title: "Bail commercial — résiliation" }),
    );
    // Le lecteur s'ouvre sur le document.
    expect(getByTestId("reader-doc").textContent).toBe("doc-42");

    // Fermeture du lecteur → retour à la liste.
    fireEvent.click(getByText("fermer-lecteur"));
    expect(getByText("Bail commercial — résiliation")).toBeTruthy();
  });

  it("en ligne : pas de statistiques, un mot sur l'envoi sans nom, et le message du backend à la place de « Aucun résultat »", () => {
    searchHits = [];
    searchError = "La recherche juridique en ligne est suspendue : le paiement de l'abonnement Praxia est en retard.";
    try {
      const { queryByTestId, getByText, getByLabelText, getByRole, queryByText } = render(<LibrarySearchTab jurisdictionId="FR" online />);
      expect(queryByTestId("stats-header")).toBeNull();
      expect(getByText(/sans nom\s+ni donnée personnelle/)).toBeTruthy();
      fireEvent.change(getByLabelText(/Rechercher/), { target: { value: "préavis" } });
      expect(getByRole("alert").textContent).toContain("le paiement de l'abonnement Praxia est en retard");
      expect(queryByText("Aucun résultat.")).toBeNull();
      // En ligne, ni type de source ni titre de code ne partent vers le backend.
      const last = searchSpy.mock.calls.at(-1)!;
      expect(last[2]).toEqual([]);
      expect((last[3] as { codeTitle: string }).codeTitle).toBe("");
    } finally {
      searchError = null;
    }
  });

  it("panne passagère : le message et un bouton Réessayer qui relance la recherche", () => {
    searchError = "Recherche non effectuée : la bibliothèque juridique est momentanément indisponible. Réessayez dans quelques instants.";
    searchRetryable = true;
    try {
      const { getByLabelText, getByRole, queryByText } = render(<LibrarySearchTab jurisdictionId="FR" online />);
      fireEvent.change(getByLabelText(/Rechercher/), { target: { value: "préavis" } });
      expect(getByRole("alert").textContent).toContain("Recherche non effectuée");
      expect(queryByText("Aucun résultat.")).toBeNull();
      fireEvent.click(getByRole("button", { name: "Réessayer" }));
      expect(retrySpy).toHaveBeenCalledTimes(1);
    } finally {
      searchError = null;
      searchRetryable = false;
    }
  });

  it("offre gratuite : la phrase et un bouton qui ouvre la page d'abonnement du portail", () => {
    searchError = "Votre compte est en offre gratuite : la bibliothèque juridique demande un abonnement.";
    searchSubscribe = true;
    const openPortal = vi.fn(() => Promise.resolve({ opened: true as const }));
    (window as unknown as { praxia?: unknown }).praxia = { openPortal };
    try {
      const { getByLabelText, getByRole, queryByRole } = render(<LibrarySearchTab jurisdictionId="FR" online />);
      fireEvent.change(getByLabelText(/Rechercher/), { target: { value: "préavis" } });
      expect(getByRole("alert").textContent).toContain("Votre compte est en offre gratuite : la bibliothèque juridique demande un abonnement.");
      expect(queryByRole("button", { name: "Réessayer" })).toBeNull();
      fireEvent.click(getByRole("button", { name: "Voir les abonnements" }));
      expect(openPortal).toHaveBeenCalledWith("/#tarifs");
    } finally {
      searchError = null;
      searchSubscribe = false;
      delete (window as unknown as { praxia?: unknown }).praxia;
    }
  });

  it("refus avant l'envoi : le motif, sans bouton Réessayer", () => {
    searchError = "Cette recherche n'a pas été envoyée : elle contient un nom ou une donnée personnelle.";
    try {
      const { getByLabelText, getByRole, queryByRole } = render(<LibrarySearchTab jurisdictionId="FR" online />);
      fireEvent.change(getByLabelText(/Rechercher/), { target: { value: "Dupont" } });
      expect(getByRole("alert").textContent).toContain("n'a pas été envoyée");
      expect(queryByRole("button", { name: "Réessayer" })).toBeNull();
    } finally {
      searchError = null;
    }
  });

  it("un nom retiré avant l'envoi est annoncé au-dessus des résultats", () => {
    searchHits = [{ id: "h1", documentId: "d1", title: "Article 1", citation: "Code civil, art. 1", text: "…" }];
    searchNotice = "Un nom propre ou une donnée personnelle a été retiré de votre recherche avant l'envoi. La recherche a porté sur : « arrêt ».";
    try {
      const { getByLabelText, getByRole, getByText } = render(<LibrarySearchTab jurisdictionId="FR" online />);
      fireEvent.change(getByLabelText(/Rechercher/), { target: { value: "arrêt Blanco" } });
      expect(getByRole("status").textContent).toContain("La recherche a porté sur : « arrêt »");
      expect(getByText("Article 1")).toBeTruthy();
    } finally {
      searchNotice = null;
      searchHits = [];
    }
  });

  it("Enter dans la barre enregistre la recherche dans les récents", () => {
    const { getByLabelText } = render(<LibrarySearchTab jurisdictionId="FR" />);
    const input = getByLabelText("Rechercher dans la bibliothèque");
    fireEvent.change(input, { target: { value: "bail commercial" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(recordSearch).toHaveBeenCalledWith("bail commercial");
  });

  it("Enter avec moins de 2 caractères n'enregistre rien", () => {
    const { getByLabelText } = render(<LibrarySearchTab jurisdictionId="FR" />);
    const input = getByLabelText("Rechercher dans la bibliothèque");
    fireEvent.change(input, { target: { value: "b" } });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(recordSearch).not.toHaveBeenCalled();
  });

  it("en-tête stats visible à l'accueil, masqué pendant une recherche active", () => {
    const { getByLabelText, queryByTestId } = render(<LibrarySearchTab jurisdictionId="FR" />);
    expect(queryByTestId("stats-header")).toBeTruthy();
    fireEvent.change(getByLabelText("Rechercher dans la bibliothèque"), { target: { value: "bail" } });
    expect(queryByTestId("stats-header")).toBeNull();
  });

  it("en-tête stats masqué quand le lecteur est ouvert", () => {
    recents = {
      searches: [],
      articles: [{ id: "doc-7", title: "Licenciement économique", citation: "Code du travail · L1233-3" }],
    };
    const { getByText, queryByTestId } = render(<LibrarySearchTab jurisdictionId="FR" />);
    fireEvent.click(getByText("Licenciement économique"));
    expect(queryByTestId("stats-header")).toBeNull();
  });

  it("ouverture d'un article récent ouvre le lecteur sur cet article", () => {
    recents = {
      searches: [],
      articles: [{ id: "doc-7", title: "Licenciement économique", citation: "Code du travail · L1233-3" }],
    };
    const { getByText, getByTestId } = render(<LibrarySearchTab jurisdictionId="FR" />);
    fireEvent.click(getByText("Licenciement économique"));
    expect(getByTestId("reader-doc").textContent).toBe("doc-7");
  });

  describe("ouverture d'un article depuis une référence (initialArticle)", () => {
    it("pré-remplit la recherche et ouvre le lecteur sur l'article correspondant", () => {
      searchHits = [
        { id: "A", title: "Article L145-8", citation: "Code de commerce · Article L145-8", text: "" },
        { id: "B", title: "Article L145-9", citation: "Code de commerce · Article L145-9", text: "" },
      ];
      const { getByTestId } = render(<LibrarySearchTab jurisdictionId="FR" initialArticle="Code de commerce L145-9" />);
      expect(searchSpy).toHaveBeenCalledWith("FR", "Code de commerce L145-9", expect.anything(), expect.anything(), "local");
      expect(getByTestId("reader-doc").textContent).toBe("B");
    });

    it("version abrogée en tête des résultats : le lecteur s'ouvre sur la version en vigueur", () => {
      searchHits = [
        { id: "OLD", title: "Article L145-9", citation: "Code de commerce · Article L145-9 (abrogé à compter du 1 janvier 2020)", text: "", notice: "Version abrogée" },
        { id: "CUR", title: "Article L145-9", citation: "Code de commerce · Article L145-9", text: "" },
      ];
      const { getByTestId } = render(<LibrarySearchTab jurisdictionId="FR" initialArticle="Code de commerce L145-9" />);
      expect(getByTestId("reader-doc").textContent).toBe("CUR");
    });

    it.each([
      ["mention seule", { citation: "Code civil, art. 1240", notice: "Version abrogée" }],
      ["modifiée", { citation: "Code civil, art. 1240 (modifié le 2016-10-01)" }],
      ["périmée", { citation: "Code civil, art. 1240 (périmé)" }],
      ["abrogée à une date passée", { citation: "Code civil, art. 1240 (abrogé à compter du 2016-10-01)" }],
    ])("ancienne version en tête (%s) : celle en vigueur passe devant, fin déjà datée comprise", (_cas, old) => {
      const inForce = { id: "CUR", title: "Article 1240", citation: "Code civil, art. 1240 (abrogé à compter du 2222-02-22)", text: "", notice: "abrogation prévue le 2222-02-22" };
      searchHits = [{ id: "OLD", title: "Article 1240", text: "", ...old }, inForce];
      const { getByTestId } = render(<LibrarySearchTab jurisdictionId="FR" online initialArticle="article 1240 du Code civil" />);
      expect(getByTestId("reader-doc").textContent).toBe("CUR");
    });

    it("sans mention d'état passe avant une fin déjà datée", () => {
      searchHits = [
        { id: "END", title: "Article 1240", citation: "Code civil, art. 1240 (abrogé à compter du 2222-02-22)", text: "" },
        { id: "CUR", title: "Article 1240", citation: "Code civil, art. 1240", text: "" },
      ];
      const { getByTestId } = render(<LibrarySearchTab jurisdictionId="FR" online initialArticle="article 1240 du Code civil" />);
      expect(getByTestId("reader-doc").textContent).toBe("CUR");
    });

    it("l'avocat tape une autre recherche avant la réponse : rien ne s'ouvre tout seul", () => {
      searchLoading = true;
      const ui = () => <LibrarySearchTab jurisdictionId="FR" online initialArticle="article 1240 du Code civil" />;
      const { getByLabelText, queryByTestId, rerender } = render(ui());
      fireEvent.change(getByLabelText("Rechercher dans la bibliothèque"), { target: { value: "responsabilité" } });
      searchLoading = false;
      searchHits = [{ id: "CUR", title: "Article 1240", citation: "Code civil, art. 1240", text: "" }];
      rerender(ui());
      expect(queryByTestId("reader")).toBeNull();
    });

    it.each([
      ["modifiée", { citation: "Code civil, art. 1240 (modifié le 2016-10-01)" }],
      ["modifiée, dans la mention", { citation: "Code civil, art. 1240", notice: "version modifiée le 2016-10-01" }],
      ["abrogée", { citation: "Code civil, art. 1240 (abrogé à compter du 2016-10-01)", notice: "abrogé le 2016-10-01" }],
      ["annulée", { citation: "Code civil, art. 1240 (annulé le 2016-10-01)" }],
    ])("seule une version %s existe : rien ne s'ouvre, la liste reste et l'écran le dit", (_cas, hit) => {
      searchHits = [{ id: "OLD", title: "Article 1240 ancien", text: "", ...hit }];
      const { queryByTestId, getByRole, getByText } = render(
        <LibrarySearchTab jurisdictionId="FR" online initialArticle="article 1240 du Code civil" />,
      );
      expect(queryByTestId("reader")).toBeNull();
      expect(getByRole("status").textContent).toMatch(/L'article 1240 du Code civil n'a pas été trouvé dans sa version en vigueur.*pas ouverte d'office\.$/);
      fireEvent.click(getByText("Article 1240 ancien"));
      expect(queryByTestId("reader-doc")?.textContent).toBe("OLD");
    });

    it("avertissement général du serveur (« Préversion ») : l'article s'ouvre", () => {
      searchHits = [{ id: "CUR", title: "Article 1240", citation: "Code civil, art. 1240", text: "", notice: "Préversion : vérifier la source officielle (Légifrance)." }];
      const { getByTestId } = render(<LibrarySearchTab jurisdictionId="FR" online initialArticle="article 1240 du Code civil" />);
      expect(getByTestId("reader-doc").textContent).toBe("CUR");
    });

    it("aucun article correspondant : la liste des résultats reste affichée", () => {
      searchHits = [{ id: "A", title: "Article L145-8", citation: "Code de commerce · Article L145-8", text: "" }];
      const { queryByTestId, getByLabelText } = render(
        <LibrarySearchTab jurisdictionId="FR" initialArticle="Code de commerce L145-9" />,
      );
      expect(queryByTestId("reader")).toBeNull();
      expect((getByLabelText("Rechercher dans la bibliothèque") as HTMLInputElement).value).toBe("Code de commerce L145-9");
    });

    it.each([
      ["le numéro n'existe que dans un autre code", "article L2123-1 du Code du travail", "Code de la santé publique, art. L2123-1"],
      ["un numéro voisin seulement", "article L1234-1 du Code du travail", "Code du travail, art. L1234-10"],
      ["le même numéro sans son suffixe", "article 289 A du Code général des impôts", "Code général des impôts, CGI., art. 289"],
    ])("%s : rien ne s'ouvre, l'écran dit que l'article manque", (_cas, wanted, citation) => {
      searchHits = [{ id: "X", title: citation, citation, text: "" }];
      const { queryByTestId, getByRole, getAllByText } = render(
        <LibrarySearchTab jurisdictionId="FR" online initialArticle={wanted} />,
      );
      expect(queryByTestId("reader")).toBeNull();
      expect(getByRole("status").textContent).toMatch(/n'a pas été trouvé.*d'autres textes/);
      expect(getAllByText(citation).length).toBeGreaterThan(0);
    });

    it("aucun résultat : l'écran nomme l'article introuvable ; une autre recherche efface le message", () => {
      const { getByRole, queryByRole, getByLabelText } = render(
        <LibrarySearchTab jurisdictionId="FR" online initialArticle="article L9999-99 du Code du travail" />,
      );
      expect(getByRole("status").textContent).toContain("L'article L9999-99 du Code du travail n'a pas été trouvé");
      fireEvent.change(getByLabelText("Rechercher dans la bibliothèque"), { target: { value: "préavis" } });
      expect(queryByRole("status")).toBeNull();
    });

    it("panne de la recherche : le message de panne, jamais « pas trouvé »", () => {
      searchError = "Recherche non effectuée.";
      try {
        const { getByRole, queryByRole } = render(
          <LibrarySearchTab jurisdictionId="FR" online initialArticle="article L1234-1 du Code du travail" />,
        );
        expect(getByRole("alert").textContent).toContain("Recherche non effectuée");
        expect(queryByRole("status")).toBeNull();
      } finally {
        searchError = null;
      }
    });

    it("recherche en cours : « pas trouvé » n'apparaît qu'après la réponse", () => {
      searchLoading = true;
      const ui = <LibrarySearchTab jurisdictionId="FR" online initialArticle="article L9999-99 du Code du travail" />;
      const { queryByRole, getByRole, rerender } = render(ui);
      expect(queryByRole("status")).toBeNull();
      searchLoading = false;
      rerender(<LibrarySearchTab jurisdictionId="FR" online initialArticle="article L9999-99 du Code du travail" />);
      expect(getByRole("status").textContent).toContain("n'a pas été trouvé");
    });

    it.each([
      ["dans la citation", { citation: "Code civil, art. 1103 (version à venir au 2099-03-01)" }],
      ["dans la mention", { citation: "Code civil, art. 1103", notice: "version à venir : entrée en vigueur le 2099-03-01" }],
    ])("seule une version à venir existe (%s) : rien ne s'ouvre, l'écran le dit", (_cas, hit) => {
      searchHits = [{ id: "FUT", title: "Article 1103", text: "", ...hit }];
      const { queryByTestId, getByRole } = render(
        <LibrarySearchTab jurisdictionId="FR" online initialArticle="article 1103 du Code civil" />,
      );
      expect(queryByTestId("reader")).toBeNull();
      expect(getByRole("status").textContent).toContain("n'a été trouvé que dans une version à venir");
    });

    it("le document est ouvert par son identifiant, pas par celui de l'extrait", () => {
      searchHits = [{ id: "chunk-1", documentId: "doc-1", title: "Article L1234-1", citation: "Code du travail, art. L1234-1", text: "" }];
      const { getByTestId, queryByRole } = render(
        <LibrarySearchTab jurisdictionId="FR" initialArticle="article L1234-1 du Code du travail" />,
      );
      expect(getByTestId("reader-doc").textContent).toBe("doc-1");
      expect(queryByRole("status")).toBeNull();
    });

    it("lecteur fermé : il ne se rouvre pas tout seul", () => {
      searchHits = [{ id: "B", title: "Article L145-9", citation: "Code de commerce · Article L145-9", text: "" }];
      const ui = () => <LibrarySearchTab jurisdictionId="FR" initialArticle="Code de commerce L145-9" />;
      const { getByText, queryByTestId, rerender } = render(ui());
      fireEvent.click(getByText("fermer-lecteur"));
      expect(queryByTestId("reader")).toBeNull();
      // Même recherche relancée (« Réessayer ») : nouvelle liste, même article.
      searchHits = searchHits.map((h) => ({ ...h }));
      rerender(ui());
      expect(queryByTestId("reader")).toBeNull();
    });
  });
});
