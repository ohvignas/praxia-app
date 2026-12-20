import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup } from "@testing-library/react";
import { modelChoicesForTier, resolveTierFromRamGb } from "@praxia/model-selector/public";
import type {
  PraxiaBridge,
  LicenseActivationResult,
  PremiumLlmState,
  StorageInfo,
} from "../../../praxia-bridge.d";
import { ModelSection, isInstalledModel } from "../ModelSection";
import * as modelsApi from "@/lib/api/models";
import * as storageInfoHook from "@/hooks/useStorageInfo";
const aiModelState = vi.hoisted<{ status: "local" | "online" | "unknown"; contextWindow?: number | undefined }>(() => ({
  status: "local",
}));
vi.mock("@/hooks/useAiModelSettings", () => ({
  useAiModelSettings: () => ({
    data: aiModelState.contextWindow ? { contextWindow: aiModelState.contextWindow } : null,
    loading: false,
    error: null,
    online: aiModelState.status === "online",
    status: aiModelState.status,
    providerName: aiModelState.status === "online" ? "OpenRouter" : null,
    reload: () => Promise.resolve(),
  }),
}));


afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  aiModelState.status = "local";
  aiModelState.contextWindow = undefined;
  delete (window as { praxia?: PraxiaBridge }).praxia;
});

function license(tier: "standard" | "premium"): LicenseActivationResult {
  return { valid: true, status: "active", offlineGrace: false, updatesAllowed: true, tier };
}

// Mêmes choix que le composant : palier déduit de la RAM réelle (ici 16 Go).
const TEST_RAM_GB = 16;
const tierChoices = modelChoicesForTier(resolveTierFromRamGb(TEST_RAM_GB) ?? "standard");

function storageInfo(modelId: string, ramGb = TEST_RAM_GB): StorageInfo {
  return {
    configured: true,
    dataRoot: "/tmp/praxia",
    totalRamGb: ramGb,
    modelId,
    modelName: "Modèle test",
    modelSize: "≈ 5 Go",
    embeddingName: "Xenova/all-MiniLM-L6-v2",
    embeddingSize: "~0.1 Go",
    requiredSpace: "≈ 10 Go",
    usage: null,
  };
}

/** Pont natif minimal pour la section « Changer de modèle ». */
function switcherBridge(currentModelId: string, ramGb = TEST_RAM_GB) {
  return {
    getStorageInfo: () => Promise.resolve(storageInfo(currentModelId, ramGb)),
    installModel: vi.fn(() =>
      Promise.resolve({ status: "installed" as const, model: "x", displayName: "X" }),
    ),
    removeModel: vi.fn(() => Promise.resolve({ removed: true as const, model: "x" })),
    onModelInstallProgress: vi.fn(() => () => {}),
  } satisfies Partial<PraxiaBridge>;
}

/** Modèles réellement présents dans l'Ollama local (GET /v1/models). */
function installedModels(ids: string[]) {
  vi.spyOn(modelsApi, "listModels").mockResolvedValue({
    object: "list",
    data: ids.map((id) => ({ id, object: "model" as const, created: 0, owned_by: "ollama" })),
  });
}

