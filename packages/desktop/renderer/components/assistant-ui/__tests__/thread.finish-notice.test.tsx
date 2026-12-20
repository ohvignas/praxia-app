/** Le fil affiche sous une réponse coupée le motif de fin rangé par le serveur (`metadata.custom.finishReason`). */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AssistantRuntimeProvider, useExternalStoreRuntime, type ThreadMessageLike } from "@assistant-ui/react";

vi.mock("@/lib/api/client", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/api/client")>()), // eslint-disable-line @typescript-eslint/consistent-type-imports
  resolveBridge: () => Promise.resolve({ baseUrl: "http://local.test", token: "t" }),
}));
vi.mock("@/lib/agent/threads-api", () => ({
  getThreadSummary: vi.fn(() => Promise.resolve({ summary: null })),
  setMessageFeedback: vi.fn(),
}));
vi.mock("@/hooks/useDownloadProgress", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useDownloadProgress")>()), // eslint-disable-line @typescript-eslint/consistent-type-imports
  useDownloadProgress: () => ({ model: null }),
}));
vi.mock("@/hooks/useAssistantReadiness", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useAssistantReadiness")>()), // eslint-disable-line @typescript-eslint/consistent-type-imports
  useAssistantReadiness: () => ({ ready: true, reason: null }),
}));
vi.mock("@/hooks/useLegalLibraryStatus", () => ({
  useLegalLibraryStatus: () => ({ loading: false, packs: [], refresh: () => {} }),
}));
vi.mock("@/hooks/useStorageInfo", () => ({ useStorageInfo: () => ({ info: undefined }) }));

import { Thread } from "../thread";

const LENGTH = "Réponse coupée : la limite de longueur du modèle est atteinte. Demandez la suite si besoin.";

function Runtime({ messages, children }: { messages: ThreadMessageLike[]; children: React.ReactNode }) {
  const runtime = useExternalStoreRuntime<ThreadMessageLike>({
    messages,
    convertMessage: (m) => m,
    onNew: () => Promise.resolve(),
  });
  return <AssistantRuntimeProvider runtime={runtime}>{children}</AssistantRuntimeProvider>;
}

function renderWith(assistant: ThreadMessageLike) {
  const messages: ThreadMessageLike[] = [
    { id: "u1", role: "user", content: [{ type: "text", text: "Rédige la note." }] },
    assistant,
  ];
  return render(
    <MemoryRouter>
      <Runtime messages={messages}>
        <Thread stealFocus={false} />
      </Runtime>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  (window as unknown as { praxia: unknown }).praxia = {
    getLegalKnowledgeStatus: () => Promise.resolve({ selectedJurisdictionId: "FR" }),
  };
  Element.prototype.scrollTo = () => {};
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  delete (window as unknown as { praxia?: unknown }).praxia;
});

describe("Thread — motif de fin sous la réponse", () => {
  it("réponse coupée (finishReason « length ») : la ligne s'affiche sous la réponse", async () => {
    renderWith({
      id: "a1",
      role: "assistant",
      content: [{ type: "text", text: "Début de la note" }],
      status: { type: "complete", reason: "stop" },
      metadata: { custom: { finishReason: "length" } },
    });
    await screen.findByText("Début de la note");
    const lines = screen.getAllByText(LENGTH).filter((el) => el.tagName === "P");
    expect(lines).toHaveLength(1);
  });

  it("réponse terminée normalement : aucune ligne de fin", async () => {
    renderWith({
      id: "a1",
      role: "assistant",
      content: [{ type: "text", text: "Note complète" }],
      status: { type: "complete", reason: "stop" },
    });
    await screen.findByText("Note complète");
    expect(screen.queryAllByText(LENGTH).filter((el) => el.tagName === "P")).toHaveLength(0);
  });
});
