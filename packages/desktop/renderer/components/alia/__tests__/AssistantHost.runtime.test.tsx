/**
 * Page Assistant avec le VRAI runtime agent (seuls le réseau et le client REST des fils sont
 * simulés) : pré-remplissage sur un fil stable, et runtime qui survit à une navigation.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { MemoryRouter, useNavigate } from "react-router-dom";
import { AliaProvider } from "../AliaProvider";
import { useAlia } from "../useAlia";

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
vi.mock("@/hooks/useStorageInfo", () => ({ useStorageInfo: () => ({ info: undefined }) }));
vi.mock("@/hooks/useModels", () => ({ useModels: () => ({ data: [], loading: false, error: null }) }));
vi.mock("@/hooks/useAiModelSettings", () => ({ useAiModelSettings: () => ({ status: "online", online: true }) }));

import { AssistantHost } from "../AssistantHost";

const PLACEHOLDER = "Demandez à Praxia…";
const LAST = "11111111-1111-4111-8111-111111111111";

function urlOf(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

function stream(chunks: object[], close: boolean, headers: Record<string, string> = {}): Response {
  const enc = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(`data: ${JSON.stringify(ch)}\n\n`));
      if (close) {
        c.enqueue(enc.encode("data: [DONE]\n\n"));
        c.close();
      }
    },
  });
  return new Response(body, {
    status: 200,
    headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1", ...headers },
  });
}

/** Signaux des fetch /v1/agent/chat (un `abort` = flux coupé). */
const chatSignals: AbortSignal[] = [];

let navigateTo: (to: string) => void = () => {};
let alia!: ReturnType<typeof useAlia>;
function Probe() {
  const navigate = useNavigate();
  navigateTo = (to) => navigate(to);
  alia = useAlia();
  return null;
}

function mount(path: string) {
  return render(
    <AliaProvider>
      <MemoryRouter initialEntries={[path]}>
        <Probe />
        <AssistantHost />
      </MemoryRouter>
    </AliaProvider>,
  );
}

const composer = () => screen.getByPlaceholderText<HTMLTextAreaElement>(PLACEHOLDER);

beforeEach(() => {
  Element.prototype.scrollTo = () => {};
  window.localStorage.clear();
  window.sessionStorage.clear();
  chatSignals.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      if (!urlOf(input).includes("/v1/agent/chat")) return Promise.reject(new TypeError("Failed to fetch"));
      const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
      if (signal) chatSignals.push(signal);
      return Promise.resolve(stream([{ type: "start" }], false, { "x-resumable-stream-id": "s-123" }));
    }),
  );
  api.listThreads.mockResolvedValue({ data: [] });
  api.createThread.mockImplementation((id: string) =>
    Promise.resolve({ id, title: "Nouvelle conversation", status: "regular", pinned: false, updated_at: "2026-11-13T10:00:00Z" }),
  );
  api.getThread.mockImplementation((id: string) =>
    Promise.resolve({ id, title: "Ancien fil", status: "regular", pinned: false, updated_at: "2026-11-13T10:00:00Z" }),
  );
  api.patchThread.mockImplementation((id: string) => Promise.resolve({ id }));
  api.generateThreadTitle.mockImplementation((id: string) => Promise.resolve({ id, title: "t" }));
  api.listMessages.mockResolvedValue({ data: [] });
  api.appendMessage.mockResolvedValue({ ok: true });
  api.getThreadSummary.mockResolvedValue({ summary: null });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