describe("ModelSection (page unifiée locaux + Premium)", () => {
  it("sans backend : empty-state honnête des modèles locaux (jamais de fausses lignes)", async () => {
    render(<ModelSection />);
    expect(screen.queryByText("Mistral Small 3")).toBeNull();
    expect(await screen.findByText(/Aucun modèle local détecté/)).toBeTruthy();
  });

  it("palier standard : argumentaire Premium + CTA, sans interrupteur de consentement", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
    };
    render(<ModelSection />);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /passer à premium/i })).toBeTruthy(),
    );
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("garanties honnêtes : jamais « bout en bout », mais « en transit » + RGPD + zéro-rétention", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
    };
    render(<ModelSection />);
    await waitFor(() => expect(screen.getByText(/RGPD/)).toBeTruthy());
    expect(screen.queryByText(/bout en bout/i)).toBeNull();
    expect(screen.getByText(/en transit/i)).toBeTruthy();
    expect(screen.getByText(/Zéro-rétention/i)).toBeTruthy();
  });

  it("palier premium : interrupteur de consentement, OFF par défaut", async () => {
    const state: PremiumLlmState = { consent: false, premium: true };
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("premium")),
      getPremiumLlmState: () => Promise.resolve(state),
    };
    render(<ModelSection />);
    const sw = await screen.findByRole("switch");
    await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("false"));
  });

  it("palier premium : basculer l'interrupteur enregistre le consentement via le pont natif", async () => {
    const setConsent = vi.fn(
      (consent: boolean): Promise<PremiumLlmState> => Promise.resolve({ consent, premium: true }),
    );
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("premium")),
      getPremiumLlmState: () => Promise.resolve({ consent: false, premium: true }),
      setPremiumLlmConsent: setConsent,
    };
    render(<ModelSection />);
    const sw = await screen.findByRole("switch");
    await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("false"));
    fireEvent.click(sw);
    await waitFor(() => expect(setConsent).toHaveBeenCalledWith(true));
  });
});

describe("ModelSection — changer de modèle (façon onboarding)", () => {
  it("sans pont natif : aucune section « Changer de modèle » (dev navigateur)", async () => {
    render(<ModelSection />);
    await screen.findByText(/Aucun modèle local détecté/);
    expect(screen.queryByRole("heading", { name: /changer de modèle/i })).toBeNull();
  });

  it("affiche les 3 cartes du palier machine, le modèle actuel marqué « Actuel »", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = switcherBridge(
      tierChoices.fast.ollamaPullId,
    );
    installedModels([tierChoices.fast.ollamaPullId]);
    render(<ModelSection />);
    await screen.findByRole("heading", { name: /changer de modèle/i });
    expect(screen.getByText("Rapide")).toBeTruthy();
    expect(screen.getByText("Équilibré")).toBeTruthy();
    expect(screen.getByText("Puissant")).toBeTruthy();
    expect(screen.getByText("Actuel")).toBeTruthy();
    // La carte du modèle actuel n'est pas cliquable (on ne « re-bascule » pas dessus).
    const currentCard = screen.getByText("Rapide").closest("button");
    expect(currentCard?.disabled).toBe(true);
  });

  it("palier 8 Go : 2 cartes seulement (dédup qwen2b reco + qwen4b), pas 3 dont 2 identiques", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = switcherBridge("qwen3.5:2b", 8);
    render(<ModelSection />);
    await screen.findByRole("heading", { name: /changer de modèle/i });
    const cards = document.querySelectorAll("[data-model-card]");
    expect(cards).toHaveLength(2);
    const ids = [...cards].map((c) => c.getAttribute("data-model-card"));
    expect(ids).toContain("qwen3.5:2b");
    expect(ids).toContain("qwen3.5:4b");
    // La carte qwen2b (reco) porte le badge « Recommandé ».
    const reco = screen.getByText("Recommandé").closest("[data-model-card]");
    expect(reco?.getAttribute("data-model-card")).toBe("qwen3.5:2b");
  });

  it("descriptions RAG : qwen reco « rapide en recherche », gemma « plus lent en recherche »", async () => {
    // 16 Go → standard : balanced=qwen3.5:4b (reco), powerful=gemma4:12b.
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = switcherBridge("qwen3.5:4b");
    render(<ModelSection />);
    await screen.findByRole("heading", { name: /changer de modèle/i });
    const recoCard = document.querySelector('[data-model-card="qwen3.5:4b"]');
    expect(recoCard?.textContent).toMatch(/recherche/i);
    const gemmaCard = document.querySelector('[data-model-card="gemma4:12b"]');
    expect(gemmaCard?.textContent).toMatch(/poussé/i);
    expect(gemmaCard?.textContent).toMatch(/plus lent/i);
  });

  it("choisir un autre modèle demande confirmation ; Annuler n'installe rien", async () => {
    const bridge = switcherBridge(tierChoices.fast.ollamaPullId);
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = bridge;
    render(<ModelSection />);
    await screen.findByRole("heading", { name: /changer de modèle/i });
    fireEvent.click(screen.getByText("Puissant").closest("button")!);
    expect(await screen.findByText(/Vous êtes sûr \?/)).toBeTruthy();
    // La taille du téléchargement est annoncée AVANT tout clic de confirmation.
    expect(screen.getByText(/Vous êtes sûr \?/).textContent).toMatch(/≈\s*[\d,]+\s*Go/);
    expect(bridge.installModel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Annuler" }));
    expect(screen.queryByText(/Vous êtes sûr \?/)).toBeNull();
    expect(bridge.installModel).not.toHaveBeenCalled();
    expect(bridge.removeModel).not.toHaveBeenCalled();
  });

  it("confirmer télécharge le nouveau modèle PUIS supprime l'ancien", async () => {
    const bridge = switcherBridge(tierChoices.fast.ollamaPullId);
    installedModels([tierChoices.fast.ollamaPullId]);
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = bridge;
    render(<ModelSection />);
    await screen.findByRole("heading", { name: /changer de modèle/i });
    fireEvent.click(screen.getByText("Puissant").closest("button")!);
    fireEvent.click(await screen.findByRole("button", { name: "Changer de modèle" }));
    await waitFor(() =>
      expect(bridge.installModel).toHaveBeenCalledWith(tierChoices.powerful.ollamaPullId),
    );
    await waitFor(() =>
      expect(bridge.removeModel).toHaveBeenCalledWith(tierChoices.fast.ollamaPullId),
    );
    expect(await screen.findByText(/Modèle changé/)).toBeTruthy();
    // L'ordre est vital : jamais de suppression avant l'installation réussie.
    expect(bridge.installModel.mock.invocationCallOrder[0]).toBeLessThan(
      bridge.removeModel.mock.invocationCallOrder[0]!,
    );
  });

  it("échec du téléchargement : erreur affichée, l'ancien modèle n'est JAMAIS supprimé", async () => {
    const bridge = switcherBridge(tierChoices.fast.ollamaPullId);
    bridge.installModel.mockRejectedValueOnce(new Error("Espace disque insuffisant."));
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = bridge;
    render(<ModelSection />);
    await screen.findByRole("heading", { name: /changer de modèle/i });
    fireEvent.click(screen.getByText("Puissant").closest("button")!);
    fireEvent.click(await screen.findByRole("button", { name: "Changer de modèle" }));
    expect(await screen.findByText(/Le changement a échoué/)).toBeTruthy();
    expect(bridge.removeModel).not.toHaveBeenCalled();
  });
});

