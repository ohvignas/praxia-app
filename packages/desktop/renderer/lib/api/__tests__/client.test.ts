import { describe, it, expect, vi, afterEach } from "vitest";

import { apiFetch, ApiError } from "../client";

interface PraxiaTestWindow {
  praxia?: { getBridgeConfig?: () => Promise<{ baseUrl: string; token: string }> };
}

afterEach(() => {
  vi.restoreAllMocks();
  delete (globalThis as unknown as PraxiaTestWindow).praxia;
});

const okJson = (body: unknown) =>
  Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(body) } as Response);

describe("apiFetch bridge authentication", () => {
  it("uses the runtime baseUrl + token from window.praxia.getBridgeConfig (packaged app)", async () => {
    (globalThis as unknown as PraxiaTestWindow).praxia = {
      getBridgeConfig: vi.fn().mockResolvedValue({ baseUrl: "http://127.0.0.1:3001", token: "real-session-token" }),
    };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockReturnValue(okJson({ data: [] }));

    await apiFetch("/v1/cases");

    const [url, opts] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe("http://127.0.0.1:3001/v1/cases");
    expect((opts as RequestInit).headers).toMatchObject({ Authorization: "Bearer real-session-token" });
  });

  it("falls back to the dev bearer when window.praxia is absent (pnpm dev)", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockReturnValue(okJson({}));

    await apiFetch("/v1/cases");

    const [, opts] = fetchMock.mock.calls[0]!;
    expect((opts as RequestInit).headers).toMatchObject({ Authorization: "Bearer demo" });
  });
});

describe("apiFetch en cas d'échec", () => {
  it("garde le message du serveur et le délai Retry-After", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "La bibliothèque juridique en ligne est occupée." } }), {
        status: 429,
        statusText: "Too Many Requests",
        headers: { "Retry-After": "12" },
      }),
    );

    const err = await apiFetch("/v1/legal-library/FR/search?q=bail").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).status).toBe(429);
    expect((err as ApiError).serverMessage).toBe("La bibliothèque juridique en ligne est occupée.");
    expect((err as ApiError).retryAfterSeconds).toBe(12);
  });

  it("garde le type d'erreur du serveur (offre gratuite : l'écran propose l'abonnement)", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { message: "Votre compte est en offre gratuite : la bibliothèque juridique demande un abonnement.", type: "legal_library_plan_free" } }), { status: 403 }),
    );

    const err = await apiFetch("/v1/legal-library/FR/search?q=bail").catch((e: unknown) => e);

    expect((err as ApiError).serverType).toBe("legal_library_plan_free");
    expect((err as ApiError).serverMessage).toBe("Votre compte est en offre gratuite : la bibliothèque juridique demande un abonnement.");
  });

  it("un corps illisible ne masque pas l'erreur", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("<html>", { status: 502, statusText: "Bad Gateway" }));

    const err = await apiFetch("/v1/cases").catch((e: unknown) => e);

    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).serverMessage).toBeUndefined();
    expect((err as ApiError).retryAfterSeconds).toBeUndefined();
  });
});
