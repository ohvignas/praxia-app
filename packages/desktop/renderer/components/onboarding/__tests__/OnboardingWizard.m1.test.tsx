// M1 (relecture design, bloquant B2) : en production, aucun contournement muet. « Passer » et « Plus tard » sont
// réservés au développement ; Compte, Stockage, Modèle et Bibliothèque disent pourquoi on ne peut pas avancer, ou ce
// que l'on choisit en avançant.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within, act } from "@testing-library/react";
import { MODEL_DOWNLOAD_FALLBACK, OnboardingWizard } from "../OnboardingWizard";
import type { ModelInstallProgress, PraxiaBridge } from "../../../praxia-bridge.d";

const MNEMONIC = "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima";

function makeBridge(overrides: Partial<PraxiaBridge> = {}): PraxiaBridge {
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
    openPortal: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  } as unknown as PraxiaBridge;
}

const installBridge = (b: PraxiaBridge) => ((window as unknown as { praxia?: PraxiaBridge }).praxia = b);
const heading = () => screen.getByRole("heading", { level: 1 }).textContent ?? "";
const waitHeading = (t: string) => waitFor(() => expect(heading()).toContain(t));
const footer = () => screen.getByTestId("onboarding-footer");
const footerButton = (name: string | RegExp) => within(footer()).getByRole("button", { name });

/** Rendu « comme en production » : même règle que la vraie app (aperçu `&prod=1`). */
const asProduction = () => (document.documentElement.dataset.apercuProd = "1");

beforeEach(() => {
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
});

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.apercuProd;
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
  vi.restoreAllMocks();
});

describe("raccourcis de développement", () => {
  it("en production : ni « Passer » ni « Plus tard », sur aucune étape", async () => {
    asProduction();
    installBridge(makeBridge());
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="account" />);
    await waitHeading("Votre compte");
    expect(screen.queryByRole("button", { name: "Passer" })).toBeNull();
    expect(screen.queryByTestId("onboarding-skip")).toBeNull();
    expect(screen.queryByText("Plus tard")).toBeNull();
    expect(screen.queryByTestId("onboarding-later")).toBeNull();
  });

  it("en développement : « Passer » reste disponible (et porte son data-testid)", async () => {
    installBridge(makeBridge());
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="account" />);
    await waitHeading("Votre compte");
    expect(screen.getByTestId("onboarding-skip").textContent).toBe("Passer");
  });
});

describe("Compte, en production, sans compte", () => {
  it("bloque avec sa raison et propose de créer un compte sur praxia.illith.com", async () => {
    asProduction();
    const bridge = makeBridge();
    installBridge(bridge);
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="account" />);
    await waitHeading("Votre compte");
    expect(within(footer()).getByTestId("onboarding-blocked-reason").textContent).toBe(
      "Un compte Praxia est nécessaire pour continuer.",
    );
    // Plus de promesse « vous pourrez activer plus tard » : il n'y a pas de plus tard en production.
    expect(screen.queryByText(/plus tard dans Réglages/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Créer un compte sur praxia\.illith\.com/ }));
    expect(bridge.openPortal).toHaveBeenCalledWith("/");
  });

  it("après un échec, « Réessayer » relance la connexion", async () => {
    asProduction();
    const loginAndActivateLicense = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: "network" })
      .mockResolvedValueOnce({ ok: true, cabinetName: "Cabinet X" });
    installBridge(makeBridge({ loginAndActivateLicense }));
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="account" />);
    await waitHeading("Votre compte");
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: "a@b.fr" } });
    fireEvent.change(screen.getByLabelText(/Mot de passe/i), { target: { value: "secret" } });
    fireEvent.click(footerButton(/Connecter et activer/));
    await screen.findByText(/Connexion impossible/);
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    await waitHeading("Mode d'utilisation");
    expect(loginAndActivateLicense).toHaveBeenCalledTimes(2);
  });
});

