import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import {
  refreshAiModelSettings,
  resetAiModelSettingsStore,
  setAiModelSettingsView,
  setPremiumLlmActive,
  useAiModelSettings,
  aiModelStatusOf,
} from "../useAiModelSettings";
import type { AiModelSettingsView } from "@/lib/api/ai-model-settings";

const onlineView: AiModelSettingsView = {
  mode: "online",
  modelId: "qwen/qwen3.8-27b",
  models: [{ id: "qwen/qwen3.8-27b", label: "Qwen3.8 27B (recommandé)" }],
  hasKey: true,
  keyHint: "…abcd",
  consentAt: "2026-11-14T10:00:00.000Z",
  effective: "online",
};

beforeEach(() => resetAiModelSettingsStore());
afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as { praxia?: unknown }).praxia;
});

describe("useAiModelSettings — état du réglage", () => {
  it("lecture en cours : état « unknown » (ni local ni en ligne affirmé)", () => {
    vi.stubGlobal("fetch", vi.fn(() => new Promise<Response>(() => {})));
    const { result } = renderHook(() => useAiModelSettings());
    expect(result.current.loading).toBe(true);
    expect(result.current.status).toBe("unknown");
    expect(result.current.online).toBe(false);
  });

  it("lecture échouée sans vue connue : reste « unknown », jamais « local »", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    const { result } = renderHook(() => useAiModelSettings());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.error).toBeTruthy();
    expect(result.current.status).toBe("unknown");
  });

  it("lecture échouée après une vue connue : garde la dernière vue (en ligne)", async () => {
    setAiModelSettingsView(onlineView);
    vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
    await refreshAiModelSettings();
    const { result } = renderHook(() => useAiModelSettings());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.status).toBe("online");
  });

  it("réponse du serveur : l'état effectif fait foi", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify({ ...onlineView, mode: "local", effective: "local" })))));
    const { result } = renderHook(() => useAiModelSettings());
    await waitFor(() => expect(result.current.status).toBe("local"));
  });
});

describe("useAiModelSettings — Praxia Premium consenti (B5, confidentialité)", () => {
  const localView = { ...onlineView, mode: "local" as const, effective: "local" as const };

  it("aiModelStatusOf : en ligne > premium > local ; consentement Premium non lu → « unknown »", () => {
    expect(aiModelStatusOf({ data: null, premiumActive: true })).toBe("unknown");
    expect(aiModelStatusOf({ data: onlineView, premiumActive: true })).toBe("online");
    expect(aiModelStatusOf({ data: localView, premiumActive: true })).toBe("premium");
    expect(aiModelStatusOf({ data: localView, premiumActive: false })).toBe("local");
    expect(aiModelStatusOf({ data: localView, premiumActive: null })).toBe("unknown");
  });

  it("licence premium + consentement donné (pont natif) : statut « premium », jamais « local »", async () => {
    (window as { praxia?: unknown }).praxia = {
      getPremiumLlmState: () => Promise.resolve({ consent: true, premium: true }),
    };
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify(localView)))));
    const { result } = renderHook(() => useAiModelSettings());
    await waitFor(() => expect(result.current.status).toBe("premium"));
    expect(result.current.online).toBe(false);
  });

  it("licence premium sans consentement : « local »", async () => {
    (window as { praxia?: unknown }).praxia = {
      getPremiumLlmState: () => Promise.resolve({ consent: false, premium: true }),
    };
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify(localView)))));
    const { result } = renderHook(() => useAiModelSettings());
    await waitFor(() => expect(result.current.status).toBe("local"));
  });

  it("consentement illisible : « unknown » (aucune promesse « local »)", async () => {
    (window as { praxia?: unknown }).praxia = {
      getPremiumLlmState: () => Promise.reject(new Error("ipc")),
    };
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(JSON.stringify(localView)))));
    const { result } = renderHook(() => useAiModelSettings());
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.status).toBe("unknown");
  });

  it("activer le consentement dans Réglages bascule toutes les surfaces en « premium »", async () => {
    setAiModelSettingsView(localView);
    setPremiumLlmActive(false);
    const { result } = renderHook(() => useAiModelSettings());
    expect(result.current.status).toBe("local");
    act(() => setPremiumLlmActive(true));
    expect(result.current.status).toBe("premium");
  });

  it("course : une relecture lancée AVANT l'activation du consentement ne l'écrase pas", async () => {
    let resolveFetch: (r: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>((r) => (resolveFetch = r)));
    vi.stubGlobal("fetch", fetchMock);
    (window as { praxia?: unknown }).praxia = {
      // Lecture commencée avant le changement : elle voit encore « pas de consentement ».
      getPremiumLlmState: () => Promise.resolve({ consent: false, premium: true }),
    };
    const pending = refreshAiModelSettings();
    setPremiumLlmActive(true); // l'avocat active le consentement pendant la lecture
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    resolveFetch(new Response(JSON.stringify(localView)));
    await pending;
    const { result } = renderHook(() => useAiModelSettings());
    expect(result.current.premiumActive).toBe(true);
    expect(result.current.status).toBe("premium");
  });

  it("course : une relecture lancée avant un enregistrement ne remet pas l'ancienne vue", async () => {
    let resolveFetch: (r: Response) => void = () => {};
    const fetchMock = vi.fn(() => new Promise<Response>((r) => (resolveFetch = r)));
    vi.stubGlobal("fetch", fetchMock);
    setPremiumLlmActive(false);
    const pending = refreshAiModelSettings();
    setAiModelSettingsView(onlineView); // PUT réussi pendant la lecture
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    resolveFetch(new Response(JSON.stringify(localView)));
    await pending;
    const { result } = renderHook(() => useAiModelSettings());
    expect(result.current.status).toBe("online");
  });
});

describe("useAiModelSettings — fournisseur en ligne actif (lot d4)", () => {
  it("providerName : nom de la fiche du fournisseur effectif ; null en local, inconnu ou non vérifié", () => {
    const { result } = renderHook(() => useAiModelSettings());
    act(() => setAiModelSettingsView({ ...onlineView, effectiveProviderId: "mistral" }));
    expect(result.current.providerName).toBe("Mistral AI");
    act(() => setAiModelSettingsView({ ...onlineView, effectiveProviderId: "unverified" }));
    expect(result.current.providerName).toBeNull();
    act(() => setAiModelSettingsView({ ...onlineView, effectiveProviderId: "ailleurs" }));
    expect(result.current.providerName).toBeNull();
    act(() => setAiModelSettingsView(onlineView));
    expect(result.current.providerName).toBeNull();
    act(() => setAiModelSettingsView({ ...onlineView, mode: "local", effective: "local", effectiveProviderId: null }));
    expect(result.current.providerName).toBeNull();
  });
});
