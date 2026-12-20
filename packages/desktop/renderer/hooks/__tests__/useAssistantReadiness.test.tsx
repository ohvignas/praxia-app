import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { ApiError } from "@/lib/api/client";
import { useAssistantReadiness, ASSISTANT_NOT_READY_MESSAGE, UNREACHABLE_GRACE_MS } from "../useAssistantReadiness";
import * as modelsHook from "../useModels";
import * as aiModelHook from "../useAiModelSettings";

function mockModels(over: Partial<modelsHook.UseModelsResult>) {
  vi.spyOn(modelsHook, "useModels").mockReturnValue({ data: [], loading: false, error: null, ...over });
}
const model = (id: string) => ({ id, object: "model" as const, created: 0, owned_by: "ollama" });

function mockOnline(online: boolean) {
  vi.spyOn(aiModelHook, "useAiModelSettings").mockReturnValue({
    data: null,
    loading: false,
    error: null,
    online,
    status: online ? "online" : "local",
    reload: () => Promise.resolve(),
  });
}

// Store réel jamais monté : son rafraîchissement asynchrone re-rendait le hook après
// restoreAllMocks (vrai useModels ≠ mock → « Should have a queue »).
beforeEach(() => mockOnline(false));

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useAssistantReadiness", () => {
  it("chargement : l'assistant démarre", () => {
    mockModels({ loading: true });
    expect(renderHook(() => useAssistantReadiness()).result.current).toEqual({ ready: false, reason: "starting" });
  });
  it("erreur 503 : démarrage tant que le délai de grâce court, puis injoignable", () => {
    vi.useFakeTimers();
    mockModels({ error: new ApiError(503, "503 for /v1/models") });
    const { result } = renderHook(() => useAssistantReadiness());
    expect(result.current).toEqual({ ready: false, reason: "starting" });
    act(() => { vi.advanceTimersByTime(UNREACHABLE_GRACE_MS - 1); });
    expect(result.current).toEqual({ ready: false, reason: "starting" });
    act(() => { vi.advanceTimersByTime(1); });
    expect(result.current).toEqual({ ready: false, reason: "unreachable" });
  });
  it("aucun modèle : à installer", () => {
    mockModels({ data: [] });
    expect(renderHook(() => useAssistantReadiness()).result.current).toEqual({ ready: false, reason: "model_missing" });
  });
  it("seul un modèle de recherche installé : à installer", () => {
    mockModels({ data: [model("bge-m3:latest")] });
    expect(renderHook(() => useAssistantReadiness()).result.current).toEqual({ ready: false, reason: "model_missing" });
  });
  it("un modèle de conversation présent : prêt", () => {
    mockModels({ data: [model("bge-m3:latest"), model("gemma4:e2b")] });
    expect(renderHook(() => useAssistantReadiness()).result.current).toEqual({ ready: true, reason: null });
  });
  it("autre erreur (réseau) : on ne bloque pas la saisie", () => {
    mockModels({ error: new TypeError("Failed to fetch") });
    expect(renderHook(() => useAssistantReadiness()).result.current).toEqual({ ready: true, reason: null });
  });

  it("modèle de recherche seul, puis conversation installée : la saisie se débloque sans remontage", () => {
    const spy = vi.spyOn(modelsHook, "useModels").mockReturnValue({ data: [], loading: false, error: null });
    renderHook(() => useAssistantReadiness());
    const options = spy.mock.calls[0]?.[0];
    // La relance continue tant qu'aucun modèle de conversation n'est là.
    expect(options?.retryWhile?.([model("bge-m3:latest")])).toBe(true);
    expect(options?.retryWhile?.([model("bge-m3:latest"), model("gemma4:e2b")])).toBe(false);
  });

  it("modèle en ligne activé : prêt sans modèle de conversation local, sans relance", () => {
    mockOnline(true);
    const spy = vi.spyOn(modelsHook, "useModels").mockReturnValue({ data: [], loading: false, error: null });
    expect(renderHook(() => useAssistantReadiness()).result.current).toEqual({ ready: true, reason: null });
    expect(spy.mock.calls[0]?.[0]?.retryWhile?.([])).toBe(false);
  });

  it("modèle en ligne désactivé : la règle locale s'applique", () => {
    mockOnline(false);
    mockModels({ data: [] });
    expect(renderHook(() => useAssistantReadiness()).result.current).toEqual({ ready: false, reason: "model_missing" });
  });

  it("textes du bandeau, mot pour mot", () => {
    expect(ASSISTANT_NOT_READY_MESSAGE).toEqual({
      starting: "L'assistant démarre… Vous pourrez poser votre question dans quelques instants.",
      unreachable: "L'assistant ne s'est pas lancé. Quittez puis rouvrez Praxia.",
      model_missing: "L'assistant n'est pas encore installé sur ce Mac. Ouvrez Réglages › Modèle IA.",
    });
  });
});
