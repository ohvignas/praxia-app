/** En ligne, le téléchargement d'un modèle local (bge-m3) ne bloque pas la saisie (B8, rendu réel). */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()), // eslint-disable-line @typescript-eslint/consistent-type-imports
  resolveBridge: () => Promise.resolve({ baseUrl: "http://local.test", token: "t" }),
}));
const api = vi.hoisted(() => ({
  listThreads: vi.fn(),
  createThread: vi.fn(),
  getThread: vi.fn(),
  patchThread: vi.fn(),
  generateThreadTitle: vi.fn(),
  deleteThread: vi.fn(),
  listMessages: vi.fn(),
  appendMessage: vi.fn(),
  setMessageFeedback: vi.fn(),
  getThreadSummary: vi.fn(),
}));
vi.mock("@/lib/agent/threads-api", () => api);
vi.mock("@/hooks/useDownloadProgress", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useDownloadProgress")>()), // eslint-disable-line @typescript-eslint/consistent-type-imports
  // bge-m3 en cours de téléchargement.
  useDownloadProgress: () => ({ model: { percent: 40 } }),
}));
vi.mock("@/hooks/useStorageInfo", () => ({ useStorageInfo: () => ({ info: undefined }) }));
const ai = vi.hoisted(() => ({ online: true }));
vi.mock("@/hooks/useAiModelSettings", () => ({
  useAiModelSettings: () => ({
    data: null,
    loading: false,
    error: null,
    online: ai.online,
    status: ai.online ? "online" : "local",
    reload: () => Promise.resolve(),
  }),
}));
vi.mock("@/hooks/useAssistantReadiness", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useAssistantReadiness")>()), // eslint-disable-line @typescript-eslint/consistent-type-imports
  useAssistantReadiness: () => ({ ready: true, reason: null }),
}));

import { PraxiaAgentRuntime } from "@/components/agent/PraxiaAgentRuntime";
import { Thread } from "../thread";

function renderThread() {
  render(
    <MemoryRouter>
      <PraxiaAgentRuntime>
        <Thread />
      </PraxiaAgentRuntime>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  Element.prototype.scrollTo = () => {};
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
  api.listThreads.mockResolvedValue({ data: [] });
  api.listMessages.mockResolvedValue({ data: [] });
  api.getThreadSummary.mockResolvedValue({ summary: null });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  ai.online = true;
});

describe("Thread — téléchargement d'un modèle local", () => {
  it("en ligne : le champ de saisie reste utilisable", async () => {
    renderThread();
    const input = await screen.findByLabelText("Votre question à Praxia");
    await waitFor(() => expect((input as HTMLTextAreaElement).disabled).toBe(false));
    expect(input.getAttribute("placeholder")).not.toMatch(/téléchargement/);
  });

  it("en local : le champ est bloqué pendant le téléchargement (témoin)", async () => {
    ai.online = false;
    renderThread();
    const input = await screen.findByLabelText("Votre question à Praxia");
    await waitFor(() => expect((input as HTMLTextAreaElement).disabled).toBe(true));
  });
});