describe("Stockage sans dossier choisi", () => {
  it("« Suivant » désactivé, raison dans le pied", async () => {
    installBridge(
      makeBridge({ getStorageInfo: vi.fn().mockResolvedValue({ configured: false, dataRoot: null, totalRamGb: 16 }) }),
    );
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="storage" />);
    await waitHeading("Stockage");
    await screen.findByTestId("storage-empty");
    expect(footerButton("Suivant")).toHaveProperty("disabled", true);
    expect(within(footer()).getByTestId("onboarding-blocked-reason").textContent).toBe(
      "Choisissez un dossier pour continuer.",
    );
  });
});

// Modèle sur ce Mac → stockage → bibliothèque : le téléchargement part à l'entrée de la bibliothèque.
async function modelToPack() {
  await waitHeading("Modèle IA");
  await waitFor(() => expect(footerButton("Suivant")).toHaveProperty("disabled", false));
  fireEvent.click(footerButton("Suivant"));
  await waitHeading("Stockage");
  await waitFor(() => expect(footerButton("Suivant")).toHaveProperty("disabled", false));
  fireEvent.click(footerButton("Suivant"));
  await waitHeading("Votre bibliothèque juridique");
}

describe("Modèle dont le téléchargement échoue", () => {
  it("affiche l'erreur réelle, bloque « Suivant », propose « Réessayer » et « Choisir le mode en ligne »", async () => {
    const installModel = vi
      .fn()
      .mockRejectedValueOnce(new Error("Error invoking remote method 'praxia:install-model': Error: Ollama pull failed with HTTP 500"))
      .mockResolvedValueOnce({ status: "installed", model: "m", displayName: "M" });
    installBridge(makeBridge({ installModel }));
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="model" />);
    await modelToPack();

    const card = await screen.findByTestId("model-download-error");
    // Le détail technique du principal (« Ollama pull failed with HTTP 500 ») ne s'affiche pas : phrase lisible à la place.
    expect(card.textContent).toContain(MODEL_DOWNLOAD_FALLBACK);
    expect(card.textContent).not.toMatch(/Ollama|HTTP|Error invoking remote method/);
    expect(footerButton(/Suivant|Continuer sans bibliothèque/)).toHaveProperty("disabled", true);
    expect(within(footer()).getByTestId("onboarding-blocked-reason").textContent).toBe(
      "Le modèle IA doit se télécharger, ou choisissez le mode en ligne.",
    );

    fireEvent.click(within(card).getByRole("button", { name: "Réessayer" }));
    await waitFor(() => expect(installModel).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(screen.queryByTestId("model-download-error")).toBeNull());
    await waitFor(() => expect(footerButton(/Suivant|Continuer sans bibliothèque/)).toHaveProperty("disabled", false));
  });

  it("« Choisir le mode en ligne » ramène à l'étape Modèle, en ligne sélectionné", async () => {
    // Message réel du principal (ollama-model-installer.ts) : chemin et tailles, pas une phrase pour l'écran.
    const refus = "Espace disque insuffisant pour installer m. Disponible: 1 Go. Requis: 9 Go. Dossier: /Users/x/.ollama";
    installBridge(makeBridge({ installModel: vi.fn().mockRejectedValue(new Error(refus)) }));
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="model" />);
    await modelToPack();
    const card = await screen.findByTestId("model-download-error");
    expect(card.textContent).toContain(MODEL_DOWNLOAD_FALLBACK);
    expect(card.textContent).not.toContain("/Users/x");
    fireEvent.click(within(card).getByRole("button", { name: "Choisir le mode en ligne" }));
    await waitHeading("Modèle IA");
    expect(screen.getByTestId("model-location-online").getAttribute("aria-pressed")).toBe("true");
  });

  it("tant que le téléchargement n'a pas démarré : « Suivant » bloqué ; débloqué au premier signe de progression", async () => {
    let progress: ((p: ModelInstallProgress) => void) | null = null;
    installBridge(
      makeBridge({
        installModel: vi.fn().mockReturnValue(new Promise(() => {})),
        onModelInstallProgress: vi.fn().mockImplementation((cb: (p: ModelInstallProgress) => void) => {
          progress = cb;
          return () => {};
        }),
      }),
    );
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="model" />);
    await modelToPack();
    await waitFor(() => expect(footerButton(/Suivant|Continuer sans bibliothèque/)).toHaveProperty("disabled", true));
    expect(within(footer()).getByTestId("onboarding-blocked-reason").textContent).toBe(
      "Démarrage du téléchargement du modèle…",
    );
    await waitFor(() => expect(progress).not.toBeNull());
    act(() => progress!({ model: "m", status: "pulling", percent: 1 }));
    await waitFor(() => expect(footerButton(/Suivant|Continuer sans bibliothèque/)).toHaveProperty("disabled", false));
  });
});

