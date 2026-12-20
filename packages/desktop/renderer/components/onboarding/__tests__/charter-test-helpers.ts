import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect } from "vitest";

/** jsdom n'a pas de mise en page : on simule un défilement jusqu'au bas de la visionneuse de la charte. */
export function readCharterToEnd(): void {
  const viewer = screen.getByTestId("charter-viewer");
  Object.defineProperty(viewer, "scrollHeight", { value: 1200, configurable: true });
  Object.defineProperty(viewer, "clientHeight", { value: 300, configurable: true });
  Object.defineProperty(viewer, "scrollTop", { value: 900, configurable: true, writable: true });
  fireEvent.scroll(viewer);
}

/** Parcours complet : lire jusqu'au bout, saisir un nom dans le cartouche, « Approuver la charte ». */
export function signCharter(name = "Jeanne Dupont"): void {
  readCharterToEnd();
  fireEvent.change(screen.getByLabelText(/Nom et prénom/), { target: { value: name } });
  fireEvent.click(screen.getByRole("button", { name: /Approuver la charte/ }));
}

/** Dans l'accueil : parcours complet de la charte, puis attente de l'acceptation enregistrée (bloc affiché). */
export async function acceptCharterInWizard(name = "Jeanne Dupont"): Promise<void> {
  // Chaque fireEvent passe déjà par act : un act englobant retarderait le rendu entre la saisie et le clic.
  signCharter(name);
  await waitFor(() => expect(screen.getByTestId("charter-signature")).not.toBeNull());
}
