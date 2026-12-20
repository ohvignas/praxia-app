// Pied fixe commun à toutes les étapes de l'accueil : Précédent, Passer, action principale, raison du blocage,
// et les cases de confirmation (stockage iCloud, phrase, charte) — jamais dans la zone de contenu.
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, within, act } from "@testing-library/react";
import { OnboardingWizard } from "../OnboardingWizard";
import type { PraxiaBridge } from "../../../praxia-bridge.d";
import { acceptCharterInWizard } from "./charter-test-helpers";

const MNEMONIC = "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima";
const GB = 1024 ** 3;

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
    ...overrides,
  } as unknown as PraxiaBridge;
}

const heading = () => screen.getByRole("heading", { level: 1 }).textContent ?? "";
const waitHeading = (t: string) => waitFor(() => expect(heading()).toContain(t));
const footer = () => screen.getByTestId("onboarding-footer");
const scrollZone = () => screen.getByTestId("onboarding-scroll");
const previous = () => within(footer()).getByRole("button", { name: "Précédent" });

async function welcomeToModel() {
  await waitHeading("Bienvenue");
  fireEvent.click(within(footer()).getByRole("button", { name: "C'est parti" }));
  await waitHeading("Votre compte");
  fireEvent.click(within(footer()).getByRole("button", { name: "Passer" }));
  await waitHeading("Mode d'utilisation");
  fireEvent.click(screen.getByTestId("usage-mode-standalone"));
  fireEvent.click(screen.getByTestId("usage-standalone-continue"));
  await waitHeading("Modèle IA");
}

async function modelToRecovery() {
  fireEvent.click(within(footer()).getByRole("button", { name: "Passer" }));
  await waitHeading("Stockage");
  fireEvent.click(within(footer()).getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ }));
  await waitHeading("Votre bibliothèque juridique");
  fireEvent.click(within(footer()).getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ }));
  await waitHeading("Phrase de récupération");
  await screen.findByTestId("mnemonic-grid");
}

beforeEach(() => {
  (window as unknown as { praxia?: PraxiaBridge }).praxia = makeBridge();
});
afterEach(() => {
  cleanup();
  delete (window as unknown as { praxia?: PraxiaBridge }).praxia;
});

