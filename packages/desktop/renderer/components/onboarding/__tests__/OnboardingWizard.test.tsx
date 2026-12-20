import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within, act } from "@testing-library/react";
import { OnboardingWizard } from "../OnboardingWizard";
import type { LegalKnowledgeInstallResult, PraxiaBridge } from "../../../praxia-bridge.d";
import { configureOnline, makeOnlineBridge } from "./online-test-bridge";
import { acceptCharterInWizard } from "./charter-test-helpers";

const MNEMONIC = "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima";

function makeBridge(overrides: Partial<PraxiaBridge> = {}): PraxiaBridge {
  return {
    getStorageInfo: vi.fn().mockResolvedValue({
      configured: true,
      dataRoot: "/Users/test/Praxia",
      // 16 Go → palier « standard » : reco étude RAG = qwen3.5:9b.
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
    setLegalJurisdiction: vi.fn().mockResolvedValue({
      selectedJurisdictionId: "FR",
      selectedAt: "now",
      lastUpdateCheckAt: null,
      repositoryConfigured: true,
      storageConfigured: true,
      pack: { status: "not_installed", jurisdictionId: "FR" },
    }),
    installLegalKnowledge: vi.fn().mockResolvedValue({ status: "skipped", reason: "not_selected" }),
    startLocalServices: vi.fn().mockResolvedValue({ ready: true }),
    ensureDefaultModel: vi.fn().mockResolvedValue({ status: "installed", model: "m", displayName: "M" }),
    installModel: vi.fn().mockResolvedValue({ status: "installed", model: "m", displayName: "M" }),
    onModelInstallProgress: vi.fn().mockReturnValue(() => {}),
    getSetupMnemonic: vi.fn().mockResolvedValue(MNEMONIC),
    getSetupMnemonicStatus: vi.fn().mockResolvedValue("pending"),
    ackSetupMnemonic: vi.fn().mockResolvedValue(undefined),
    saveRecoveryPhrase: vi.fn().mockResolvedValue({ saved: false }),
    activateLicense: vi.fn().mockResolvedValue({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true }),
    getLicenseStatus: vi.fn().mockResolvedValue({ valid: true, status: "active", offlineGrace: false, updatesAllowed: true }),
    ...overrides,
  };
}

function installBridge(bridge: PraxiaBridge) {
  (window as unknown as { praxia?: PraxiaBridge }).praxia = bridge;
}

// Le titre H1 de l'étape courante (les libellés de la sidebar partagent certains mots).
function heading(): string {
  return screen.getByRole("heading", { level: 1 }).textContent ?? "";
}

async function waitHeading(text: string) {
  await waitFor(() => expect(heading()).toContain(text));
}

// Choisit « Sur ce Mac » à l'étape mode d'utilisation puis continue vers le modèle (avant le stockage).
async function chooseStandalone() {
  await waitHeading("Mode d'utilisation");
  fireEvent.click(screen.getByTestId("usage-mode-standalone"));
  fireEvent.click(screen.getByTestId("usage-standalone-continue"));
  await waitHeading("Modèle IA");
}

// Modèle → stockage : « Passer » (aucun téléchargement) ou « Suivant » (téléchargement après le stockage).
async function modelToStorage(button: "Passer" | "Suivant" = "Passer") {
  fireEvent.click(screen.getByRole("button", { name: button }));
  await waitHeading("Stockage");
}

beforeEach(() => {
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
});

afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
  vi.restoreAllMocks();
});

// Avance du welcome jusqu'à l'étape recovery en suivant les boutons.
async function goToRecovery() {
  fireEvent.click(screen.getByText("C'est parti")); // welcome -> account
  await waitHeading("Votre compte");
  fireEvent.click(screen.getByRole("button", { name: "Passer" })); // account -> usage-mode (mode découverte)
  await chooseStandalone(); // usage-mode -> model
  await modelToStorage(); // model -> storage (sans pull)
  fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // storage -> pack
  await waitHeading("Votre bibliothèque juridique");
  fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // pack -> recovery
  await waitHeading("Phrase de récupération");
}

