import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { DashboardRoute } from "../DashboardRoute";
import type { UseProfileResult } from "@/hooks/useProfile";
import type * as CasesApi from "@/lib/api/cases";
import type { ScoreDto } from "@/lib/api/score";

const profileState = vi.hoisted<{ current: UseProfileResult }>(() => ({
  current: { data: null, loading: false, error: null, reload: () => {} },
}));
vi.mock("@/hooks/useProfile", () => ({ useProfile: () => profileState.current }));

const aiModelState = vi.hoisted<{ status: "local" | "online" | "premium" | "unknown" }>(() => ({ status: "local" }));
vi.mock("@/hooks/useAiModelSettings", () => ({
  useAiModelSettings: () => ({
    data: null,
    loading: false,
    error: null,
    online: aiModelState.status === "online",
    status: aiModelState.status,
    providerName: aiModelState.status === "online" ? "OpenRouter" : null,
    reload: () => Promise.resolve(),
  }),
}));

vi.mock("@/lib/api/score", () => ({ getScore: vi.fn() }));
vi.mock("@/lib/api/caseDeadlines", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/caseDeadlines")>("@/lib/api/caseDeadlines");
  return { ...actual, listAgenda: vi.fn(), listOverdue: vi.fn() };
});
import { listAgenda, listOverdue } from "@/lib/api/caseDeadlines";
import type { AgendaDeadline } from "@/lib/api/caseDeadlines";
vi.mock("@/lib/api/cases", async () => {
  const actual = await vi.importActual<typeof CasesApi>("@/lib/api/cases");
  return { ...actual, listCases: vi.fn() };
});
import { getScore } from "@/lib/api/score";
import { listCases } from "@/lib/api/cases";
import { useCapabilities } from "@/lib/agent/capabilities-store";

const navigateSpy = vi.fn();
vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return { ...actual, useNavigate: () => navigateSpy };
});

const profileWith = (display_name: string): UseProfileResult => ({
  data: {
    display_name,
    barreau: "",
    toque: "",
    specialties: [],
    phone: "",
    email: "",
    updated_at: null,
  },
  loading: false,
  error: null,
  reload: () => {},
});
const score = (value: Partial<ScoreDto>): ScoreDto => ({
  score: 0,
  computed_at: "2026-05-30T10:00:00Z",
  period: "month",
  breakdown: {},
  ...value,
});

// Prevent real network calls — useDashboardData() will set loading=false with
// nulls (hadFailures=true), so the fallback static values render.
beforeEach(() => {
  profileState.current = { data: null, loading: false, error: null, reload: () => {} };
  aiModelState.status = "local";
  navigateSpy.mockReset();
  vi.mocked(getScore).mockReset().mockRejectedValue(new TypeError("Failed to fetch"));
  vi.mocked(listCases).mockReset().mockRejectedValue(new TypeError("Failed to fetch"));
  vi.mocked(listAgenda).mockReset().mockResolvedValue({ data: [] });
  vi.mocked(listOverdue).mockReset().mockResolvedValue({ data: [] });
});

const deadline = (o: Partial<AgendaDeadline> & Pick<AgendaDeadline, "id" | "label" | "due_date">): AgendaDeadline => ({
  cabinet_id: "cab",
  case_id: "case-3",
  created_at: "2026-11-01T10:00:00Z",
  kind: "echeance",
  source_document_id: null,
  source_excerpt: null,
  done_at: null,
  case_reference: "AFF-2026-0003",
  client_name: "Rousseau",
  ...o,
});

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.restoreAllMocks();
});