describe("accueil : pied fixe commun", () => {
  it("chaque étape a le même pied, hors de la zone de contenu ; une seule action principale y est", async () => {
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await waitHeading("Bienvenue");
    expect(scrollZone().contains(footer())).toBe(false);
    // Bienvenue : pas de Précédent, l'action principale est dans le pied.
    expect(within(footer()).queryByRole("button", { name: "Précédent" })).toBeNull();
    expect(within(scrollZone()).queryByRole("button", { name: "C'est parti" })).toBeNull();

    fireEvent.click(within(footer()).getByRole("button", { name: "C'est parti" }));
    await waitHeading("Votre compte");
    // Compte : Passer et l'envoi du formulaire sont dans le pied, plus dans le corps.
    expect(within(scrollZone()).queryByRole("button", { name: "Passer" })).toBeNull();
    expect(within(scrollZone()).queryByRole("button", { name: /Connecter et activer/ })).toBeNull();
    expect(within(footer()).getByRole("button", { name: /Connecter et activer/ })).not.toBeNull();
    expect(previous().className).toContain("border");

    fireEvent.click(within(footer()).getByRole("button", { name: "Passer" }));
    await waitHeading("Mode d'utilisation");
    // Mode : sans choix, l'action principale est grisée et la raison est écrite à côté.
    const reason = within(footer()).getByTestId("onboarding-blocked-reason");
    expect(reason.textContent).toMatch(/Choisissez/);
    fireEvent.click(screen.getByTestId("usage-mode-standalone"));
    expect(within(footer()).getByTestId("usage-standalone-continue")).not.toBeNull();
    expect(within(scrollZone()).queryByTestId("usage-standalone-continue")).toBeNull();
  });

  it("« Précédent » revient vraiment à l'étape précédente et conserve les choix faits", async () => {
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await waitHeading("Bienvenue");
    fireEvent.click(within(footer()).getByRole("button", { name: "C'est parti" }));
    await waitHeading("Votre compte");
    fireEvent.click(previous());
    await waitHeading("Bienvenue");

    await welcomeToModel();
    await waitFor(() => expect(screen.getByText("Puissant")).not.toBeNull());
    const powerful = () => screen.getByText("Puissant").closest("[data-model-card]") as HTMLElement;
    fireEvent.click(powerful());
    expect(powerful().getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(footer()).getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ }));
    await waitHeading("Stockage");

    fireEvent.click(previous());
    await waitHeading("Modèle IA");
    expect(powerful().getAttribute("aria-pressed")).toBe("true");

    fireEvent.click(previous());
    await waitHeading("Mode d'utilisation");
    expect(screen.getByTestId("usage-mode-standalone").getAttribute("aria-checked")).toBe("true");

    fireEvent.click(previous());
    await waitHeading("Votre compte");
  });

  it("phrase : la case de confirmation est dans le pied, avec la raison du blocage tant qu'elle n'est pas cochée", async () => {
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await welcomeToModel();
    await modelToRecovery();

    const ack = within(footer()).getByLabelText(/J'ai noté ma phrase/i);
    expect(within(scrollZone()).queryByLabelText(/J'ai noté ma phrase/i)).toBeNull();
    const next = within(footer()).getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ });
    expect(next.hasAttribute("disabled")).toBe(true);
    expect(within(footer()).getByTestId("onboarding-blocked-reason").textContent).toMatch(/Cochez/);
    // Précédent reste possible (la phrase sera relue au retour).
    expect(previous()).not.toBeNull();

    fireEvent.click(ack);
    expect(next.hasAttribute("disabled")).toBe(false);
    expect(within(footer()).queryByTestId("onboarding-blocked-reason")).toBeNull();
  });

  it("charte : document complet dans son volet, cartouche « Lu et approuvé » sur la dernière feuille, pas de case dans le pied", async () => {
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await welcomeToModel();
    await modelToRecovery();
    fireEvent.click(within(footer()).getByLabelText(/J'ai noté ma phrase/i));
    fireEvent.click(within(footer()).getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ }));
    await waitHeading("Charte d'usage");

    // Le document complet est dans son propre volet (exception de défilement nommée), sans fenêtre à ouvrir.
    const viewer = within(scrollZone()).getByTestId("charter-viewer");
    expect(viewer.getAttribute("data-apercu-defilement")).toBe("charte");
    expect(within(viewer).getByText(/10\. Transparence/)).not.toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    // Nom saisi dans le cartouche de la dernière feuille ; le pied n'a plus de case, seulement la raison du blocage.
    expect(within(scrollZone()).getByLabelText(/Nom et prénom/)).not.toBeNull();
    expect(within(footer()).queryByRole("checkbox")).toBeNull();
    expect(within(footer()).getByText(/Approuvez la charte pour continuer/)).not.toBeNull();
  });

  it("espace insuffisant (dossier refusé) : ni « Suivant » ni « Passer », raison écrite dans le pied", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = makeBridge({
      getStorageInfo: vi.fn().mockResolvedValue({ configured: false, totalRamGb: 16 }),
      chooseStorage: vi.fn().mockResolvedValue({
        configured: false,
        code: "insufficient-space",
        availableBytes: 3 * GB,
        requiredBytes: 9 * GB,
      }),
    });
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="storage" />);
    await waitHeading("Stockage");
    fireEvent.click(screen.getByTestId("storage-choose"));
    await waitFor(() => expect(within(footer()).getByTestId("onboarding-blocked-reason").textContent).toMatch(/Espace insuffisant/));
    expect(within(footer()).getByRole("button", { name: /Suivant/ }).hasAttribute("disabled")).toBe(true);
    expect(within(footer()).queryByRole("button", { name: "Passer" })).toBeNull();
  });

  it("stockage iCloud : « Je comprends le risque » est dans le pied, la raison du blocage à côté de Suivant", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = makeBridge({
      getStorageHealth: vi.fn().mockResolvedValue({
        freeBytes: 400 * GB,
        homeFreeBytes: 400 * GB,
        sameVolumeAsHome: true,
        warnings: [{ kind: "cloud-sync", detail: "Ce dossier est synchronisé avec iCloud Drive." }],
      }),
    });
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await welcomeToModel();
    fireEvent.click(within(footer()).getByRole("button", { name: "Passer" }));
    await waitHeading("Stockage");

    const risk = await within(footer()).findByLabelText(/Je comprends le risque/i);
    expect(within(scrollZone()).queryByLabelText(/Je comprends le risque/i)).toBeNull();
    const next = within(footer()).getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ });
    expect(next.hasAttribute("disabled")).toBe(true);
    expect(within(footer()).getByTestId("onboarding-blocked-reason").textContent).not.toBe("");
    // Dossier pas encore accepté : jamais « Configuré » en vert.
    expect(screen.getByTestId("storage-status").textContent).toContain("À confirmer");
    // Libellé lisible (text-foreground) ; la teinte d'alerte est sur l'icône seulement.
    expect(screen.getByTestId("storage-status").querySelector("svg")?.getAttribute("class")).toContain("text-warning");
    fireEvent.click(risk);
    expect(next.hasAttribute("disabled")).toBe(false);
    expect(screen.getByTestId("storage-status").textContent).toContain("Configuré");
  });

  it("« Plus tard » absent tant qu'il n'est pas permis, sa hauteur restant réservée dans l'en-tête", async () => {
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await waitHeading("Bienvenue");
    expect(screen.queryByTestId("onboarding-later")).toBeNull();
    expect(screen.queryByRole("button", { name: "Plus tard" })).toBeNull();
    expect(document.querySelector("header > span.h-8[aria-hidden]")).not.toBeNull();
  });

  it("aperçu `&prod=1` (attribut data-apercu-prod) : ni « Passer » ni « Plus tard », comme en production", async () => {
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await waitHeading("Bienvenue");
    fireEvent.click(within(footer()).getByRole("button", { name: "C'est parti" }));
    await waitHeading("Votre compte");
    expect(within(footer()).getByRole("button", { name: "Passer" })).not.toBeNull();
    document.documentElement.dataset.apercuProd = "1";
    try {
      await waitFor(() => expect(within(footer()).queryByRole("button", { name: "Passer" })).toBeNull());
      expect(screen.queryByTestId("onboarding-later")).toBeNull();
    } finally {
      delete document.documentElement.dataset.apercuProd;
    }
  });
});

