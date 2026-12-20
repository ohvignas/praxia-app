import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AgendaRoute } from "../AgendaRoute";
import type { AgendaDeadline } from "@/lib/api/caseDeadlines";

vi.mock("@/lib/api/caseDeadlines", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/caseDeadlines")>("@/lib/api/caseDeadlines");
  return { ...actual, listAgenda: vi.fn(), listOverdue: vi.fn() };
});
import { listAgenda, listOverdue } from "@/lib/api/caseDeadlines";

const row = (o: Partial<AgendaDeadline> & Pick<AgendaDeadline, "id" | "label" | "due_date">): AgendaDeadline => ({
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

function renderAgenda() {
  return render(
    <MemoryRouter>
      <AgendaRoute />
    </MemoryRouter>,
  );
}

// Samedi 14 novembre 2026, 10 h : « cette semaine » finit dimanche 15, la semaine suivante va du 16 au 22.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 14, 10, 0));
  vi.mocked(listAgenda).mockReset();
  vi.mocked(listOverdue).mockReset().mockResolvedValue({ data: [] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("AgendaRoute", () => {
  it("demande l'agenda d'aujourd'hui à aujourd'hui + 365 jours", async () => {
    vi.mocked(listAgenda).mockResolvedValue({ data: [] });
    renderAgenda();
    await screen.findByText("Aucune échéance à venir. Ajoutez-en depuis la vue d'ensemble d'une affaire.");
    expect(listAgenda).toHaveBeenCalledWith("2026-11-14", "2027-11-14");
  });

  it("groupe : Cette semaine, Semaine prochaine, puis par mois capitalisé", async () => {
    vi.mocked(listAgenda).mockResolvedValue({
      data: [
        row({ id: "d1", label: "Dépôt des conclusions", due_date: "2026-11-15" }),
        row({ id: "d2", label: "Plaidoirie", due_date: "2026-11-18", kind: "audience" }),
        row({ id: "d3", label: "Rendez-vous client", due_date: "2026-12-10", kind: "rdv" }),
      ],
    });
    renderAgenda();
    const headings = (await screen.findAllByRole("heading", { level: 2 })).map((h) => h.textContent);
    expect(headings).toEqual(["Cette semaine", "Semaine prochaine", "Décembre 2026"]);
  });

  it("ligne : date longue, « dans n jours », type, libellé et lien vers l'affaire", async () => {
    vi.mocked(listAgenda).mockResolvedValue({
      data: [row({ id: "d2", label: "Plaidoirie", due_date: "2026-11-18", kind: "audience" })],
    });
    renderAgenda();
    const item = (await screen.findByText("Plaidoirie")).closest("li") as HTMLElement;
    expect(within(item).getByText("mercredi 18 novembre 2026")).toBeTruthy();
    expect(within(item).getByText("dans 4 jours")).toBeTruthy();
    expect(within(item).getByText("Audience")).toBeTruthy();
    const link = within(item).getByRole("link", { name: /AFF-2026-0003/ });
    expect(link.getAttribute("href")).toBe("/cases/case-3");
  });

  it("Demain et Aujourd'hui", async () => {
    vi.mocked(listAgenda).mockResolvedValue({
      data: [
        row({ id: "a", label: "Aujourd'hui même", due_date: "2026-11-14" }),
        row({ id: "b", label: "Le lendemain", due_date: "2026-11-15" }),
      ],
    });
    renderAgenda();
    const a = (await screen.findByText("Aujourd'hui même")).closest("li") as HTMLElement;
    const b = screen.getByText("Le lendemain").closest("li") as HTMLElement;
    expect(within(a).getByText("Aujourd'hui")).toBeTruthy();
    expect(within(b).getByText("Demain")).toBeTruthy();
  });

  it("les échéances faites sont masquées, « Afficher les échéances faites » les montre avec « Fait »", async () => {
    vi.mocked(listAgenda).mockResolvedValue({
      data: [
        row({ id: "a", label: "À faire", due_date: "2026-11-16" }),
        row({ id: "b", label: "Déjà réglée", due_date: "2026-11-17", done_at: "2026-11-13T09:00:00Z" }),
      ],
    });
    renderAgenda();
    await screen.findByText("À faire");
    expect(screen.queryByText("Déjà réglée")).toBeNull();
    fireEvent.click(screen.getByRole("checkbox", { name: "Afficher les échéances faites" }));
    const done = screen.getByText("Déjà réglée").closest("li") as HTMLElement;
    expect(within(done).getByText("Fait")).toBeTruthy();
  });

  it("erreur de chargement annoncée, sans faux état vide", async () => {
    vi.mocked(listAgenda).mockRejectedValue(new Error("boom"));
    renderAgenda();
    const status = await screen.findByRole("alert");
    expect(status.textContent).toContain("Impossible de charger l'agenda");
    expect(screen.queryByText(/Aucune échéance à venir/)).toBeNull();
  });

  it("délai dépassé et non fait : groupe « En retard » en tête, même sans « Afficher les échéances faites »", async () => {
    vi.mocked(listOverdue).mockResolvedValue({
      data: [row({ id: "old", label: "Appel oublié", due_date: "2025-01-10" }), row({ id: "y", label: "Hier", due_date: "2026-11-13" })],
    });
    vi.mocked(listAgenda).mockResolvedValue({ data: [row({ id: "d1", label: "Dépôt", due_date: "2026-11-15" })] });
    renderAgenda();
    const headings = (await screen.findAllByRole("heading", { level: 2 })).map((h) => h.textContent);
    expect(headings).toEqual(["En retard", "Cette semaine"]);
    expect(listOverdue).toHaveBeenCalledWith("2026-11-14");
    const old = screen.getByText("Appel oublié").closest("li") as HTMLElement;
    expect(within(old).getByText(/^En retard de \d+ jours$/)).toBeTruthy();
    const hier = screen.getByText("Hier").closest("li") as HTMLElement;
    expect(within(hier).getByText("En retard depuis hier")).toBeTruthy();
    expect(screen.queryByText(/Aucune échéance à venir/)).toBeNull();
  });

  it("description : retards compris, jamais « à partir d'aujourd'hui »", async () => {
    vi.mocked(listAgenda).mockResolvedValue({ data: [] });
    renderAgenda();
    await screen.findByText(/Aucune échéance à venir/);
    expect(screen.getByText("Les échéances de toutes vos affaires : les délais dépassés non faits, puis l'année à venir.")).toBeTruthy();
    expect(screen.queryByText(/à partir d'aujourd'hui/)).toBeNull();
  });

  it("délai en retard d'une affaire clôturée : gardé, avec la mention « affaire clôturée »", async () => {
    vi.mocked(listOverdue).mockResolvedValue({
      data: [
        row({ id: "c", label: "Délai d'appel", due_date: "2026-06-01", case_closed_at: "2026-07-01T10:00:00Z" }),
        row({ id: "o", label: "Relance client", due_date: "2026-11-02" }),
      ],
    });
    vi.mocked(listAgenda).mockResolvedValue({ data: [] });
    renderAgenda();
    const closed = (await screen.findByText("Délai d'appel")).closest("li") as HTMLElement;
    expect(within(closed).getByText("affaire clôturée")).toBeTruthy();
    const open = screen.getByText("Relance client").closest("li") as HTMLElement;
    expect(within(open).queryByText("affaire clôturée")).toBeNull();
  });

  it("échec du seul chargement de l'agenda à venir : erreur annoncée, les retards ne sont pas montrés seuls", async () => {
    vi.mocked(listOverdue).mockResolvedValue({ data: [row({ id: "old", label: "Appel oublié", due_date: "2025-01-10" })] });
    vi.mocked(listAgenda).mockRejectedValue(new Error("boom"));
    renderAgenda();
    const status = await screen.findByRole("alert");
    expect(status.textContent).toContain("Impossible de charger l'agenda");
    expect(screen.queryByText("Appel oublié")).toBeNull();
    expect(screen.queryByRole("heading", { name: "En retard" })).toBeNull();
  });

  it("échec du chargement des délais en retard : erreur annoncée, jamais un agenda qui les tairait", async () => {
    vi.mocked(listOverdue).mockRejectedValue(new Error("boom"));
    vi.mocked(listAgenda).mockResolvedValue({ data: [row({ id: "d1", label: "Dépôt", due_date: "2026-11-15" })] });
    renderAgenda();
    const status = await screen.findByRole("alert");
    expect(status.textContent).toContain("Impossible de charger l'agenda");
    expect(screen.queryByText("Dépôt")).toBeNull();
  });
});
