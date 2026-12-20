import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, within, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { CalendarCard } from "../case-detail/overview/CalendarCard";
import type { UseCaseDeadlinesResult } from "@/hooks/useCaseDeadlines";
import type { DeadlineSummary } from "@/lib/api/caseDeadlines";
import { resetAiModelSettingsStore, setAiModelSettingsView } from "@/hooks/useAiModelSettings";
import type { AiModelSettingsView } from "@/lib/api/ai-model-settings";

function aiView(effective: "local" | "online"): AiModelSettingsView {
  return { mode: effective, modelId: "m", models: [], hasKey: true, keyHint: null, consentAt: null, effective };
}

const base: DeadlineSummary = {
  id: "d1",
  cabinet_id: "cab",
  case_id: "c1",
  label: "Plaidoirie",
  due_date: "2026-11-18",
  created_at: "2026-11-01T10:00:00Z",
  kind: "audience",
  source_document_id: null,
  source_excerpt: null,
  done_at: null,
};

function hook(list: DeadlineSummary[]): UseCaseDeadlinesResult & {
  add: ReturnType<typeof vi.fn>;
  update: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
} {
  return {
    deadlines: list,
    loading: false,
    error: null,
    add: vi.fn(() => Promise.resolve()),
    update: vi.fn(() => Promise.resolve()),
    remove: vi.fn(() => Promise.resolve()),
  };
}

const suggestDeadlines = vi.fn();
vi.mock("@/lib/api/caseDeadlines", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/caseDeadlines")>()),
  suggestDeadlines: (caseId: string, signal?: AbortSignal) => suggestDeadlines(caseId, signal) as Promise<unknown>,
}));
vi.mock("@/lib/citations/use-citation-docs", () => ({
  useCitationDocs: () => ({ status: "ready", docs: [{ id: "doc-conv", originalName: "convocation.pdf" }] }),
}));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(2026, 10, 14, 23, 30));
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("pas de serveur en test"))));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  resetAiModelSettingsStore();
});

