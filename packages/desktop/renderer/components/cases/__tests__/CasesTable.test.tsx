import { describe, it, expect, afterEach } from "vitest";
import { render, fireEvent, cleanup, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { Clock } from "lucide-react";
import { CasesTable } from "../CasesTable";
import type { CaseFixture } from "@/lib/fixtures/cases";

const CASE: CaseFixture = {
  id: "c1", client: "SCI Les Tilleuls", initials: "SL", tone: "primary",
  ref: "2024/0190", matter: "Contentieux fiscal", pieces: 3,
  status: { tone: "muted", icon: Clock, label: "—" }, updated: "il y a 1h",
};

afterEach(cleanup);

describe("CasesTable", () => {
  it("does NOT render a hardcoded 'Particulier' client type", () => {
    const { queryByText } = render(
      <MemoryRouter><CasesTable cases={[CASE]} /></MemoryRouter>,
    );
    expect(queryByText("Particulier")).toBeNull();
  });

  it("shows the workflow étape as a StatusBadge", () => {
    const { getByText } = render(
      <MemoryRouter>
        <CasesTable cases={[{ ...CASE, workflow_status: "hearing" }]} />
      </MemoryRouter>,
    );
    expect(getByText("Audience")).toBeTruthy();
  });

  it("opens the actions menu and the edit dialog from a row", () => {
    const { getAllByLabelText, getByLabelText, getByText } = render(
      <MemoryRouter><CasesTable cases={[CASE]} /></MemoryRouter>,
    );
    fireEvent.click(getAllByLabelText("Options de l'affaire")[0]!);
    fireEvent.click(getByText("Modifier"));
    expect(getByLabelText("Modifier l'affaire")).toBeTruthy();
  });

  it("C-1 : le dialogue Modifier de la liste est prérempli avec l'avocat adverse", () => {
    const { getAllByLabelText, getByLabelText, getByText } = render(
      <MemoryRouter><CasesTable cases={[{ ...CASE, opposing_counsel: "Me Durand" }]} /></MemoryRouter>,
    );
    fireEvent.click(getAllByLabelText("Options de l'affaire")[0]!);
    fireEvent.click(getByText("Modifier"));
    expect((getByLabelText("Avocat adverse (optionnel)") as HTMLInputElement).value).toBe("Me Durand");
  });

  it("le nom du client est un lien clavier vers l'affaire", () => {
    const { getByRole } = render(
      <MemoryRouter>
        <CasesTable cases={[{ ...CASE, id: "62d41734", client: "Durand, Marc", ref: "AFF-2026-0002" }]} />
      </MemoryRouter>,
    );
    expect(getByRole("link", { name: "Durand, Marc" }).getAttribute("href")).toBe("/cases/62d41734");
  });

  it("référence sur une ligne", () => {
    const { getByText } = render(
      <MemoryRouter>
        <CasesTable cases={[{ ...CASE, ref: "AFF-2026-0002" }]} />
      </MemoryRouter>,
    );
    expect(getByText("AFF-2026-0002").className).toContain("whitespace-nowrap");
  });
});

describe("CasesTable — colonne de date", () => {
  it("la date affichée est celle de création : colonne « Créée », plus « Modifié »", () => {
    render(
      <MemoryRouter>
        <CasesTable cases={[]} />
      </MemoryRouter>,
    );
    expect(screen.getByText("Créée")).toBeTruthy();
    expect(screen.queryByText("Modifié")).toBeNull();
  });
});
