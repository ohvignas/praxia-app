import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { ChercherDansDossierStep, ConsulterAffaireStep, LirePieceStep } from "../CaseToolsUI";

vi.mock("@/lib/api/cases", () => ({
  listCaseDocuments: () => Promise.resolve({ data: [{ id: "d1", name: "lettre.txt" }] }),
}));
vi.mock("@/components/agent/PraxiaAgentRuntime", () => ({ useAgentScopeCaseId: () => "c1" }));

beforeEach(cleanup);
const running = { type: "running" };
const done = { type: "complete" };

describe("étapes d'outil en français", () => {
  it("chercher_dans_ce_dossier : jamais le nom d'outil", () => {
    render(<ChercherDansDossierStep args={{ query: "salaire" }} status={running} />);
    expect(screen.getByText("Recherche dans les pièces : « salaire »…")).toBeTruthy();
    expect(screen.queryByText(/chercher_dans_ce_dossier/)).toBeNull();
  });
  it("résultat : nombre de passages et une pastille par pièce", () => {
    const hit = { documentId: "d1", sourceLabel: "lettre.txt", pageRange: "2", snippet: "x" };
    render(
      <MemoryRouter>
        <ChercherDansDossierStep result={{ count: 2, results: [hit, hit] }} status={done} />
      </MemoryRouter>,
    );
    expect(screen.getByText("2 passage(s) trouvé(s)")).toBeTruthy();
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });
  it("consulter_affaire", () => {
    render(<ConsulterAffaireStep status={running} />);
    expect(screen.getByText("Lecture de la fiche de l'affaire…")).toBeTruthy();
    cleanup();
    render(<ConsulterAffaireStep status={done} result={{}} />);
    expect(screen.getByText("Fiche de l'affaire lue")).toBeTruthy();
  });
  it("lire_piece", () => {
    render(<LirePieceStep args={{ piece: "lettre.txt" }} status={running} />);
    expect(screen.getByText("Lecture de la pièce lettre.txt…")).toBeTruthy();
    cleanup();
    render(<LirePieceStep status={done} result={{ found: true, sourceLabel: "lettre.txt", part: 1, partCount: 2 }} />);
    expect(screen.getByText("Pièce lue : lettre.txt (partie 1/2)")).toBeTruthy();
  });
});
