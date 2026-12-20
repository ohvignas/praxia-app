import { fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, vi } from "vitest";
import type { OnlineProvidersBridge } from "../../../praxia-bridge.d";

/** Clés FICTIVES au format réel de chaque fournisseur, acceptées par le pont de test. */
export const TEST_KEYS = {
  openrouter: `sk-or-v1-${"0123456789abcdef".repeat(4)}`,
  mistral: "AbCdEfGhIjKlMnOpQrStUvWxYz012345",
  scaleway: "0f1e2d3c-4b5a-4968-8776-655443322110",
  ovhcloud: `eyJhbGciOiJFZERTQSJ9.${"A".repeat(120)}.${"B".repeat(86)}`,
  openai: `sk-proj-${"Ab0".repeat(16)}`,
  infomaniak: "InfomaniakJetonDeTest0123456789wxyz",
} as const;

/** Pont « En ligne » de test : seules les clés de `TEST_KEYS` sont acceptées, deux modèles par fournisseur. Jamais de réseau. */
export function makeOnlineBridge(): OnlineProvidersBridge {
  const keys = new Map<string, string>();
  // Infomaniak : identifiant de produit ; sans identifiant fourni, le pont de test « lit » un seul produit (88353).
  const productIds = new Map<string, string>();
  const state = (providerId: keyof typeof TEST_KEYS) => {
    const k = keys.get(providerId);
    return {
      providerId,
      hasKey: k !== undefined,
      keyHint: k ? `…${k.slice(-4)}` : null,
      staged: true,
      ...(providerId === "infomaniak" ? { productId: productIds.get(providerId) ?? null } : {}),
    };
  };
  return {
    list: vi.fn(async () => ({ ready: false, settings: null, staged: [], failures: [] })),
    setKey: vi.fn(async ({ providerId, apiKey, productId }: { providerId: keyof typeof TEST_KEYS; apiKey?: string; productId?: string }) => {
      if (apiKey !== undefined) keys.set(providerId, apiKey);
      if (productId !== undefined) productIds.set(providerId, productId);
      else if (providerId === "infomaniak" && apiKey !== undefined) {
        productIds.set(providerId, "88353");
        return { ...state(providerId), products: [{ productId: "88353", name: "LLM API", account: "Cabinet" }] };
      }
      return state(providerId);
    }),
    clearKey: vi.fn(async ({ providerId }) => {
      keys.delete(providerId);
      return state(providerId);
    }),
    testKey: vi.fn(async ({ providerId }) =>
      keys.get(providerId) === TEST_KEYS[providerId as keyof typeof TEST_KEYS]
        ? { ok: true, outcome: "ok" as const, message: "Clé acceptée." }
        : { ok: false, outcome: "key_refused" as const, message: "Clé refusée par le fournisseur." },
    ),
    refreshModels: vi.fn(async ({ providerId }) => ({
      ok: true,
      models: (providerId === "openrouter" ? ["qwen/qwen4-35b-a3b", "qwen/qwen3.8-27b"] : ["mistral-small-latest", "mistral-medium-latest"]).map(
        (id) => ({ id, label: id, contextTokens: null, priceTier: null, origin: "table" }),
      ),
    })),
    // Comme le principal : tout identifiant retenu, marqué « unverified », sauf routage automatique ou recherche web.
    verifyCustomModel: vi.fn(async ({ modelId }) =>
      modelId === "openrouter/auto"
        ? { ok: false, reason: "forbidden", message: "Modèle refusé : identifiant invalide, recherche web ou routage automatique." }
        : { ok: true, models: [{ id: modelId, label: modelId, contextTokens: null, priceTier: null, origin: "unverified" }] },
    ),
    setAcks: vi.fn(async ({ providerId, acks }) => ({ providerId, acks, staged: true })),
    select: vi.fn(async () => ({})),
    retry: vi.fn(async () => ({ flushed: [], failed: [], errors: [] })),
    openCreateKey: vi.fn(async () => ({ opened: true as const })),
  } as unknown as OnlineProvidersBridge;
}

/** Choisit un fournisseur, colle une clé valide, coche les cases, teste ; attend un modèle coché. */
export async function configureOnline(provider: keyof typeof TEST_KEYS = "openrouter"): Promise<void> {
  const card = screen.queryByTestId(`online-provider-${provider}`);
  if (card) fireEvent.click(card);
  fireEvent.change(await screen.findByTestId("online-key"), { target: { value: TEST_KEYS[provider] } });
  for (const box of screen.getAllByTestId(/^online-ack-/)) fireEvent.click(box);
  fireEvent.click(screen.getByTestId("online-test"));
  const first = await screen.findAllByTestId(/^online-model-/);
  if (first[0]!.getAttribute("aria-checked") !== "true") fireEvent.click(first[0]!);
  await waitFor(() => expect(first[0]!.getAttribute("aria-checked")).toBe("true"));
}
