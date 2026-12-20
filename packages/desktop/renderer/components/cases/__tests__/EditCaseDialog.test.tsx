import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent, waitFor, screen, cleanup, within } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { EditCaseDialog } from "../EditCaseDialog";
import * as api from "@/lib/api/cases";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const CASE = { id: "c1", ref: "2024/0190", client: "SCI", matter: "Contentieux fisc", jurisdiction: "FR" };

describe("EditCaseDialog", () => {
  it("client rattaché à une fiche : vrai lien vers la fiche, qui ferme la fenêtre", async () => {
    const onClose = vi.fn();
    render(
      <MemoryRouter initialEntries={["/affaires/c1"]}>
        <Routes>
          <Route path="/affaires/c1" element={<EditCaseDialog open initial={{ ...CASE, client_id: "cl-7" }} onClose={onClose} />} />
          <Route path="/clients/cl-7" element={<p>fiche-client-cl-7</p>} />
        </Routes>
      </MemoryRouter>,
    );
    const link = screen.getByRole("link", { name: "Ouvrir la fiche de SCI" });
    expect(link.getAttribute("href")).toBe("/clients/cl-7");
    fireEvent.click(link);
    expect(await screen.findByText("fiche-client-cl-7")).toBeTruthy();
    expect(onClose).toHaveBeenCalled();
  });

  it("saisie modifiée : pas de lien qui ferait perdre la saisie, une consigne à la place", () => {
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={{ ...CASE, client_id: "cl-7" }} onClose={() => {}} />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText("Référence"), { target: { value: "2024/0191" } });
    expect(screen.queryByRole("link", { name: /fiche/ })).toBeNull();
    expect(screen.getByText("Enregistrez ou annulez pour ouvrir la fiche du client.")).toBeTruthy();
  });

  it("client sans fiche : pas de lien", () => {
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={CASE} onClose={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.queryByRole("link", { name: /fiche/ })).toBeNull();
  });

  it("pre-fills fields and PATCHes on submit", async () => {
    const spy = vi.spyOn(api, "updateCase").mockResolvedValue({
      id: "c1", reference: "2024/0190", client_name: "SCI Les Tilleuls",
      matter: "Contentieux", sensitivity: "medium", jurisdiction_id: "FR",
      created_at: "2026-01-01", pieces_count: 0,
    });
    const onSaved = vi.fn();
    const { getByLabelText, getByText } = render(
      <MemoryRouter>
        <EditCaseDialog open initial={CASE} onClose={() => {}} onSaved={onSaved} />
      </MemoryRouter>,
    );
    expect((getByLabelText("Référence") as HTMLInputElement).value).toBe("2024/0190");
    fireEvent.change(getByLabelText("Client"), { target: { value: "SCI Les Tilleuls" } });
    fireEvent.click(getByText("Enregistrer"));
    await waitFor(() => expect(spy).toHaveBeenCalledWith("c1", expect.objectContaining({
      reference: "2024/0190",
      client_name: "SCI Les Tilleuls",
      matter: "Contentieux fisc",
    })));
    // Droit applicable inchangé : il n'est pas renvoyé (donc jamais écrasé).
    expect(spy.mock.calls[0]![1]).not.toHaveProperty("jurisdiction_id");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
  });

  it("Avocat adverse : prérempli, envoyé, et juridictions françaises suggérées", async () => {
    const spy = vi.spyOn(api, "updateCase").mockResolvedValue({
      id: "c1", reference: "2024/0190", client_name: "SCI",
      matter: "Contentieux fisc", sensitivity: "medium", jurisdiction_id: "FR",
      created_at: "2026-01-01", pieces_count: 0,
    });
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={{ ...CASE, opposing_counsel: "Me Martin" }} onClose={() => {}} />
      </MemoryRouter>,
    );
    const counsel = screen.getByLabelText("Avocat adverse (optionnel)") as HTMLInputElement;
    expect(counsel.value).toBe("Me Martin");
    fireEvent.change(counsel, { target: { value: "Me Durand" } });
    const court = screen.getByLabelText("Juridiction saisie");
    const datalist = document.getElementById(court.getAttribute("list") ?? "");
    expect(datalist?.tagName).toBe("DATALIST");
    expect(datalist?.querySelector("option[value=\"Conseil de prud'hommes de \"]")).not.toBeNull();
    fireEvent.click(screen.getByText("Enregistrer"));
    await waitFor(() => expect(spy).toHaveBeenCalledWith("c1", expect.objectContaining({ opposing_counsel: "Me Durand" })));
  });

  it("C-1 : champs adverses inchangés non envoyés ; vidés → null", async () => {
    const spy = vi.spyOn(api, "updateCase").mockResolvedValue({
      id: "c1", reference: "2024/0190", client_name: "SCI", matter: "Contentieux fisc",
      sensitivity: "medium", jurisdiction_id: "FR", created_at: "2026-01-01", pieces_count: 0,
    });
    render(
      <MemoryRouter>
        <EditCaseDialog
          open
          initial={{ ...CASE, opposing_party: "Adv SAS", court: "TJ Paris", opposing_counsel: "Me Martin" }}
          onClose={() => {}}
        />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText("Avocat adverse (optionnel)"), { target: { value: "" } });
    fireEvent.click(screen.getByText("Enregistrer"));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    const body = spy.mock.calls[0]![1];
    expect(body).toHaveProperty("opposing_counsel", null);
    expect(body).not.toHaveProperty("opposing_party");
    expect(body).not.toHaveProperty("court");
  });

  it("Objet de l'affaire : compteur visible et limite", () => {
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={CASE} onClose={() => {}} />
      </MemoryRouter>,
    );
    expect(screen.getByText("16/255")).toBeTruthy();
    expect((screen.getByLabelText("Objet de l'affaire") as HTMLInputElement).maxLength).toBe(255);
  });

  it("Droit applicable : seulement les droits servis par la bibliothèque juridique (France), pas Québec ni New York", () => {
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={CASE} onClose={() => {}} />
      </MemoryRouter>,
    );
    const select = screen.getByLabelText("Droit applicable");
    const values = Array.from(select.querySelectorAll("option")).map((o) => o.value);
    expect(values).toEqual(["", "FR"]);
  });

  it("Droit applicable : un droit déjà choisi hors de la liste reste proposé (rien n'est effacé en silence)", () => {
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={{ ...CASE, jurisdiction: "CA-QC" }} onClose={() => {}} />
      </MemoryRouter>,
    );
    const select = screen.getByLabelText<HTMLSelectElement>("Droit applicable");
    expect(select.value).toBe("CA-QC");
    expect(select.selectedOptions[0]?.textContent).toBe("Québec");
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["", "FR", "CA-QC"]);
  });

  it("une affaire sans droit applicable s'ouvre sur « Non défini », jamais sur un pays (remplace UX-8, issue #500)", () => {
    const { jurisdiction: _omit, ...withoutJurisdiction } = CASE;
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={withoutJurisdiction} onClose={() => {}} />
      </MemoryRouter>,
    );
    const select = screen.getByLabelText("Droit applicable") as HTMLSelectElement;
    expect(select.value).toBe("");
    expect(select.selectedOptions[0]?.textContent).toBe("Non défini");
    expect(Array.from(select.options).map((o) => o.value)).toEqual(["", "FR"]);
  });

  it("modifier autre chose n'attribue aucun droit : la juridiction reste non définie à l'enregistrement", async () => {
    const spy = vi.spyOn(api, "updateCase").mockResolvedValue({
      id: "c1", reference: "2024/0190", client_name: "SCI Les Tilleuls",
      matter: "Contentieux fisc", sensitivity: "medium", jurisdiction_id: null,
      created_at: "2026-01-01", pieces_count: 0,
    } as never);
    const { jurisdiction: _omit, ...withoutJurisdiction } = CASE;
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={withoutJurisdiction} onClose={() => {}} />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText("Client"), { target: { value: "SCI Les Tilleuls" } });
    fireEvent.click(screen.getByText("Enregistrer"));
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0]![1]).not.toHaveProperty("jurisdiction_id");
  });

  it("une affaire en droit québécois enregistrée sans toucher au champ garde son droit ; « Non défini » choisi l'efface", async () => {
    const spy = vi.spyOn(api, "updateCase").mockResolvedValue({
      id: "c1", reference: "2024/0190", client_name: "SCI",
      matter: "Contentieux fisc", sensitivity: "medium", jurisdiction_id: "CA-QC",
      created_at: "2026-01-01", pieces_count: 0,
    } as never);
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={{ ...CASE, jurisdiction: "CA-QC" }} onClose={() => {}} />
      </MemoryRouter>,
    );
    expect((screen.getByLabelText("Droit applicable") as HTMLSelectElement).value).toBe("CA-QC");
    fireEvent.change(screen.getByLabelText("Client"), { target: { value: "SCI Les Tilleuls" } });
    fireEvent.click(screen.getByText("Enregistrer"));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
    expect(spy.mock.calls[0]![1]).not.toHaveProperty("jurisdiction_id");
    // Choix explicite de « Non défini » : là seulement, le droit est effacé.
    fireEvent.change(screen.getByLabelText("Droit applicable"), { target: { value: "" } });
    fireEvent.click(screen.getByText("Enregistrer"));
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(2));
    expect((spy.mock.calls[1]![1] as { jurisdiction_id?: unknown }).jurisdiction_id).toBeNull();
  });

  it("le droit n'est enregistré que si l'avocat le choisit", async () => {
    const spy = vi.spyOn(api, "updateCase").mockResolvedValue({
      id: "c1", reference: "2024/0190", client_name: "SCI",
      matter: "Contentieux fisc", sensitivity: "medium", jurisdiction_id: "FR",
      created_at: "2026-01-01", pieces_count: 0,
    } as never);
    const { jurisdiction: _omit, ...withoutJurisdiction } = CASE;
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={withoutJurisdiction} onClose={() => {}} />
      </MemoryRouter>,
    );
    fireEvent.change(screen.getByLabelText("Droit applicable"), { target: { value: "FR" } });
    fireEvent.click(screen.getByText("Enregistrer"));
    await waitFor(() => expect(spy).toHaveBeenCalledWith("c1", expect.objectContaining({ jurisdiction_id: "FR" })));
  });

  it("envoie partie représentée, partie adverse et juridiction saisie", async () => {
    const spy = vi.spyOn(api, "updateCase").mockResolvedValue({
      id: "c1", reference: "2024/0190", client_name: "SCI", matter: "Contentieux fisc",
      sensitivity: "medium", jurisdiction_id: "FR", created_at: "2026-01-01", pieces_count: 0,
    });
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={CASE} onClose={() => {}} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("radio", { name: "Le défendeur" }));
    fireEvent.change(screen.getByLabelText("Partie adverse"), { target: { value: "Adv SAS" } });
    fireEvent.change(screen.getByLabelText("Juridiction saisie"), { target: { value: "TJ Paris" } });
    fireEvent.click(screen.getByText("Enregistrer"));
    await waitFor(() => expect(spy).toHaveBeenCalledWith("c1", expect.objectContaining({
      client_role: "defendeur",
      opposing_party: "Adv SAS",
      court: "TJ Paris",
    })));
  });

  it("lot 4 F-7 : Échap ferme le dialogue (1 appui) et le focus revient au bouton d'ouverture", async () => {
    function Harness() {
      const [open, setOpen] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>Modifier</button>
          <EditCaseDialog open={open} initial={CASE} onClose={() => setOpen(false)} />
        </>
      );
    }
    render(
      <MemoryRouter>
        <Harness />
      </MemoryRouter>,
    );
    const opener = screen.getByRole("button", { name: "Modifier" });
    opener.focus();
    fireEvent.click(opener);
    const dialog = await screen.findByRole("dialog", { name: "Modifier l'affaire" });
    await waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText(/Référence/)));
    fireEvent.keyDown(dialog, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("lot 4 F-7 : erreurs affichées sous les champs obligatoires, reliées au champ", async () => {
    const spy = vi.spyOn(api, "updateCase");
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={CASE} onClose={() => {}} />
      </MemoryRouter>,
    );
    const ref = screen.getByLabelText(/Référence/);
    const client = screen.getByLabelText(/Client/);
    fireEvent.change(ref, { target: { value: " " } });
    fireEvent.change(client, { target: { value: "" } });
    fireEvent.click(screen.getByText("Enregistrer"));
    expect(await screen.findByText("La référence est obligatoire.")).toBeTruthy();
    expect(screen.getByText("Le client est obligatoire.")).toBeTruthy();
    expect(ref.getAttribute("aria-invalid")).toBe("true");
    expect(ref.getAttribute("aria-describedby")).toBe("edit-case-reference-error");
    expect(client.getAttribute("aria-describedby")).toBe("edit-case-client-error");
    expect(ref.getAttribute("aria-required")).toBe("true");
    expect(spy).not.toHaveBeenCalled();
    fireEvent.change(ref, { target: { value: "2024/0191" } });
    expect(screen.queryByText("La référence est obligatoire.")).toBeNull();
    expect(ref.getAttribute("aria-invalid")).toBeNull();
  });

  it("n° 17 : « Annuler » après une modification demande confirmation ; sans modification, ferme directement", async () => {
    const onClose = vi.fn();
    render(
      <MemoryRouter>
        <EditCaseDialog open initial={CASE} onClose={onClose} />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.change(screen.getByLabelText("Objet de l'affaire"), { target: { value: "Redressement fiscal" } });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    const ask = await screen.findByRole("alertdialog", { name: "Abandonner la saisie ?" });
    expect(onClose).toHaveBeenCalledTimes(1);
    fireEvent.click(within(ask).getByRole("button", { name: "Abandonner la saisie" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(2));
    // Abandonnée : la saisie revient aux valeurs de l'affaire.
    expect((screen.getByLabelText("Objet de l'affaire") as HTMLInputElement).value).toBe("Contentieux fisc");
  });
});
