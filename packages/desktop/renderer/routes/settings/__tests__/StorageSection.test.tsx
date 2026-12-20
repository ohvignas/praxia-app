import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup, act } from "@testing-library/react";
import type { PraxiaBridge, LicenseActivationResult, StorageInfo } from "../../../praxia-bridge.d";
import { StorageSection } from "../StorageSection";
import * as modelsApi from "@/lib/api/models";
const aiModelState = vi.hoisted<{ status: "local" | "online" | "unknown" }>(() => ({ status: "local" }));
vi.mock("@/hooks/useAiModelSettings", () => ({
  useAiModelSettings: () => ({
    data:
      aiModelState.status === "online"
        ? {
            mode: "online",
            effective: "online",
            modelId: "qwen/qwen3.8-27b",
            models: [{ id: "qwen/qwen3.8-27b", label: "Qwen3.8 27B (recommandé)" }],
          }
        : null,
    loading: false,
    error: null,
    online: aiModelState.status === "online",
    status: aiModelState.status,
    providerName: aiModelState.status === "online" ? "OpenRouter" : null,
    reload: () => Promise.resolve(),
  }),
}));


// Le setup partagé ne nettoie pas le DOM entre tests → cleanup local.
afterEach(() => {
  cleanup();
  aiModelState.status = "local";
  vi.restoreAllMocks();
  delete (window as { praxia?: PraxiaBridge }).praxia;
});

function license(tier: "standard" | "premium"): LicenseActivationResult {
  return { valid: true, status: "active", offlineGrace: false, updatesAllowed: true, tier };
}

// Stub minimal pour que useStorageInfo se résolve sans bruit (storage non configuré).
const storageInfo: StorageInfo = {
  configured: false,
  dataRoot: null,
  modelName: "",
  modelSize: "",
  embeddingName: "",
  embeddingSize: "",
  requiredSpace: "10 Go",
  usage: null,
};

/**
 * Le bouton reste désactivé tant que le palier de licence n'est pas résolu :
 * on attend qu'il soit actif avant de cliquer (sinon le clic est perdu sous charge).
 */
async function findUpgradeButton(): Promise<HTMLElement> {
  const btn = await screen.findByRole("button", { name: /mettre à niveau/i });
  await waitFor(() => expect((btn as HTMLButtonElement).disabled).toBe(false));
  return btn;
}

describe("StorageSection — bouton 'Mettre à niveau' (offre standard)", () => {
  it("déclenche le checkout Stripe natif quand le pont le propose et réussit", async () => {
    const startPremiumCheckout = vi.fn(() => Promise.resolve({ ok: true }));
    const openPortal = vi.fn(() => Promise.resolve({ opened: true as const }));
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
      getStorageInfo: () => Promise.resolve(storageInfo),
      startPremiumCheckout,
      openPortal,
    };

    render(<StorageSection />);
    const btn = await findUpgradeButton();
    fireEvent.click(btn);

    await waitFor(() => expect(startPremiumCheckout).toHaveBeenCalledTimes(1));
    expect(openPortal).not.toHaveBeenCalled();
  });

  it("retombe sur le deep-link portail quand le pont ne propose pas le checkout", async () => {
    const openPortal = vi.fn(() => Promise.resolve({ opened: true as const }));
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
      getStorageInfo: () => Promise.resolve(storageInfo),
      openPortal,
      // pas de startPremiumCheckout
    };

    render(<StorageSection />);
    const btn = await findUpgradeButton();
    fireEvent.click(btn);

    await waitFor(() => expect(openPortal).toHaveBeenCalledWith("/compte"));
  });

  it("retombe sur le deep-link portail quand le checkout natif échoue", async () => {
    const startPremiumCheckout = vi.fn(() => Promise.resolve({ ok: false, reason: "no_license" }));
    const openPortal = vi.fn(() => Promise.resolve({ opened: true as const }));
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
      getStorageInfo: () => Promise.resolve(storageInfo),
      startPremiumCheckout,
      openPortal,
    };

    render(<StorageSection />);
    const btn = await findUpgradeButton();
    fireEvent.click(btn);

    await waitFor(() => expect(startPremiumCheckout).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(openPortal).toHaveBeenCalledWith("/compte"));
  });
});

describe("StorageSection — ordre et offre Premium optionnelle", () => {
  it("emplacement, puis espace utilisé, puis Premium en dernier, avec la phrase d'option", async () => {
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
      getStorageInfo: () =>
        Promise.resolve({
          ...storageInfo,
          configured: true,
          dataRoot: "/Users/h/Praxia",
          usage: {
            totalBytes: 1,
            totalLabel: "1 Go",
            modelsBytes: 1,
            modelsLabel: "1 Go",
            dataBytes: 1,
            dataLabel: "1 Go",
          },
        }),
    };
    render(<StorageSection />);
    const location = await screen.findByText("Emplacement sur cet appareil");
    const usage = await screen.findByText("Espace utilisé sur ce Mac");
    const premium = await screen.findByText("Praxia Premium");
    const before = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    expect(before(location, usage)).toBe(true);
    expect(before(usage, premium)).toBe(true);
    expect(
      screen.getByText("Option payante, désactivée par défaut : sans elle, rien ne quitte ce Mac."),
    ).toBeTruthy();
    expect(screen.queryByText(/embedding/i)).toBeNull();
  });

  it("hors application : phrase simple, sans « Lancez Praxia »", () => {
    render(<StorageSection />);
    expect(screen.getByText("Disponible dans l'application Praxia installée sur votre Mac.")).toBeTruthy();
    expect(screen.queryByText(/Lancez Praxia/)).toBeNull();
  });
});

