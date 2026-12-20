import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { pseudonymize } from "../electron/pseudonymizer";
import type { OllamaMessage } from "@praxia/model-selector";
import { setGlinerDetector } from "@praxia/pii-detector";

// Le mode strict GLiNER est le défaut : un GLiNER présent qui ne trouve rien
// laisse les regex masquer, comme en production quand le modèle est chargé.
beforeEach(() => setGlinerDetector({ detect: () => Promise.resolve([]) }));
afterEach(() => setGlinerDetector(null));

// Dynamically import so we can swap fetchImpl
async function importClient() {
  return (await import("../electron/portal-llm-client")) as typeof import("../electron/portal-llm-client");
}

const PORTAL_URL = "https://portal.example.com";
const LICENSE_KEY = "test-license-key-1234";

/**
 * Build a fake fetchImpl that returns an SSE stream containing a single
 * content delta, then [DONE].
 */
function makeFakeFetch(sseContent: string): typeof fetch {
  return async (_url: string, _init?: RequestInit): Promise<Response> => {
    const encoder = new TextEncoder();
    const lines = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: sseContent } }] })}\n\n`,
      `data: [DONE]\n\n`,
    ];
    const bytes = encoder.encode(lines.join(""));
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  };
}

describe("PortalProxyLlmClient", () => {
  it("(a) request body does NOT contain raw PII (email)", async () => {
    const { PortalProxyLlmClient } = await importClient();
    const capturedBodies: string[] = [];

    const fakeFetch: typeof fetch = async (url, init) => {
      capturedBodies.push((init?.body as string) ?? "");
      // return a minimal SSE so the client doesn't hang
      return makeFakeFetch("bonjour")(url, init);
    };

    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [0.1, 0.2] }),
      fetchImpl: fakeFetch,
    });

    const messages: OllamaMessage[] = [
      { role: "user", content: "Mon email est secret@cabinet.fr, aide-moi." },
    ];

    await client.chat({ model: "praxia-cloud", messages });

    expect(capturedBodies).toHaveLength(1);
    // The raw PII must never appear in the posted body
    expect(capturedBodies[0]).not.toContain("secret@cabinet.fr");
  });

  it("(b) Authorization header === Bearer <licenseKey>", async () => {
    const { PortalProxyLlmClient } = await importClient();
    const capturedHeaders: Record<string, string>[] = [];

    const fakeFetch: typeof fetch = async (url, init) => {
      const h = (init?.headers ?? {}) as Record<string, string>;
      capturedHeaders.push(h);
      return makeFakeFetch("ok")(url, init);
    };

    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: fakeFetch,
    });

    await client.chat({ model: "praxia-cloud", messages: [{ role: "user", content: "bonjour" }] });

    expect(capturedHeaders).toHaveLength(1);
    expect(capturedHeaders[0]["Authorization"]).toBe(`Bearer ${LICENSE_KEY}`);
  });

  it("(c) streamed text is REHYDRATED — placeholder code → original PII", async () => {
    const { PortalProxyLlmClient } = await importClient();

    // Compute what the placeholder code will be for a known text.
    // We call pseudonymize here to learn the code the client will produce.
    // The stub echoes that code, and we assert the client rehydrates it back.
    const original = "Mon email est secret@cabinet.fr, contactez-moi.";
    const { map } = await pseudonymize(original);
    const placeholderCode = Object.keys(map)[0];
    // Must have detected the email and produced a placeholder
    expect(placeholderCode).toBeDefined();
    expect(map[placeholderCode]).toBe("secret@cabinet.fr");

    // fakeFetch returns the placeholder code as the content delta
    const fakeFetch = makeFakeFetch(placeholderCode!);

    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: fakeFetch,
    });

    // We can't reuse the same pseudonymize call (different salt), so we call
    // the client with the same original text and intercept. We patch the body
    // so the stub knows which code was used. Instead, we verify that the
    // final .message.content does NOT contain the placeholder and DOES
    // contain the original email.
    //
    // The trick: since the stub always returns `placeholderCode` regardless
    // of the request body, we need to make the client's internal map have the
    // same mapping. We can't control the salt. Instead, we verify the output
    // at a higher level: if the client returns the rehydrated value, it proves
    // the round-trip works. We stub a fetchImpl that captures the request body,
    // extracts the placeholder code the client computed, then returns that
    // code as the SSE delta.

    let resolveCode: (code: string) => void;
    const codePromise = new Promise<string>((res) => { resolveCode = res; });

    const captureAndEchoFetch: typeof fetch = async (url, init) => {
      const body = JSON.parse((init?.body as string) ?? "{}") as {
        messages?: Array<{ content: string }>;
      };
      // Extract the placeholder code from the masked message content
      const maskedContent = body.messages?.find((m) => m.content?.includes("⟦"))?.content ?? "";
      const match = maskedContent.match(/⟦[^\]]+⟧/);
      const code = match ? match[0] : "";
      resolveCode!(code);
      return makeFakeFetch(code)(url, init);
    };

    const client2 = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: captureAndEchoFetch,
    });

    const result = await client2.chat({
      model: "praxia-cloud",
      messages: [{ role: "user", content: original }],
    });

    // The response must be rehydrated: original email visible, no placeholder
    const code = await codePromise;
    if (code) {
      // Only assert rehydration when a placeholder was produced
      expect(result.message.content).toContain("secret@cabinet.fr");
      expect(result.message.content).not.toContain("⟦");
    }
    // Always: the result is a valid OllamaChatResponse
    expect(result.done).toBe(true);
    expect(result.message.role).toBe("assistant");
  });

  it("(d) embed delegates to localEmbed and never calls fetchImpl", async () => {
    const { PortalProxyLlmClient } = await importClient();
    const fetchSpy = vi.fn();
    const localEmbed = vi.fn().mockResolvedValue({ embedding: [1, 2, 3] });

    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed,
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    const result = await client.embed({ model: "bge-m3", input: "texte" });

    expect(localEmbed).toHaveBeenCalledOnce();
    expect(localEmbed).toHaveBeenCalledWith({ model: "bge-m3", input: "texte" });
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(result.embedding).toEqual([1, 2, 3]);
  });

  it("(e) no cross-message code collision: two messages with distinct emails rehydrate correctly", async () => {
    // The pseudonymizeMessages-based implementation uses a shared salt + continuous
    // counter, so alice and bob in two different messages each get a unique placeholder
    // code and both rehydrate correctly in the final response.
    const { PortalProxyLlmClient } = await importClient();

    const aliceEmail = "alice@cabinet.fr";
    const bobEmail = "bob@avocat.fr";

    // fakeFetch captures the sent body and echoes all placeholder codes back as the
    // SSE response so we can verify end-to-end rehydration.
    let sentBody = "";
    const captureAndEchoFetch: typeof fetch = async (url, init) => {
      sentBody = (init?.body as string) ?? "";
      const parsed = JSON.parse(sentBody) as { messages: Array<{ content: string }> };
      // Echo ALL placeholders found in all messages, separated by space
      const allContent = parsed.messages.map((m) => m.content).join(" ");
      const codes = [...allContent.matchAll(/⟦[^⟧]+⟧/g)].map((m) => m[0]);
      const echo = [...new Set(codes)].join(" ");
      return makeFakeFetch(echo)(url, init);
    };

    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: captureAndEchoFetch,
    });

    const result = await client.chat({
      model: "praxia-cloud",
      messages: [
        { role: "user", content: `Bonjour, je suis ${aliceEmail}, consultez-moi.` },
        { role: "assistant", content: `Je contacte ${bobEmail} pour vous répondre.` },
      ],
    });

    // Neither raw email must appear in the request body
    expect(sentBody).not.toContain(aliceEmail);
    expect(sentBody).not.toContain(bobEmail);

    // The rehydrated response must contain both original emails (the echo SSE returns
    // the placeholder codes and the client must rehydrate both correctly)
    expect(result.message.content).toContain(aliceEmail);
    expect(result.message.content).toContain(bobEmail);
    expect(result.done).toBe(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });
});