describe("charte : jamais contournée", () => {
  // Phrase déjà confirmée : c'est le cas où « Plus tard » apparaissait sur la charte et terminait l'accueil.
  const confirmed = () =>
    makeBridge({ getSetupMnemonic: vi.fn().mockResolvedValue(null), getSetupMnemonicStatus: vi.fn().mockResolvedValue("confirmed") });

  it("sur l'étape charte, « Plus tard » est absent et rien ne termine l'accueil", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = confirmed();
    const onComplete = vi.fn();
    render(<OnboardingWizard onComplete={onComplete} initialStep="charter" />);
    await waitHeading("Charte");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("onboarding-later")).toBeNull();
    expect(onComplete).not.toHaveBeenCalled();
    expect(screen.queryByTestId("charter-signature")).toBeNull();
  });

  it("parcours réel : phrase confirmée puis charte, « Plus tard » absent", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = confirmed();
    const onComplete = vi.fn();
    render(<OnboardingWizard onComplete={onComplete} initialStep="recovery" />);
    await waitHeading("Phrase de récupération");
    const next = within(footer()).getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ });
    await waitFor(() => expect(next.hasAttribute("disabled")).toBe(false));
    fireEvent.click(next);
    await waitHeading("Charte");
    expect(screen.queryByTestId("onboarding-later")).toBeNull();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("charte cochée sur l'étape charte : « Plus tard » reste absent, seul « Suivant » avance", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = confirmed();
    const onComplete = vi.fn();
    render(<OnboardingWizard onComplete={onComplete} initialStep="charter" />);
    await waitHeading("Charte");
    await acceptCharterInWizard();
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("onboarding-later")).toBeNull();
    expect(onComplete).not.toHaveBeenCalled();
  });

  it("phrase confirmée, étape avant la charte : « Plus tard » absent (la charte n'est pas acceptée)", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = confirmed();
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="recovery" />);
    await waitHeading("Phrase de récupération");
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByTestId("onboarding-later")).toBeNull();
  });
});