describe("CalendarCard", () => {
  it("affiche le type et « dans n jours » calculé en jours locaux (23 h 30 la veille : « Demain »)", () => {
    render(<CalendarCard deadlines={hook([base, { ...base, id: "d2", label: "Lendemain", due_date: "2026-11-15", kind: "rdv" }])} />);
    const [first, second] = screen.getAllByRole("listitem");
    expect(within(first as HTMLElement).getByText("Audience")).toBeTruthy();
    expect(within(first as HTMLElement).getByText("dans 4 jours")).toBeTruthy();
    expect(within(second as HTMLElement).getByText("Rendez-vous")).toBeTruthy();
    expect(within(second as HTMLElement).getByText("Demain")).toBeTruthy();
  });

  it("« Fait » : cocher envoie done:true, décocher done:false", () => {
    const h = hook([base, { ...base, id: "d2", label: "Réglée", done_at: "2026-11-13T09:00:00Z" }]);
    render(<CalendarCard deadlines={h} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Marquer « Plaidoirie » comme faite" }));
    expect(h.update).toHaveBeenCalledWith("d1", { done: true });
    const doneBox = screen.getByRole("checkbox", { name: "Marquer « Réglée » comme non faite" }) as HTMLInputElement;
    expect(doneBox.checked).toBe(true);
    fireEvent.click(doneBox);
    expect(h.update).toHaveBeenCalledWith("d2", { done: false });
  });

  it("une échéance faite n'affiche plus « dans n jours »", () => {
    render(<CalendarCard deadlines={hook([{ ...base, done_at: "2026-11-13T09:00:00Z" }])} />);
    expect(screen.queryByText("dans 4 jours")).toBeNull();
  });

  it("ajout avec le type choisi", () => {
    const h = hook([]);
    render(<CalendarCard deadlines={h} />);
    fireEvent.change(screen.getByLabelText("Libellé de l'échéance"), { target: { value: "Audience de jugement" } });
    fireEvent.change(screen.getByLabelText("Date de l'échéance"), { target: { value: "2026-12-01" } });
    const select = screen.getByLabelText("Type de l'échéance") as HTMLSelectElement;
    expect(within(select).getAllByRole("option").map((o) => o.textContent)).toEqual(["Échéance", "Audience", "Rendez-vous"]);
    fireEvent.change(select, { target: { value: "audience" } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter l'échéance" }));
    expect(h.add).toHaveBeenCalledWith("Audience de jugement", "2026-12-01", "audience");
  });

  it("échec de l'enregistrement de « Fait » : message d'erreur annoncé, effacé au succès suivant", async () => {
    const h = hook([base]);
    h.update.mockRejectedValueOnce(new Error("boom"));
    render(<CalendarCard deadlines={h} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Marquer « Plaidoirie » comme faite" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("La modification n'a pas été enregistrée. Réessayez.");
    fireEvent.click(screen.getByRole("checkbox", { name: "Marquer « Plaidoirie » comme faite" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("I-1 : mode en ligne → « Lecture des pièces par le modèle en ligne. » sous le bouton ; rien en local", async () => {
    setAiModelSettingsView(aiView("online"));
    const { unmount } = render(
      <MemoryRouter>
        <CalendarCard deadlines={hook([])} caseId="c1" />
      </MemoryRouter>,
    );
    expect(screen.getByText("Lecture des pièces par le modèle en ligne.")).toBeTruthy();
    unmount();
    setAiModelSettingsView(aiView("local"));
    render(
      <MemoryRouter>
        <CalendarCard deadlines={hook([])} caseId="c1" />
      </MemoryRouter>,
    );
    expect(screen.queryByText("Lecture des pièces par le modèle en ligne.")).toBeNull();
  });

  it("« Proposer depuis les pièces » : absent sans affaire, ouvre la liste, « Ajouter » transmet la source", async () => {
    const h = hook([]);
    const { rerender } = render(<CalendarCard deadlines={h} />);
    expect(screen.queryByRole("button", { name: "Proposer depuis les pièces" })).toBeNull();
    suggestDeadlines.mockResolvedValue({
      data: [
        {
          date: "2027-01-19",
          kind: "audience",
          label: "Audience de jugement",
          documentId: "doc-conv",
          documentName: "convocation.pdf",
          excerpt: "se tiendra le 19 janvier 2027",
        },
      ],
    });
    rerender(
      <MemoryRouter>
        <CalendarCard deadlines={h} caseId="c1" />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Proposer depuis les pièces" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Ajouter « Audience de jugement »/ }));
    await waitFor(() =>
      expect(h.add).toHaveBeenCalledWith("Audience de jugement", "2027-01-19", "audience", {
        source_document_id: "doc-conv",
        source_excerpt: "se tiendra le 19 janvier 2027",
      }),
    );
  });

  it("délai dépassé non fait : « En retard de n jours » ; fait : plus de mention", () => {
    render(
      <CalendarCard
        deadlines={hook([
          { ...base, id: "r", label: "Oubliée", due_date: "2026-11-11" },
          { ...base, id: "f", label: "Passée faite", due_date: "2026-11-10", done_at: "2026-11-10T09:00:00Z" },
        ])}
      />,
    );
    const late = screen.getByText("Oubliée").closest("li") as HTMLElement;
    expect(within(late).getByText("En retard de 3 jours")).toBeTruthy();
    const done = screen.getByText("Passée faite").closest("li") as HTMLElement;
    expect(within(done).queryByText(/En retard/)).toBeNull();
  });

  it("échec de l'ajout : message annoncé, la saisie reste en place", async () => {
    const h = hook([]);
    h.add.mockRejectedValueOnce(new Error("boom"));
    render(<CalendarCard deadlines={h} />);
    fireEvent.change(screen.getByLabelText("Libellé de l'échéance"), { target: { value: "Signification" } });
    fireEvent.change(screen.getByLabelText("Date de l'échéance"), { target: { value: "2026-12-01" } });
    fireEvent.click(screen.getByRole("button", { name: "Ajouter l'échéance" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("L'échéance n'a pas été enregistrée. Vérifiez la saisie et réessayez.");
    expect((screen.getByLabelText("Libellé de l'échéance") as HTMLInputElement).value).toBe("Signification");
    expect((screen.getByLabelText("Date de l'échéance") as HTMLInputElement).value).toBe("2026-12-01");
  });

  it("supprimer demande confirmation : « Annuler » ne supprime rien, « Supprimer » supprime", async () => {
    const h = hook([base]);
    render(<CalendarCard deadlines={h} />);
    fireEvent.click(screen.getByRole("button", { name: "Supprimer l'échéance « Plaidoirie »" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("Supprimer cette échéance ?")).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Annuler" }));
    expect(h.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Supprimer l'échéance « Plaidoirie »" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Supprimer" }));
    await waitFor(() => expect(h.remove).toHaveBeenCalledWith("d1"));
  });

  it("échec de la suppression : message dans le dialogue, l'échéance reste", async () => {
    const h = hook([base]);
    h.remove.mockRejectedValueOnce(new Error("boom"));
    render(<CalendarCard deadlines={h} />);
    fireEvent.click(screen.getByRole("button", { name: "Supprimer l'échéance « Plaidoirie »" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Supprimer" }));
    expect((await screen.findByRole("alert")).textContent).toBe("L'échéance n'a pas été supprimée. Réessayez.");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