describe("ModelSection — vocabulaire simple", () => {
  it("badges « Recherche dans les pièces » / « Conversation », nom technique en second", async () => {
    vi.spyOn(modelsApi, "listModels").mockResolvedValue({
      object: "list",
      data: [
        { id: "gemma4:e2b", object: "model", created: 0, owned_by: "ollama" },
        { id: "bge-m3:latest", object: "model", created: 0, owned_by: "ollama" },
      ],
    });
    render(<ModelSection />);
    expect(await screen.findByText("Recherche dans les pièces")).toBeTruthy();
    expect(screen.getByText("Conversation")).toBeTruthy();
    expect(screen.queryByText(/Embeddings|RAG/)).toBeNull();
    const tech = screen.getByText("gemma4:e2b");
    expect(tech.className).toContain("font-mono");
    expect(tech.className).toContain("text-xs");
    expect(tech.className).toContain("text-muted-foreground");
    vi.restoreAllMocks();
  });

  it("sans modèle : aucun jargon (Ollama, embeddings)", async () => {
    render(<ModelSection />);
    await screen.findByText(/Aucun modèle local détecté/);
    expect(screen.queryByText(/Ollama|embedding/i)).toBeNull();
  });

  it("palier standard : « Besoin de plus de puissance ? » précise que Premium est optionnel", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
    };
    render(<ModelSection />);
    await screen.findByText("Besoin de plus de puissance ?");
    expect(
      screen.getByText("Option payante, désactivée par défaut : sans elle, rien ne quitte ce Mac."),
    ).toBeTruthy();
  });

  it("modèle en ligne activé : plus de « rien ne quitte ce Mac » ni de « 100 % locale » sur la page", async () => {
    aiModelState.status = "online";
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
    };
    render(<ModelSection />);
    await screen.findByText("Besoin de plus de puissance ?");
    expect(screen.queryByText(/rien ne quitte ce Mac|100 % locale/)).toBeNull();
    expect(screen.getByText(/Le modèle en ligne \(OpenRouter\) est activé/)).toBeTruthy();
  });

  it("palier standard, IA locale : la liste Premium garde « Le 100 % local reste le défaut »", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
    };
    render(<ModelSection />);
    await screen.findByText("Besoin de plus de puissance ?");
    expect(screen.getByText(/Le 100 % local reste le défaut/)).toBeTruthy();
  });

  it("palier standard, IA en ligne : plus de « Le 100 % local reste le défaut » (UX-17)", async () => {
    aiModelState.status = "online";
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
    };
    render(<ModelSection />);
    await screen.findByText("Besoin de plus de puissance ?");
    expect(screen.queryByText(/Le 100 % local reste le défaut/)).toBeNull();
    expect(screen.getByText(/Option payante, désactivée par défaut\./)).toBeTruthy();
  });

  it("réglage du modèle inconnu : la note Premium n'affirme rien sur le local", async () => {
    aiModelState.status = "unknown";
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
    };
    render(<ModelSection />);
    await screen.findByText("Besoin de plus de puissance ?");
    expect(screen.getByText("Option payante, désactivée par défaut.")).toBeTruthy();
    expect(screen.queryByText(/rien ne quitte ce Mac/)).toBeNull();
  });
});