// I1 : relancé au milieu de l'accueil, le principal ne démarre plus les services tant que la charte n'est pas
// finalisée. L'accueil repris à la charte doit donc les démarrer lui-même, sinon l'app s'ouvrirait sans moteur.
describe("accueil repris à la charte : services démarrés à l'étape Prêt", () => {
  const resumed = (extra: Partial<PraxiaBridge> = {}) =>
    makeBridge({
      getSetupMnemonic: vi.fn().mockResolvedValue(null),
      getSetupMnemonicStatus: vi.fn().mockResolvedValue("confirmed"),
      getCharterAcceptance: vi.fn().mockResolvedValue(null),
      acceptCharter: vi.fn(async (input: { name: string; version: string; textSha256: string }) => ({ ...input, acceptedAt: "2026-11-26T09:00:00.000Z" })),
      ...extra,
    });
  const toReady = async () => {
    await waitHeading("Charte");
    await acceptCharterInWizard();
    fireEvent.click(within(footer()).getByRole("button", { name: "Suivant" }));
    await waitHeading("Prêt");
  };

  it("rien n'est démarré sur l'étape charte ; les services partent à l'arrivée sur Prêt, une seule fois", async () => {
    const startLocalServices = vi.fn().mockResolvedValue({ ready: true });
    (window as unknown as { praxia?: PraxiaBridge }).praxia = resumed({ startLocalServices });
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="charter" />);
    await waitHeading("Charte");
    await acceptCharterInWizard();
    expect(startLocalServices).not.toHaveBeenCalled();
    fireEvent.click(within(footer()).getByRole("button", { name: "Suivant" }));
    await waitHeading("Prêt");
    await waitFor(() => expect(startLocalServices).toHaveBeenCalledTimes(1));
  });

  it("fin de l'accueil : services attendus, PUIS charte finalisée, PUIS l'app", async () => {
    const order: string[] = [];
    let releaseServices: () => void = () => undefined;
    const startLocalServices = vi.fn(
      () =>
        new Promise<{ ready: true }>((resolve) => {
          releaseServices = () => {
            order.push("services");
            resolve({ ready: true });
          };
        }),
    );
    const finalizeCharter = vi.fn(async () => {
      order.push("finalize");
      return { finalized: true };
    });
    const onComplete = vi.fn(() => void order.push("app"));
    (window as unknown as { praxia?: PraxiaBridge }).praxia = resumed({ startLocalServices, finalizeCharter });
    render(<OnboardingWizard onComplete={onComplete} initialStep="charter" />);
    await toReady();
    fireEvent.click(screen.getByRole("button", { name: /Explorer seul/ }));
    await new Promise((r) => setTimeout(r, 50));
    // Services pas encore prêts (Touch ID en cours) : ni finalisation ni app.
    expect(finalizeCharter).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();
    await act(async () => releaseServices());
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(order).toEqual(["services", "finalize", "app"]);
    expect(startLocalServices).toHaveBeenCalledTimes(1);
  });

  // Relecture #653, point 9 : un échec du démarrage des services ne termine jamais l'accueil.
  it("services en échec à la fin : erreur avec « Réessayer », ni charte finalisée ni app ; après réessai, l'accueil se termine", async () => {
    const startLocalServices = vi.fn().mockRejectedValueOnce(new Error("Touch ID refermé")).mockResolvedValue({ ready: true });
    const finalizeCharter = vi.fn(async () => ({ finalized: true }));
    const onComplete = vi.fn();
    (window as unknown as { praxia?: PraxiaBridge }).praxia = resumed({ startLocalServices, finalizeCharter });
    render(<OnboardingWizard onComplete={onComplete} initialStep="charter" />);
    await toReady();
    fireEvent.click(screen.getByRole("button", { name: /Explorer seul/ }));
    const alert = await screen.findByTestId("ready-services-error");
    expect(alert.textContent).toMatch(/services locaux n'ont pas démarré/);
    expect(finalizeCharter).not.toHaveBeenCalled();
    expect(onComplete).not.toHaveBeenCalled();

    fireEvent.click(within(alert).getByRole("button", { name: "Réessayer" }));
    await waitFor(() => expect(screen.queryByTestId("ready-services-error")).toBeNull());
    fireEvent.click(screen.getByRole("button", { name: /Explorer seul/ }));
    await waitFor(() => expect(onComplete).toHaveBeenCalledTimes(1));
    expect(finalizeCharter).toHaveBeenCalledTimes(1);
  });

  it("parcours complet (services déjà démarrés à l'étape bibliothèque) : pas de second démarrage à Prêt", async () => {
    const startLocalServices = vi.fn().mockResolvedValue({ ready: true });
    (window as unknown as { praxia?: PraxiaBridge }).praxia = resumed({ startLocalServices });
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="recovery" />);
    await waitHeading("Phrase de récupération");
    await waitFor(() => expect(startLocalServices).toHaveBeenCalledTimes(1));
    const next = within(footer()).getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ });
    await waitFor(() => expect(next.hasAttribute("disabled")).toBe(false));
    fireEvent.click(next);
    await toReady();
    await new Promise((r) => setTimeout(r, 50));
    expect(startLocalServices).toHaveBeenCalledTimes(1);
  });
});

