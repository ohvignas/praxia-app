import { describe, it, expect, vi, afterEach } from "vitest";
import { render, cleanup, fireEvent, waitFor, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { LibraryRoute } from "../LibraryRoute";

// Les trois onglets montent des hooks lourds (recherche, sommaire virtualisé,
// runtime agent). On les stub : on teste la COQUILLE à onglets (présence des 3
// onglets, Rechercher actif par défaut, bascule) et la préservation des branches
// pack absent / téléchargement.
vi.mock("@/components/library/LibrarySearchTab", async () => {
  const { useState } = await import("react");
  return {
    LibrarySearchTab: ({ jurisdictionId, online, initialArticle }: { jurisdictionId: string; online?: boolean; initialArticle?: string }) => {
      const [closed, setClosed] = useState(false);
      return (
        <div data-testid="search-tab" data-article={initialArticle ?? ""} data-closed={closed} onClick={() => setClosed(true)}>
          search:{jurisdictionId}{online ? ":en-ligne" : ""}
        </div>
      );
    },
  };
});
vi.mock("@/components/library/LibraryBrowseTab", () => ({
  LibraryBrowseTab: ({ jurisdictionId }: { jurisdictionId: string }) => (
    <div data-testid="browse-tab">browse:{jurisdictionId}</div>
  ),
}));
vi.mock("@/components/library/LibraryAssistantTab", () => ({
  LibraryAssistantTab: ({ jurisdictionId }: { jurisdictionId: string }) => (
    <div data-testid="assistant-tab">assistant:{jurisdictionId}</div>
  ),
}));

// On pilote l'état de téléchargement (modèle/pack) au lieu de l'IPC Electron
// réel (absent en jsdom). Par défaut tout est null — équivalent au comportement
// hors-Electron, donc les tests existants ne changent pas.
const dl = vi.hoisted(() => ({
  state: {
    model: null as { percent: number; etaSec?: number } | null,
    pack: null as { percent: number; phase: string; etaSec?: number } | null,
    packReady: false,
    packError: null as string | null,
    dismissPackError: () => {},
    active: false,
  },
}));
vi.mock("@/hooks/useDownloadProgress", () => ({
  useDownloadProgress: () => dl.state,
  formatEta: (s: number) => `~${Math.round(s)} s`,
}));

/** Réponse /status avec un pack FR installé. */
const STATUS_WITH_FR_PACK = {
  packs: [
    {
      jurisdiction_id: "FR",
      installed: true,
      stale: false,
      freshness: { status: "fresh", sourceId: "legi", checkedAt: "2026-05-20T10:00:00.000Z", ageHours: 1, maxAgeHours: 24, reason: "ok" },
      coverage: {
        label: "Droit français — codes, lois, règlements et jurisprudence",
        canonicalNotice: "Sources officielles Légifrance/Judilibre",
        jurisdictions: ["FR"],
        sourceKinds: ["statute", "regulation", "case_law"],
      },
      pack: { version: "2026.06.04", installedAt: "2026-05-20T10:00:00.000Z" },
    },
  ],
};

/** Réponse /status avec un pack FR installé mais jurisprudence en cours de DL. */
const STATUS_WITH_FR_PACK_CASE_LAW_PENDING = {
  packs: [
    {
      ...STATUS_WITH_FR_PACK.packs[0],
      pendingTiers: ["case_law"],
    },
  ],
};

function renderLibraryRoute() {
  return render(
    <MemoryRouter>
      <LibraryRoute />
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  dl.state = {
    model: null,
    pack: null,
    packReady: false,
    packError: null,
    dismissPackError: () => {},
    active: false,
  };
});

describe("LibraryRoute (coquille à onglets)", () => {
  it("pack installé → 3 onglets, Rechercher actif par défaut", async () => {
    vi.spyOn(global, "fetch").mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/legal-library/status")) {
        return Promise.resolve(
          new Response(JSON.stringify(STATUS_WITH_FR_PACK), { status: 200, headers: { "Content-Type": "application/json" } }),
        );
      }
      return Promise.reject(new TypeError("Failed to fetch"));
    });

    const { findByRole, getByRole, getByTestId, queryByTestId } = renderLibraryRoute();

    // Les 3 onglets sont présents.
    expect(await findByRole("tab", { name: "Rechercher" })).toBeTruthy();
    expect(getByRole("tab", { name: "Parcourir" })).toBeTruthy();
    expect(getByRole("tab", { name: "Assistant" })).toBeTruthy();

    // Rechercher actif par défaut : son contenu est monté, pas les autres.
    expect(getByTestId("search-tab").textContent).toBe("search:FR");
    expect(queryByTestId("browse-tab")).toBeNull();
    expect(queryByTestId("assistant-tab")).toBeNull();

    // Bascule vers Parcourir. Radix Tabs (activation automatique) bascule au
    // focus du déclencheur ; en jsdom le clic ne déplace pas le focus, on le
    // simule explicitement.
    const browseTrigger = getByRole("tab", { name: "Parcourir" });
    browseTrigger.focus();
    fireEvent.focus(browseTrigger);
    await waitFor(() => expect(getByTestId("browse-tab").textContent).toBe("browse:FR"));
  });

  it("bibliothèque en ligne, aucun pack installé → les onglets s'ouvrent ; pas d'onglet « Parcourir » annoncé « bientôt », aucun pack lu", async () => {
    const calls: string[] = [];
    vi.spyOn(global, "fetch").mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      calls.push(url);
      if (url.includes("/legal-library/status")) {
        return Promise.resolve(
          new Response(JSON.stringify({ packs: [], online: ["FR"] }), { status: 200, headers: { "Content-Type": "application/json" } }),
        );
      }
      return Promise.reject(new TypeError("Failed to fetch"));
    });

    const { findByRole, getByRole, getByTestId, queryByTestId, queryByText, queryByRole } = renderLibraryRoute();
    expect(await findByRole("tab", { name: "Rechercher" })).toBeTruthy();
    expect(getByTestId("search-tab").textContent).toBe("search:FR:en-ligne");
    // Ni invitation à installer un pack, ni bandeau de téléchargement.
    expect(queryByText("Bibliothèque juridique indisponible")).toBeNull();

    // Le sommaire n'est pas servi en ligne : pas d'onglet qui ne mènerait qu'à « bientôt disponible ».
    expect(queryByRole("tab", { name: "Parcourir" })).toBeNull();
    expect(getByRole("tab", { name: "Assistant" })).toBeTruthy();
    expect(queryByText(/bientôt disponible/)).toBeNull();
    // Le sommaire du pack local n'est jamais monté ni demandé.
    expect(queryByTestId("browse-tab")).toBeNull();
    expect(calls.some((u) => u.includes("/toc"))).toBe(false);
  });

  it("pack installé ET bibliothèque en ligne → c'est la bibliothèque en ligne qui est utilisée", async () => {
    vi.spyOn(global, "fetch").mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/legal-library/status")) {
        return Promise.resolve(
          new Response(JSON.stringify({ ...STATUS_WITH_FR_PACK, online: ["FR"] }), { status: 200, headers: { "Content-Type": "application/json" } }),
        );
      }
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    const { findByTestId } = renderLibraryRoute();
    expect((await findByTestId("search-tab")).textContent).toBe("search:FR:en-ligne");
  });

  it("les TabsContent inactifs ne prennent aucune place (display:none gagne sur .flex)", async () => {
    vi.spyOn(global, "fetch").mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/legal-library/status")) {
        return Promise.resolve(
          new Response(JSON.stringify(STATUS_WITH_FR_PACK), { status: 200, headers: { "Content-Type": "application/json" } }),
        );
      }
      return Promise.reject(new TypeError("Failed to fetch"));
    });

    const { findByRole, container } = renderLibraryRoute();
    await findByRole("tab", { name: "Rechercher" });

    // Régression : un TabsContent avec `flex` inconditionnel reste en
    // display:flex même porteur de l'attribut `hidden` (les utilitaires auteur
    // battent la règle UA [hidden]) → les onglets inactifs vides réclamaient
    // chacun une part de flex-1 et poussaient le contenu actif vers le bas.
    // Le display flex doit être conditionné à data-state=active.
    const panels = Array.from(container.querySelectorAll('[role="tabpanel"]'));
    expect(panels.length).toBeGreaterThan(0);
    for (const panel of panels) {
      const cls = panel.className;
      expect(cls).toContain("hidden");
      expect(cls).toContain("data-[state=active]:flex");
      expect(cls.split(/\s+/)).not.toContain("flex");
    }
  });

  it("bibliothèque inaccessible : en-tête, recherche désactivée expliquée, aucune promesse d'installation locale, une seule action primaire", async () => {
    vi.spyOn(global, "fetch").mockRejectedValue(new TypeError("Failed to fetch"));
    const { findByText, queryByRole, getByRole, getByText, queryByText } = renderLibraryRoute();

    expect(await findByText("Bibliothèque juridique indisponible")).toBeTruthy();
    // Aucun onglet quand il n'y a pas de bibliothèque.
    expect(queryByRole("tab")).toBeNull();
    expect(getByRole("heading", { level: 1, name: "Bibliothèque" })).toBeTruthy();
    expect((getByRole("searchbox", { name: "Rechercher un article, une décision…" }) as HTMLInputElement).disabled).toBe(true);
    expect(getByText("La recherche s'active dès que la bibliothèque juridique est accessible.")).toBeTruthy();
    expect(
      getByText(
        "La bibliothèque juridique (codes, lois, règlements et jurisprudence française) se consulte en ligne. Elle demande une connexion internet et une licence Praxia active.",
      ),
    ).toBeTruthy();
    expect(queryByText(/s'installe sur votre Mac|sans Internet/)).toBeNull();
    expect(getByRole("button", { name: "Activer ma licence" }).className).toContain("bg-primary");
    expect(getByRole("button", { name: "Gérer la bibliothèque" }).className).not.toContain("bg-primary");
  });

  it("installation en cours → progression + temps restant (pas l'EmptyState)", async () => {
    vi.spyOn(global, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ packs: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    dl.state = { ...dl.state, pack: { percent: 40, phase: "download", etaSec: 90 } };

    const { findByText, queryByText, queryByRole } = renderLibraryRoute();

    expect(await findByText("Téléchargement de la bibliothèque juridique France")).toBeTruthy();
    // Le temps restant est affiché (formatEta mocké → « ~90 s »).
    expect(await findByText(/40 %.*~90 s restant/s)).toBeTruthy();
    // Surtout PAS le message « Aucun pack installé » pendant le téléchargement.
    expect(queryByText("Bibliothèque juridique indisponible")).toBeNull();
    expect(queryByRole("tab")).toBeNull();
  });

  it("pack installé + pendingTiers=['case_law'] → badge « Jurisprudence en cours »", async () => {
    vi.spyOn(global, "fetch").mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/legal-library/status")) {
        return Promise.resolve(
          new Response(JSON.stringify(STATUS_WITH_FR_PACK_CASE_LAW_PENDING), { status: 200, headers: { "Content-Type": "application/json" } }),
        );
      }
      return Promise.reject(new TypeError("Failed to fetch"));
    });

    const { findByText, queryByText } = renderLibraryRoute();

    // Les onglets s'affichent (pack installé).
    await findByText("Rechercher");
    // Le badge de couverture partielle est visible.
    expect(await findByText(/Jurisprudence en cours d'installation/)).toBeTruthy();
    // Le badge n'apparaît PAS quand tous les paliers sont prêts.
    // (Vérifié par le test suivant — ici on s'assure qu'il EST présent.)
    expect(queryByText(/Jurisprudence en cours d'installation/)).not.toBeNull();
  });

  it("pack installé sans pendingTiers → pas de badge jurisprudence", async () => {
    vi.spyOn(global, "fetch").mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/legal-library/status")) {
        return Promise.resolve(
          new Response(JSON.stringify(STATUS_WITH_FR_PACK), { status: 200, headers: { "Content-Type": "application/json" } }),
        );
      }
      return Promise.reject(new TypeError("Failed to fetch"));
    });

    const { findByText, queryByText } = renderLibraryRoute();
    await findByText("Rechercher");
    expect(queryByText(/Jurisprudence en cours d'installation/)).toBeNull();
  });

  it("install terminée → auto-refresh du statut, onglets montés sans refresh manuel", async () => {
    // 1er /status = aucun pack (install pas finie) ; après le refresh = pack FR.
    let statusCalls = 0;
    vi.spyOn(global, "fetch").mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/legal-library/status")) {
        statusCalls += 1;
        const body = statusCalls === 1 ? { packs: [] } : STATUS_WITH_FR_PACK;
        return Promise.resolve(
          new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }),
        );
      }
      return Promise.reject(new TypeError("Failed to fetch"));
    });

    // Installation en cours.
    dl.state = { ...dl.state, pack: { percent: 80, phase: "index" } };
    const { findByText, findByRole, queryByRole, rerender } = renderLibraryRoute();

    // Progression montrée, aucun onglet (statut = packs vides).
    await findByText("Installation de la bibliothèque juridique France");
    expect(queryByRole("tab")).toBeNull();

    // Fin de l'installation : pack repasse à null → l'effet doit re-fetcher le statut.
    dl.state = { ...dl.state, pack: null };
    rerender(
      <MemoryRouter>
        <LibraryRoute />
      </MemoryRouter>,
    );

    // Les onglets apparaissent automatiquement (le statut a été re-fetché).
    expect(await findByRole("tab", { name: "Rechercher" })).toBeTruthy();
    expect(statusCalls).toBeGreaterThanOrEqual(2);
  });

  it("« Parcourir » ouvert puis la bibliothèque passe en ligne : retour sur « Rechercher », jamais un écran vide", async () => {
    let statusCalls = 0;
    vi.spyOn(global, "fetch").mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/legal-library/status")) {
        statusCalls += 1;
        const body = statusCalls === 1 ? STATUS_WITH_FR_PACK : { ...STATUS_WITH_FR_PACK, online: ["FR"] };
        return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
      }
      return Promise.reject(new TypeError("Failed to fetch"));
    });

    // Un niveau de la bibliothèque s'installe encore : la fin de l'installation relit le statut.
    dl.state = { ...dl.state, pack: { percent: 80, phase: "index" } };
    const { findByRole, getByRole, findByTestId, queryByRole, rerender } = renderLibraryRoute();
    const browseTrigger = await findByRole("tab", { name: "Parcourir" });
    browseTrigger.focus();
    fireEvent.focus(browseTrigger);
    await findByTestId("browse-tab");

    dl.state = { ...dl.state, pack: null };
    rerender(
      <MemoryRouter>
        <LibraryRoute />
      </MemoryRouter>,
    );

    expect((await findByTestId("search-tab")).textContent).toBe("search:FR:en-ligne");
    expect(queryByRole("tab", { name: "Parcourir" })).toBeNull();
    expect(getByRole("tab", { name: "Rechercher" }).getAttribute("aria-selected")).toBe("true");
  });

  it("« Parcourir » ouvert, passage en ligne puis retour hors ligne : on reste sur « Rechercher »", async () => {
    let statusCalls = 0;
    vi.spyOn(global, "fetch").mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/legal-library/status")) {
        statusCalls += 1;
        const body = statusCalls === 2 ? { ...STATUS_WITH_FR_PACK, online: ["FR"] } : STATUS_WITH_FR_PACK;
        return Promise.resolve(new Response(JSON.stringify(body), { status: 200, headers: { "Content-Type": "application/json" } }));
      }
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    const rerenderRoute = (rerender: (ui: ReactElement) => void) =>
      rerender(
        <MemoryRouter>
          <LibraryRoute />
        </MemoryRouter>,
      );

    dl.state = { ...dl.state, pack: { percent: 80, phase: "index" } };
    const { findByRole, findByTestId, rerender } = renderLibraryRoute();
    const browseTrigger = await findByRole("tab", { name: "Parcourir" });
    browseTrigger.focus();
    fireEvent.focus(browseTrigger);
    await findByTestId("browse-tab");

    // Fin d'installation : la bibliothèque passe en ligne.
    dl.state = { ...dl.state, pack: null };
    rerenderRoute(rerender);
    expect((await findByTestId("search-tab")).textContent).toBe("search:FR:en-ligne");

    // Une autre installation se termine : la bibliothèque repasse hors ligne.
    dl.state = { ...dl.state, pack: { percent: 50, phase: "index" } };
    rerenderRoute(rerender);
    dl.state = { ...dl.state, pack: null };
    rerenderRoute(rerender);

    const browseAgain = await findByRole("tab", { name: "Parcourir" });
    expect(statusCalls).toBeGreaterThanOrEqual(3);
    expect(browseAgain.getAttribute("aria-selected")).toBe("false");
    expect((await findByRole("tab", { name: "Rechercher" })).getAttribute("aria-selected")).toBe("true");
  });

  it("« ?article=… » (bouton « Ouvrir l'article ») : l'onglet Rechercher reçoit la référence", async () => {
    vi.spyOn(global, "fetch").mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.includes("/legal-library/status")) {
        return Promise.resolve(
          new Response(JSON.stringify(STATUS_WITH_FR_PACK), { status: 200, headers: { "Content-Type": "application/json" } }),
        );
      }
      return Promise.reject(new TypeError("Failed to fetch"));
    });
    const { findByTestId } = render(
      <MemoryRouter initialEntries={[`/library?article=${encodeURIComponent("Code du travail L1235-3")}`]}>
        <LibraryRoute />
      </MemoryRouter>,
    );
    expect((await findByTestId("search-tab")).getAttribute("data-article")).toBe("article L1235-3 du Code du travail");
  });

  describe("« Ouvrir l'article » vers la bibliothèque", () => {
    const statusOnly = () =>
      vi.spyOn(global, "fetch").mockImplementation((input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
        if (url.includes("/legal-library/status")) {
          return Promise.resolve(
            new Response(JSON.stringify(STATUS_WITH_FR_PACK), { status: 200, headers: { "Content-Type": "application/json" } }),
          );
        }
        return Promise.reject(new TypeError("Failed to fetch"));
      });

    function OpenArticleLink() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate(`/library?article=${encodeURIComponent("Code civil 1240")}`)}>
          ouvrir-1240
        </button>
      );
    }

    it("« Parcourir » ouvert : l'arrivée d'un article bascule sur « Rechercher » avec la référence", async () => {
      statusOnly();
      const { findByRole, findByTestId, getByText } = render(
        <MemoryRouter initialEntries={["/library"]}>
          <OpenArticleLink />
          <LibraryRoute />
        </MemoryRouter>,
      );
      const browseTrigger = await findByRole("tab", { name: "Parcourir" });
      browseTrigger.focus();
      fireEvent.focus(browseTrigger);
      await findByTestId("browse-tab");
      fireEvent.click(getByText("ouvrir-1240"));
      await waitFor(() => expect((screen.getByRole("tab", { name: "Rechercher" })).getAttribute("aria-selected")).toBe("true"));
      expect((await findByTestId("search-tab")).getAttribute("data-article")).toBe("article 1240 du Code civil");
    });

    it("même article demandé de nouveau après fermeture du lecteur : il se rouvre, et l'onglet revient sur « Rechercher »", async () => {
      statusOnly();
      const { findByRole, findByTestId, getByText, getByTestId } = render(
        <MemoryRouter initialEntries={["/library"]}>
          <OpenArticleLink />
          <LibraryRoute />
        </MemoryRouter>,
      );
      await findByTestId("search-tab");
      fireEvent.click(getByText("ouvrir-1240"));
      await waitFor(() => expect(getByTestId("search-tab").getAttribute("data-article")).toBe("article 1240 du Code civil"));
      fireEvent.click(getByTestId("search-tab"));
      expect(getByTestId("search-tab").getAttribute("data-closed")).toBe("true");
      fireEvent.click(getByText("ouvrir-1240"));
      await waitFor(() => expect(getByTestId("search-tab").getAttribute("data-closed")).toBe("false"));

      const assistant = await findByRole("tab", { name: "Assistant" });
      assistant.focus();
      fireEvent.focus(assistant);
      await findByTestId("assistant-tab");
      fireEvent.click(getByText("ouvrir-1240"));
      await waitFor(() => expect(screen.getByRole("tab", { name: "Rechercher" }).getAttribute("aria-selected")).toBe("true"));
    });

    it("adresse forgée (texte libre, nom) : aucune référence transmise à la recherche", async () => {
      statusOnly();
      const { findByTestId } = render(
        <MemoryRouter initialEntries={[`/library?article=${encodeURIComponent("l'emploi du salarié Martin art. L1235-3")}`]}>
          <LibraryRoute />
        </MemoryRouter>,
      );
      expect((await findByTestId("search-tab")).getAttribute("data-article")).toBe("");
    });
  });
});
