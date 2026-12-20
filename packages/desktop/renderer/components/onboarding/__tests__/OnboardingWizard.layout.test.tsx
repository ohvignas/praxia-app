// jsdom ne calcule aucune hauteur : ce test vérifie la STRUCTURE (classes et place des éléments) qui garantit
// l'absence de défilement de la page, étape par étape. Le contrôle des hauteurs réelles (scrollHeight <= clientHeight
// à 1024×700) relève des captures dans un vrai navigateur.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { OnboardingWizard } from "../OnboardingWizard";
import type { PraxiaBridge } from "../../../praxia-bridge.d";

const MNEMONIC = "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima";

function makeBridge(): PraxiaBridge {
  return {
    getStorageInfo: vi.fn().mockResolvedValue({
      configured: true,
      dataRoot: "/Users/test/Praxia",
      totalRamGb: 16,
      modelName: "m",
      modelSize: "s",
      embeddingName: "e",
      embeddingSize: "s",
      requiredSpace: "1 Go",
    }),
    chooseStorage: vi.fn().mockResolvedValue({ configured: true, dataRoot: "/Users/test/Praxia", restarted: false }),
    getLegalKnowledgeStatus: vi.fn().mockResolvedValue({
      selectedJurisdictionId: null,
      selectedAt: null,
      lastUpdateCheckAt: null,
      repositoryConfigured: true,
      storageConfigured: true,
      pack: null,
    }),
    setLegalJurisdiction: vi.fn().mockResolvedValue({}),
    installLegalKnowledge: vi.fn().mockResolvedValue({ status: "skipped", reason: "not_selected" }),
    startLocalServices: vi.fn().mockResolvedValue({ ready: true }),
    ensureDefaultModel: vi.fn().mockResolvedValue({ status: "installed", model: "m", displayName: "M" }),
    installModel: vi.fn().mockResolvedValue({ status: "installed", model: "m", displayName: "M" }),
    onModelInstallProgress: vi.fn().mockReturnValue(() => {}),
    getSetupMnemonic: vi.fn().mockResolvedValue(MNEMONIC),
    getSetupMnemonicStatus: vi.fn().mockResolvedValue("pending"),
    ackSetupMnemonic: vi.fn().mockResolvedValue(undefined),
    saveRecoveryPhrase: vi.fn().mockResolvedValue({ saved: false }),
    getLicenseStatus: vi.fn().mockResolvedValue({ valid: false, status: "none", offlineGrace: false, updatesAllowed: false }),
  } as unknown as PraxiaBridge;
}

const heading = () => screen.getByRole("heading", { level: 1 }).textContent ?? "";
const waitHeading = (t: string) => waitFor(() => expect(heading()).toContain(t));
const cls = (el: HTMLElement) => el.className.split(/\s+/);

/** La page ne défile pas ; la zone de contenu est bornée ; le pied de page (commun à toutes les étapes) est HORS de cette zone. */
function expectNonScrollingPage(primary: RegExp) {
  const page = screen.getByTestId("onboarding-wizard");
  expect(cls(page)).toEqual(expect.arrayContaining(["h-screen", "overflow-hidden", "flex", "flex-col"]));
  expect(cls(page)).not.toContain("min-h-screen");

  const body = screen.getByTestId("onboarding-body");
  expect(cls(body)).toEqual(expect.arrayContaining(["flex-1", "min-h-0"]));
  expect(page.contains(body)).toBe(true);

  const scroll = screen.getByTestId("onboarding-scroll");
  expect(cls(scroll)).toEqual(expect.arrayContaining(["min-h-0", "flex-1", "overflow-y-auto"]));
  expect(body.contains(scroll)).toBe(true);
  expect(scroll.contains(screen.getByRole("heading", { level: 1 }))).toBe(true);

  const footer = screen.queryByTestId("onboarding-footer");
  expect(footer).not.toBeNull();
  expect(scroll.contains(footer)).toBe(false);
  expect(body.contains(footer)).toBe(true);
  expect(cls(footer as HTMLElement)).toContain("shrink-0");
  // L'action principale est dans le pied de page, jamais dans la zone de contenu.
  expect((footer as HTMLElement).textContent).toMatch(primary);
}

async function toModelStep() {
  render(<OnboardingWizard onComplete={vi.fn()} />);
  await waitHeading("Bienvenue");
  fireEvent.click(screen.getByText("C'est parti"));
  await waitHeading("Votre compte");
  fireEvent.click(screen.getByRole("button", { name: "Passer" }));
  await waitHeading("Mode d'utilisation");
  fireEvent.click(screen.getByTestId("usage-mode-standalone"));
  fireEvent.click(screen.getByTestId("usage-standalone-continue"));
  await waitHeading("Modèle IA");
}

beforeEach(() => {
  (window as unknown as { praxia?: PraxiaBridge }).praxia = makeBridge();
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
});

describe("accueil : aucune barre de défilement sur la page", () => {
  it("chaque étape a une page fixe, une zone interne qui défile et un pied de page hors de cette zone", async () => {
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await waitHeading("Bienvenue");
    expectNonScrollingPage(/C'est parti/);

    fireEvent.click(screen.getByText("C'est parti"));
    await waitHeading("Votre compte");
    expectNonScrollingPage(/Connecter et activer/);

    fireEvent.click(screen.getByRole("button", { name: "Passer" }));
    await waitHeading("Mode d'utilisation");
    expectNonScrollingPage(/Continuer/);

    fireEvent.click(screen.getByTestId("usage-mode-standalone"));
    fireEvent.click(screen.getByTestId("usage-standalone-continue"));
    await waitHeading("Modèle IA");
    expectNonScrollingPage(/Suivant|Continuer sans bibliothèque/);

    fireEvent.click(screen.getByRole("button", { name: "Passer" }));
    await waitHeading("Stockage");
    expectNonScrollingPage(/Suivant|Continuer sans bibliothèque/);

    fireEvent.click(screen.getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ }));
    await waitHeading("Votre bibliothèque juridique");
    expectNonScrollingPage(/Suivant|Continuer sans bibliothèque/);

    fireEvent.click(screen.getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ }));
    await waitHeading("Phrase de récupération");
    expectNonScrollingPage(/Suivant|Continuer sans bibliothèque/);
  });

  it("la liste des modèles ne crée pas de second défilement (pas de hauteur bornée ni de barre interne)", async () => {
    await toModelStep();
    const list = await screen.findByTestId("model-list-scroll");
    expect(cls(list).some((c) => c.startsWith("max-h-") || c.startsWith("overflow-"))).toBe(false);
  });
});