describe("Bibliothèque : compte gratuit, compte payant hors ligne", () => {
  const OFFLINE = { kind: "offline", checkedAt: "2026-11-25T12:00:00.000Z" };
  const paidBridge = (getLegalApiHealth: ReturnType<typeof vi.fn>) =>
    makeBridge({
      getLicenseStatus: vi.fn().mockResolvedValue({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true }),
      getLegalApiHealth,
    } as unknown as Partial<PraxiaBridge>);

  it("compte gratuit : l'encadré des avantages de l'abonnement est au-dessus de « Continuer sans bibliothèque »", async () => {
    asProduction();
    installBridge(makeBridge());
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="pack" />);
    await waitHeading("Votre bibliothèque juridique");
    const box = screen.getByTestId("pack-subscription");
    const button = footerButton("Continuer sans bibliothèque");
    expect(box.textContent).toMatch(/Avec l'abonnement Praxia/);
    expect(box.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(footer()).queryByTestId("pack-retry")).toBeNull();
  });

  for (const mode of ["production", "développement"] as const) {
    it(`compte payant hors ligne (${mode}) : « Réessayer » seulement, jamais « Continuer sans bibliothèque »`, async () => {
      if (mode === "production") asProduction();
      const getLegalApiHealth = vi.fn().mockResolvedValue(OFFLINE);
      installBridge(paidBridge(getLegalApiHealth));
      render(<OnboardingWizard onComplete={vi.fn()} initialStep="pack" />);
      await waitHeading("Votre bibliothèque juridique");
      const retry = await within(footer()).findByTestId("pack-retry");
      expect(retry.textContent).toBe("Réessayer");
      expect(screen.queryByText("Continuer sans bibliothèque")).toBeNull();
      expect(within(footer()).queryByRole("button", { name: "Suivant" })).toBeNull();
      expect(screen.queryByTestId("pack-subscription")).toBeNull();
      expect(within(footer()).getByTestId("onboarding-blocked-reason").textContent).toMatch(/bibliothèque juridique ne répond pas/);
    });
  }

  it("compte payant hors ligne : « Réessayer » relance la sonde ; service revenu → « Suivant »", async () => {
    asProduction();
    const getLegalApiHealth = vi
      .fn()
      .mockResolvedValueOnce(OFFLINE)
      .mockResolvedValueOnce(OFFLINE)
      .mockResolvedValue({ kind: "ok", checkedAt: "2026-11-25T12:01:00.000Z", health: { ok: true, phase: "ready", sources: [] } });
    installBridge(paidBridge(getLegalApiHealth));
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="pack" />);
    const retry = await within(footer()).findByTestId("pack-retry");
    const before = getLegalApiHealth.mock.calls.length;
    fireEvent.click(retry);
    await waitFor(() => expect(getLegalApiHealth.mock.calls.length).toBe(before + 1));
    await waitFor(() => expect(footerButton("Suivant")).toHaveProperty("disabled", false));
    expect(within(footer()).queryByTestId("pack-retry")).toBeNull();
  });
});

describe("Bibliothèque sans licence", () => {
  it("le bouton du pied dit le choix : « Continuer sans bibliothèque »", async () => {
    asProduction();
    installBridge(makeBridge());
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="pack" />);
    await waitHeading("Votre bibliothèque juridique");
    expect(footerButton("Continuer sans bibliothèque")).toHaveProperty("disabled", false);
    expect(within(footer()).queryByRole("button", { name: "Passer" })).toBeNull();
  });
});
