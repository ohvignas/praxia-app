import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { NewClientDialog } from "../NewClientDialog";

afterEach(() => cleanup());

function renderDialog(onClose = () => {}) {
  return render(<NewClientDialog open onClose={onClose} />);
}

describe("NewClientDialog", () => {
  it("Échap ferme Nouveau client", () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
  });

  it("erreur sous le champ Nom, liée par aria-describedby", () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Créer le client" }));
    const input = screen.getByLabelText(/Nom et prénom/);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    const err = document.getElementById(input.getAttribute("aria-describedby")!);
    expect(err?.textContent).toBe("Le nom est obligatoire.");
  });

  it("Nom et prénom : astérisque visible et aria-required", () => {
    renderDialog();
    expect(screen.getByLabelText(/Nom et prénom/).getAttribute("aria-required")).toBe("true");
    expect(screen.getByText("*")).toBeTruthy();
  });

  it("adresse, notes : repliées sous « Plus de détails », champs nommés", () => {
    renderDialog();
    expect(screen.queryByLabelText("Adresse")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Plus de détails" }));
    for (const n of ["Adresse", "Code postal", "Ville"]) expect(screen.getByLabelText(n)).toBeTruthy();
    expect(screen.getByLabelText(/Notes internes/)).toBeTruthy();
  });

  it("le placeholder du représentant n'est plus un tiret", () => {
    renderDialog();
    expect(screen.getByLabelText(/Représentant/).getAttribute("placeholder")).toBe("Optionnel");
  });

  it("n° 17 : Échap après saisie demande confirmation ; « Continuer la saisie » garde le texte, « Abandonner » ferme", async () => {
    const onClose = vi.fn();
    renderDialog(onClose);
    fireEvent.change(screen.getByLabelText(/Nom et prénom/), { target: { value: "Durand, Marc" } });
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    const ask = await screen.findByRole("alertdialog", { name: "Abandonner la saisie ?" });
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(within(ask).getByRole("button", { name: "Continuer la saisie" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect((screen.getByLabelText(/Nom et prénom/) as HTMLInputElement).value).toBe("Durand, Marc");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Abandonner la saisie" }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  });
});