describe("OnboardingWizard", () => {
  it("« Suivant » sur le pack (carte sélectionnée + licence active) lance le téléchargement en arrière-plan", async () => {
    const installLegalKnowledge = vi.fn().mockResolvedValue({ status: "started" });
    const loginAndActivateLicense = vi.fn().mockResolvedValue({ ok: true, cabinetName: "Cabinet X" });
    installBridge(makeBridge({ installLegalKnowledge, loginAndActivateLicense }));
    render(<OnboardingWizard onComplete={vi.fn()} />);

    fireEvent.click(screen.getByText("C'est parti"));
    await waitHeading("Votre compte");
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: "a@b.fr" } });
    fireEvent.change(screen.getByLabelText(/Mot de passe/i), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: /Connecter et activer/i }));
    await chooseStandalone(); // usage-mode -> model
    await modelToStorage();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // storage -> pack
    await waitHeading("Votre bibliothèque juridique");
    // Carte France sélectionnée par défaut → « Suivant » déclenche l'install SANS bloquer.
    fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // pack -> recovery
    await waitHeading("Phrase de récupération");
    await waitFor(() => expect(installLegalKnowledge).toHaveBeenCalledTimes(1));
  });

  it("bibliothèque en ligne en service : aucun téléchargement de pack, le droit applicable FR est enregistré", async () => {
    const installLegalKnowledge = vi.fn();
    const setLegalJurisdiction = vi.fn().mockResolvedValue({});
    const loginAndActivateLicense = vi.fn().mockResolvedValue({ ok: true, cabinetName: "Cabinet X" });
    installBridge(
      makeBridge({
        installLegalKnowledge,
        setLegalJurisdiction,
        loginAndActivateLicense,
        // Hors connexion d'abord : la bibliothèque en ligne reste « en service » (jamais de retour au pack), et le
        // compte payant n'a que « Réessayer » ; le service répond au second essai.
        getLegalApiHealth: vi
          .fn()
          .mockResolvedValueOnce({ kind: "offline", checkedAt: "2026-11-21T00:00:00.000Z" })
          .mockResolvedValueOnce({ kind: "offline", checkedAt: "2026-11-21T00:00:00.000Z" })
          .mockResolvedValue({ kind: "ok", checkedAt: "2026-11-21T00:01:00.000Z", health: { ok: true, phase: "ready", sources: [] } }),
      }),
    );
    render(<OnboardingWizard onComplete={vi.fn()} />);

    fireEvent.click(screen.getByText("C'est parti"));
    await waitHeading("Votre compte");
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: "a@b.fr" } });
    fireEvent.change(screen.getByLabelText(/Mot de passe/i), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: /Connecter et activer/i }));
    await chooseStandalone(); // usage-mode -> model
    await modelToStorage();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // storage -> pack
    await waitHeading("Votre bibliothèque juridique");
    expect(screen.getByText(/Rien à télécharger/)).not.toBeNull();
    fireEvent.click(await screen.findByTestId("pack-retry"));
    fireEvent.click(await screen.findByRole("button", { name: "Suivant" })); // pack -> recovery
    await waitHeading("Phrase de récupération");
    expect(setLegalJurisdiction).toHaveBeenCalledWith("FR");
    expect(installLegalKnowledge).not.toHaveBeenCalled();
  });

  it("bibliothèque en ligne désactivée par l'exploitant : le téléchargement du pack part comme avant", async () => {
    const installLegalKnowledge = vi.fn().mockResolvedValue({ status: "started" });
    const loginAndActivateLicense = vi.fn().mockResolvedValue({ ok: true, cabinetName: "Cabinet X" });
    installBridge(
      makeBridge({
        installLegalKnowledge,
        loginAndActivateLicense,
        getLegalApiHealth: vi.fn().mockResolvedValue({ kind: "error", checkedAt: "2026-11-21T00:00:00.000Z", reason: "disabled" }),
      }),
    );
    render(<OnboardingWizard onComplete={vi.fn()} />);

    fireEvent.click(screen.getByText("C'est parti"));
    await waitHeading("Votre compte");
    fireEvent.change(screen.getByLabelText(/Email/i), { target: { value: "a@b.fr" } });
    fireEvent.change(screen.getByLabelText(/Mot de passe/i), { target: { value: "secret" } });
    fireEvent.click(screen.getByRole("button", { name: /Connecter et activer/i }));
    await chooseStandalone(); // usage-mode -> model
    await modelToStorage();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitHeading("Votre bibliothèque juridique");
    expect(screen.queryByText(/Rien à télécharger/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitHeading("Phrase de récupération");
    await waitFor(() => expect(installLegalKnowledge).toHaveBeenCalledTimes(1));
  });

  it("mode découverte (compte passé) : « Suivant » sur le pack n'installe RIEN", async () => {
    const installLegalKnowledge = vi.fn();
    installBridge(
      makeBridge({
        installLegalKnowledge,
        // Vraie découverte : aucune licence active déjà présente sur la machine.
        getLicenseStatus: vi
          .fn()
          .mockResolvedValue({ valid: false, status: "invalid", offlineGrace: false, updatesAllowed: false }),
      }),
    );
    render(<OnboardingWizard onComplete={vi.fn()} />);

    fireEvent.click(screen.getByText("C'est parti"));
    await waitHeading("Votre compte");
    fireEvent.click(screen.getByRole("button", { name: "Passer" }));
    await chooseStandalone(); // usage-mode -> model
    await modelToStorage();
    fireEvent.click(screen.getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ }));
    await waitHeading("Votre bibliothèque juridique");
    fireEvent.click(screen.getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ }));
    await waitHeading("Phrase de récupération");
    expect(installLegalKnowledge).not.toHaveBeenCalled();
  });

  it("navigue à travers les étapes (welcome → compte → stockage)", async () => {
    installBridge(makeBridge());
    render(<OnboardingWizard onComplete={vi.fn()} />);

    expect(heading()).toContain("Bienvenue dans Praxia");
    fireEvent.click(screen.getByText("C'est parti"));
    await waitHeading("Votre compte");
  });

  it("welcome n'a plus le bouton doublon « Plus tard, accéder à l'app », ni « Plus tard » avant la phrase confirmée", () => {
    installBridge(makeBridge());
    render(<OnboardingWizard onComplete={vi.fn()} />);

    expect(screen.queryByText(/Plus tard, accéder/)).toBeNull();
    // La phrase de récupération n'est pas confirmée : aucune sortie de l'accueil.
    expect(screen.queryByRole("button", { name: "Plus tard" })).toBeNull();
  });

  it("« Passer » sur le modèle crée quand même le coffre (services démarrés), sans pull", async () => {
    const startLocalServices = vi.fn().mockResolvedValue({ ready: true });
    const ensureDefaultModel = vi.fn();
    const installModel = vi.fn();
    installBridge(makeBridge({ startLocalServices, ensureDefaultModel, installModel }));
    render(<OnboardingWizard onComplete={vi.fn()} />);

    await goToRecovery();

    // Les services (coffre + mnemonic) ont démarré même sans téléchargement du modèle.
    expect(startLocalServices).toHaveBeenCalled();
    expect(ensureDefaultModel).not.toHaveBeenCalled();
    expect(installModel).not.toHaveBeenCalled();
    // La phrase est bien disponible à l'étape recovery.
    expect(await screen.findByTestId("mnemonic-grid")).not.toBeNull();
  });

  it("« Suivant » sur le modèle lance le pull du modèle SÉLECTIONNÉ (reco) sans bloquer", async () => {
    let resolvePull: (v: unknown) => void = () => {};
    const installModel = vi.fn().mockReturnValue(
      new Promise((resolve) => {
        resolvePull = resolve;
      }),
    );
    const ensureDefaultModel = vi.fn();
    installBridge(makeBridge({ installModel, ensureDefaultModel }));
    render(<OnboardingWizard onComplete={vi.fn()} />);

    fireEvent.click(screen.getByText("C'est parti"));
    await waitHeading("Votre compte");
    fireEvent.click(screen.getByRole("button", { name: "Passer" }));
    await chooseStandalone();
    // Les cartes arrivent (RAM 16 Go → palier standard, reco qwen3.5:9b présélectionnée).
    await waitFor(() =>
      expect(document.querySelector('[data-model-card][aria-pressed="true"]')).not.toBeNull(),
    );
    await modelToStorage("Suivant");
    // Pas de dossier de données encore : rien ne se télécharge avant le stockage.
    expect(installModel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // storage -> pack

    // Navigation immédiate alors que le pull n'est PAS terminé.
    await waitHeading("Votre bibliothèque juridique");
    await waitFor(() => expect(installModel).toHaveBeenCalledTimes(1));
    // Le pull cible la SÉLECTION (reco 16 Go = qwen3.5:9b), pas le défaut du main.
    expect(installModel).toHaveBeenCalledWith("qwen3.5:9b");
    expect(ensureDefaultModel).not.toHaveBeenCalled();
    resolvePull({ status: "installed", model: "qwen3.5:9b", displayName: "Qwen 3.5 4B" });
  });

  it("« Suivant » sur le modèle pull la carte CHOISIE par l'utilisateur (pas la reco)", async () => {
    const installModel = vi.fn().mockResolvedValue({ status: "installed", model: "m", displayName: "M" });
    installBridge(makeBridge({ installModel }));
    render(<OnboardingWizard onComplete={vi.fn()} />);

    fireEvent.click(screen.getByText("C'est parti"));
    await waitHeading("Votre compte");
    fireEvent.click(screen.getByRole("button", { name: "Passer" }));
    await chooseStandalone();
    await waitFor(() => expect(screen.getByText("Puissant")).not.toBeNull());

    // L'utilisateur choisit « Puissant » (16 Go → gemma4:12b, option intelligence).
    fireEvent.click(screen.getByText("Puissant").closest("[data-model-card]") as Element);
    await modelToStorage("Suivant");
    fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // storage -> pack

    await waitHeading("Votre bibliothèque juridique");
    await waitFor(() => expect(installModel).toHaveBeenCalledWith("gemma4:12b"));
  });

  it("lit la phrase à l'entrée de l'étape et affiche les mots", async () => {
    const getSetupMnemonic = vi.fn().mockResolvedValue(MNEMONIC);
    installBridge(makeBridge({ getSetupMnemonic }));
    render(<OnboardingWizard onComplete={vi.fn()} />);

    await goToRecovery();

    await waitFor(() => {
      expect(getSetupMnemonic.mock.calls).toHaveLength(1);
    });
    const grid = await screen.findByTestId("mnemonic-grid");
    expect(grid).not.toBeNull();
    expect(grid.querySelectorAll("li")).toHaveLength(12);
    expect(screen.getByText("alpha")).not.toBeNull();
    expect(screen.getByText("lima")).not.toBeNull();
  });

  it("phrase déjà confirmée (relance après confirmation) : message honnête, Suivant permis", async () => {
    const bridge = makeBridge({
      getSetupMnemonic: vi.fn().mockResolvedValue(null),
      getSetupMnemonicStatus: vi.fn().mockResolvedValue("confirmed"),
    });
    installBridge(bridge);
    render(<OnboardingWizard onComplete={vi.fn()} />);

    await goToRecovery();

    expect(await screen.findByText("Phrase déjà confirmée")).not.toBeNull();
    expect(screen.queryByTestId("mnemonic-grid")).toBeNull();
    expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(false);
  });

  it("profil ancien (phrase déjà présentée, plus conservée) : la vérité, sans promesse « Réglages », et un accusé explicite", async () => {
    const ackSetupMnemonic = vi.fn().mockResolvedValue(undefined);
    const acknowledgeRecoveryUnavailable = vi.fn().mockResolvedValue(undefined);
    installBridge(
      makeBridge({
        getSetupMnemonic: vi.fn().mockResolvedValue(null),
        getSetupMnemonicStatus: vi.fn().mockResolvedValue("unavailable"),
        ackSetupMnemonic,
        acknowledgeRecoveryUnavailable,
      }),
    );
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await goToRecovery();
    expect(await screen.findByText("Phrase de récupération indisponible")).not.toBeNull();
    const main = screen.getByRole("main");
    expect(main.textContent).toContain("ne peut pas en générer une nouvelle");
    expect(main.textContent).not.toMatch(/Réglages|support/);
    expect(screen.queryByRole("button", { name: "Passer" })).toBeNull();
    const next = screen.getByRole("button", { name: "Suivant" });
    expect(next.hasAttribute("disabled")).toBe(true);
    fireEvent.click(screen.getByLabelText(/J'ai compris que ce coffre n'a pas de phrase/i));
    fireEvent.click(next);
    await waitHeading("Charte d'usage");
    // Prise d'acte distincte : jamais le marqueur d'une vraie confirmation.
    expect(acknowledgeRecoveryUnavailable).toHaveBeenCalledTimes(1);
    expect(ackSetupMnemonic).not.toHaveBeenCalled();
    await acceptCharterInWizard();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitFor(() => expect(screen.getByText(/Il reste des points à régler/)).not.toBeNull());
    const line = within(screen.getByRole("main")).getByText(/^Phrase de récupération$/).closest("[data-ready-line]");
    expect(line?.getAttribute("data-state")).toBe("todo");
    expect(line?.textContent).toContain("aucune phrase disponible pour ce coffre");
    expect(screen.getByRole("main").textContent).not.toMatch(/confirmé|notée/);
  });

  it("profil ancien déjà pris en compte (relance) : rappel exact, jamais « Vous avez confirmé avoir noté »", async () => {
    installBridge(
      makeBridge({
        getSetupMnemonic: vi.fn().mockResolvedValue(null),
        getSetupMnemonicStatus: vi.fn().mockResolvedValue("unavailable-acknowledged"),
      }),
    );
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await goToRecovery();
    expect(await screen.findByText("Phrase de récupération indisponible")).not.toBeNull();
    const main = screen.getByRole("main");
    expect(main.textContent).toContain("Vous avez déjà pris acte");
    expect(main.textContent).not.toContain("Vous avez confirmé avoir noté");
    expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(false);
  });

  it("« Suivant » après la coche confirme la phrase (seul appel qui l'efface) ; échec : on reste sur l'étape", async () => {
    const ackSetupMnemonic = vi.fn().mockRejectedValueOnce(new Error("disque")).mockResolvedValue(undefined);
    installBridge(makeBridge({ ackSetupMnemonic }));
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await goToRecovery();
    await screen.findByTestId("mnemonic-grid");
    expect(ackSetupMnemonic).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    expect((await screen.findByRole("alert")).textContent).toContain("La confirmation n'a pas pu être enregistrée");
    expect(heading()).toContain("Phrase de récupération");
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitHeading("Charte d'usage");
    expect(ackSetupMnemonic).toHaveBeenCalledTimes(2);
  });

  it("phrase non confirmée : retour à une étape précédente par la barre latérale, puis la phrase est relue et toujours exigée", async () => {
    const getSetupMnemonic = vi.fn().mockResolvedValue(MNEMONIC);
    const ackSetupMnemonic = vi.fn().mockResolvedValue(undefined);
    installBridge(makeBridge({ getSetupMnemonic, ackSetupMnemonic }));
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await goToRecovery();
    await screen.findByTestId("mnemonic-grid");
    const nav = screen.getByRole("navigation", { name: "Étapes" });
    fireEvent.click(within(nav).getByText("Modèle IA"));
    await waitHeading("Modèle IA");
    fireEvent.click(within(nav).getByText("Phrase de récupération"));
    await waitHeading("Phrase de récupération");
    expect(await screen.findByTestId("mnemonic-grid")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Passer" })).toBeNull();
    expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(true);
    expect(ackSetupMnemonic).not.toHaveBeenCalled();
  });

  it("relance de l'app avec une phrase non confirmée : l'accueil s'ouvre sur l'étape de la phrase", async () => {
    installBridge(makeBridge());
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="recovery" />);
    await waitHeading("Phrase de récupération");
    expect(await screen.findByTestId("mnemonic-grid")).not.toBeNull();
    expect(screen.queryByRole("button", { name: "Plus tard" })).toBeNull();
  });

  it("fichier exporté de la phrase : « ATTENTION : », aucun emoji", async () => {
    const saveRecoveryPhrase = vi.fn().mockResolvedValue({ saved: false });
    installBridge(makeBridge({ saveRecoveryPhrase }));
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="recovery" />);
    await screen.findByTestId("mnemonic-grid");
    fireEvent.click(screen.getByRole("button", { name: /Enregistrer/ }));
    await waitFor(() => expect(saveRecoveryPhrase).toHaveBeenCalledTimes(1));
    const contenu = String(saveRecoveryPhrase.mock.calls[0]?.[0]);
    expect(contenu).toContain("ATTENTION : ");
    expect(contenu).not.toContain("⚠️");
    expect(contenu).not.toMatch(/\p{Extended_Pictographic}|\p{Regional_Indicator}/u);
  });

  it("bloque Suivant tant que la case BIP39 n'est pas cochée", async () => {
    installBridge(makeBridge());
    render(<OnboardingWizard onComplete={vi.fn()} />);

    await goToRecovery();
    await screen.findByTestId("mnemonic-grid");

    const next = screen.getByRole("button", { name: "Suivant" });
    expect(next.hasAttribute("disabled")).toBe(true);

    fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
    expect(next.hasAttribute("disabled")).toBe(false);
  });

  it("bloque Suivant tant que la charte n'est pas acceptée", async () => {
    installBridge(makeBridge());
    render(<OnboardingWizard onComplete={vi.fn()} />);

    await goToRecovery();
    await screen.findByTestId("mnemonic-grid");
    fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
    fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // recovery -> charter
    await waitHeading("Charte d'usage");

    const next = screen.getByRole("button", { name: "Suivant" });
    expect(next.hasAttribute("disabled")).toBe(true);
    await acceptCharterInWizard();
    expect(next.hasAttribute("disabled")).toBe(false);
  });

  it("appelle onComplete('tour') ou onComplete('none') à la dernière étape", async () => {
    const onComplete = vi.fn();
    // Téléchargement du pack réellement lancé (pas « skipped ») : l'écran final peut annoncer « Tout est prêt ».
    installBridge(makeBridge({ installLegalKnowledge: vi.fn(() => new Promise<LegalKnowledgeInstallResult>(() => {})) }));
    render(<OnboardingWizard onComplete={onComplete} />);

    await goToRecovery();
    await screen.findByTestId("mnemonic-grid");
    fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
    fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // -> charter
    await waitHeading("Charte d'usage");
    await acceptCharterInWizard();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // -> ready
    await waitFor(() => expect(screen.getByText(/Posez votre première question/)).not.toBeNull());

    // La fin de l'accueil attend les services puis la finalisation de la charte : onComplete arrive après.
    fireEvent.click(screen.getByRole("button", { name: /Découvrir Praxia/ }));
    await waitFor(() => expect(onComplete).toHaveBeenLastCalledWith("tour"));
    fireEvent.click(screen.getByRole("button", { name: /Explorer seul/ }));
    await waitFor(() => expect(onComplete).toHaveBeenLastCalledWith("none"));
  });

  it("le « Plus tard » du header n'apparaît qu'après la phrase confirmée ET la charte acceptée, et complète alors sans demander le tour", async () => {
    const onComplete = vi.fn();
    installBridge(makeBridge());
    render(<OnboardingWizard onComplete={onComplete} />);

    await goToRecovery();
    await screen.findByTestId("mnemonic-grid");
    expect(screen.queryByRole("button", { name: "Plus tard" })).toBeNull();
    fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitHeading("Charte d'usage");
    expect(screen.queryByRole("button", { name: "Plus tard" })).toBeNull();
    await acceptCharterInWizard();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitHeading("Prêt");
    fireEvent.click(screen.getByRole("button", { name: "Plus tard" }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("none"));
  });

  it("phrase confirmée : en revenant sur l'étape, elle n'est plus affichée", async () => {
    const getSetupMnemonic = vi.fn().mockResolvedValue(MNEMONIC);
    installBridge(makeBridge({ getSetupMnemonic }));
    render(<OnboardingWizard onComplete={vi.fn()} />);

    await goToRecovery();
    await screen.findByTestId("mnemonic-grid");
    fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
    fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // recovery -> charter
    await waitHeading("Charte d'usage");

    // Retour à l'étape recovery via la sidebar : la phrase confirmée a été effacée du state et n'est pas relue.
    fireEvent.click(screen.getByText("Phrase de récupération"));
    await waitHeading("Phrase de récupération");
    expect(await screen.findByText("Phrase déjà confirmée")).not.toBeNull();
    expect(screen.queryByTestId("mnemonic-grid")).toBeNull();
    expect(getSetupMnemonic.mock.calls).toHaveLength(1);
  });

  it("ne journalise jamais la phrase BIP39 dans la console", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const infoSpy = vi.spyOn(console, "info").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    installBridge(makeBridge());
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await goToRecovery();
    await screen.findByTestId("mnemonic-grid");

    const allArgs = [
      ...logSpy.mock.calls,
      ...infoSpy.mock.calls,
      ...warnSpy.mock.calls,
      ...errorSpy.mock.calls,
    ]
      .flat()
      .map((a) => String(a))
      .join(" ");

    expect(allArgs).not.toContain("alpha");
    expect(allArgs).not.toContain(MNEMONIC);
  });

  describe("étapes requises et écran final", () => {
    it("la barre des étapes ne permet pas de sauter en avant une étape non atteinte", () => {
      installBridge(makeBridge());
      render(<OnboardingWizard onComplete={vi.fn()} />);
      const nav = screen.getByRole("navigation", { name: "Étapes" });
      const ready = Array.from(nav.querySelectorAll("button")).find((b) => b.textContent?.includes("Prêt"));
      const charter = Array.from(nav.querySelectorAll("button")).find((b) => b.textContent?.includes("Charte"));
      expect(ready?.hasAttribute("disabled")).toBe(true);
      expect(charter?.hasAttribute("disabled")).toBe(true);
      if (ready) fireEvent.click(ready);
      expect(heading()).toContain("Bienvenue");
    });

    it("phrase de récupération en cours de chargement : ni « Passer » ni « Suivant »", async () => {
      // La phrase n'arrive jamais : l'étape reste en chargement.
      installBridge(makeBridge({ getSetupMnemonic: vi.fn(() => new Promise<string | null>(() => {})) }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await goToRecovery();
      expect(screen.getByText("Chargement…")).not.toBeNull();
      expect(screen.queryByRole("button", { name: "Passer" })).toBeNull();
      expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(true);
    });

    it("phrase impossible à afficher : ni « Passer » ni « Suivant » ni « Plus tard », aucune promesse « Réglages », « Réessayer » relance le coffre", async () => {
      const startLocalServices = vi.fn().mockRejectedValueOnce(new Error("coffre")).mockResolvedValue({ ready: true });
      const getSetupMnemonic = vi.fn().mockRejectedValueOnce(new Error("coffre")).mockResolvedValue(MNEMONIC);
      installBridge(makeBridge({ startLocalServices, getSetupMnemonic }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await goToRecovery();
      await screen.findByText("Impossible d'afficher la phrase");
      expect(screen.getByRole("main").textContent).not.toContain("Réglages");
      expect(screen.queryByRole("button", { name: "Passer" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Plus tard" })).toBeNull();
      expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
      expect(await screen.findByTestId("mnemonic-grid")).not.toBeNull();
      expect(startLocalServices).toHaveBeenCalledTimes(2);
    });

    it("coffre pas encore créé (état « absent ») : même écran d'échec, pas de fausse « phrase indisponible »", async () => {
      installBridge(
        makeBridge({
          getSetupMnemonic: vi.fn().mockResolvedValue(null),
          getSetupMnemonicStatus: vi.fn().mockResolvedValue("absent"),
        }),
      );
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await goToRecovery();
      expect(await screen.findByText("Impossible d'afficher la phrase")).not.toBeNull();
      expect(screen.queryByText("Phrase de récupération indisponible")).toBeNull();
    });

    it("bibliothèque : « Passer » sur le pack ne prétend pas qu'un téléchargement est en cours", async () => {
      const installLegalKnowledge = vi.fn();
      installBridge(makeBridge({ installLegalKnowledge }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      fireEvent.click(screen.getByText("C'est parti"));
      await waitHeading("Votre compte");
      fireEvent.click(screen.getByRole("button", { name: "Passer" }));
      await chooseStandalone();
      await modelToStorage();
      fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // storage -> pack
      await waitHeading("Votre bibliothèque juridique");
      fireEvent.click(screen.getByRole("button", { name: "Passer" })); // pack -> recovery, sans téléchargement
      await screen.findByTestId("mnemonic-grid");
      fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
      fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
      await waitHeading("Charte d'usage");
      await acceptCharterInWizard();
      fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
      await waitFor(() => expect(screen.getByText(/Il reste des points à régler/)).not.toBeNull());
      expect(installLegalKnowledge).not.toHaveBeenCalled();
      const main = screen.getByRole("main");
      expect(main.textContent).not.toContain("téléchargement en cours");
      expect(within(main).getByText(/^Bibliothèque juridique France$/).closest("[data-ready-line]")?.getAttribute("data-state")).toBe("todo");
    });

    it("bibliothèque : un téléchargement refusé par le processus principal (« skipped ») n'est pas annoncé en cours", async () => {
      installBridge(makeBridge({ installLegalKnowledge: vi.fn().mockResolvedValue({ status: "skipped", reason: "insufficient_disk" }) }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await goToRecovery();
      await screen.findByTestId("mnemonic-grid");
      fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
      fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
      await waitHeading("Charte d'usage");
      await acceptCharterInWizard();
      fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
      await waitFor(() => expect(screen.getByText(/Il reste des points à régler/)).not.toBeNull());
      expect(screen.getByRole("main").textContent).not.toContain("téléchargement en cours");
    });

    it("bibliothèque déjà installée (lue chez le processus principal) : cochée", async () => {
      installBridge(
        makeBridge({
          getLegalKnowledgeStatus: vi.fn().mockResolvedValue({
            selectedJurisdictionId: "FR",
            selectedAt: null,
            lastUpdateCheckAt: null,
            repositoryConfigured: true,
            storageConfigured: true,
            pack: { status: "installed", jurisdictionId: "FR", packId: "p", version: "1", installedAt: "x", activeDir: "/d", previousVersion: null },
          }),
        }),
      );
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await goToRecovery();
      await screen.findByTestId("mnemonic-grid");
      fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
      fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
      await waitHeading("Charte d'usage");
      await acceptCharterInWizard();
      fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
      await waitFor(() => expect(screen.getByText(/Posez votre première question/)).not.toBeNull());
      const main = within(screen.getByRole("main"));
      expect(main.getByText(/^Bibliothèque juridique France$/).closest("[data-ready-line]")?.getAttribute("data-state")).toBe("done");
    });

    it("presse-papiers : « Copier » passe par le processus principal (sans transmettre la phrase), avertissement exact", async () => {
      const writeText = vi.fn(() => Promise.resolve());
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText, readText: vi.fn() } });
      const copySetupMnemonic = vi.fn().mockResolvedValue({ copied: true });
      installBridge(makeBridge({ copySetupMnemonic }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await goToRecovery();
      await screen.findByTestId("mnemonic-grid");
      fireEvent.click(screen.getByRole("button", { name: "Copier" }));
      const notice = await screen.findByText(/effacée du presse-papiers dans 60 s/);
      expect(copySetupMnemonic).toHaveBeenCalledWith();
      // Le renderer ne touche jamais au presse-papiers (refusé dans l'app réelle).
      expect(writeText).not.toHaveBeenCalled();
      expect(notice.textContent).toContain("à la fermeture de Praxia");
      expect(screen.getByText(/presse-papiers universel/)).not.toBeNull();
    });

    it("presse-papiers : copie refusée par le processus principal → aucune annonce d'effacement", async () => {
      const copySetupMnemonic = vi.fn().mockResolvedValue({ copied: false });
      installBridge(makeBridge({ copySetupMnemonic }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await goToRecovery();
      await screen.findByTestId("mnemonic-grid");
      fireEvent.click(screen.getByRole("button", { name: "Copier" }));
      await waitFor(() => expect(copySetupMnemonic).toHaveBeenCalled());
      await new Promise((r) => setTimeout(r, 20));
      expect(screen.queryByText(/effacée du presse-papiers/)).toBeNull();
      expect(screen.getByRole("button", { name: "Copier" })).not.toBeNull();
    });

    it("parcours complet : stockage, phrase et charte cochés d'après l'état réel", async () => {
      // Le processus principal a vraiment lancé le téléchargement (l'installation ne se termine pas pendant le test).
      installBridge(makeBridge({ installLegalKnowledge: vi.fn(() => new Promise<LegalKnowledgeInstallResult>(() => {})) }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await goToRecovery();
      await screen.findByTestId("mnemonic-grid");
      fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
      fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
      await waitHeading("Charte d'usage");
      await acceptCharterInWizard();
      fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
      await waitFor(() => expect(screen.getByText(/Posez votre première question/)).not.toBeNull());
      const main = within(screen.getByRole("main"));
      const state = (label: RegExp) => main.getByText(label).closest("[data-ready-line]")?.getAttribute("data-state");
      expect(state(/^Stockage local chiffré \(AES-256\)$/)).toBe("done");
      expect(state(/^Phrase de récupération$/)).toBe("done");
      expect(state(/^Charte acceptée$/)).toBe("done");
      // Licence active et carte France cochée : le téléchargement est lancé, pas encore fini.
      expect(state(/^Bibliothèque juridique France$/)).toBe("pending");
    });
  });

  describe("modèle avant stockage, espace calculé, refus typés", () => {
    const GIB = 1024 ** 3;
    function health(freeBytes: number) {
      return vi.fn().mockResolvedValue({ freeBytes, homeFreeBytes: null, sameVolumeAsHome: true, warnings: [] });
    }
    async function toModel() {
      fireEvent.click(screen.getByText("C'est parti"));
      await waitHeading("Votre compte");
      fireEvent.click(screen.getByRole("button", { name: "Passer" }));
      await chooseStandalone();
      await waitFor(() => expect(document.querySelector('[data-model-card][aria-pressed="true"]')).not.toBeNull());
    }

    it("ordre des étapes : modèle, puis stockage, puis bibliothèque", () => {
      installBridge(makeBridge());
      render(<OnboardingWizard onComplete={vi.fn()} />);
      const nav = screen.getByRole("navigation");
      const labels = within(nav)
        .getAllByRole("button")
        .map((b) => b.textContent ?? "");
      const at = (label: string) => labels.findIndex((l) => l.includes(label));
      expect(at("Mode d'utilisation")).toBeLessThan(at("Modèle IA"));
      expect(at("Modèle IA")).toBeLessThan(at("Stockage"));
      expect(at("Stockage")).toBeLessThan(at("Bibliothèque juridique"));
      expect(at("Bibliothèque juridique")).toBeLessThan(at("Phrase de récupération"));
    });

    it("modèle sur ce Mac : 4 Go libres ne suffisent pas, « Suivant » bloqué", async () => {
      installBridge(makeBridge({ getStorageHealth: health(4 * GIB) }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await toModel();
      await modelToStorage("Suivant");
      expect(await screen.findByText(/Espace insuffisant : 4\s*Go disponibles/)).not.toBeNull();
      expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(true);
    });

    it("dossier hors du dossier personnel : le code du principal donne la phrase de la spec, « Suivant » bloqué", async () => {
      installBridge(makeBridge({ getStorageHealth: vi.fn().mockResolvedValue({ ok: false, code: "outside-home" }) }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await toModel();
      await modelToStorage("Suivant");
      expect(await screen.findByText("Choisissez un dossier situé dans votre dossier personnel.")).not.toBeNull();
      expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(true);
    });

    it("modèle en ligne : le même disque suffit, rien à télécharger, aucun modèle installé", async () => {
      const installModel = vi.fn();
      const chooseStorage = vi.fn().mockResolvedValue({ configured: true, dataRoot: "/Users/test/Praxia", restarted: false });
      installBridge(makeBridge({ getStorageHealth: health(4 * GIB), installModel, chooseStorage, onlineProviders: makeOnlineBridge() }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await toModel();
      fireEvent.click(screen.getByTestId("model-location-online"));
      // Fournisseur, clé, cases et modèle exigés avant « Suivant ».
      expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(true);
      expect(screen.getByText("Choisissez un fournisseur pour continuer.")).not.toBeNull();
      await configureOnline();
      await modelToStorage("Suivant");
      await screen.findByText("Total sur ce disque");
      expect(screen.queryByText(/Espace insuffisant/)).toBeNull();
      expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "Changer de dossier" }));
      await waitFor(() => expect(chooseStorage).toHaveBeenCalledWith({ chatModel: "online" }));
      fireEvent.click(screen.getByRole("button", { name: "Suivant" })); // storage -> pack
      await waitHeading("Votre bibliothèque juridique");
      expect(installModel).not.toHaveBeenCalled();
    });

    it("modèle passé : il n'est pas compté, 4 Go libres suffisent et le choix du dossier le dit", async () => {
      const chooseStorage = vi.fn().mockResolvedValue({ configured: false, canceled: true });
      installBridge(makeBridge({ getStorageHealth: health(4 * GIB), chooseStorage }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await toModel();
      await modelToStorage("Passer");
      await screen.findByText("Total sur ce disque");
      expect(screen.queryByText(/Espace insuffisant/)).toBeNull();
      expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(false);
      fireEvent.click(screen.getByRole("button", { name: "Changer de dossier" }));
      await waitFor(() => expect(chooseStorage).toHaveBeenCalledWith({ chatModel: "skipped" }));
    });

    it("tout en ligne avec 3,5 Go libres (total requis ≈ 3,3 Go) : « Suivant » n'est pas bloqué", async () => {
      // 3 Go ne suffisent pas : base 1 + recherche 1,2 + anonymisation 1,1 = ≈ 3,3 Go même tout en ligne.
      installBridge(makeBridge({ getStorageHealth: health(3.5 * GIB), onlineProviders: makeOnlineBridge() }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await toModel();
      fireEvent.click(screen.getByTestId("model-location-online"));
      await configureOnline();
      await modelToStorage("Suivant");
      await screen.findByText("Total sur ce disque");
      expect(screen.queryByText(/Espace insuffisant/)).toBeNull();
      expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(false);
    });

    it("le choix du dossier transmet le modèle local choisi", async () => {
      const chooseStorage = vi.fn().mockResolvedValue({ configured: false, canceled: true });
      installBridge(makeBridge({ chooseStorage }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await toModel();
      await modelToStorage("Suivant");
      fireEvent.click(screen.getByRole("button", { name: "Changer de dossier" }));
      await waitFor(() => expect(chooseStorage).toHaveBeenCalledWith({ chatModel: { modelId: "qwen3.5:9b" } }));
    });

    it("refus typé « espace insuffisant » : phrase chiffrée", async () => {
      installBridge(
        makeBridge({
          chooseStorage: vi.fn().mockResolvedValue({
            configured: false,
            code: "insufficient-space",
            availableBytes: 2 * GIB,
            requiredBytes: 9.5 * GIB,
          }),
        }),
      );
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await toModel();
      await modelToStorage();
      fireEvent.click(screen.getByRole("button", { name: "Changer de dossier" }));
      expect(await screen.findByText(/^Il n'y a pas assez de place sur ce disque : 2\s*Go libres, 9,5\s*Go nécessaires\.$/)).not.toBeNull();
    });

    it("mode d'essai, emplacement déjà choisi : « Changer de dossier » désactivé, avec l'explication", async () => {
      installBridge(makeBridge({ getOnboardingState: vi.fn().mockResolvedValue({ initialized: false, trialMode: true }) }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await toModel();
      await modelToStorage();
      await waitFor(() =>
        expect(screen.getByRole("button", { name: "Changer de dossier" }).hasAttribute("disabled")).toBe(true),
      );
      expect(screen.getByText("Mode essai : les données restent dans la copie d'essai. L'emplacement ne peut pas être changé.")).not.toBeNull();
    });

    it("hors essai : « Changer de dossier » reste actif", async () => {
      installBridge(makeBridge({ getOnboardingState: vi.fn().mockResolvedValue({ initialized: false, trialMode: false }) }));
      render(<OnboardingWizard onComplete={vi.fn()} />);
      await toModel();
      await modelToStorage();
      expect(screen.getByRole("button", { name: "Changer de dossier" }).hasAttribute("disabled")).toBe(false);
    });
  });
});

describe("charte : acceptation enregistrée par le processus principal", () => {
  const confirmedBridge = (overrides: Partial<PraxiaBridge>) =>
    makeBridge({ getSetupMnemonic: vi.fn().mockResolvedValue(null), getSetupMnemonicStatus: vi.fn().mockResolvedValue("confirmed"), ...overrides });

  it("« Approuver la charte » passe par le principal (nom, version, empreinte) et garde l'horodatage qu'il renvoie", async () => {
    const { CHARTER_VERSION, charterTextSha256 } = await import("../charter-content");
    const sha = await charterTextSha256();
    const acceptCharter = vi.fn(async (input: { name: string; version: string; textSha256: string }) => ({ ...input, acceptedAt: "2026-01-02T08:00:00.000Z" }));
    const saveCharterCopy = vi.fn(async () => ({ saved: true, path: "/x/praxia-charte-acceptee.pdf" }));
    installBridge(confirmedBridge({ getCharterAcceptance: vi.fn(async () => null), acceptCharter, saveCharterCopy }));
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="charter" />);
    await waitHeading("Charte d'usage");
    await acceptCharterInWizard();
    expect(acceptCharter).toHaveBeenCalledWith({ name: "Jeanne Dupont", version: CHARTER_VERSION, textSha256: sha });
    expect(screen.getByTestId("charter-signature").textContent).toContain("02/01/2026");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Enregistrer une copie \(PDF\)/ }));
    });
    const { CHARTER_SECTIONS } = await import("../charter-content");
    expect(saveCharterCopy).toHaveBeenCalledWith({ sections: CHARTER_SECTIONS });
    expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(false);
  });

  it("« Annuler » avant la fin de l'accueil retire l'acceptation enregistrée : la charte est à approuver de nouveau", async () => {
    const acceptCharter = vi.fn(async (input: { name: string; version: string; textSha256: string }) => ({ ...input, acceptedAt: "2026-01-02T08:00:00.000Z" }));
    const revokeCharter = vi.fn(async () => ({ revoked: true }));
    installBridge(confirmedBridge({ getCharterAcceptance: vi.fn(async () => null), acceptCharter, revokeCharter }));
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="charter" />);
    await waitHeading("Charte d'usage");
    await acceptCharterInWizard();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    await waitFor(() => expect(screen.queryByTestId("charter-signature")).toBeNull());
    expect(revokeCharter).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(true);
  });

  it("« Annuler » refusé par le principal (accueil déjà terminé) : l'acceptation reste affichée", async () => {
    const acceptCharter = vi.fn(async (input: { name: string; version: string; textSha256: string }) => ({ ...input, acceptedAt: "2026-01-02T08:00:00.000Z" }));
    const revokeCharter = vi.fn(async () => ({ revoked: false, reason: "onboarding_done" as const }));
    installBridge(confirmedBridge({ getCharterAcceptance: vi.fn(async () => null), acceptCharter, revokeCharter }));
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="charter" />);
    await waitHeading("Charte d'usage");
    await acceptCharterInWizard();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    });
    expect(revokeCharter).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("charter-signature")).not.toBeNull();
  });

  it("fin de l'accueil : l'acceptation est scellée (plus de retrait depuis l'app)", async () => {
    const acceptCharter = vi.fn(async (input: { name: string; version: string; textSha256: string }) => ({ ...input, acceptedAt: "2026-01-02T08:00:00.000Z" }));
    const finalizeCharter = vi.fn(async () => ({ finalized: true }));
    const onComplete = vi.fn();
    installBridge(makeBridge({ getCharterAcceptance: vi.fn(async () => null), acceptCharter, finalizeCharter }));
    render(<OnboardingWizard onComplete={onComplete} />);
    await goToRecovery();
    await screen.findByTestId("mnemonic-grid");
    fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitHeading("Charte d'usage");
    await acceptCharterInWizard();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitHeading("Prêt");
    fireEvent.click(screen.getByRole("button", { name: /Explorer seul/ }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("none"));
    expect(finalizeCharter).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["le principal n'a aucune acceptation à finaliser", () => Promise.resolve({ finalized: false })],
    ["la finalisation échoue", () => Promise.reject(new Error("ipc"))],
  ])("fin de l'accueil refusée si la charte n'est pas finalisée (%s) : retour à la charte, jamais l'app", async (_nom, outcome) => {
    const acceptCharter = vi.fn(async (input: { name: string; version: string; textSha256: string }) => ({ ...input, acceptedAt: "2026-01-02T08:00:00.000Z" }));
    const finalizeCharter = vi.fn(outcome);
    const onComplete = vi.fn();
    installBridge(makeBridge({ getCharterAcceptance: vi.fn(async () => null), acceptCharter, finalizeCharter }));
    render(<OnboardingWizard onComplete={onComplete} />);
    await goToRecovery();
    await screen.findByTestId("mnemonic-grid");
    fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitHeading("Charte d'usage");
    await acceptCharterInWizard();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitHeading("Prêt");
    fireEvent.click(screen.getByRole("button", { name: /Explorer seul/ }));
    await waitHeading("Charte d'usage");
    expect(finalizeCharter).toHaveBeenCalledTimes(1);
    expect(onComplete).not.toHaveBeenCalled();
    // L'acceptation est à refaire : plus de signature affichée, « Suivant » de nouveau bloqué.
    expect(screen.queryByTestId("charter-signature")).toBeNull();
    expect((screen.getByRole("button", { name: "Suivant" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("fin de l'accueil : l'app ne s'ouvre qu'APRÈS la finalisation de la charte", async () => {
    const acceptCharter = vi.fn(async (input: { name: string; version: string; textSha256: string }) => ({ ...input, acceptedAt: "2026-01-02T08:00:00.000Z" }));
    let release: (v: { finalized: boolean }) => void = () => undefined;
    const finalizeCharter = vi.fn(() => new Promise<{ finalized: boolean }>((r) => (release = r)));
    const onComplete = vi.fn();
    installBridge(makeBridge({ getCharterAcceptance: vi.fn(async () => null), acceptCharter, finalizeCharter }));
    render(<OnboardingWizard onComplete={onComplete} />);
    await goToRecovery();
    await screen.findByTestId("mnemonic-grid");
    fireEvent.click(screen.getByLabelText(/J'ai noté ma phrase/i));
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitHeading("Charte d'usage");
    await acceptCharterInWizard();
    fireEvent.click(screen.getByRole("button", { name: "Suivant" }));
    await waitHeading("Prêt");
    fireEvent.click(screen.getByRole("button", { name: /Explorer seul/ }));
    await waitFor(() => expect(finalizeCharter).toHaveBeenCalledTimes(1));
    expect(onComplete).not.toHaveBeenCalled();
    await act(async () => release({ finalized: true }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledWith("none"));
  });

  it("acceptation déjà enregistrée pour ce texte : l'étape est réglée ; pour un autre texte : à refaire", async () => {
    const { CHARTER_VERSION, charterTextSha256 } = await import("../charter-content");
    const sha = await charterTextSha256();
    const record = { name: "Jeanne Dupont", acceptedAt: "2026-01-02T08:00:00.000Z", version: CHARTER_VERSION, textSha256: sha };
    const getCharterAcceptance = vi.fn(async () => record);
    installBridge(confirmedBridge({ getCharterAcceptance }));
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="charter" />);
    await waitHeading("Charte d'usage");
    await waitFor(() => expect(screen.getByTestId("charter-signature")).not.toBeNull());
    expect(getCharterAcceptance).toHaveBeenCalledWith({ version: CHARTER_VERSION, textSha256: sha });
    cleanup();

    installBridge(confirmedBridge({ getCharterAcceptance: vi.fn(async () => ({ ...record, textSha256: "d".repeat(64) })) }));
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="charter" />);
    await waitHeading("Charte d'usage");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("charter-signature")).toBeNull();
    expect(screen.getByRole("button", { name: "Suivant" }).hasAttribute("disabled")).toBe(true);
  });
});