describe("ModelSection — modèle choisi mais absent du disque", () => {
  it("pas de badge « Actuel » : « Sélectionné, non installé », carte cliquable, aucun téléchargement tout seul", async () => {
    const bridge = switcherBridge(tierChoices.fast.ollamaPullId);
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = bridge;
    installedModels(["bge-m3:latest"]);
    render(<ModelSection />);
    expect(await screen.findByText("Sélectionné, non installé")).toBeTruthy();
    expect(screen.queryByText("Actuel")).toBeNull();
    const card = screen.getByText("Rapide").closest("button");
    expect(card?.disabled).toBe(false);
    expect(bridge.installModel).not.toHaveBeenCalled();
  });

  it("isInstalledModel : le tag « :latest » ajouté par Ollama est reconnu (fonction pure)", () => {
    expect(isInstalledModel("bge-m3", ["bge-m3:latest"])).toBe(true);
    expect(isInstalledModel("qwen3.5:4b", ["bge-m3:latest"])).toBe(false);
  });
});

describe("ModelSection — ordre de la page", () => {
  it("le choix de l'endroit où tourne l'IA (en ligne, Premium) passe AVANT les cartes de téléchargement", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = switcherBridge(tierChoices.fast.ollamaPullId);
    installedModels([tierChoices.fast.ollamaPullId]);
    render(<ModelSection />);
    await screen.findByRole("heading", { name: /changer de modèle/i });
    const switcher = screen.getByTestId("model-page-switcher");
    const online = screen.getByTestId("model-page-online");
    const premium = screen.getByTestId("model-page-premium");
    const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(online, switcher)).toBe(true);
    expect(before(premium, switcher)).toBe(true);
    expect(before(online, premium)).toBe(true);
  });
});

