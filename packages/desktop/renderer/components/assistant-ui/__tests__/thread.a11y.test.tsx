/** Le champ de saisie du fil a un nom accessible (le placeholder ne suffit pas). */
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
  useDownloadProgress: () => ({ model: null }),
}));
const readiness = vi.hoisted(() => ({ reason: null as "starting" | null }));
vi.mock("@/hooks/useAssistantReadiness", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useAssistantReadiness")>()), // eslint-disable-line @typescript-eslint/consistent-type-imports
  useAssistantReadiness: () => ({ ready: readiness.reason === null, reason: readiness.reason }),
}));
vi.mock("@/hooks/useLegalLibraryStatus", () => ({
  useLegalLibraryStatus: () => ({ loading: false, packs: [], refresh: () => {} }),
}));
vi.mock("@/hooks/useStorageInfo", () => ({ useStorageInfo: () => ({ info: undefined }) }));

import { PraxiaAgentRuntime } from "@/components/agent/PraxiaAgentRuntime";
import { Thread } from "../thread";

beforeEach(() => {
  readiness.reason = null;
  (window as unknown as { praxia: unknown }).praxia = {
    getLegalKnowledgeStatus: () => Promise.resolve({ selectedJurisdictionId: "FR" }),
  };
  Element.prototype.scrollTo = () => {};
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
  api.listThreads.mockResolvedValue({ data: [] });
  api.listMessages.mockResolvedValue({ data: [] });
  api.getThreadSummary.mockResolvedValue({ summary: null });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as unknown as { praxia?: unknown }).praxia;
});

const NOTICE = "Bibliothèque juridique non installée";

function renderThread() {
  return render(
    <MemoryRouter>
      <PraxiaAgentRuntime>
        <Thread />
      </PraxiaAgentRuntime>
    </MemoryRouter>,
  );
}

describe("Thread — accessibilité", () => {
  it("le champ de saisie s'appelle « Votre question à Praxia »", async () => {
    render(
      <MemoryRouter>
        <PraxiaAgentRuntime>
          <Thread />
        </PraxiaAgentRuntime>
      </MemoryRouter>,
    );
    expect(await screen.findByLabelText("Votre question à Praxia")).toBeTruthy();
  });

  it("assistant prêt et pack absent : l'alerte bibliothèque s'affiche", async () => {
    renderThread();
    expect(await screen.findByText(new RegExp(NOTICE))).toBeTruthy();
  });

  it("bandeau « pas prêt » affiché : un seul role=status, pas d'alerte bibliothèque", async () => {
    readiness.reason = "starting";
    renderThread();
    await waitFor(() => expect(screen.getAllByRole("status")).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getAllByRole("status")).toHaveLength(1);
    expect(screen.queryByText(new RegExp(NOTICE))).toBeNull();
  });
});
