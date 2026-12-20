import * as React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, waitFor } from "@testing-library/react";
import { OnboardingGate } from "../OnboardingGate";
import type { PraxiaBridge } from "../../../praxia-bridge.d";

// Le wizard réel exige tout le parcours pour atteindre onComplete : on le
// remplace par un stub qui expose les deux issues ("tour" / "none").
vi.mock("../OnboardingWizard", () => ({
  OnboardingWizard: ({ onComplete, initialStep }: { onComplete: (next: "tour" | "none") => void; initialStep?: string }) => (
    <div data-testid="onboarding-wizard" data-initial-step={initialStep ?? ""}>
      <button type="button" onClick={() => onComplete("tour")}>
        finish-tour
      </button>
      <button type="button" onClick={() => onComplete("none")}>
        finish-none
      </button>
    </div>
  ),
}));

function fakeBridge(): PraxiaBridge {
  return {
    getStorageInfo: vi.fn(),
    chooseStorage: vi.fn(),
    getLegalKnowledgeStatus: vi.fn(),
    setLegalJurisdiction: vi.fn(),
    installLegalKnowledge: vi.fn(),
    startLocalServices: vi.fn(),
    ensureDefaultModel: vi.fn(),
    onModelInstallProgress: vi.fn().mockReturnValue(() => {}),
    getSetupMnemonic: vi.fn().mockResolvedValue(null),
    saveRecoveryPhrase: vi.fn().mockResolvedValue({ saved: false }),
    activateLicense: vi.fn(),
    getLicenseStatus: vi.fn(),
  };
}

beforeEach(() => {
  window.localStorage.clear();
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
  vi.restoreAllMocks();
});