describe("accueil : étape de départ libre (initialStep)", () => {
  const stepAttr = () => screen.getByTestId("onboarding-wizard").querySelector("[data-step]")?.getAttribute("data-step");

  it.each([
    ["model", "Modèle IA"],
    ["storage", "Stockage"],
    ["charter", "Charte"],
  ] as const)("démarre directement sur %s ; Précédent ramène à l'étape d'avant", async (id, title) => {
    render(<OnboardingWizard onComplete={vi.fn()} initialStep={id} />);
    await waitHeading(title);
    expect(stepAttr()).toBe(id);
    fireEvent.click(previous());
    await waitFor(() => expect(stepAttr()).not.toBe(id));
  });

  it("démarre sur Compte", async () => {
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="account" />);
    await waitHeading("Votre compte");
    expect(stepAttr()).toBe("account");
  });
});

describe("relecture design : stockage", () => {
  it("« Choisir un dossier » en outline : une seule action primaire (Suivant)", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = makeBridge({
      getStorageInfo: vi.fn().mockResolvedValue({ configured: false, totalRamGb: 16 }),
    });
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="storage" />);
    await waitHeading("Stockage");
    const choose = screen.getByTestId("storage-choose");
    expect(choose.textContent).toMatch(/Choisir un dossier/);
    expect(choose.className).not.toMatch(/\bbg-primary\b/);
  });

  it("chemin : coupé après les « / », jamais au milieu d'un mot (pas de break-all)", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = makeBridge({
      getStorageInfo: vi.fn().mockResolvedValue({ configured: true, dataRoot: "/Users/test/Library/Mobile Documents/Praxia", totalRamGb: 16 }),
    });
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="storage" />);
    await waitHeading("Stockage");
    const path = await screen.findByTestId("storage-path");
    expect(path.className).not.toMatch(/break-all/);
    expect(path.className).toMatch(/break-words/);
    expect(path.querySelectorAll("wbr").length).toBeGreaterThan(2);
    expect(path.textContent).toBe("/Users/test/Library/Mobile Documents/Praxia");
  });

  it("mode essai : un seul message, discret (icône Info), sans rouge ni « Configuré » à côté d'une alerte", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = makeBridge({
      getOnboardingState: vi.fn().mockResolvedValue({ initialized: false, trialMode: true }),
      chooseStorage: vi.fn().mockResolvedValue({ configured: false, code: "trial-profile" }),
    });
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="storage" />);
    await waitHeading("Stockage");
    await screen.findByTestId("storage-trial");
    const step = screen.getByTestId("onboarding-wizard").querySelector('[data-step="storage"]')!;
    expect(step.querySelectorAll('[data-testid="storage-trial"]')).toHaveLength(1);
    expect(screen.getByTestId("storage-trial").className).toMatch(/text-muted-foreground/);
    expect(step.querySelector(".text-destructive")).toBeNull();
    expect(step.textContent).not.toMatch(/Mode d'essai.*Mode d'essai/s);
  });

  it("statut : libellé en text-foreground, la couleur seulement sur l'icône", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = makeBridge();
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="storage" />);
    await waitHeading("Stockage");
    const status = await screen.findByTestId("storage-status");
    expect(status.className).not.toMatch(/text-(success|warning)/);
    expect(status.className).toMatch(/text-foreground/);
    expect(status.querySelector("svg")?.getAttribute("class") ?? "").toMatch(/text-(success|warning)/);
  });

  it("taille du modèle : celle du modèle choisi, jamais « 0 o »", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = makeBridge({
      getStorageHealth: vi.fn().mockResolvedValue({ freeBytes: 400 * GB, homeFreeBytes: 400 * GB, sameVolumeAsHome: true, warnings: [] }),
    });
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="storage" />);
    await waitHeading("Stockage");
    const item = await screen.findByText("Modèle IA de conversation");
    const value = item.parentElement!.lastElementChild!.textContent ?? "";
    await waitFor(() => expect(item.parentElement!.lastElementChild!.textContent).toMatch(/Go/));
    expect(value).not.toBe("0 o");
  });
});

