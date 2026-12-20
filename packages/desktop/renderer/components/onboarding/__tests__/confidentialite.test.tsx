// Textes de confidentialité de l'accueil : aucun écran ne dit « reste sur votre Mac » pour une donnée qui sort.
// Chaque phrase dépend de l'état réel (modèle sur ce Mac ou en ligne, bibliothèque en ligne).
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { OnboardingWizard } from "../OnboardingWizard";
import { UsageModeStep } from "../steps/UsageModeStep";
import { ReadyStep } from "../steps/ReadyStep";
import { PackStep } from "../steps/PackStep";
import { PRIVACY_COPY } from "../onboarding-copy";
import { MASKING_NUANCE } from "@/lib/provider-copy";

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: unknown }).praxia;
});

const FAUX = /tout reste sur (ce|votre) Mac/i;

describe("Bienvenue", () => {
  it("dit ce qui reste stocké sur le Mac, ce qui part pour la recherche juridique, et à quoi sert le compte", () => {
    render(<OnboardingWizard onComplete={vi.fn()} />);
    const texte = screen.getByRole("main").textContent ?? "";
    expect(texte).not.toMatch(FAUX);
    expect(texte).toContain(PRIVACY_COPY.welcome);
    expect(PRIVACY_COPY.welcome).toMatch(/pièces sont stockées sur ce Mac/);
    expect(PRIVACY_COPY.welcome).toMatch(/termes de recherche/);
    expect(PRIVACY_COPY.welcome).toMatch(/phrase de récupération/);
    expect(PRIVACY_COPY.welcome).toMatch(/licence/);
  });
});

describe("carte « Sur ce Mac »", () => {
  it("ne promet plus que la bibliothèque est sur la machine, et laisse le modèle au choix", () => {
    render(<UsageModeStep onStandalone={vi.fn()} onClientPaired={vi.fn()} />);
    expect(screen.queryByText(/bibliothèque juridique sur cette machine/i)).toBeNull();
    expect(screen.getByText(PRIVACY_COPY.standaloneCard)).not.toBeNull();
    expect(PRIVACY_COPY.standaloneCard).toMatch(/recherche juridique en ligne/);
  });
});

describe("écran Prêt", () => {
  it("modèle en ligne : le récapitulatif le dit, sans « vos pièces restent sur votre Mac »", () => {
    render(<ReadyStep onComplete={vi.fn()} onlineLibrary modelLocation="online" />);
    const texte = document.body.textContent ?? "";
    expect(texte).toContain(PRIVACY_COPY.readyModel("online"));
    expect(texte).not.toMatch(/pièces restent sur votre Mac/);
    expect(texte).not.toMatch(FAUX);
  });

  it("modèle sur ce Mac : « Modèle sur ce Mac »", () => {
    render(<ReadyStep onComplete={vi.fn()} onlineLibrary modelLocation="local" />);
    expect(document.body.textContent).toContain(PRIVACY_COPY.readyModel("local"));
  });

  it("bibliothèque en ligne : « après masquage des noms », plus « sans noms ni identifiants »", () => {
    render(<ReadyStep onComplete={vi.fn()} onlineLibrary modelLocation="local" />);
    const texte = document.body.textContent ?? "";
    expect(texte).toContain(PRIVACY_COPY.readyLibrary);
    expect(PRIVACY_COPY.readyLibrary).toBe("La recherche juridique se fait en ligne, après masquage des noms.");
    expect(texte).not.toMatch(/sans noms ni identifiants/);
  });

  it("une seule ligne de stockage : « Stockage local chiffré (AES-256) »", () => {
    render(<ReadyStep onComplete={vi.fn()} checks={{ storage: true }} />);
    expect(screen.getAllByText(/chiffré/i)).toHaveLength(1);
    expect(screen.getByText("Stockage local chiffré (AES-256)")).not.toBeNull();
  });
});

describe("étape bibliothèque", () => {
  it("phrase du bas : deux phrases exactes (modèle local) ; la réserve du masquage sous « En savoir plus »", () => {
    expect(PRIVACY_COPY.libraryPrivacy("local")).toBe(
      "Seule votre recherche part en ligne, après masquage des noms. Vos affaires et vos pièces restent sur ce Mac.",
    );
    render(<PackStep online licenseActivated selected onSelectedChange={vi.fn()} onBackToAccount={vi.fn()} modelLocation="local" />);
    const note = screen.getByTestId("pack-privacy");
    expect(note.textContent).not.toMatch(/ne garantit pas/);
    fireEvent.click(within(note).getByRole("button", { name: "En savoir plus" }));
    expect(note.textContent).toContain(MASKING_NUANCE);
  });

  it("modèle en ligne : ne dit pas que les pièces restent sur le Mac", () => {
    expect(PRIVACY_COPY.libraryPrivacy("online")).not.toMatch(/pièces restent/);
    expect(PRIVACY_COPY.libraryPrivacy("online")).toMatch(/seule votre recherche part, après masquage des noms/);
    for (const where of ["local", "online"] as const) {
      expect(PRIVACY_COPY.libraryPrivacy(where)).not.toMatch(/sans noms ni données personnelles/);
    }
  });

  it("accueil : plus de « sans noms ni identifiants »", () => {
    expect(PRIVACY_COPY.welcome).not.toMatch(/sans noms ni identifiants/);
    expect(PRIVACY_COPY.welcome).toMatch(/après masquage des noms/);
  });
});
