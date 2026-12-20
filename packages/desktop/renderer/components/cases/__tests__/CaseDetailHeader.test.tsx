import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { CaseDetailHeader, headerMetaParts, caseTitle } from "../CaseDetailHeader";
import type { CaseFixture } from "@/lib/fixtures/cases";
import * as api from "@/lib/api/cases";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

// Stub network calls surfaced by child components.
vi.mock("@/lib/api/cases", async () => {
  const actual = await vi.importActual<typeof api>("@/lib/api/cases");
  return { ...actual, updateCase: vi.fn(), deleteCase: vi.fn() };
});

const CASE: CaseFixture = {
  id: "c1",
  client: "SCI",
  initials: "SL",
  tone: "primary",
  ref: "2024/0190",
  matter: "Contentieux",
  pieces: 1,
  updated: "i",
  title: "SCI Les Tilleuls",
  jurisdiction: "FR",
};

function renderHeader() {
  return render(
    <MemoryRouter initialEntries={["/cases/c1"]}>
      <Routes>
        <Route path="/cases/:id" element={<CaseDetailHeader case_={CASE} />} />
        <Route path="/cases/:id/assistant" element={<div>ASSISTANT PAGE</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

describe("CaseDetailHeader actions", () => {
  it("opens the edit dialog on Modifier", () => {
    const { getByText, getByLabelText } = renderHeader();
    fireEvent.click(getByText("Modifier"));
    expect(getByLabelText("Modifier l'affaire")).toBeTruthy();
  });

  it("ouvre « Rédiger depuis un modèle » depuis le menu Options de l'affaire", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("pas de serveur en test"));
    const { getByLabelText, getByText, findByRole } = renderHeader();
    fireEvent.click(getByLabelText("Options de l'affaire"));
    fireEvent.click(getByText("Rédiger depuis un modèle"));
    expect(await findByRole("dialog", { name: "Rédiger depuis un modèle" })).toBeTruthy();
  });

  it("C-1 : Modifier depuis l'en-tête ne vide pas l'avocat adverse", async () => {
    const spy = vi.mocked(api.updateCase).mockResolvedValue({
      id: "c1", reference: "2024/0190", client_name: "SCI", matter: "Contentieux",
      sensitivity: "medium", jurisdiction_id: "FR", created_at: "2026-01-01", pieces_count: 1,
    });
    const { getByText, getByLabelText } = render(
      <MemoryRouter initialEntries={["/cases/c1"]}>
        <Routes>
          <Route
            path="/cases/:id"
            element={<CaseDetailHeader case_={{ ...CASE, opposing_party: "Adv SAS", court: "TJ Paris", opposing_counsel: "Me Durand" }} />}
          />
        </Routes>
      </MemoryRouter>,
    );
    fireEvent.click(getByText("Modifier"));
    expect((getByLabelText("Avocat adverse (optionnel)") as HTMLInputElement).value).toBe("Me Durand");
    fireEvent.click(getByText("Enregistrer"));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    const body = spy.mock.calls[0]![1];
    expect(body).not.toHaveProperty("opposing_counsel");
    expect(body).not.toHaveProperty("opposing_party");
    expect(body).not.toHaveProperty("court");
  });

  it("navigates to the assistant tab on Ouvrir l'assistant", () => {
    const { getByRole, getByText } = renderHeader();
    fireEvent.click(getByRole("button", { name: "Ouvrir l'assistant" }));
    expect(getByText("ASSISTANT PAGE")).toBeTruthy();
  });
});

describe("CaseDetailHeader layout", () => {
  it("pas de séparateur orphelin", () => {
    expect(headerMetaParts({ ref: "AFF-2026-0002", matter: "" })).toEqual(["AFF-2026-0002"]);
  });

  it("garde référence, matière et juridiction non vides", () => {
    expect(headerMetaParts({ ref: "R", matter: "M", court: "TJ Lyon" })).toEqual(["R", "M", "TJ Lyon"]);
    expect(headerMetaParts({ ref: "R", matter: "M", court: null })).toEqual(["R", "M"]);
  });

  it("titre avec partie adverse", () => {
    expect(caseTitle({ client: "Durand, Marc", opposingParty: "Ateliers Rhône-Mécanique SAS" })).toBe(
      "Durand, Marc c. Ateliers Rhône-Mécanique SAS",
    );
  });

  it("titre : le client seul sans partie adverse", () => {
    expect(caseTitle({ client: "Durand, Marc", opposingParty: null })).toBe("Durand, Marc");
    expect(caseTitle({ client: "Durand, Marc" })).toBe("Durand, Marc");
  });

  it("matière sur une ligne avec titre complet au survol", () => {
    const longMatter = "Contentieux commercial très long ".repeat(8).trim();
    const { getByText } = render(
      <MemoryRouter initialEntries={["/cases/c1"]}>
        <Routes>
          <Route path="/cases/:id" element={<CaseDetailHeader case_={{ ...CASE, matter: longMatter }} />} />
        </Routes>
      </MemoryRouter>,
    );
    const m = getByText(longMatter);
    expect(m.className).toContain("line-clamp-1");
    expect(m.getAttribute("title")).toBe(longMatter);
  });

  it("onglets dans l'ordre DESIGN §7", () => {
    const { getAllByRole } = renderHeader();
    const links = getAllByRole("link", { name: /Vue d'ensemble|Pièces|Notes|Conclusions|Temps & honoraires|Assistant|Conformité/ });
    expect(links.map((l) => l.textContent?.replace(/\d+$/, ""))).toEqual([
      "Vue d'ensemble",
      "Pièces",
      "Notes",
      "Conclusions",
      "Temps & honoraires",
      "Assistant",
      "Conformité",
    ]);
  });
});
