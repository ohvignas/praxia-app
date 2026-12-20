import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AffairesKanban } from "../AffairesKanban";

vi.mock("@/lib/api/cases", async () => {
  const actual = await vi.importActual<typeof import("@/lib/api/cases")>("@/lib/api/cases");
  return { ...actual, updateCaseWorkflowStatus: vi.fn() };
});

import { updateCaseWorkflowStatus } from "@/lib/api/cases";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("AffairesKanban", () => {
  it("affiche une erreur et resynchronise si moveAffaire échoue", async () => {
    vi.mocked(updateCaseWorkflowStatus).mockRejectedValue(new Error("boom"));
    const onStatusChanged = vi.fn();
    render(
      <MemoryRouter>
        <AffairesKanban
          affaires={[
            { id: "a1", reference: "REF-1", matter: "Litige", workflow_status: "intake", created_at: "2026-01-01T00:00:00.000Z" },
          ]}
          onStatusChanged={onStatusChanged}
        />
      </MemoryRouter>,
    );
    const columns = screen.getAllByRole("heading", { level: 2 });
    const target = columns[1]!.closest("div.flex.flex-col.rounded-xl") as HTMLElement;
    fireEvent.drop(target, { dataTransfer: { getData: () => "a1" } });
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe("La modification n'a pas été enregistrée. Réessayez.");
    // La carte reste dans son étape d'origine (première colonne).
    const origin = columns[0]!.closest("div.flex.flex-col.rounded-xl") as HTMLElement;
    expect(origin.textContent).toContain("REF-1");
    expect(target.textContent).not.toContain("REF-1");
    await waitFor(() => expect(onStatusChanged).toHaveBeenCalledTimes(1));
  });

  it("changer d'étape au clavier sans glisser", async () => {
    vi.mocked(updateCaseWorkflowStatus).mockResolvedValue(undefined as never);
    render(
      <MemoryRouter>
        <AffairesKanban
          affaires={[
            { id: "62d41734", reference: "AFF-2026-0002", matter: "Litige", workflow_status: "intake", created_at: "2026-01-01T00:00:00.000Z" },
          ]}
        />
      </MemoryRouter>,
    );
    const trigger = screen.getByRole("button", { name: "Changer l'étape de AFF-2026-0002" });
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Audience" }));
    await waitFor(() => expect(updateCaseWorkflowStatus).toHaveBeenCalledWith("62d41734", "hearing"));
  });

  it("UX-21 : chaque bouton « Changer l'étape » nomme son affaire ; UX-2 : le lien de l'affaire fait au moins 24 px", () => {
    render(
      <MemoryRouter>
        <AffairesKanban
          affaires={[
            { id: "a1", reference: "AFF-2026-0001", matter: "Dossier client", workflow_status: "intake", created_at: "2026-01-01T00:00:00.000Z" },
            { id: "a2", reference: "AFF-2026-0002", matter: "Dossier client", workflow_status: "intake", created_at: "2026-01-01T00:00:00.000Z" },
          ]}
        />
      </MemoryRouter>,
    );
    expect(screen.getByRole("button", { name: "Changer l'étape de AFF-2026-0001" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Changer l'étape de AFF-2026-0002" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Changer d'étape" })).toBeNull();
    // 13 px de texte + 2 x 4 px de marge intérieure : cible de 24 px minimum (WCAG 2.5.8).
    for (const link of screen.getAllByRole("link", { name: "Dossier client" })) {
      expect(link.className).toMatch(/\bpy-1\b/);
    }
  });

  it("texte de colonne vide lisible", () => {
    render(
      <MemoryRouter>
        <AffairesKanban affaires={[]} />
      </MemoryRouter>,
    );
    const empty = screen.getAllByText("Déposez une affaire ici")[0]!;
    expect(empty.className).not.toContain("text-muted-foreground/70");
  });

  it("passer en « Clôturée » ouvre le dialogue de clôture avant d'enregistrer", async () => {
    vi.mocked(updateCaseWorkflowStatus).mockResolvedValue(undefined as never);
    render(
      <MemoryRouter>
        <AffairesKanban
          affaires={[
            { id: "a9", reference: "AFF-9", matter: "Litige", workflow_status: "active", created_at: "2026-01-01T00:00:00.000Z" },
          ]}
        />
      </MemoryRouter>,
    );
    fireEvent.keyDown(screen.getByRole("button", { name: "Changer l'étape de AFF-9" }), { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: "Clôturée" }));
    expect(updateCaseWorkflowStatus).not.toHaveBeenCalled();
    fireEvent.change(await screen.findByLabelText("Motif de clôture"), { target: { value: "Jugement rendu" } });
    fireEvent.change(screen.getByLabelText("Conserver le dossier jusqu'au"), { target: { value: "2031-11-14" } });
    fireEvent.click(screen.getByRole("button", { name: "Clôturer l'affaire" }));
    await waitFor(() =>
      expect(updateCaseWorkflowStatus).toHaveBeenCalledWith("a9", "closed", {
        closure_reason: "Jugement rendu",
        retain_until: "2031-11-14",
      }),
    );
  });
});
