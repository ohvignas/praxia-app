import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";

const ai = vi.hoisted<{ status: "local" | "online" | "premium" | "unknown"; contextWindow?: number | undefined; contextWindowMax?: number | null }>(() => ({
  status: "online",
}));
const storage = vi.hoisted<{ contextLength?: number | undefined }>(() => ({ contextLength: 16384 }));
vi.mock("@/hooks/useAiModelSettings", () => ({
  useAiModelSettings: () => ({
    data: ai.contextWindow ? { contextWindow: ai.contextWindow, contextWindowMax: ai.contextWindowMax } : null,
    loading: false,
    error: null,
    online: ai.status === "online",
    status: ai.status,
    reload: () => Promise.resolve(),
  }),
}));
vi.mock("@/hooks/useStorageInfo", () => ({
  useStorageInfo: () => ({ info: storage.contextLength ? { contextLength: storage.contextLength } : null }),
}));
vi.mock("@assistant-ui/react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@assistant-ui/react")>()), // eslint-disable-line @typescript-eslint/consistent-type-imports
  useAuiState: (sel: (s: unknown) => unknown) =>
    sel({ thread: { messages: [{ role: "assistant", metadata: { custom: { contextTokens: 8192 } } }] } }),
}));

import { ContextGauge, isModelDownloadBlocking } from "../thread";

afterEach(() => {
  cleanup();
  ai.status = "online";
  ai.contextWindow = undefined;
  delete ai.contextWindowMax;
  storage.contextLength = 16384;
});

describe("ContextGauge", () => {
  it("en ligne : total fourni par le serveur et libellé « modèle en ligne », jamais « adaptée à la RAM »", () => {
    ai.contextWindow = 131_072;
    render(<ContextGauge />);
    const bar = screen.getByRole("progressbar");
    expect(bar.getAttribute("aria-valuemax")).toBe("131072");
    expect(bar.getAttribute("aria-valuetext")).toMatch(/fenêtre du modèle en ligne/);
    expect(bar.getAttribute("aria-valuetext")).not.toMatch(/RAM/);
    expect(screen.getByText(/8k \/ 128k/)).toBeTruthy();
  });

  it("en ligne, taille inconnue : dite à côté de la valeur prudente", () => {
    ai.contextWindow = 65_536;
    ai.contextWindowMax = null;
    render(<ContextGauge />);
    expect(screen.getByText(/64k \(taille inconnue\)/)).toBeTruthy();
  });

  it("en ligne sans valeur serveur : pas de « X / 16k » local trompeur", () => {
    render(<ContextGauge />);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("libellés en français : « jetons », jamais « tokens » ; pourcentage à espace insécable", () => {
    ai.contextWindow = 131_072;
    const { container } = render(<ContextGauge />);
    const bar = screen.getByRole("progressbar");
    const label = bar.getAttribute("aria-valuetext") ?? "";
    expect(label).toMatch(/jetons/);
    expect(label).not.toMatch(/tokens/i);
    expect(container.textContent).not.toMatch(/tokens/i);
    expect(container.parentElement?.innerHTML ?? "").not.toMatch(/tokens/i);
    expect(container.textContent).toMatch(/\d\u00a0%/);
  });

  it("mode inconnu : jauge masquée", () => {
    ai.status = "unknown";
    ai.contextWindow = 65_536;
    render(<ContextGauge />);
    expect(screen.queryByRole("progressbar")).toBeNull();
  });

  it("local : num_ctx local adapté à la RAM", () => {
    ai.status = "local";
    render(<ContextGauge />);
    expect(screen.getByRole("progressbar").getAttribute("aria-valuemax")).toBe("16384");
  });
});

describe("isModelDownloadBlocking (B8)", () => {
  it("en ligne, le téléchargement d'un modèle local (bge-m3) ne bloque pas la saisie", () => {
    expect(isModelDownloadBlocking(true, true)).toBe(false);
  });
  it("en local, il la bloque ; sans téléchargement, rien n'est bloqué", () => {
    expect(isModelDownloadBlocking(true, false)).toBe(true);
    expect(isModelDownloadBlocking(false, false)).toBe(false);
  });
});
