import { describe, it, expect, vi, beforeEach } from "vitest";

/**
 * Last-line firewall PII check on the premium LLM egress.
 *
 * Defense-in-depth: the GLiNER pseudonymizer masks message content before it
 * leaves the machine. If it ever MISSES a piece of structured PII (e.g. a raw
 * email or IBAN slips through), the @praxia/outbound-firewall PII scanner runs
 * on the already-masked body just before `fetch` and REFUSES egress.
 *
 * To simulate a pseudonymizer miss we mock `pseudonymizeMessages` as an identity
 * pass-through (no masking). The firewall backstop must then catch the raw PII.
 */
const { pseudoMock } = vi.hoisted(() => ({
  pseudoMock: {
    // Identity by default; individual tests override the implementation.
    pseudonymizeMessages: vi.fn(),
  },
}));

vi.mock("../electron/pseudonymizer", () => ({
  pseudonymizeMessages: pseudoMock.pseudonymizeMessages,
  // rehydrate is used after the stream; keep a trivial identity for clean cases.
  rehydrate: (text: string) => text,
}));

async function importClient() {
  return (await import("../electron/portal-llm-client")) as typeof import("../electron/portal-llm-client");
}

const PORTAL_URL = "https://portal.example.com";
const LICENSE_KEY = "test-license-key-1234";

/** Minimal SSE fetch stub so a permitted request doesn't hang. */
function makeFakeFetch(sseContent: string): typeof fetch {
  return async (_url: string, _init?: RequestInit): Promise<Response> => {
    const encoder = new TextEncoder();
    const lines = [
      `data: ${JSON.stringify({ choices: [{ delta: { content: sseContent } }] })}\n\n`,
      `data: [DONE]\n\n`,
    ];
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(encoder.encode(lines.join("")));
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { "content-type": "text/event-stream" },
    });
  };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("PortalProxyLlmClient — firewall last-line PII check", () => {
  it("REFUSES egress (no fetch) when the masked body still contains structured PII", async () => {
    const { PortalProxyLlmClient } = await importClient();

    // Simulate a pseudonymizer miss: return the content unmasked, empty map.
    pseudoMock.pseudonymizeMessages.mockImplementation(
      async (texts: readonly string[]) => ({ masked: [...texts], map: {} }),
    );

    const fetchSpy = vi.fn(makeFakeFetch("should-not-be-called"));

    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    // A raw email survives masking → firewall must block before fetch.
    await expect(
      client.chat({
        model: "praxia-cloud",
        messages: [{ role: "user", content: "Contactez secret@cabinet.fr svp." }],
      }),
    ).rejects.toThrow();

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("REFUSES egress when a raw IBAN survives masking", async () => {
    const { PortalProxyLlmClient } = await importClient();

    pseudoMock.pseudonymizeMessages.mockImplementation(
      async (texts: readonly string[]) => ({ masked: [...texts], map: {} }),
    );

    const fetchSpy = vi.fn(makeFakeFetch("nope"));

    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    await expect(
      client.chat({
        model: "praxia-cloud",
        messages: [
          { role: "user", content: "Le compte est FR76 3000 6000 0112 3456 7890 189." },
        ],
      }),
    ).rejects.toThrow();

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("PROCEEDS (fetch called) when the masked body is clean of structured PII", async () => {
    const { PortalProxyLlmClient } = await importClient();

    // Pseudonymizer returns a clean (already-masked) body — no detectable PII.
    pseudoMock.pseudonymizeMessages.mockImplementation(
      async (texts: readonly string[]) => ({
        masked: texts.map(() => "Bonjour, pouvez-vous m'aider ?"),
        map: {},
      }),
    );

    const fetchSpy = vi.fn(makeFakeFetch("réponse"));

    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    const result = await client.chat({
      model: "praxia-cloud",
      messages: [{ role: "user", content: "Contactez secret@cabinet.fr svp." }],
    });

    expect(fetchSpy).toHaveBeenCalledOnce();
    // Sanity: the request went through and produced an assistant response.
    expect(result.done).toBe(true);
    expect(result.message.role).toBe("assistant");
  });

  it("error thrown on block never leaks the PII / raw content", async () => {
    const { PortalProxyLlmClient } = await importClient();

    pseudoMock.pseudonymizeMessages.mockImplementation(
      async (texts: readonly string[]) => ({ masked: [...texts], map: {} }),
    );

    const fetchSpy = vi.fn(makeFakeFetch("x"));
    const client = new PortalProxyLlmClient({
      portalUrl: PORTAL_URL,
      licenseKey: LICENSE_KEY,
      localEmbed: async () => ({ embedding: [] }),
      fetchImpl: fetchSpy as unknown as typeof fetch,
    });

    let caught: unknown;
    try {
      await client.chat({
        model: "praxia-cloud",
        messages: [{ role: "user", content: "IBAN FR76 3000 6000 0112 3456 7890 189 et secret@cabinet.fr" }],
      });
    } catch (e) {
      caught = e;
    }

    expect(caught).toBeInstanceOf(Error);
    const msg = (caught as Error).message;
    // The non-sensitive error must NOT echo the raw PII values.
    expect(msg).not.toContain("secret@cabinet.fr");
    expect(msg).not.toContain("FR76");
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
