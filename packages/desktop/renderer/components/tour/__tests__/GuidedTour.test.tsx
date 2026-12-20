import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { render, fireEvent, cleanup } from "@testing-library/react";
import { GuidedTour } from "../GuidedTour";

const ALL_TARGETS = [
  "dossiers",
  "nouveau-dossier",
  "importer-pieces",
  "bibliotheque",
  "assistant",
  "messages",
  "reglages",
];

const ALL_TITLES = [
  "Affaires",
  "Créer une affaire",
  "Ajouter des pièces",
  "Bibliothèque",
  "Parler à l'IA",
  "Messages",
  "Réglages",
];

function renderTour(targetIds: string[] = ALL_TARGETS) {
  return render(
    <div>
      {targetIds.map((id) => (
        <div key={id} data-tour-id={id}>
          cible-{id}
        </div>
      ))}
      <GuidedTour />
    </div>,
  );
}

beforeEach(() => {
  window.localStorage.clear();
});
afterEach(() => cleanup());

describe("GuidedTour", () => {
  it("ne rend rien quand praxia.tour.requested n'est pas posé", () => {
    const { queryByRole } = renderTour();
    expect(queryByRole("dialog")).toBeNull();
  });

  it("ne rend rien quand la visite est déjà faite (praxia.tour.done=1)", () => {
    window.localStorage.setItem("praxia.tour.requested", "1");
    window.localStorage.setItem("praxia.tour.done", "1");
    const { queryByRole } = renderTour();
    expect(queryByRole("dialog")).toBeNull();
  });

  it("affiche l'étape 1 « Affaires » quand la visite est demandée", () => {
    window.localStorage.setItem("praxia.tour.requested", "1");
    const { getByRole, getByText } = renderTour();
    expect(getByRole("dialog")).toBeTruthy();
    expect(getByRole("heading", { name: "Affaires" })).toBeTruthy();
    expect(getByText("Étape 1 sur 7")).toBeTruthy();
  });

  it("parcourt les 7 étapes dans l'ordre et enseigne les 3 gestes clés", () => {
    window.localStorage.setItem("praxia.tour.requested", "1");
    const { getByRole } = renderTour();
    for (const [i, title] of ALL_TITLES.entries()) {
      expect(getByRole("heading", { name: title })).toBeTruthy();
      if (i < ALL_TITLES.length - 1) {
        fireEvent.click(getByRole("button", { name: "Suivant" }));
      }
    }
    // Les 3 gestes enseignés couvrent : créer un dossier, ajouter des pièces, parler à l'IA.
    expect(ALL_TITLES).toContain("Créer une affaire");
    expect(ALL_TITLES).toContain("Ajouter des pièces");
    expect(ALL_TITLES).toContain("Parler à l'IA");
  });

  it("aucun texte de la visite ne contient de tiret cadratin « — »", () => {
    window.localStorage.setItem("praxia.tour.requested", "1");
    const { getByRole } = renderTour();
    for (let i = 0; i < ALL_TITLES.length; i += 1) {
      expect(getByRole("dialog").textContent).not.toContain("—");
      if (i < ALL_TITLES.length - 1) {
        fireEvent.click(getByRole("button", { name: "Suivant" }));
      }
    }
  });

  it("« Suivant » avance à « Créer une affaire », « Précédent » revient", () => {
    window.localStorage.setItem("praxia.tour.requested", "1");
    const { getByRole } = renderTour();
    fireEvent.click(getByRole("button", { name: "Suivant" }));
    expect(getByRole("heading", { name: "Créer une affaire" })).toBeTruthy();
    fireEvent.click(getByRole("button", { name: "Précédent" }));
    expect(getByRole("heading", { name: "Affaires" })).toBeTruthy();
  });

  it("« Passer » pose praxia.tour.done=1, retire requested et démonte", () => {
    window.localStorage.setItem("praxia.tour.requested", "1");
    const { getByRole, queryByRole } = renderTour();
    fireEvent.click(getByRole("button", { name: "Passer" }));
    expect(queryByRole("dialog")).toBeNull();
    expect(window.localStorage.getItem("praxia.tour.done")).toBe("1");
    expect(window.localStorage.getItem("praxia.tour.requested")).toBeNull();
  });

  it("à la dernière étape le bouton devient « Terminer » et clôt la visite", () => {
    window.localStorage.setItem("praxia.tour.requested", "1");
    const { getByRole, queryByRole } = renderTour();
    for (let i = 0; i < ALL_TITLES.length - 1; i += 1) {
      fireEvent.click(getByRole("button", { name: "Suivant" }));
    }
    expect(getByRole("heading", { name: "Réglages" })).toBeTruthy();
    fireEvent.click(getByRole("button", { name: "Terminer" }));
    expect(queryByRole("dialog")).toBeNull();
    expect(window.localStorage.getItem("praxia.tour.done")).toBe("1");
    expect(window.localStorage.getItem("praxia.tour.requested")).toBeNull();
  });

  it("cible manquante → l'étape est sautée sans crash", () => {
    window.localStorage.setItem("praxia.tour.requested", "1");
    const { getByRole } = renderTour(ALL_TARGETS.filter((id) => id !== "dossiers"));
    expect(getByRole("heading", { name: "Créer une affaire" })).toBeTruthy();
  });

  it("cible « importer-pieces » absente (hors dashboard) → saut direct vers Bibliothèque", () => {
    window.localStorage.setItem("praxia.tour.requested", "1");
    const { getByRole, getByText } = renderTour(
      ALL_TARGETS.filter((id) => id !== "importer-pieces"),
    );
    fireEvent.click(getByRole("button", { name: "Suivant" }));
    expect(getByRole("heading", { name: "Créer une affaire" })).toBeTruthy();
    fireEvent.click(getByRole("button", { name: "Suivant" }));
    expect(getByRole("heading", { name: "Bibliothèque" })).toBeTruthy();
    // Le compteur ne compte que les étapes réellement visibles.
    expect(getByText("Étape 3 sur 6")).toBeTruthy();
  });

  it("aucune cible présente → se clôt proprement (jamais de crash)", () => {
    window.localStorage.setItem("praxia.tour.requested", "1");
    const { queryByRole } = renderTour([]);
    expect(queryByRole("dialog")).toBeNull();
    expect(window.localStorage.getItem("praxia.tour.done")).toBe("1");
  });
});