describe("ModelSection — liste des modèles illisible ou modèle absent", () => {
  it("GET /v1/models en échec : aucune fausse alerte « Sélectionné, non installé »", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = switcherBridge(tierChoices.fast.ollamaPullId);
    vi.spyOn(modelsApi, "listModels").mockRejectedValue(new Error("backend indisponible"));
    render(<ModelSection />);
    await screen.findByRole("heading", { name: /changer de modèle/i });
    await waitFor(() => expect(modelsApi.listModels).toHaveBeenCalled());
    expect(screen.queryByText("Sélectionné, non installé")).toBeNull();
  });

  it("carte « Sélectionné, non installé » : « Installer », aucune suppression annoncée ni faite", async () => {
    const bridge = switcherBridge(tierChoices.fast.ollamaPullId);
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = bridge;
    installedModels(["bge-m3:latest"]);
    render(<ModelSection />);
    fireEvent.click((await screen.findByText("Sélectionné, non installé")).closest("button")!);
    const confirm = await screen.findByText(/Vous êtes sûr \?/);
    expect(confirm.textContent).not.toMatch(/sera ensuite supprimé/);
    fireEvent.click(screen.getByRole("button", { name: "Installer" }));
    await waitFor(() => expect(bridge.installModel).toHaveBeenCalledWith(tierChoices.fast.ollamaPullId));
    expect(bridge.removeModel).not.toHaveBeenCalled();
  });

  it("modèle actuel absent du disque, autre carte choisie : pas de « sera supprimé »", async () => {
    const bridge = switcherBridge(tierChoices.fast.ollamaPullId);
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = bridge;
    installedModels(["bge-m3:latest"]);
    render(<ModelSection />);
    await screen.findByText("Sélectionné, non installé");
    fireEvent.click(screen.getByText("Puissant").closest("button")!);
    expect((await screen.findByText(/Vous êtes sûr \?/)).textContent).not.toMatch(/sera ensuite supprimé/);
    fireEvent.click(screen.getByRole("button", { name: "Changer de modèle" }));
    await waitFor(() => expect(bridge.installModel).toHaveBeenCalled());
    expect(bridge.removeModel).not.toHaveBeenCalled();
  });

  it("modèle actuel installé, autre carte : la suppression est annoncée", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = switcherBridge(tierChoices.fast.ollamaPullId);
    installedModels([tierChoices.fast.ollamaPullId]);
    render(<ModelSection />);
    await screen.findByText("Actuel");
    fireEvent.click(screen.getByText("Puissant").closest("button")!);
    expect((await screen.findByText(/Vous êtes sûr \?/)).textContent).toMatch(/sera ensuite supprimé/);
  });
});

