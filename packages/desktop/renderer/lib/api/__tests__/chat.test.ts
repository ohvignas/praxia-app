import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../client", () => ({
  resolveBridge: () => Promise.resolve({ baseUrl: "http://x", token: "t" }),
}));

import { streamChat } from "../chat";

const realFetch = globalThis.fetch;

function sseResponse(events: string[]): Response {
  const enc = new TextEncoder();
  return new Response(
    new ReadableStream({
      start(c) {
        for (const e of events) c.enqueue(enc.encode(e));
        c.close();
      },
    }),
    { status: 200 },
  );
}

const delta = (text: string) =>
  `data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: text }, finish_reason: null }] })}\n\n`;

beforeEach(() => {
  globalThis.fetch = vi.fn();
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

async function run(events: string[]) {
  vi.mocked(globalThis.fetch).mockResolvedValue(sseResponse(events));
  const cb = { onDelta: vi.fn(), onComplete: vi.fn(), onError: vi.fn() };
  await streamChat({ model: "m", messages: [] }, cb).done;
  return cb;
}

describe("streamChat flux interrompu", () => {
  it("événement praxia_error : onError avec le message français, pas de onComplete", async () => {
    const cb = await run([
      delta("Partiel"),
      `data: ${JSON.stringify({ praxia_error: "La génération a été interrompue. Réessayez." })}\n\n`,
    ]);
    expect(cb.onDelta).toHaveBeenCalledWith("Partiel");
    expect(cb.onError).toHaveBeenCalledTimes(1);
    expect(cb.onError.mock.calls[0]?.[0].message).toBe("La génération a été interrompue. Réessayez.");
    expect(cb.onComplete).not.toHaveBeenCalled();
  });

  it("flux fermé sans [DONE] : onError en français, pas de onComplete", async () => {
    const cb = await run([delta("Partiel")]);
    expect(cb.onError).toHaveBeenCalledTimes(1);
    expect(cb.onError.mock.calls[0]?.[0].message).toBe("La réponse a été interrompue avant la fin.");
    expect(cb.onComplete).not.toHaveBeenCalled();
  });

  it("flux complet : onComplete, pas d'erreur", async () => {
    const cb = await run([delta("Ok"), "data: [DONE]\n\n"]);
    expect(cb.onComplete).toHaveBeenCalledTimes(1);
    expect(cb.onError).not.toHaveBeenCalled();
  });

  it("motif « stop » : onComplete({ truncated: false })", async () => {
    const stop = `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "stop" }] })}\n\n`;
    const cb = await run([delta("Ok"), stop, "data: [DONE]\n\n"]);
    expect(cb.onComplete).toHaveBeenCalledWith({ truncated: false });
  });

  it("motif « length » (texte coupé) : onComplete({ truncated: true }), jamais une fin normale", async () => {
    const length = `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: "length" }] })}\n\n`;
    const cb = await run([delta("En conséquence, il"), length, "data: [DONE]\n\n"]);
    expect(cb.onComplete).toHaveBeenCalledTimes(1);
    expect(cb.onComplete).toHaveBeenCalledWith({ truncated: true });
    expect(cb.onError).not.toHaveBeenCalled();
  });

  it.each(["content_filter", "error", "tool_calls"])("motif « %s » : onComplete({ truncated: true }), seul « stop » vaut une fin normale", async (reason) => {
    const end = `data: ${JSON.stringify({ choices: [{ index: 0, delta: {}, finish_reason: reason }] })}\n\n`;
    const cb = await run([delta("Partiel"), end, "data: [DONE]\n\n"]);
    expect(cb.onComplete).toHaveBeenCalledWith({ truncated: true });
  });

  it("[DONE] sans motif de fin : fin explicite, onComplete({ truncated: false })", async () => {
    const cb = await run([delta("Ok"), "data: [DONE]\n\n"]);
    expect(cb.onComplete).toHaveBeenCalledWith({ truncated: false });
  });

  it("[DONE] final sans ligne vide : fin explicite, onComplete({ truncated: false })", async () => {
    const cb = await run([delta("Ok"), "data: [DONE]"]);
    expect(cb.onComplete).toHaveBeenCalledWith({ truncated: false });
  });

  it("dernier événement sans ligne vide finale et sans motif : onComplete({ truncated: true })", async () => {
    const cb = await run([`data: ${JSON.stringify({ choices: [{ index: 0, delta: { content: "Partiel" }, finish_reason: null }] })}`]);
    expect(cb.onComplete).toHaveBeenCalledWith({ truncated: true });
  });
});

describe("streamChat erreurs avant le flux : toujours en français", () => {
  const cbs = () => ({ onDelta: vi.fn(), onComplete: vi.fn(), onError: vi.fn<(err: Error) => void>() });

  it("500 avec message serveur : on affiche ce message, pas « Chat failed »", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "L'assistant a mis trop de temps à répondre.", type: "server_error" } }), {
        status: 500,
        statusText: "Internal Server Error",
      }),
    );
    const cb = cbs();
    await streamChat({ model: "m", messages: [] }, cb).done.catch(() => {});
    await vi.waitFor(() => expect(cb.onError).toHaveBeenCalled());
    expect(cb.onError.mock.calls[0]?.[0].message).toBe("L'assistant a mis trop de temps à répondre.");
  });

  it("500 sans corps lisible : message français générique", async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(new Response("oops", { status: 500, statusText: "Internal Server Error" }));
    const cb = cbs();
    await streamChat({ model: "m", messages: [] }, cb).done.catch(() => {});
    await vi.waitFor(() => expect(cb.onError).toHaveBeenCalled());
    const message = cb.onError.mock.calls[0]?.[0].message;
    expect(message).toBe("L'assistant n'a pas pu répondre.");
    expect(message).not.toMatch(/Chat failed|Internal Server Error/);
  });

  it("serveur injoignable (Failed to fetch) : message français", async () => {
    vi.mocked(globalThis.fetch).mockRejectedValue(new TypeError("Failed to fetch"));
    const cb = cbs();
    await streamChat({ model: "m", messages: [] }, cb).done.catch(() => {});
    await vi.waitFor(() => expect(cb.onError).toHaveBeenCalled());
    expect(cb.onError.mock.calls[0]?.[0].message).toBe(
      "L'assistant est injoignable. Quittez puis rouvrez Praxia.",
    );
  });
});
