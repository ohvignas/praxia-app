import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { CasePickerDialog } from "../CasePickerDialog";
import type { UseCasesResult } from "@/hooks/useCases";
import type { CaseFixture } from "@/lib/fixtures/cases";

const casesState = vi.hoisted<{ current: UseCasesResult }>(() => ({
  current: { data: [], loading: false, error: null, reload: () => {} },
}));
vi.mock("@/hooks/useCases", () => ({ useCases: () => casesState.current }));
vi.mock("@/components/cases/NewCaseDialog", () => ({
  NewCaseDialog: ({ open }: { open: boolean }) => (open ? <div>Formulaire nouvelle affaire</div> : null),
}));

const CASE = {
  id: "c1",
  ref: "AFF-1",
  client: "Dupont, Marie",
  matter: "Divorce",
} as unknown as CaseFixture;

function renderPicker(props?: { onPick?: (id: string) => void; onClose?: () => void }) {
  return render(
    <MemoryRouter>
      <CasePickerDialog open onClose={props?.onClose ?? (() => {})} onPick={props?.onPick ?? (() => {})} />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  casesState.current = { data: [CASE], loading: false, error: null, reload: () => {} };
});
afterEach(cleanup);

describe("CasePickerDialog", () => {
  it("ne rend rien quand il est fermé", () => {
    render(
      <MemoryRouter>
        <CasePickerDialog open={false} onClose={() => {}} onPick={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("liste les affaires et renvoie l'identifiant choisi", () => {
    const onPick = vi.fn();
    renderPicker({ onPick });
    fireEvent.click(screen.getByRole("button", { name: /AFF-1/ }));
    expect(onPick).toHaveBeenCalledWith("c1");
  });

  it("sans affaire : « Créez d'abord une affaire. » et ouverture du formulaire existant", () => {
    casesState.current = { data: [], loading: false, error: null, reload: () => {} };
    renderPicker();
    expect(screen.getByText("Créez d'abord une affaire.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Nouvelle affaire" }));
    expect(screen.getByText("Formulaire nouvelle affaire")).toBeTruthy();
  });

  it("erreur de chargement : message d'erreur et Réessayer, jamais « Créez d'abord »", () => {
    const reload = vi.fn();
    casesState.current = { data: [], loading: false, error: new Error("x"), reload };
    renderPicker();
    expect(screen.getByText("Impossible de charger les affaires.")).toBeTruthy();
    expect(screen.queryByText("Créez d'abord une affaire.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(reload).toHaveBeenCalled();
  });

  it("limite la ligne client · objet à 2 lignes et garde le texte complet en title", () => {
    renderPicker();
    const line = screen.getByText(/Dupont, Marie · Divorce/);
    expect(line.className).toContain("line-clamp-2");
    expect(line.getAttribute("title")).toBe("Dupont, Marie · Divorce");
  });
});