describe("ModelSection — taille du contexte en mode en ligne", () => {
  function contextBridge() {
    return {
      getContextLengthState: () =>
        Promise.resolve({ contextLength: 16384, recommended: 16384, maxSafe: 32768, floor: 4096, absoluteMax: 65536 }),
      setContextLength: vi.fn(() => Promise.resolve({ contextLength: 16384, reverted: false })),
    } as unknown as Partial<PraxiaBridge>;
  }

  it("en ligne : curseur grisé, total du serveur, pas de « Recommandé pour votre Mac » (A5/A6)", async () => {
    aiModelState.status = "online";
    aiModelState.contextWindow = 131_072;
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = contextBridge();
    render(<ModelSection />);
    expect((await screen.findByTestId("context-online-note")).textContent).toMatch(/contexte de 128k géré automatiquement/);
    expect((screen.getByLabelText("Taille du contexte du modèle") as HTMLInputElement).disabled).toBe(true);
    expect(screen.queryByTestId("context-reco")).toBeNull();
    expect(screen.queryByText(/Recommandé pour votre Mac/)).toBeNull();
  });

  it("en ligne sans valeur serveur : aucun chiffre inventé", async () => {
    aiModelState.status = "online";
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = contextBridge();
    render(<ModelSection />);
    const note = (await screen.findByTestId("context-online-note")).textContent ?? "";
    expect(note).toMatch(/contexte géré automatiquement/);
    expect(note).not.toMatch(/\d+k/);
  });

  it("B4 contexte appliqué puis passage en ligne : pas de « l'assistant utilise désormais Xk »", async () => {
    const bridge = {
      getContextLengthState: () =>
        Promise.resolve({ contextLength: 16384, recommended: 16384, maxSafe: 32768, floor: 4096, absoluteMax: 65536 }),
      setContextLength: vi.fn(() => Promise.resolve({ contextLength: 32768, reverted: false })),
    } as unknown as Partial<PraxiaBridge>;
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = bridge;
    const notify = vi.spyOn(storageInfoHook, "notifyStorageInfoChanged");
    const { rerender } = render(<ModelSection />);
    const slider = (await screen.findByLabelText("Taille du contexte du modèle")) as HTMLInputElement;
    fireEvent.change(slider, { target: { value: String(Number(slider.max)) } });
    fireEvent.click(screen.getByRole("button", { name: /Appliquer \(relance le moteur\)/ }));
    fireEvent.click(screen.getByRole("button", { name: "Appliquer" }));
    expect(await screen.findByText(/L'assistant utilise désormais 32k/)).toBeTruthy();
    // B9 : jauge et en-têtes relisent le contexte appliqué.
    expect(notify).toHaveBeenCalled();
    aiModelState.status = "online";
    rerender(<ModelSection />);
    expect(screen.queryByText(/utilise désormais/)).toBeNull();
    expect(screen.getByText(/appliqué au modèle local/)).toBeTruthy();
  });

  it("mode inconnu : curseur et déblocage non actionnables (A5)", async () => {
    aiModelState.status = "unknown";
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = contextBridge();
    render(<ModelSection />);
    const slider = (await screen.findByLabelText("Taille du contexte du modèle")) as HTMLInputElement;
    expect(slider.disabled).toBe(true);
    expect((screen.getByRole("checkbox") as HTMLInputElement).disabled).toBe(true);
  });

  it("en local : curseur actif, pas de note en ligne", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = contextBridge();
    render(<ModelSection />);
    const slider = (await screen.findByLabelText("Taille du contexte du modèle")) as HTMLInputElement;
    expect(slider.disabled).toBe(false);
    expect(screen.queryByTestId("context-online-note")).toBeNull();
    expect(screen.getByTestId("context-reco").textContent).toMatch(/Recommandé pour votre Mac/);
  });
});

describe("ModelSection — liste des modèles pas encore connue (A1/A2/A3)", () => {
  it("A1 liste en chargement : la carte du modèle sélectionné n'est pas cliquable (pas de réinstallation de plusieurs Go)", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = switcherBridge(tierChoices.fast.ollamaPullId);
    vi.spyOn(modelsApi, "listModels").mockReturnValue(new Promise(() => {}));
    render(<ModelSection />);
    await screen.findByRole("heading", { name: /changer de modèle/i });
    const card = document.querySelector<HTMLButtonElement>(`[data-model-card="${tierChoices.fast.ollamaPullId}"]`);
    expect(card?.disabled).toBe(true);
    expect(screen.queryByText("Sélectionné, non installé")).toBeNull();
  });

  it("A1 liste en erreur : la carte du modèle sélectionné n'est pas cliquable", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = switcherBridge(tierChoices.fast.ollamaPullId);
    vi.spyOn(modelsApi, "listModels").mockRejectedValue(new Error("backend indisponible"));
    render(<ModelSection />);
    await screen.findByRole("heading", { name: /changer de modèle/i });
    await waitFor(() => expect(modelsApi.listModels).toHaveBeenCalled());
    const card = document.querySelector<HTMLButtonElement>(`[data-model-card="${tierChoices.fast.ollamaPullId}"]`);
    expect(card?.disabled).toBe(true);
  });

  it("A2 liste illisible à l'écran : l'ancien modèle est supprimé d'après la liste relue à la confirmation", async () => {
    const bridge = switcherBridge(tierChoices.fast.ollamaPullId);
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = bridge;
    const spy = vi.spyOn(modelsApi, "listModels").mockRejectedValue(new Error("pas encore prêt"));
    render(<ModelSection />);
    await screen.findByRole("heading", { name: /changer de modèle/i });
    await waitFor(() => expect(spy).toHaveBeenCalled());
    fireEvent.click(screen.getByText("Puissant").closest("button")!);
    expect((await screen.findByText(/Vous êtes sûr \?/)).textContent).toMatch(/s'il y est installé/);
    // Au clic, la liste relue montre l'ancien modèle bien présent sur le disque.
    spy.mockResolvedValue({
      object: "list",
      data: [{ id: tierChoices.fast.ollamaPullId, object: "model" as const, created: 0, owned_by: "ollama" }],
    });
    fireEvent.click(screen.getByRole("button", { name: "Changer de modèle" }));
    await waitFor(() => expect(bridge.removeModel).toHaveBeenCalledWith(tierChoices.fast.ollamaPullId));
  });

  it("A3 liste réussie mais vide (Ollama qui démarre) : pas de fausse alerte, la liste est relue", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      (window as { praxia?: Partial<PraxiaBridge> }).praxia = switcherBridge(tierChoices.fast.ollamaPullId);
      const spy = vi.spyOn(modelsApi, "listModels").mockResolvedValue({ object: "list", data: [] });
      render(<ModelSection />);
      await screen.findByRole("heading", { name: /changer de modèle/i });
      await waitFor(() => expect(spy).toHaveBeenCalled());
      expect(screen.queryByText("Sélectionné, non installé")).toBeNull();
      const calls = spy.mock.calls.length;
      await vi.advanceTimersByTimeAsync(3500);
      expect(spy.mock.calls.length).toBeGreaterThan(calls);
    } finally {
      vi.useRealTimers();
    }
  });

  it("A3 après une bascule réussie : la liste des modèles installés est relue", async () => {
    const bridge = switcherBridge(tierChoices.fast.ollamaPullId);
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = bridge;
    installedModels([tierChoices.fast.ollamaPullId]);
    render(<ModelSection />);
    await screen.findByText("Actuel");
    fireEvent.click(screen.getByText("Puissant").closest("button")!);
    const before = vi.mocked(modelsApi.listModels).mock.calls.length;
    fireEvent.click(await screen.findByRole("button", { name: "Changer de modèle" }));
    await screen.findByText(/Modèle changé/);
    // +1 relecture à la confirmation (A2), +1 relecture après la bascule (A3), +1 remontage de la liste locale.
    await waitFor(() => expect(vi.mocked(modelsApi.listModels).mock.calls.length).toBeGreaterThanOrEqual(before + 2));
  });
});

