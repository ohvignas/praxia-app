/**
 * Persistance du chat (Task 9) : runtime assistant-ui RÉEL (fils + transport AI SDK),
 * seuls le réseau (`fetch`) et le client REST des fils sont simulés.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { useAui } from "@assistant-ui/react";
import { MemoryRouter } from "react-router-dom";
import type { StoredMessage } from "@/lib/agent/threads-api";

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

import { PraxiaAgentRuntime } from "../PraxiaAgentRuntime";
import { AgentThreadList } from "../AgentThreadList";
import { Thread } from "@/components/assistant-ui/thread";

const QUESTION = "Quels délais ?";
const MODEL_MISSING = "L'assistant ne peut pas répondre : le modèle d'IA choisi n'est pas installé sur ce Mac.";
const TIMEOUT = "L'assistant a mis trop de temps à répondre.";

let fetchMock: ReturnType<typeof vi.fn>;
let chatResponses: (() => Response)[];

function sse(chunks: object[], close = true): Response {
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
    headers: { "content-type": "text/event-stream", "x-vercel-ai-ui-message-stream": "v1" },
  });
}

const answer = () =>
  sse([
    { type: "start" },
    { type: "text-start", id: "t" },
    { type: "text-delta", id: "t", delta: "Deux mois." },
    { type: "text-end", id: "t" },
    { type: "finish" },
  ]);
const neverEnding = () => sse([{ type: "start" }], false);
const modelMissing = () => new Response(JSON.stringify({ code: "model_missing" }), { status: 503 });
/** « Bonjour » puis échec en plein flux (chunk `error` du serveur). */
const bonjourThenError = () =>
  sse([
    { type: "start" },
    { type: "text-start", id: "t" },
    { type: "text-delta", id: "t", delta: "Bonjour" },
    { type: "text-end", id: "t" },
    { type: "error", errorText: JSON.stringify({ code: "timeout" }) },
  ]);

function urlOf(input: RequestInfo | URL): string {
  return typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
}

function chatCalls() {
  return (fetchMock.mock.calls as [RequestInfo | URL][]).filter(([u]) => urlOf(u).includes("/v1/agent/chat"));
}

type Content = { role: string; parts: { text?: string }[]; metadata?: { custom?: { error?: unknown } } };
const contentOf = (row: StoredMessage) => JSON.parse(row.content) as Content;

/** Erreurs console.error remontées pendant le test (la lib et React y écrivent). */
let consoleErrors: unknown[][];

/** Lignes réellement écrites (ordre d'écriture), une fois par id comme le serveur. */
function writtenRows(): StoredMessage[] {
  const rows = new Map<string, StoredMessage>();
  for (const [, row] of api.appendMessage.mock.calls as [string, StoredMessage][]) {
    if (!rows.has(row.id)) rows.set(row.id, row);
  }
  return [...rows.values()];
}

function mount(children: React.ReactNode = <Thread />) {
  return render(
    <MemoryRouter>
      <PraxiaAgentRuntime>{children}</PraxiaAgentRuntime>
    </MemoryRouter>,
  );
}

async function send(text: string) {
  const input = await screen.findByPlaceholderText("Demandez à Praxia…");
  fireEvent.change(input, { target: { value: text } });
  fireEvent.click(screen.getByRole("button", { name: "Envoyer" }));
}

beforeEach(() => {
  // jsdom n'implémente pas scrollTo (défilement auto du fil).
  Element.prototype.scrollTo = () => {};
  window.localStorage.clear();
  window.sessionStorage.clear();
  chatResponses = [];
  fetchMock = vi.fn((input: RequestInfo | URL) => {
    if (urlOf(input).includes("/v1/agent/chat")) {
      const next = chatResponses.shift();
      return next ? Promise.resolve(next()) : Promise.reject(new TypeError("Failed to fetch"));
    }
    return Promise.reject(new TypeError("Failed to fetch"));
  });
  vi.stubGlobal("fetch", fetchMock);
  consoleErrors = [];
  const realError = console.error.bind(console);
  vi.spyOn(console, "error").mockImplementation((...args: unknown[]) => {
    consoleErrors.push(args);
    realError(...args);
  });
  api.listThreads.mockResolvedValue({ data: [] });
  api.createThread.mockImplementation((id: string) =>
    Promise.resolve({ id, title: "Nouvelle conversation", status: "regular", pinned: false, updated_at: "2026-11-13T10:00:00Z" }),
  );
  api.getThread.mockImplementation((id: string) =>
    Promise.resolve({ id, title: QUESTION, status: "regular", pinned: false, updated_at: "2026-11-13T10:00:00Z" }),
  );
  api.patchThread.mockImplementation((id: string) => Promise.resolve({ id }));
  api.generateThreadTitle.mockImplementation((id: string) => Promise.resolve({ id, title: QUESTION }));
  api.listMessages.mockResolvedValue({ data: [] });
  api.appendMessage.mockResolvedValue({ ok: true });
  api.getThreadSummary.mockResolvedValue({ summary: null });
});