describe("OnboardingGate", () => {
  it("rend les children quand window.praxia est absent (dev/test)", () => {
    render(
      <OnboardingGate>
        <div data-testid="app">app</div>
      </OnboardingGate>,
    );
    expect(screen.getByTestId("app")).not.toBeNull();
    expect(screen.queryByTestId("onboarding-wizard")).toBeNull();
  });

  it("rend le wizard quand le pont est présent et l'onboarding non terminé", () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = fakeBridge();
    render(
      <OnboardingGate>
        <div data-testid="app">app</div>
      </OnboardingGate>,
    );
    expect(screen.getByTestId("onboarding-wizard")).not.toBeNull();
    expect(screen.queryByTestId("app")).toBeNull();
  });

  it("onComplete('tour') → pose praxia.tour.requested=1 et termine l'onboarding", () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = fakeBridge();
    render(
      <OnboardingGate>
        <div data-testid="app">app</div>
      </OnboardingGate>,
    );
    fireEvent.click(screen.getByText("finish-tour"));
    expect(window.localStorage.getItem("praxia.onboarded")).toBe("1");
    expect(window.localStorage.getItem("praxia.tour.requested")).toBe("1");
    expect(screen.getByTestId("app")).not.toBeNull();
  });

  it("onComplete('none') → ne demande PAS le tour", () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = fakeBridge();
    render(
      <OnboardingGate>
        <div data-testid="app">app</div>
      </OnboardingGate>,
    );
    fireEvent.click(screen.getByText("finish-none"));
    expect(window.localStorage.getItem("praxia.onboarded")).toBe("1");
    expect(window.localStorage.getItem("praxia.tour.requested")).toBeNull();
  });

  it("phrase de récupération non confirmée : l'accueil s'impose même marqué terminé, sur l'étape de la phrase", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = {
      ...fakeBridge(),
      getSetupMnemonicStatus: vi.fn().mockResolvedValue("pending"),
    };
    window.localStorage.setItem("praxia.onboarded", "1");
    render(
      <OnboardingGate>
        <div data-testid="app">app</div>
      </OnboardingGate>,
    );
    const wizard = await screen.findByTestId("onboarding-wizard");
    expect(wizard.getAttribute("data-initial-step")).toBe("recovery");
    expect(screen.queryByTestId("app")).toBeNull();
  });

  it("phrase confirmée et accueil terminé : l'app", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = {
      ...fakeBridge(),
      getSetupMnemonicStatus: vi.fn().mockResolvedValue("confirmed"),
    };
    window.localStorage.setItem("praxia.onboarded", "1");
    render(
      <OnboardingGate>
        <div data-testid="app">app</div>
      </OnboardingGate>,
    );
    expect(await screen.findByTestId("app")).not.toBeNull();
    expect(screen.queryByTestId("onboarding-wizard")).toBeNull();
  });

  it("rend les children quand l'onboarding est déjà terminé", () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = fakeBridge();
    window.localStorage.setItem("praxia.onboarded", "1");
    render(
      <OnboardingGate>
        <div data-testid="app">app</div>
      </OnboardingGate>,
    );
    expect(screen.getByTestId("app")).not.toBeNull();
    expect(screen.queryByTestId("onboarding-wizard")).toBeNull();
  });

  it("lecture de l'état en échec puis réussie : réessai, l'app ne s'ouvre qu'avec la réponse", async () => {
    const getSetupMnemonicStatus = vi.fn().mockRejectedValueOnce(new Error("ipc")).mockResolvedValue("confirmed");
    (window as unknown as { praxia?: PraxiaBridge }).praxia = { ...fakeBridge(), getSetupMnemonicStatus };
    window.localStorage.setItem("praxia.onboarded", "1");
    render(
      <OnboardingGate>
        <div data-testid="app">app</div>
      </OnboardingGate>,
    );
    expect(screen.queryByTestId("app")).toBeNull();
    expect(await screen.findByTestId("app", {}, { timeout: 3000 })).not.toBeNull();
    expect(getSetupMnemonicStatus).toHaveBeenCalledTimes(2);
  });

  it("lecture de l'état toujours en échec : écran d'erreur avec « Réessayer », jamais l'app", async () => {
    const getSetupMnemonicStatus = vi.fn().mockRejectedValue(new Error("ipc"));
    (window as unknown as { praxia?: PraxiaBridge }).praxia = { ...fakeBridge(), getSetupMnemonicStatus };
    window.localStorage.setItem("praxia.onboarded", "1");
    render(
      <OnboardingGate>
        <div data-testid="app">app</div>
      </OnboardingGate>,
    );
    const alert = await screen.findByRole("alert", {}, { timeout: 5000 });
    expect(alert.textContent).toContain("phrase de récupération");
    expect(screen.queryByTestId("app")).toBeNull();
    getSetupMnemonicStatus.mockResolvedValue("confirmed");
    fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
    expect(await screen.findByTestId("app", {}, { timeout: 3000 })).not.toBeNull();
  });

  it("services démarrés après l'ouverture (phrase créée) : l'état est relu et l'accueil s'impose sur la phrase", async () => {
    let notify: () => void = () => {};
    // Deux lectures au montage (avant et après la pose de l'écoute), toutes deux avant la création du coffre.
    const getSetupMnemonicStatus = vi
      .fn()
      .mockResolvedValueOnce("absent")
      .mockResolvedValueOnce("absent")
      .mockResolvedValue("pending");
    (window as unknown as { praxia?: PraxiaBridge }).praxia = {
      ...fakeBridge(),
      getSetupMnemonicStatus,
      onRecoveryStatusChanged: (cb: () => void) => {
        notify = cb;
        return () => {};
      },
    };
    window.localStorage.setItem("praxia.onboarded", "1");
    render(
      <OnboardingGate>
        <div data-testid="app">app</div>
      </OnboardingGate>,
    );
    expect(await screen.findByTestId("app")).not.toBeNull();
    act(() => notify());
    const wizard = await screen.findByTestId("onboarding-wizard");
    expect(wizard.getAttribute("data-initial-step")).toBe("recovery");
  });

  it("signal « status-changed » parti avant que l'écoute soit posée : l'état est relu une fois après, la phrase en attente s'impose", async () => {
    // 1re lecture : avant la création du coffre ; le signal part ensuite, avant l'écoute ; 2e lecture : en attente.
    const getSetupMnemonicStatus = vi.fn().mockResolvedValueOnce("absent").mockResolvedValue("pending");
    (window as unknown as { praxia?: PraxiaBridge }).praxia = {
      ...fakeBridge(),
      getSetupMnemonicStatus,
      onRecoveryStatusChanged: () => () => {},
    };
    window.localStorage.setItem("praxia.onboarded", "1");
    render(
      <OnboardingGate>
        <div data-testid="app">app</div>
      </OnboardingGate>,
    );
    const wizard = await screen.findByTestId("onboarding-wizard");
    expect(wizard.getAttribute("data-initial-step")).toBe("recovery");
    expect(getSetupMnemonicStatus).toHaveBeenCalledTimes(2);
  });

  // B1 (relecture de sécurité de #653) : la base est créée à l'étape bibliothèque, AVANT la charte. Une relance
  // entre les deux ne doit jamais ouvrir l'app sans charte signée et finalisée.
  describe("charte non finalisée : jamais l'app", () => {
    const state = (o: { baseExists: boolean; charterFinalized: boolean }) => ({
      initialized: o.baseExists && o.charterFinalized,
      trialMode: false,
      ...o,
    });
    const mount = (bridge: Partial<PraxiaBridge>) => {
      (window as unknown as { praxia?: PraxiaBridge }).praxia = { ...fakeBridge(), ...bridge };
      render(
        <OnboardingGate>
          <div data-testid="app">app</div>
        </OnboardingGate>,
      );
    };

    it("base présente + charte absente ou non finalisée : accueil, repris à l'étape charte", async () => {
      mount({ getOnboardingState: vi.fn().mockResolvedValue(state({ baseExists: true, charterFinalized: false })) });
      const wizard = await screen.findByTestId("onboarding-wizard");
      expect(wizard.getAttribute("data-initial-step")).toBe("charter");
      expect(screen.queryByTestId("app")).toBeNull();
    });

    it("base présente + charte finalisée : l'app", async () => {
      mount({ getOnboardingState: vi.fn().mockResolvedValue(state({ baseExists: true, charterFinalized: true })) });
      expect(await screen.findByTestId("app")).not.toBeNull();
      expect(screen.queryByTestId("onboarding-wizard")).toBeNull();
    });

    it("marqué terminé dans le navigateur (localStorage) mais charte non finalisée : accueil à l'étape charte", async () => {
      window.localStorage.setItem("praxia.onboarded", "1");
      const getOnboardingState = vi.fn().mockResolvedValue(state({ baseExists: true, charterFinalized: false }));
      mount({ getOnboardingState });
      const wizard = await screen.findByTestId("onboarding-wizard");
      expect(getOnboardingState).toHaveBeenCalled();
      expect(wizard.getAttribute("data-initial-step")).toBe("charter");
      expect(screen.queryByTestId("app")).toBeNull();
    });

    it("phrase en attente ET charte non finalisée : reprise à la phrase d'abord (elle n'est pas régénérée)", async () => {
      mount({
        getOnboardingState: vi.fn().mockResolvedValue(state({ baseExists: true, charterFinalized: false })),
        getSetupMnemonicStatus: vi.fn().mockResolvedValue("pending"),
      });
      const wizard = await screen.findByTestId("onboarding-wizard");
      expect(wizard.getAttribute("data-initial-step")).toBe("recovery");
    });

    it("phrase confirmée + charte non finalisée : reprise à la charte, pas à la phrase", async () => {
      mount({
        getOnboardingState: vi.fn().mockResolvedValue(state({ baseExists: true, charterFinalized: false })),
        getSetupMnemonicStatus: vi.fn().mockResolvedValue("confirmed"),
      });
      const wizard = await screen.findByTestId("onboarding-wizard");
      expect(wizard.getAttribute("data-initial-step")).toBe("charter");
    });

    it("poste client (pas de base locale), accueil terminé et charte finalisée : l'app", async () => {
      window.localStorage.setItem("praxia.onboarded", "1");
      mount({ getOnboardingState: vi.fn().mockResolvedValue(state({ baseExists: false, charterFinalized: true })) });
      expect(await screen.findByTestId("app")).not.toBeNull();
    });

    it("première installation (ni base ni charte) : accueil depuis le début", async () => {
      mount({ getOnboardingState: vi.fn().mockResolvedValue(state({ baseExists: false, charterFinalized: false })) });
      const wizard = await screen.findByTestId("onboarding-wizard");
      expect(wizard.getAttribute("data-initial-step")).toBe("");
    });

    it("fin de l'accueil : l'app s'ouvre sans redemander l'état", async () => {
      mount({ getOnboardingState: vi.fn().mockResolvedValue(state({ baseExists: true, charterFinalized: false })) });
      await screen.findByTestId("onboarding-wizard");
      fireEvent.click(screen.getByText("finish-none"));
      expect(await screen.findByTestId("app")).not.toBeNull();
    });
  });

  // P4 (spec #643) : base présente sans clé sur ce Mac → restauration par la phrase, jamais de clé neuve.
  describe("base présente sans clé : écran de restauration", () => {
    const mount = (bridge: Partial<PraxiaBridge>) => {
      (window as unknown as { praxia?: PraxiaBridge }).praxia = { ...fakeBridge(), ...bridge };
      render(
        <OnboardingGate>
          <div data-testid="app">app</div>
        </OnboardingGate>,
      );
    };
    const restoreState = { initialized: false, baseExists: true, charterFinalized: true, restoreRequired: true, trialMode: false };

    it("ni l'app ni l'accueil : l'écran « Restaurer votre base », même marqué terminé", async () => {
      window.localStorage.setItem("praxia.onboarded", "1");
      mount({ getOnboardingState: vi.fn().mockResolvedValue(restoreState), restoreFromPhrase: vi.fn() });
      expect(await screen.findByRole("heading", { name: /restaurer votre base/i })).toBeTruthy();
      expect(screen.queryByTestId("app")).toBeNull();
      expect(screen.queryByTestId("onboarding-wizard")).toBeNull();
    });

    it("restauration réussie : l'état est relu, l'app s'ouvre", async () => {
      const getOnboardingState = vi
        .fn()
        .mockResolvedValueOnce(restoreState)
        .mockResolvedValue({ ...restoreState, initialized: true, restoreRequired: false });
      const restoreFromPhrase = vi.fn().mockResolvedValue({ restored: true, servicesStarted: true });
      mount({ getOnboardingState, restoreFromPhrase });
      const field = await screen.findByLabelText(/phrase de récupération/i);
      fireEvent.change(field, { target: { value: Array.from({ length: 24 }, () => "mot").join(" ") } });
      fireEvent.click(screen.getByRole("button", { name: "Restaurer" }));
      expect(await screen.findByTestId("app")).not.toBeNull();
      expect(getOnboardingState).toHaveBeenCalledTimes(2);
    });

    it("restauration sans services (charte non finalisée) : l'accueil reprend à la charte, l'écran ne revient pas", async () => {
      const notFinalized = { ...restoreState, charterFinalized: false };
      // Clé restaurée pas encore prouvée : le principal dit toujours restoreRequired.
      const getOnboardingState = vi.fn().mockResolvedValue(notFinalized);
      const restoreFromPhrase = vi.fn().mockResolvedValue({ restored: true, servicesStarted: false });
      mount({ getOnboardingState, restoreFromPhrase });
      const field = await screen.findByLabelText(/phrase de récupération/i);
      fireEvent.change(field, { target: { value: Array.from({ length: 24 }, () => "mot").join(" ") } });
      fireEvent.click(screen.getByRole("button", { name: "Restaurer" }));
      const wizard = await screen.findByTestId("onboarding-wizard");
      expect(wizard.getAttribute("data-initial-step")).toBe("charter");
      expect(screen.queryByRole("heading", { name: /restaurer votre base/i })).toBeNull();
    });

    it("« Choisir un autre dossier de données » : dossier changé, l'état est relu", async () => {
      const getOnboardingState = vi
        .fn()
        .mockResolvedValueOnce(restoreState)
        .mockResolvedValue({ initialized: false, baseExists: false, charterFinalized: false, restoreRequired: false, trialMode: false });
      const chooseStorage = vi.fn().mockResolvedValue({ configured: true, dataRoot: "/x", restarted: false });
      mount({ getOnboardingState, restoreFromPhrase: vi.fn(), chooseStorage });
      fireEvent.click(await screen.findByRole("button", { name: /choisir un autre dossier de données/i }));
      expect(await screen.findByTestId("onboarding-wizard")).not.toBeNull();
      expect(chooseStorage).toHaveBeenCalledOnce();
      expect(getOnboardingState).toHaveBeenCalledTimes(2);
    });

    it("accueil déjà terminé, autre dossier (vide) : les services démarrent avant que l'app s'affiche", async () => {
      window.localStorage.setItem("praxia.onboarded", "1");
      const emptyFolder = { initialized: false, baseExists: false, charterFinalized: true, restoreRequired: false, trialMode: false };
      const getOnboardingState = vi.fn().mockResolvedValueOnce(restoreState).mockResolvedValue(emptyFolder);
      const chooseStorage = vi.fn().mockResolvedValue({ configured: true, dataRoot: "/x", restarted: false });
      let started: (v: { ready: true }) => void = () => undefined;
      const unlock = vi.fn().mockReturnValue(new Promise<{ ready: true }>((r) => (started = r)));
      mount({ getOnboardingState, restoreFromPhrase: vi.fn(), chooseStorage, unlock });
      fireEvent.click(await screen.findByRole("button", { name: /choisir un autre dossier de données/i }));
      await waitFor(() => expect(unlock).toHaveBeenCalledOnce());
      expect(screen.queryByTestId("app")).toBeNull();
      started({ ready: true });
      expect(await screen.findByTestId("app")).not.toBeNull();
    });

    it("autre dossier vide, clé perdue : « ready » → l'état de la phrase est relu avant l'app (jamais affichée un instant)", async () => {
      window.localStorage.setItem("praxia.onboarded", "1");
      const emptyFolder = { initialized: false, baseExists: false, charterFinalized: true, restoreRequired: false, trialMode: false };
      const getOnboardingState = vi.fn().mockResolvedValueOnce(restoreState).mockResolvedValue(emptyFolder);
      const chooseStorage = vi.fn().mockResolvedValue({ configured: true, dataRoot: "/x", restarted: false });
      let unlocked = false;
      // Les services créent une clé neuve dans le dossier vide : une phrase attend désormais sa confirmation.
      const getSetupMnemonicStatus = vi.fn(async () => (unlocked ? "pending" : "absent"));
      const unlock = vi.fn(async () => {
        unlocked = true;
        return { ready: true as const };
      });
      let appMounted = false;
      const App = () => {
        React.useEffect(() => {
          appMounted = true;
        }, []);
        return <div data-testid="app">app</div>;
      };
      (window as unknown as { praxia?: PraxiaBridge }).praxia = {
        ...fakeBridge(),
        getOnboardingState,
        restoreFromPhrase: vi.fn(),
        chooseStorage,
        unlock,
        getSetupMnemonicStatus,
      } as PraxiaBridge;
      render(
        <OnboardingGate>
          <App />
        </OnboardingGate>,
      );
      fireEvent.click(await screen.findByRole("button", { name: /choisir un autre dossier de données/i }));
      const wizard = await screen.findByTestId("onboarding-wizard");
      expect(wizard.getAttribute("data-initial-step")).toBe("recovery");
      expect(appMounted).toBe(false);
    });

    it("autre dossier puis accueil mené à son terme : pas de second démarrage des services", async () => {
      const charterTodo = { initialized: false, baseExists: false, charterFinalized: false, restoreRequired: false, trialMode: false };
      const getOnboardingState = vi.fn().mockResolvedValueOnce(restoreState).mockResolvedValue(charterTodo);
      const chooseStorage = vi.fn().mockResolvedValue({ configured: true, dataRoot: "/x", restarted: false });
      const unlock = vi.fn().mockResolvedValue({ ready: true });
      mount({ getOnboardingState, restoreFromPhrase: vi.fn(), chooseStorage, unlock });
      fireEvent.click(await screen.findByRole("button", { name: /choisir un autre dossier de données/i }));
      await screen.findByTestId("onboarding-wizard");
      fireEvent.click(screen.getByText("finish-none"));
      expect(await screen.findByTestId("app")).not.toBeNull();
      expect(unlock).not.toHaveBeenCalled();
    });

    it("autre dossier contenant une base sans clé, puis restauration : pas de second démarrage des services", async () => {
      window.localStorage.setItem("praxia.onboarded", "1");
      const restored = { initialized: true, baseExists: true, charterFinalized: true, restoreRequired: false, trialMode: false };
      const getOnboardingState = vi
        .fn()
        .mockResolvedValueOnce(restoreState)
        .mockResolvedValueOnce(restoreState)
        .mockResolvedValue(restored);
      const chooseStorage = vi.fn().mockResolvedValue({ configured: true, dataRoot: "/x", restarted: false });
      const unlock = vi.fn().mockResolvedValue({ ready: true });
      const restoreFromPhrase = vi.fn().mockResolvedValue({ restored: true });
      mount({ getOnboardingState, restoreFromPhrase, chooseStorage, unlock });
      fireEvent.click(await screen.findByRole("button", { name: /choisir un autre dossier de données/i }));
      // L'état est relu après le changement de dossier : l'écran est remonté, on attend la nouvelle instance.
      await waitFor(() => expect(getOnboardingState).toHaveBeenCalledTimes(2));
      const field = await screen.findByLabelText(/phrase de récupération/i);
      fireEvent.change(field, { target: { value: Array(24).fill("abandon").join(" ") } });
      fireEvent.click(screen.getByRole("button", { name: "Restaurer" }));
      expect(await screen.findByTestId("app")).not.toBeNull();
      expect(unlock).not.toHaveBeenCalled();
    });

    it("autre dossier, démarrage des services en échec : message et « Réessayer », jamais l'app", async () => {
      window.localStorage.setItem("praxia.onboarded", "1");
      const emptyFolder = { initialized: false, baseExists: false, charterFinalized: true, restoreRequired: false, trialMode: false };
      const getOnboardingState = vi.fn().mockResolvedValueOnce(restoreState).mockResolvedValue(emptyFolder);
      const chooseStorage = vi.fn().mockResolvedValue({ configured: true, dataRoot: "/x", restarted: false });
      const unlock = vi.fn().mockResolvedValueOnce({ ready: false, canceled: true }).mockResolvedValue({ ready: true });
      mount({ getOnboardingState, restoreFromPhrase: vi.fn(), chooseStorage, unlock });
      fireEvent.click(await screen.findByRole("button", { name: /choisir un autre dossier de données/i }));
      expect(await screen.findByRole("alert")).not.toBeNull();
      expect(screen.queryByTestId("app")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /réessayer/i }));
      expect(await screen.findByTestId("app")).not.toBeNull();
      expect(unlock).toHaveBeenCalledTimes(2);
    });
  });

  describe("base déjà initialisée dans le dossier de données", () => {
    it("pas d'accueil même si localStorage est vide", async () => {
      (window as unknown as { praxia?: PraxiaBridge }).praxia = {
        ...fakeBridge(),
        getOnboardingState: vi.fn().mockResolvedValue({ initialized: true, trialMode: false }),
      };
      render(
        <OnboardingGate>
          <div data-testid="app">app</div>
        </OnboardingGate>,
      );
      expect(await screen.findByTestId("app")).not.toBeNull();
      expect(screen.queryByTestId("onboarding-wizard")).toBeNull();
    });

    it("base absente : l'accueil", async () => {
      (window as unknown as { praxia?: PraxiaBridge }).praxia = {
        ...fakeBridge(),
        getOnboardingState: vi.fn().mockResolvedValue({ initialized: false, trialMode: false }),
      };
      render(
        <OnboardingGate>
          <div data-testid="app">app</div>
        </OnboardingGate>,
      );
      expect(await screen.findByTestId("onboarding-wizard")).not.toBeNull();
      expect(screen.queryByTestId("app")).toBeNull();
    });

    it("état illisible : ni l'app ni l'accueil, écran d'erreur avec « Réessayer », même marqué terminé", async () => {
      window.localStorage.setItem("praxia.onboarded", "1");
      const getOnboardingState = vi
        .fn()
        .mockRejectedValueOnce(new Error("ipc"))
        .mockResolvedValue({ initialized: true, baseExists: true, charterFinalized: true, trialMode: false });
      (window as unknown as { praxia?: PraxiaBridge }).praxia = { ...fakeBridge(), getOnboardingState };
      render(
        <OnboardingGate>
          <div data-testid="app">app</div>
        </OnboardingGate>,
      );
      expect((await screen.findByRole("alert")).textContent).toMatch(/n'a pas pu vérifier l'état de l'accueil/);
      expect(screen.queryByTestId("app")).toBeNull();
      expect(screen.queryByTestId("onboarding-wizard")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Réessayer" }));
      expect(await screen.findByTestId("app")).not.toBeNull();
    });

    it("base initialisée mais phrase non confirmée : reprise sur l'étape de la phrase", async () => {
      (window as unknown as { praxia?: PraxiaBridge }).praxia = {
        ...fakeBridge(),
        getOnboardingState: vi.fn().mockResolvedValue({ initialized: true, trialMode: false }),
        getSetupMnemonicStatus: vi.fn().mockResolvedValue("pending"),
      };
      render(
        <OnboardingGate>
          <div data-testid="app">app</div>
        </OnboardingGate>,
      );
      const wizard = await screen.findByTestId("onboarding-wizard");
      expect(wizard.getAttribute("data-initial-step")).toBe("recovery");
      expect(screen.queryByTestId("app")).toBeNull();
    });
  });
});
