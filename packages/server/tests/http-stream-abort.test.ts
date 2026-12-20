import express from "express";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { handleChatCompletions } from "../src/api/v1/openai/chat-completions.js";
import { asyncRoute } from "../src/http-outcome.js";
import { makeCtx } from "./openai/_fixtures.js";

/**
 * « Arrêter » ferme la connexion du flux : la route doit cesser de lire le flux du modèle (sinon la génération
 * continue jusqu'au bout, pour rien) et annuler le signal transmis au modèle.
 */
let server: Server;
let baseUrl = "";
const state = { produced: 0, finished: false, signal: undefined as AbortSignal | undefined };

// Deux modèles factices : l'un ignore le signal (le flux de la route attend alors sur un `yield`), l'autre
// s'arrête sur le signal (le flux attend le modèle et reçoit une AbortError).
const ignoresSignal = makeCtx();
ignoresSignal.llm.chatStream = async function* () {
  for (;;) {
    yield "mot ";
    await new Promise((r) => setTimeout(r, 5));
  }
};
const honoursSignal = makeCtx();
honoursSignal.llm.chatStream = async function* (input: { signal?: AbortSignal }) {
  yield "mot ";
  await new Promise((_r, reject) => {
    input.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
  });
  return { finishReason: "stop" as const };
};
// Préparation longue (recherche dans l'affaire ou la base juridique) : le client part avant que la route rende
// le flux. Le modèle ne doit pas être appelé, et la ligne d'audit doit exister quand même.
const preparation = makeCtx();
const preparationModelCalls = { n: 0 };
preparation.llm.chatStream = async function* () {
  preparationModelCalls.n += 1;
  await Promise.resolve();
  yield "mot ";
  return { finishReason: "stop" as const };
};
const chatBody = { model: "m", stream: true, messages: [{ role: "user" as const, content: "Bonjour" }] };

beforeAll(async () => {
  const app = express();
  app.post(
    "/flux",
    asyncRoute((_req, { signal }) => {
      state.signal = signal;
      async function* tokens(): AsyncGenerator<string> {
        try {
          for (;;) {
            state.produced += 1;
            yield `data: ${state.produced}\n\n`;
            await new Promise((r) => setTimeout(r, 10));
          }
        } finally {
          state.finished = true;
        }
      }
      return Promise.resolve({ status: 200, stream: tokens() });
    }),
  );
  for (const [path, ctx] of [
    ["/chat-yield", ignoresSignal],
    ["/chat-modele", honoursSignal],
  ] as const) {
    app.post(
      path,
      asyncRoute(async (_req, { signal }) => {
        const out = await handleChatCompletions(chatBody, "valid-token", ctx, { signal });
        if (!out.ok || !("stream" in out) || !out.stream) throw new Error("stream attendu");
        return { status: 200, stream: out.stream };
      }),
    );
  }
  app.post(
    "/chat-preparation",
    asyncRoute(async (_req, { signal }) => {
      const out = await handleChatCompletions(chatBody, "valid-token", preparation, { signal });
      if (!out.ok || !("stream" in out) || !out.stream) throw new Error("stream attendu");
      // Fin de la préparation seulement après le départ du client.
      await new Promise<void>((r) => (signal.aborted ? r() : signal.addEventListener("abort", () => r())));
      return { status: 200, stream: out.stream };
    }),
  );
  await new Promise<void>((r) => {
    server = app.listen(0, "127.0.0.1", () => r());
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(() => new Promise<void>((r) => server.close(() => r())));

describe("flux coupé par le client", () => {
  it("la connexion fermée arrête la lecture du flux et annule le signal du modèle", async () => {
    const controller = new AbortController();
    const res = await fetch(`${baseUrl}/flux`, { method: "POST", signal: controller.signal });
    const reader = res.body!.getReader();
    await reader.read();
    controller.abort();
    await new Promise((r) => setTimeout(r, 150));
    expect(state.signal?.aborted).toBe(true);
    expect(state.finished).toBe(true);
    const after = state.produced;
    await new Promise((r) => setTimeout(r, 100));
    expect(state.produced).toBe(after);
  });

  it.each([
    ["flux en attente sur un `yield`", "/chat-yield", ignoresSignal],
    ["flux en attente du modèle (AbortError)", "/chat-modele", honoursSignal],
  ] as const)("%s : une seule ligne d'audit, « cancelled »", async (_label, path, ctx) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const stderr = vi.spyOn(process.stderr, "write");
    const controller = new AbortController();
    const res = await fetch(`${baseUrl}${path}`, { method: "POST", signal: controller.signal });
    const reader = (res.body as ReadableStream<Uint8Array>).getReader();
    const decoder = new TextDecoder();
    let seen = "";
    while (!seen.includes('"content":"mot "')) {
      const { value, done } = await reader.read();
      if (done) break;
      seen += decoder.decode(value);
    }
    controller.abort();
    await new Promise((r) => setTimeout(r, 200));
    expect(ctx.audit.log.mock.calls.map((c) => (c[0] as { status: unknown }).status)).toEqual(["cancelled"]);
    expect(errors).not.toHaveBeenCalled();
    expect(stderr.mock.calls.some((c) => String(c[0]).includes("[stream]"))).toBe(false);
    errors.mockRestore();
    stderr.mockRestore();
  });

  it("client parti pendant la préparation, avant le premier fragment : une ligne « cancelled », modèle jamais appelé", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const controller = new AbortController();
    const pending = fetch(`${baseUrl}/chat-preparation`, { method: "POST", signal: controller.signal }).catch(
      () => undefined,
    );
    await new Promise((r) => setTimeout(r, 50));
    controller.abort();
    await pending;
    await new Promise((r) => setTimeout(r, 200));
    expect(preparation.audit.log.mock.calls.map((c) => (c[0] as { status: unknown }).status)).toEqual(["cancelled"]);
    expect(preparationModelCalls.n).toBe(0);
    // Rien n'est parti vers le modèle : ni taille d'entrée ni de sortie à l'audit.
    expect(preparation.audit.log.mock.calls[0]?.[0]).toMatchObject({ tokens_in: null, tokens_out: null, routing_decision: "local" });
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});