afterEach(() => {
  // Deux requêtes chevauchées levaient « Cannot read properties of undefined (reading 'state') ».
  expect(consoleErrors.map((a) => a.map(String).join(" ")).filter((t) => t.includes("reading 'state'"))).toEqual([]);
  cleanup();
  vi.clearAllMocks();
});

describe("PraxiaAgentRuntime — persistance du chat", () => {
  it("envoyer puis démonter avant la fin appelle appendMessage pour le message utilisateur", async () => {
    chatResponses.push(neverEnding);
    const view = mount();
    await send(QUESTION);
    await waitFor(() => expect(api.appendMessage).toHaveBeenCalled());
    view.unmount();

    const [remoteId, row] = api.appendMessage.mock.calls[0] as [string, StoredMessage];
    expect(api.createThread).toHaveBeenCalledWith(remoteId, undefined);
    expect(row).toEqual(expect.objectContaining({ id: expect.any(String), parent_id: null, format: "ai-sdk/v6" }));
    const content = JSON.parse(row.content) as { role: string; parts: { text?: string }[] };
    expect(content).not.toHaveProperty("id");
    expect(content.role).toBe("user");
    expect(content.parts[0]?.text).toBe(QUESTION);
    // Titre provisoire posé tout de suite (plus de « Nouvelle conversation » au rechargement).
    await waitFor(() => expect(api.patchThread).toHaveBeenCalledWith(remoteId, { title: QUESTION }));
  });

  it("une erreur avant toute réponse est gardée au rechargement, et « Réessayer » ne recrée pas la question", async () => {
    chatResponses.push(modelMissing);
    const first = mount();
    await send(QUESTION);
    await waitFor(() => expect(writtenRows().some((r) => contentOf(r).role === "assistant")).toBe(true));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    const rows = writtenRows();
    const userRow = rows.find((r) => contentOf(r).role === "user");
    const assistantRows = rows.filter((r) => contentOf(r).role === "assistant");
    // Une seule ligne assistant : celle qui porte l'erreur, rattachée à la question. Pas d'assistant vide.
    expect(assistantRows).toHaveLength(1);
    expect(assistantRows[0]?.parent_id).toBe(userRow?.id);
    expect(contentOf(assistantRows[0]!).metadata?.custom?.error).toEqual(expect.objectContaining({ code: "model_missing" }));
    first.unmount();

    // Rechargement : le fil rouvert relit les lignes écrites.
    api.listMessages.mockResolvedValue({ data: rows });
    chatResponses.push(answer);
    mount();
    expect(await screen.findByText(MODEL_MISSING)).toBeTruthy();
    const retry = screen.getByRole("button", { name: "Réessayer" });
    expect(screen.getAllByText(QUESTION)).toHaveLength(1);

    fireEvent.click(retry);
    expect(await screen.findByText("Deux mois.")).toBeTruthy();
    expect(chatCalls()).toHaveLength(2);
    expect(screen.getAllByText(QUESTION)).toHaveLength(1);
    expect(screen.queryByText(MODEL_MISSING)).toBeNull();
  });

  it("une erreur en plein flux garde la réponse partielle et l'erreur au rechargement", async () => {
    chatResponses.push(bonjourThenError);
    const first = mount();
    await send(QUESTION);
    expect(await screen.findByText(TIMEOUT)).toBeTruthy();
    await waitFor(() => expect(writtenRows().some((r) => contentOf(r).role === "assistant")).toBe(true));
    await act(() => new Promise((r) => setTimeout(r, 20)));
    const rows = writtenRows();
    const assistantRows = rows.filter((r) => contentOf(r).role === "assistant");
    expect(assistantRows).toHaveLength(1);
    expect(contentOf(assistantRows[0]!).parts.some((p) => p.text === "Bonjour")).toBe(true);
    expect(contentOf(assistantRows[0]!).metadata?.custom?.error).toEqual(expect.objectContaining({ code: "timeout" }));
    first.unmount();

    api.listMessages.mockResolvedValue({ data: rows });
    mount();
    expect(await screen.findByText("Bonjour")).toBeTruthy();
    expect(await screen.findByText(TIMEOUT)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Réessayer" })).toBeTruthy();
  });

  it("le titre généré remplace le titre provisoire après la première réponse", async () => {
    chatResponses.push(answer);
    mount();
    await send(QUESTION);
    expect(await screen.findByText("Deux mois.")).toBeTruthy();
    await waitFor(() => expect(api.generateThreadTitle).toHaveBeenCalledTimes(1));
  });

  it("deux envois rapides n'émettent qu'une requête", async () => {
    chatResponses.push(answer, answer);
    function DoubleSend() {
      const aui = useAui();
      return (
        <button
          type="button"
          onClick={() => {
            void aui.thread().append(QUESTION);
            void aui.thread().append(QUESTION);
          }}
        >
          double
        </button>
      );
    }
    mount(
      <>
        <DoubleSend />
        <Thread />
      </>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "double" }));
    expect(await screen.findByText("Deux mois.")).toBeTruthy();
    await act(() => new Promise((r) => setTimeout(r, 50)));
    expect(chatCalls()).toHaveLength(1);
    expect(screen.getAllByText(QUESTION)).toHaveLength(1);
  });

  it("deux clics sur Nouvelle conversation sans envoi n'ajoutent qu'une ligne", async () => {
    mount(<AgentThreadList />);
    const button = await screen.findByRole("button", { name: "Nouvelle conversation" });
    fireEvent.click(button);
    fireEvent.click(button);
    await act(() => new Promise((r) => setTimeout(r, 20)));
    expect(api.createThread).not.toHaveBeenCalled();
    expect(screen.getAllByText("Nouvelle conversation")).toHaveLength(1);
  });

  it("une seconde question après une première restée sans réponse (rechargement) a la première pour parent", async () => {
    chatResponses.push(neverEnding);
    const first = mount();
    await send("Q1");
    await waitFor(() => expect(api.appendMessage).toHaveBeenCalled());
    const rows = writtenRows();
    first.unmount();
    api.listMessages.mockResolvedValue({ data: rows });
    chatResponses.push(answer);
    mount();
    expect(await screen.findByText("Q1")).toBeTruthy();
    await send("Q2");
    await waitFor(() => expect(writtenRows().some((r) => r.content.includes("Q2"))).toBe(true));
    const q2 = writtenRows().find((r) => r.content.includes("Q2"));
    expect(q2?.parent_id).toBe(rows[0]?.id);
  });

  it("au rechargement en plein run, le flux est repris une fois et le composer reste verrouillé pendant la reprise", async () => {
    chatResponses.push(neverEnding);
    const first = mount();
    await send("Q1");
    await waitFor(() => expect(api.appendMessage).toHaveBeenCalled());
    const rows = writtenRows();
    const [remoteId] = api.appendMessage.mock.calls[0] as [string];
    first.unmount();
    // Fil déjà connu du serveur : son id local est son id distant.
    window.localStorage.setItem("praxia.agent.lastThread.cabinet", remoteId);
    window.sessionStorage.setItem(`praxia.agent.resume.cabinet.${remoteId}`, "s1");
    api.listMessages.mockResolvedValue({ data: rows });
    let release: () => void = () => {};
    const resumed = new Promise<void>((r) => (release = r));
    chatResponses.push(() => {
      const enc = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        async start(c) {
          await resumed;
          for (const ch of [
            { type: "start" },
            { type: "text-start", id: "t" },
            { type: "text-delta", id: "t", delta: "Repris" },
            { type: "text-end", id: "t" },
            { type: "finish" },
          ])
            c.enqueue(enc.encode(`data: ${JSON.stringify(ch)}\n\n`));
          c.close();
        },
      });
      return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
    });
    mount();
    expect(await screen.findByText("Q1")).toBeTruthy();
    await waitFor(() => expect(chatCalls().some(([u]) => urlOf(u).includes("/resume?streamId=s1"))).toBe(true));
    const composerInput = () => screen.getByPlaceholderText<HTMLTextAreaElement>("Demandez à Praxia…");
    expect(composerInput().disabled).toBe(true);
    release();
    expect(await screen.findByText("Repris")).toBeTruthy();
    await waitFor(() => expect(composerInput().disabled).toBe(false));
    expect(chatCalls().filter(([u]) => urlOf(u).includes("/resume"))).toHaveLength(1);
  });
});