describe("ModelSection — Stockage suit un changement de modèle", () => {
  it("bascule réussie : les infos de stockage (modèle, tailles) sont relues", async () => {
    const notify = vi.spyOn(storageInfoHook, "notifyStorageInfoChanged");
    const bridge = switcherBridge(tierChoices.fast.ollamaPullId);
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = bridge;
    installedModels([tierChoices.fast.ollamaPullId]);
    render(<ModelSection />);
    await screen.findByText("Actuel");
    fireEvent.click(screen.getByText("Puissant").closest("button")!);
    fireEvent.click(await screen.findByRole("button", { name: "Changer de modèle" }));
    await screen.findByText(/Modèle changé/);
    expect(notify).toHaveBeenCalled();
  });
});

describe("ModelSection — changer de modèle en mode en ligne (A4)", () => {
  it("en ligne : la confirmation ne dit pas « deviendra le modèle de l'assistant », ni « utilise désormais »", async () => {
    aiModelState.status = "online";
    const bridge = switcherBridge(tierChoices.fast.ollamaPullId);
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = bridge;
    installedModels([tierChoices.fast.ollamaPullId]);
    render(<ModelSection />);
    await screen.findByText("Actuel");
    fireEvent.click(screen.getByText("Puissant").closest("button")!);
    const confirm = await screen.findByText(/Vous êtes sûr \?/);
    expect(confirm.textContent).not.toMatch(/deviendra le modèle de l'assistant/);
    expect(confirm.textContent).toMatch(/modèle en ligne/);
    fireEvent.click(screen.getByRole("button", { name: "Changer de modèle" }));
    const done = await screen.findByText(/Modèle installé\./);
    expect(done.textContent).not.toMatch(/utilise désormais le nouveau modèle/);
    expect(screen.queryByText(/Modèle changé/)).toBeNull();
  });
});
