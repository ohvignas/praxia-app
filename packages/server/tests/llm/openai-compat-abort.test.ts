import { setGlinerDetector } from "@praxia/pii-detector";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { OpenAiCompatLlmClient } from "../../src/llm/openai-compat-llm-client.js";

/**
 * « Arrêter » sur le modèle en ligne : le flux doit finir par une AbortError, jamais par une fin « sans motif »
 * (qui serait journalisée comme une coupure) ni par « Modèle en ligne : injoignable ».
 */
const chunk = (text: string) =>
  new TextEncoder().encode(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);

/** Fournisseur factice : un fragment, puis rien jusqu'à l'arrêt ; à l'arrêt, le corps se ferme, casse, ou la réponse n'arrive jamais. */
function provider(mode: "close" | "error" | "beforeResponse") {
  return (_url: string, init?: RequestInit): Promise<Response> => {
    const signal = init?.signal ?? undefined;
    if (mode === "beforeResponse") {
      return new Promise((_resolve, reject) => {
        signal?.addEventListener("abort", () => reject(new DOMException("This operation was aborted", "AbortError")));
      });
    }
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(chunk("Bon"));
        signal?.addEventListener("abort", () => {
          if (mode === "close") controller.close();
          else controller.error(new DOMException("This operation was aborted", "AbortError"));
        });
      },
    });
    return Promise.resolve(new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } }));
  };
}

async function readUntilStopped(mode: "close" | "error" | "beforeResponse") {
  const client = new OpenAiCompatLlmClient({ providerId: "mistral", baseUrl: "https://api.eu.mistral.ai/v1", apiKey: "k", modelId: "m", fetch: provider(mode) });
  const controller = new AbortController();
  const stream = client.chatStream({ model: "m", messages: [{ role: "user", content: "Bonjour" }], signal: controller.signal });
  const it = stream[Symbol.asyncIterator]();
  if (mode !== "beforeResponse") expect((await it.next()).value).toBe("Bon");
  setTimeout(() => controller.abort(), 10);
  return it.next();
}

beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));

describe("modèle en ligne : arrêt par le client", () => {
  it.each(["close", "error", "beforeResponse"] as const)("corps %s → AbortError", async (mode) => {
    await expect(readUntilStopped(mode)).rejects.toMatchObject({ name: "AbortError" });
  });
});
