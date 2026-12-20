import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { StrictMode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { DeadlineSuggestion } from "@/lib/api/caseDeadlines";
import { DeadlineSuggestions } from "../DeadlineSuggestions";

const suggestDeadlines = vi.fn();
vi.mock("@/lib/api/caseDeadlines", () => ({
  suggestDeadlines: (caseId: string, signal?: AbortSignal) => suggestDeadlines(caseId, signal) as Promise<unknown>,
}));
vi.mock("@/lib/citations/use-citation-docs", () => ({
  useCitationDocs: () => ({
    status: "ready",
    docs: [
      { id: "doc-conv", originalName: "convocation.pdf" },
      { id: "doc-mise", originalName: "mise-en-demeure.pdf" },
    ],
  }),
}));

const AUDIENCE: DeadlineSuggestion = {
  date: "2027-01-19",
  kind: "audience",
  label: "Audience de jugement",
  documentId: "doc-conv",
  documentName: "convocation.pdf",
  excerpt: "se tiendra le 19 janvier 2027 à 14h",
};
const MISE: DeadlineSuggestion = {
  date: "2027-03-05",
  kind: "echeance",
  label: "Régularisation",
  documentId: "doc-mise",
  documentName: "mise-en-demeure.pdf",
  excerpt: "jusqu'au 05/03/2027 pour régulariser",
};

function Where() {
  const loc = useLocation();
  return <p data-testid="where">{`${loc.pathname}${loc.search}`}</p>;
}

function renderIt(onAdd = vi.fn(() => Promise.resolve())) {
  render(
    <MemoryRouter initialEntries={["/cases/c1"]}>
      <Routes>
        <Route path="/cases/*" element={<><DeadlineSuggestions caseId="c1" onAdd={onAdd} /><Where /></>} />
      </Routes>
    </MemoryRouter>,
  );
  return onAdd;
}

beforeEach(() => {
  suggestDeadlines.mockReset();
});
afterEach(cleanup);

describe("DeadlineSuggestions", () => {
  it("chargement : « Lecture des pièces… » annoncé (role=status), secondes masquées aux lecteurs d'écran", () => {
    vi.useFakeTimers();
    try {
      suggestDeadlines.mockReturnValue(new Promise(() => undefined));
      renderIt();
      expect(screen.getByRole("status").textContent).toBe("Lecture des pièces…");
      expect(screen.getByText("0 s").getAttribute("aria-hidden")).toBe("true");
      act(() => void vi.advanceTimersByTime(3000));
      expect(screen.getByText("3 s")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("liste « Dates trouvées dans les pièces » : date, type, libellé, extrait entre guillemets, pièce", async () => {
    suggestDeadlines.mockResolvedValue({ data: [AUDIENCE, MISE] });
    renderIt();
    expect(await screen.findByText("Dates trouvées dans les pièces")).toBeTruthy();
    expect(suggestDeadlines).toHaveBeenCalledWith("c1", expect.any(AbortSignal));
    const [first] = screen.getAllByRole("listitem") as [HTMLElement];
    expect(within(first).getByText(/19 janv\. 2027/)).toBeTruthy();
    expect(within(first).getByText("Audience")).toBeTruthy();
    expect(within(first).getByText("Audience de jugement")).toBeTruthy();
    expect(within(first).getByText("« se tiendra le 19 janvier 2027 à 14h »")).toBeTruthy();
    expect(within(first).getByRole("button", { name: /Ouvrir la pièce convocation\.pdf/ })).toBeTruthy();
  });

  it("la pastille ouvre la pièce au passage (?passage=)", async () => {
    suggestDeadlines.mockResolvedValue({ data: [AUDIENCE] });
    renderIt();
    fireEvent.click(await screen.findByRole("button", { name: /Ouvrir la pièce convocation\.pdf/ }));
    const where = screen.getByTestId("where").textContent ?? "";
    expect(where.startsWith("/cases/c1/pieces/doc-conv?passage=")).toBe(true);
    expect(decodeURIComponent(where)).toContain("se tiendra le 19 janvier 2027");
  });

  it("« Ajouter » crée l'échéance avec sa source puis retire la ligne", async () => {
    suggestDeadlines.mockResolvedValue({ data: [AUDIENCE, MISE] });
    const onAdd = renderIt();
    const first = (await screen.findAllByRole("listitem"))[0] as HTMLElement;
    fireEvent.click(within(first).getByRole("button", { name: /^Ajouter/ }));
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
    expect(onAdd).toHaveBeenCalledWith(AUDIENCE);
    expect(screen.queryByText("Audience de jugement")).toBeNull();
  });

  it("« Ajouter » retire aussi les autres propositions de même date et même type (pas de doublon au calendrier)", async () => {
    const twin: DeadlineSuggestion = { ...AUDIENCE, label: "Audience", documentId: "doc-mise", documentName: "mise-en-demeure.pdf" };
    suggestDeadlines.mockResolvedValue({ data: [AUDIENCE, twin, MISE] });
    const onAdd = renderIt();
    fireEvent.click(await screen.findByRole("button", { name: "Ajouter « Audience de jugement » au calendrier" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Ajouter « Audience » au calendrier" })).toBeNull());
    expect(onAdd).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Ajouter « Régularisation » au calendrier" })).toBeTruthy();
  });

  it("échec de l'ajout : la ligne reste, message annoncé", async () => {
    suggestDeadlines.mockResolvedValue({ data: [AUDIENCE] });
    renderIt(vi.fn(() => Promise.reject(new Error("boom"))));
    fireEvent.click(await screen.findByRole("button", { name: /^Ajouter/ }));
    expect((await screen.findByRole("alert")).textContent).toBe("L'échéance n'a pas été ajoutée. Réessayez.");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
  });

  it("« Ignorer » retire la ligne sans rien enregistrer", async () => {
    suggestDeadlines.mockResolvedValue({ data: [AUDIENCE, MISE] });
    const onAdd = renderIt();
    const first = (await screen.findAllByRole("listitem"))[0] as HTMLElement;
    fireEvent.click(within(first).getByRole("button", { name: /^Ignorer/ }));
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(screen.queryByText("Audience de jugement")).toBeNull();
    expect(onAdd).not.toHaveBeenCalled();
  });

  it("1 affichage (StrictMode, double montage) → 1 seul appel au modèle", async () => {
    suggestDeadlines.mockResolvedValue({ data: [] });
    render(
      <StrictMode>
        <MemoryRouter>
          <DeadlineSuggestions caseId="c1" onAdd={vi.fn()} />
        </MemoryRouter>
      </StrictMode>,
    );
    expect(await screen.findByText("Aucune date trouvée dans les pièces.")).toBeTruthy();
    expect(suggestDeadlines).toHaveBeenCalledTimes(1);
  });

  it("le démontage (« Fermer ») annule la requête en cours", async () => {
    let signal: AbortSignal | undefined;
    suggestDeadlines.mockImplementation((_id: string, s?: AbortSignal) => {
      signal = s;
      return new Promise(() => undefined);
    });
    const { unmount } = render(
      <MemoryRouter>
        <DeadlineSuggestions caseId="c1" onAdd={vi.fn()} />
      </MemoryRouter>,
    );
    await waitFor(() => expect(signal).toBeDefined());
    expect(signal?.aborted).toBe(false);
    unmount();
    expect(signal?.aborted).toBe(true);
  });

  it("aucune date → « Aucune date trouvée dans les pièces. »", async () => {
    suggestDeadlines.mockResolvedValue({ data: [] });
    renderIt();
    expect(await screen.findByText("Aucune date trouvée dans les pièces.")).toBeTruthy();
  });

  it("échec de la lecture → message en français et « Réessayer » relance", async () => {
    suggestDeadlines.mockRejectedValueOnce(new Error("503")).mockResolvedValueOnce({ data: [] });
    renderIt();
    expect((await screen.findByRole("alert")).textContent).toContain("La lecture des pièces a échoué");
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByText("Aucune date trouvée dans les pièces.")).toBeTruthy();
    expect(suggestDeadlines).toHaveBeenCalledTimes(2);
  });
});