describe("StorageSection — modèle en ligne", () => {
  it("modèle en ligne activé : la carte Premium ne promet plus « rien ne quitte votre Mac »", async () => {
    aiModelState.status = "online";
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
      getStorageInfo: () => Promise.resolve(storageInfo),
    };
    render(<StorageSection />);
    await screen.findByText("Praxia Premium");
    expect(screen.queryByText(/rien ne quitte (ce|votre) Mac|100 % en local/)).toBeNull();
    expect(screen.getAllByText(/Le modèle en ligne \(OpenRouter\) est activé/).length).toBeGreaterThan(0);
  });
});

describe("StorageSection — « Modèles installés » = ce que l'Ollama local contient vraiment (B10)", () => {
  const configured: StorageInfo = {
    ...storageInfo,
    configured: true,
    dataRoot: "/tmp/praxia",
    modelId: "qwen3.5:4b",
    modelName: "Qwen 3.5 4B",
    modelSize: "3,4 Go",
    embeddingName: "bge-m3",
    embeddingSize: "≈ 1,2 Go",
  };
  function installed(ids: string[]) {
    vi.spyOn(modelsApi, "listModels").mockResolvedValue({
      object: "list",
      data: ids.map((id) => ({ id, object: "model" as const, created: 0, owned_by: "ollama" })),
    });
  }

  it("modèle de conversation choisi mais supprimé (Ollama = bge-m3 seul) : « non installé », pas « 3,4 Go »", async () => {
    installed(["bge-m3:latest"]);
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = { getStorageInfo: () => Promise.resolve(configured) };
    render(<StorageSection />);
    await waitFor(() => expect(screen.getByTestId("storage-chat-model").textContent).toBe("Qwen 3.5 4B · non installé"));
    expect(screen.getByTestId("storage-embed-model").textContent).toBe("bge-m3 · ≈ 1,2 Go");
  });

  it("modèle réellement installé : nom et taille", async () => {
    installed(["qwen3.5:4b", "bge-m3:latest"]);
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = { getStorageInfo: () => Promise.resolve(configured) };
    render(<StorageSection />);
    await waitFor(() => expect(screen.getByTestId("storage-chat-model").textContent).toBe("Qwen 3.5 4B · 3,4 Go"));
  });

  it("liste vide au démarrage (Ollama qui démarre) puis remplie : la ligne se met à jour seule", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      vi.spyOn(modelsApi, "listModels")
        .mockResolvedValueOnce({ object: "list", data: [] })
        .mockResolvedValue({
          object: "list",
          data: ["qwen3.5:4b", "bge-m3:latest"].map((id) => ({ id, object: "model" as const, created: 0, owned_by: "ollama" })),
        });
      (window as { praxia?: Partial<PraxiaBridge> }).praxia = { getStorageInfo: () => Promise.resolve(configured) };
      render(<StorageSection />);
      await waitFor(() => expect(screen.getByTestId("storage-chat-model").textContent).toBe("Qwen 3.5 4B · vérification…"));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3000);
      });
      await waitFor(() => expect(screen.getByTestId("storage-chat-model").textContent).toBe("Qwen 3.5 4B · 3,4 Go"));
    } finally {
      vi.useRealTimers();
    }
  });

  it("liste illisible : « état inconnu », jamais « vérification… » éternel", async () => {
    vi.spyOn(modelsApi, "listModels").mockRejectedValue(new Error("ollama down"));
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = { getStorageInfo: () => Promise.resolve(configured) };
    render(<StorageSection />);
    await waitFor(() => expect(screen.getByTestId("storage-chat-model").textContent).toBe("Qwen 3.5 4B · état inconnu"));
  });

  it("en ligne : la ligne Conversation montre le modèle en ligne, pas le modèle local", async () => {
    aiModelState.status = "online";
    installed(["bge-m3:latest"]);
    (window as { praxia?: Partial<PraxiaBridge> }).praxia = {
      getLicenseStatus: () => Promise.resolve(license("standard")),
      getStorageInfo: () => Promise.resolve(configured),
    };
    render(<StorageSection />);
    const line = await screen.findByTestId("storage-chat-model");
    expect(line.textContent).toBe("Qwen3.8 27B (recommandé) · en ligne (OpenRouter)");
    expect(line.textContent).not.toMatch(/Qwen 3\.5 4B/);
  });
});