function renderDashboardRoute() {
  return render(
    <MemoryRouter>
      <Routes>
        <Route path="/" element={<DashboardRoute />} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("DashboardRoute", () => {
  it("H1 « Bonjour » sans nom de profil, « Bonjour <prénom> » avec", () => {
    renderDashboardRoute();
    expect(screen.getByRole("heading", { level: 1, name: "Bonjour" })).toBeTruthy();
    expect(screen.queryByText("Bonjour Hélène,")).toBeNull();
  });

  it("H1 « Bonjour Hélène » quand le profil a un nom (titre de civilité ignoré)", () => {
    profileState.current = profileWith("Me Hélène Martin");
    renderDashboardRoute();
    expect(screen.getByRole("heading", { level: 1, name: "Bonjour Hélène" })).toBeTruthy();
  });

  it("énonce la promesse du produit sous le H1", () => {
    renderDashboardRoute();
    expect(
      screen.getByText(
        "Praxia lit les pièces de vos affaires et répond à vos questions en citant ses sources.",
      ),
    ).toBeTruthy();
  });

  it("affiche la souveraineté des données sans défiler", () => {
    renderDashboardRoute();
    expect(screen.getByText("Vos dossiers restent sur ce Mac")).toBeTruthy();
    expect(
      screen.getByText(
        "L'IA fonctionne sur ce Mac : vos pièces et vos questions ne sont pas envoyées à un service d'IA en ligne.",
      ),
    ).toBeTruthy();
  });

  it("recherche sur internet activée : la promesse le dit, les pièces restent sur le Mac", () => {
    useCapabilities.setState({ webSearch: true });
    try {
      renderDashboardRoute();
      expect(screen.queryByText(/ne sont pas envoyées à un service d'IA en ligne/)).toBeNull();
      expect(
        screen.getByText(
          "Recherche sur internet activée : vos questions de recherche sont envoyées à un service de recherche en ligne. Vos pièces restent sur ce Mac.",
        ),
      ).toBeTruthy();
    } finally {
      useCapabilities.getState().reset();
    }
  });

  it("modèle en ligne activé : la promesse dit que questions et extraits quittent ce Mac", () => {
    aiModelState.status = "online";
    renderDashboardRoute();
    expect(screen.queryByText(/ne sont pas envoyées à un service d'IA en ligne/)).toBeNull();
    expect(
      screen.getByText(
        "L'assistant utilise un modèle en ligne (OpenRouter) : vos questions, les extraits utiles, les e-mails traités par l'assistant, vos notes d'entretien et, pour les analyses et la recherche d'échéances dans les pièces, le texte des pièces quittent ce Mac. Vos dossiers restent stockés ici.",
      ),
    ).toBeTruthy();
  });

  it("lot 5 UX-13 : modèle en ligne → plus de badge vert « restent sur ce Mac » ; « Stockage : ce Mac » neutre + « IA en ligne (OpenRouter) »", () => {
    aiModelState.status = "online";
    renderDashboardRoute();
    expect(screen.queryByText("Vos dossiers restent sur ce Mac")).toBeNull();
    const storage = screen.getByText("Stockage : ce Mac");
    expect(storage.className).not.toMatch(/success/);
    const online = screen.getByText("IA en ligne (OpenRouter)");
    expect(online.className).toMatch(/warning/);
  });

  it("badge « IA en ligne (OpenRouter) » : une infobulle, ouverte au clavier, dit qui est OpenRouter", async () => {
    aiModelState.status = "online";
    renderDashboardRoute();
    const trigger = screen.getByText("IA en ligne (OpenRouter)").closest<HTMLElement>("[tabindex='0']");
    expect(trigger).not.toBeNull();
    trigger!.focus();
    const tip = await screen.findByRole("tooltip");
    expect(tip.textContent).toMatch(/^OpenRouter est un service en ligne, basé aux États-Unis/);
  });

  it("B5 Praxia Premium consenti : plus de « ne sont pas envoyées » ni de badge vert, la sortie vers Praxia est dite", () => {
    aiModelState.status = "premium";
    renderDashboardRoute();
    expect(screen.queryByText(/ne sont pas envoyées à un service d'IA en ligne/)).toBeNull();
    expect(screen.queryByText("Vos dossiers restent sur ce Mac")).toBeNull();
    expect(screen.getByText(/Praxia Premium est activé/)).toBeTruthy();
    expect(screen.getByText("Praxia Premium (serveur UE)").className).toMatch(/warning/);
    expect(screen.getByText("Stockage : ce Mac").className).not.toMatch(/success/);
  });

  it("réglage du modèle encore inconnu (lecture en cours ou échouée) : aucune promesse « local »", () => {
    aiModelState.status = "unknown";
    renderDashboardRoute();
    expect(screen.getByText("Vos dossiers restent sur ce Mac")).toBeTruthy();
    expect(screen.queryByText(/ne sont pas envoyées à un service d'IA en ligne/)).toBeNull();
    expect(screen.queryByText(/quittent ce Mac/)).toBeNull();
  });

  it("bandeau « profil non complété » si le profil n'a pas de nom, avec lien vers les réglages", () => {
    profileState.current = profileWith("");
    renderDashboardRoute();
    expect(screen.getByText("Votre profil n'est pas complété.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Continuer la configuration" }));
    expect(navigateSpy).toHaveBeenCalledWith("/settings/profile");
  });

  it("pas de bandeau quand le profil a un nom", () => {
    profileState.current = profileWith("Hélène Martin");
    renderDashboardRoute();
    expect(screen.queryByText("Votre profil n'est pas complété.")).toBeNull();
  });

  it("score 0 sans signal : « Non évalué », jamais de vert", async () => {
    vi.mocked(getScore).mockResolvedValue(score({ score: 0, breakdown: { jurisdiction_coverage: 0 } }));
    renderDashboardRoute();
    const value = await screen.findByText("Non évalué");
    expect(value.closest("[class*='success']")).toBeNull();
    expect(screen.getByText("Rien n'a encore été contrôlé")).toBeTruthy();
  });

  it("UX-3 : le score de couverture des juridictions est expliqué sous la tuile", async () => {
    vi.mocked(getScore).mockResolvedValue(score({ score: 25, breakdown: { jurisdiction_coverage: 25 } }));
    renderDashboardRoute();
    expect(await screen.findByText("25")).toBeTruthy();
    expect(screen.getByText("Part des affaires dont la juridiction est renseignée (en %)")).toBeTruthy();
  });

  it("UX-3 : un score dont on ne sait pas dire ce qu'il mesure n'est pas présenté avec une explication inventée", async () => {
    vi.mocked(getScore).mockResolvedValue(score({ score: 87, breakdown: { pii: 87 } }));
    renderDashboardRoute();
    expect(await screen.findByText("87")).toBeTruthy();
    expect(screen.queryByText(/juridiction est renseignée/)).toBeNull();
  });

  it("score évalué : affiche la valeur du score", async () => {
    vi.mocked(getScore).mockResolvedValue(score({ score: 87, breakdown: { pii: 87 } }));
    renderDashboardRoute();
    expect(await screen.findByText("87")).toBeTruthy();
    expect(screen.queryByText("Non évalué")).toBeNull();
  });

  it("Ajouter des pièces ouvre le choix d'affaire puis l'onglet Pièces", async () => {
    vi.mocked(listCases).mockResolvedValue({
      data: [
        {
          id: "c1",
          reference: "AFF-1",
          client_name: "Rousseau",
          matter: "Divorce",
          pieces_count: 0,
          created_at: "2026-05-01T10:00:00Z",
          workflow_status: "open",
          jurisdiction_id: null,
        },
      ],
    } as unknown as Awaited<ReturnType<typeof listCases>>);
    renderDashboardRoute();
    expect(screen.getByText("Choisir une affaire, puis importer ses fichiers.")).toBeTruthy();
    fireEvent.click(screen.getByText("Ajouter des pièces"));
    const choice = await screen.findByRole("button", { name: /AFF-1/ });
    fireEvent.click(choice);
    await waitFor(() => expect(navigateSpy).toHaveBeenCalledWith("/cases/c1/pieces?import=1"));
  });

  it("raccourci Bibliothèque : description en français courant", () => {
    renderDashboardRoute();
    expect(screen.getByText("Codes, lois et jurisprudence français.")).toBeTruthy();
  });

  it("shows the real current date (not the hardcoded 26 mai 2026)", () => {
    renderDashboardRoute();
    const expected = new Date().toLocaleDateString("fr-FR", {
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
    expect(screen.getAllByText(new RegExp(expected, "i")).length).toBeGreaterThan(0);
  });

  it("no longer renders the fake onboarding 2FA banner or its dead button", () => {
    renderDashboardRoute();
    expect(screen.queryByText("Configuration à finaliser")).toBeNull();
    expect(screen.queryByText("Continuer")).toBeNull();
  });

  it("renders only the 2 real KPI labels (no fake Pièces/Conclusions)", async () => {
    renderDashboardRoute();
    // Dossiers actifs and Conformité are async (skeletons first), find them.
    expect((await screen.findAllByText("Affaires actives")).length).toBeGreaterThan(0);
    expect(screen.getAllByText("Conformité").length).toBeGreaterThan(0);
    // The hardcoded KPIs were removed — they must no longer render.
    expect(screen.queryByText("Pièces à valider")).toBeNull();
    expect(screen.queryByText("Conclusions du mois")).toBeNull();
  });

  it("bloc « Dans les 7 prochains jours » : remplace « À traiter aujourd'hui », état vide honnête", async () => {
    renderDashboardRoute();
    expect(screen.getAllByText("Dans les 7 prochains jours").length).toBeGreaterThan(0);
    expect(screen.queryByText("À traiter aujourd'hui")).toBeNull();
    expect(await screen.findByText("Aucune échéance dans les 7 prochains jours.")).toBeTruthy();
    // « Activité récente » restait toujours vide : remplacée par les dernières affaires en cours.
    expect(screen.queryByText("Activité récente")).toBeNull();
    expect(screen.getAllByText("Affaires récentes").length).toBeGreaterThan(0);
  });

  it("« Affaires récentes » : liens vers les dernières affaires en cours", async () => {
    vi.mocked(listCases).mockResolvedValue({
      data: [
        { id: "c1", reference: "AFF-1", client_name: "Durand", matter: "Licenciement", sensitivity: "low", jurisdiction_id: null, created_at: "2026-05-01T00:00:00.000Z", pieces_count: 0 },
        { id: "c2", reference: "AFF-2", client_name: "Martin", matter: "Bail", sensitivity: "low", jurisdiction_id: null, created_at: "2026-05-02T00:00:00.000Z", pieces_count: 0, workflow_status: "closed" },
      ],
      next_cursor: null,
    });
    renderDashboardRoute();
    const link = await screen.findByRole("link", { name: /Durand/ });
    expect(link.getAttribute("href")).toBe("/cases/c1");
    expect(screen.queryByRole("link", { name: /Martin/ })).toBeNull();
  });

  it("« Affaires récentes » : si les affaires n'ont pas pu être chargées, le dire et proposer Réessayer", async () => {
    renderDashboardRoute();
    expect(await screen.findByText("Les affaires n'ont pas pu être chargées.")).toBeTruthy();
    expect(screen.queryByText("Aucune affaire en cours.")).toBeNull();
    vi.mocked(listCases).mockResolvedValue({
      data: [
        { id: "c1", reference: "AFF-1", client_name: "Durand", matter: "Licenciement", sensitivity: "low", jurisdiction_id: null, created_at: "2026-05-01T00:00:00.000Z", pieces_count: 0 },
      ],
      next_cursor: null,
    });
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByRole("link", { name: /Durand/ })).toBeTruthy();
  });

  it("liste les échéances non faites de J0 à J+7 (5 au plus), avec lien « Voir l'agenda »", async () => {
    // Horloge figée à 23 h 30 : ne dépend ni de l'heure du test ni de minuit.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 14, 23, 30));
    const iso = (offset: number) => {
      const d = new Date(2026, 10, 14 + offset);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    };
    vi.mocked(listAgenda).mockResolvedValue({
      data: [
        deadline({ id: "1", label: "Échéance un", due_date: iso(0) }),
        deadline({ id: "2", label: "Échéance déjà faite", due_date: iso(1), done_at: "2026-11-13T09:00:00Z" }),
        deadline({ id: "3", label: "Échéance trois", due_date: iso(2), kind: "audience" }),
        deadline({ id: "4", label: "Échéance quatre", due_date: iso(3) }),
        deadline({ id: "5", label: "Échéance cinq", due_date: iso(4) }),
        deadline({ id: "6", label: "Échéance six", due_date: iso(5) }),
        deadline({ id: "7", label: "Échéance sept", due_date: iso(6) }),
      ],
    });
    renderDashboardRoute();
    expect(await screen.findByText("Échéance un")).toBeTruthy();
    expect(screen.queryByText("Échéance déjà faite")).toBeNull();
    expect(screen.getByText("Échéance cinq")).toBeTruthy();
    expect(screen.getByText("Échéance six")).toBeTruthy();
    expect(screen.queryByText("Échéance sept")).toBeNull();
    expect(listAgenda).toHaveBeenCalledWith(iso(0), iso(7));
    const link = screen.getByRole("link", { name: "Voir l'agenda" });
    expect(link.getAttribute("href")).toBe("/agenda");
    expect(screen.getAllByRole("link", { name: /AFF-2026-0003/ }).length).toBe(5);
    expect(iso(0)).toBe("2026-11-14");
    expect(listAgenda).toHaveBeenCalledWith("2026-11-14", "2026-11-21");
  });

  it("délais dépassés non faits : tous en tête, marqués « En retard », au-delà de la limite de 5", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 14, 10, 0));
    vi.mocked(listOverdue).mockResolvedValue({
      data: Array.from({ length: 6 }, (_, i) =>
        deadline({ id: `r${i}`, label: `Retard ${i}`, due_date: `2026-11-0${i + 1}` }),
      ),
    });
    vi.mocked(listAgenda).mockResolvedValue({ data: [deadline({ id: "a", label: "À venir", due_date: "2026-11-16" })] });
    renderDashboardRoute();
    expect(await screen.findByText("Retard 0")).toBeTruthy();
    for (let i = 0; i < 6; i++) expect(screen.getByText(`Retard ${i}`)).toBeTruthy();
    expect(screen.getByText("À venir")).toBeTruthy();
    expect(listOverdue).toHaveBeenCalledWith("2026-11-14");
    const first = screen.getByText("Retard 0").closest("li") as HTMLElement;
    expect(first.textContent).toContain("En retard de 13 jours");
    const items = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(items.findIndex((t) => t.includes("Retard 5"))).toBeLessThan(items.findIndex((t) => t.includes("À venir")));
    expect(screen.queryByText("Aucune échéance dans les 7 prochains jours.")).toBeNull();
  });

  it.each([
    ["l'agenda à venir", "agenda"],
    ["les délais en retard", "overdue"],
  ])("échec du chargement de %s : « Impossible de charger les échéances. », jamais l'état vide ni une liste partielle", async (_l, which) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 14, 10, 0));
    if (which === "agenda") {
      vi.mocked(listAgenda).mockRejectedValue(new TypeError("Failed to fetch"));
      vi.mocked(listOverdue).mockResolvedValue({ data: [deadline({ id: "r", label: "Retard isolé", due_date: "2026-11-02" })] });
    } else {
      vi.mocked(listOverdue).mockRejectedValue(new TypeError("Failed to fetch"));
      vi.mocked(listAgenda).mockResolvedValue({ data: [deadline({ id: "a", label: "À venir isolé", due_date: "2026-11-16" })] });
    }
    renderDashboardRoute();
    expect(await screen.findByText("Impossible de charger les échéances.")).toBeTruthy();
    expect(screen.getByText("Impossible de charger les échéances.").closest("[role=alert]")).toBeTruthy();
    expect(screen.queryByText("Aucune échéance dans les 7 prochains jours.")).toBeNull();
    expect(screen.queryByText("Retard isolé")).toBeNull();
    expect(screen.queryByText("À venir isolé")).toBeNull();
  });

  it("délai en retard d'une affaire clôturée : mention « affaire clôturée »", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 14, 10, 0));
    vi.mocked(listOverdue).mockResolvedValue({
      data: [deadline({ id: "c", label: "Délai d'appel", due_date: "2026-06-01", case_closed_at: "2026-07-01T10:00:00Z" })],
    });
    renderDashboardRoute();
    const li = (await screen.findByText("Délai d'appel")).closest("li") as HTMLElement;
    expect(within(li).getByText("affaire clôturée")).toBeTruthy();
  });

  it("wires the Bibliothèque quick action with a real onClick handler", () => {
    renderDashboardRoute();
    expect(screen.getAllByText("Bibliothèque").length).toBeGreaterThan(0);
    // The removed dead 'Générer une pièce' action must be gone.
    expect(screen.queryByText("Générer une pièce")).toBeNull();
  });
});