describe("barre latérale : jamais vers une étape postérieure tant que l'étape est bloquée (I-3)", () => {
  const nav = () => screen.getByRole("navigation", { name: "Étapes" });
  const sidebar = (label: RegExp) => within(nav()).getByRole("button", { name: label });
  const stepAttr = () => screen.getByTestId("onboarding-wizard").querySelector("[data-step]")?.getAttribute("data-step");
  const settle = () => new Promise((r) => setTimeout(r, 30));

  it("iCloud : risque accepté, Suivant, Précédent, risque décoché : la barre ne mène plus à la bibliothèque", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = makeBridge({
      getStorageHealth: vi.fn().mockResolvedValue({
        freeBytes: 400 * GB,
        homeFreeBytes: 400 * GB,
        sameVolumeAsHome: true,
        warnings: [{ kind: "cloud-sync", detail: "Ce dossier est synchronisé avec iCloud Drive." }],
      }),
    });
    render(<OnboardingWizard onComplete={vi.fn()} />);
    await welcomeToModel();
    fireEvent.click(within(footer()).getByRole("button", { name: "Passer" }));
    await waitHeading("Stockage");
    fireEvent.click(await within(footer()).findByLabelText(/Je comprends le risque/i));
    fireEvent.click(within(footer()).getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ }));
    await waitFor(() => expect(stepAttr()).toBe("pack"));
    fireEvent.click(previous());
    await waitFor(() => expect(stepAttr()).toBe("storage"));
    // Retour sur l'étape : la santé est relue et la case repart décochée (à reconfirmer).
    const again = (await within(footer()).findByLabelText(/Je comprends le risque/i)) as HTMLInputElement;
    expect(again.checked).toBe(false);
    expect(within(footer()).getByRole("button", { name: /^(Suivant|Continuer sans bibliothèque)$/ }).hasAttribute("disabled")).toBe(true);

    fireEvent.click(sidebar(/Bibliothèque juridique/));
    await settle();
    expect(stepAttr()).toBe("storage");

    // Sortie par Précédent puis saut par la barre : l'étape bloquée ne se contourne pas non plus.
    fireEvent.click(previous());
    await waitFor(() => expect(stepAttr()).toBe("model"));
    fireEvent.click(sidebar(/Bibliothèque juridique/));
    await settle();
    expect(stepAttr()).toBe("model");
  });

  it("espace insuffisant : la barre ne mène pas plus loin que le stockage", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = makeBridge({
      chooseStorage: vi.fn().mockResolvedValue({
        configured: false,
        code: "insufficient-space",
        availableBytes: 3 * GB,
        requiredBytes: 9 * GB,
      }),
    });
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="ready" />);
    await waitHeading("Prêt");
    fireEvent.click(sidebar(/Stockage/));
    await waitFor(() => expect(stepAttr()).toBe("storage"));
    fireEvent.click(screen.getByTestId("storage-choose"));
    await waitFor(() => expect(within(footer()).getByTestId("onboarding-blocked-reason").textContent).toMatch(/Espace insuffisant/));
    fireEvent.click(sidebar(/Prêt/));
    await settle();
    expect(stepAttr()).toBe("storage");
  });

  it("phrase non confirmée : la barre ne mène ni à la charte ni à Prêt", async () => {
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="ready" />);
    await waitHeading("Prêt");
    fireEvent.click(sidebar(/Phrase de récupération/));
    await screen.findByTestId("mnemonic-grid");
    fireEvent.click(sidebar(/Charte/));
    fireEvent.click(sidebar(/Prêt/));
    await settle();
    expect(stepAttr()).toBe("recovery");
  });

  it("charte non acceptée : la barre ne mène pas à Prêt, puis avance une fois la charte acceptée", async () => {
    (window as unknown as { praxia?: PraxiaBridge }).praxia = makeBridge({
      getSetupMnemonic: vi.fn().mockResolvedValue(null),
      getSetupMnemonicStatus: vi.fn().mockResolvedValue("confirmed"),
    });
    render(<OnboardingWizard onComplete={vi.fn()} initialStep="ready" />);
    await waitHeading("Prêt");
    fireEvent.click(sidebar(/Charte/));
    await waitFor(() => expect(stepAttr()).toBe("charter"));
    fireEvent.click(sidebar(/Prêt/));
    await settle();
    expect(stepAttr()).toBe("charter");
    await acceptCharterInWizard();
    fireEvent.click(sidebar(/Prêt/));
    await waitFor(() => expect(stepAttr()).toBe("ready"));
  });
});