describe("AssistantHost — vrai runtime", () => {
  it("brouillon demandé avec un dernier fil enregistré : il atterrit dans le fil rouvert, pas dans le fil vierge abandonné", async () => {
    window.localStorage.setItem("praxia.agent.lastThread.cabinet", LAST);
    api.listThreads.mockResolvedValue({
      data: [{ id: LAST, title: "Ancien fil", status: "regular", pinned: false, updated_at: "2026-11-13T10:00:00Z" }],
    });
    api.listMessages.mockResolvedValue({
      data: [
        {
          id: "m1",
          parent_id: null,
          format: "ai-sdk/v6",
          content: JSON.stringify({ role: "user", parts: [{ type: "text", text: "Question du dernier fil" }] }),
        },
      ],
    });
    mount("/dashboard");
    act(() => alia.setDraft("Résume l'affaire Bernard"));
    act(() => navigateTo("/assistant"));

    // Le fil enregistré est rouvert (son historique est à l'écran) …
    expect(await screen.findByText("Question du dernier fil")).toBeTruthy();
    // … et le brouillon est dans SON composer, jamais perdu avec le fil vierge.
    await waitFor(() => expect(composer().value).toBe("Résume l'affaire Bernard"));
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(composer().value).toBe("Résume l'affaire Bernard");
    expect(alia.draft).toBeNull();
  });

  it("naviguer pendant une réponse en cours ne démonte pas le runtime", async () => {
    mount("/assistant");
    fireEvent.change(await screen.findByPlaceholderText(PLACEHOLDER), { target: { value: "Q en cours" } });
    fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
    expect(await screen.findByText("Q en cours")).toBeTruthy();
    await waitFor(() => expect(api.appendMessage).toHaveBeenCalled());

    // Un outil de l'agent (`ouvrir_dossier`) fait un navigate : la page change.
    act(() => navigateTo("/cases/c1"));
    expect(screen.getAllByText("Q en cours").every((el) => el.closest(".hidden") !== null)).toBe(true);
    // Le flux n'est pas coupé et l'id de reprise n'est pas effacé par un démontage.
    expect(chatSignals).toHaveLength(1);
    expect(chatSignals.some((sig) => sig.aborted)).toBe(false);
    const resumeKeys = () => Object.keys(window.sessionStorage).filter((k) => k.startsWith("praxia.agent.resume.cabinet."));
    expect(resumeKeys()).toHaveLength(1);
    expect(window.sessionStorage.getItem(resumeKeys()[0]!)).toBe("s-123");
    act(() => navigateTo("/assistant"));
    expect(screen.getAllByText("Q en cours").every((el) => el.closest(".hidden") === null)).toBe(true);
    expect(chatSignals.some((sig) => sig.aborted)).toBe(false);
    expect(window.sessionStorage.getItem(resumeKeys()[0]!)).toBe("s-123");
  });

  it("a11y : le focus reste sur le titre après le chargement du dernier fil (le composer ne le vole pas)", async () => {
    window.localStorage.setItem("praxia.agent.lastThread.cabinet", LAST);
    api.listThreads.mockResolvedValue({
      data: [{ id: LAST, title: "Ancien fil", status: "regular", pinned: false, updated_at: "2026-11-13T10:00:00Z" }],
    });
    api.listMessages.mockResolvedValue({
      data: [
        {
          id: "m1",
          parent_id: null,
          format: "ai-sdk/v6",
          content: JSON.stringify({ role: "user", parts: [{ type: "text", text: "Question du dernier fil" }] }),
        },
      ],
    });
    mount("/dashboard");
    act(() => navigateTo("/assistant"));
    expect(await screen.findByText("Question du dernier fil")).toBeTruthy();
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });

  it("a11y : même en ouvrant directement /assistant, le focus reste sur le titre", async () => {
    window.localStorage.setItem("praxia.agent.lastThread.cabinet", LAST);
    api.listThreads.mockResolvedValue({
      data: [{ id: LAST, title: "Ancien fil", status: "regular", pinned: false, updated_at: "2026-11-13T10:00:00Z" }],
    });
    api.listMessages.mockResolvedValue({
      data: [
        {
          id: "m1",
          parent_id: null,
          format: "ai-sdk/v6",
          content: JSON.stringify({ role: "user", parts: [{ type: "text", text: "Question du dernier fil" }] }),
        },
      ],
    });
    mount("/assistant");
    expect(await screen.findByText("Question du dernier fil")).toBeTruthy();
    await act(() => new Promise((r) => setTimeout(r, 100)));
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1 }));
  });

  it("brouillon injecté puis abandonné (page quittée sans envoyer) : le composer est vidé", async () => {
    mount("/dashboard");
    act(() => alia.setDraft("Question en plan"));
    act(() => navigateTo("/assistant"));
    await waitFor(() => expect(composer().value).toBe("Question en plan"));
    act(() => navigateTo("/cases/c1"));
    await waitFor(() => expect(composer().value).toBe(""));
  });
});
