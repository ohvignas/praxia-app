import { describe, expect, it, vi } from "vitest";

import { createOllamaEmbeddingClient } from "../../src/api/v1/praxia/cases/embedding-client.js";

describe("createOllamaEmbeddingClient", () => {
  it("calls Ollama /api/embeddings with correct payload", async () => {
    const mockEmbedding = [0.1, 0.2, 0.3];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ embedding: mockEmbedding }), { status: 200 }),
    );

    const client = createOllamaEmbeddingClient({
      baseUrl: "http://localhost:11434",
      model: "bge-m3",
    });
    const result = await client.embed("test text");

    expect(result).toEqual(mockEmbedding);
    expect(fetchSpy).toHaveBeenCalledWith(
      "http://localhost:11434/api/embeddings",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ model: "bge-m3", prompt: "test text" }),
      }),
    );

    fetchSpy.mockRestore();
  });

  it("throws on non-OK response", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response("model not found", { status: 404, statusText: "Not Found" }),
    );

    const client = createOllamaEmbeddingClient({
      baseUrl: "http://localhost:11434",
      model: "nonexistent",
    });

    await expect(client.embed("test")).rejects.toThrow("Ollama embedding failed: 404 Not Found");

    fetchSpy.mockRestore();
  });

  it("embedBatch envoie UN lot à /api/embed (input tableau), pas une requête par texte", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((url, init) => {
      expect(url as string).toBe("http://localhost:11434/api/embed");
      const { model, input } = JSON.parse((init as RequestInit).body as string) as {
        model: string;
        input: string[];
      };
      expect(model).toBe("bge-m3");
      return Promise.resolve(
        new Response(JSON.stringify({ embeddings: input.map((t) => [Number(t)]) }), { status: 200 }),
      );
    });

    const client = createOllamaEmbeddingClient({
      baseUrl: "http://localhost:11434",
      model: "bge-m3",
    });
    const results = await client.embedBatch(["0", "1", "2"]);

    expect(results).toEqual([[0], [1], [2]]);
    // 3 textes ≤ taille de lot → UNE seule requête HTTP.
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    fetchSpy.mockRestore();
  });

  it("embedBatch découpe en lots de 16, ordre global préservé, au plus 2 lots en vol", async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const batchSizes: number[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 5));
      inFlight -= 1;
      const { input } = JSON.parse((init as RequestInit).body as string) as { input: string[] };
      batchSizes.push(input.length);
      return new Response(
        JSON.stringify({ embeddings: input.map((t) => [Number(t)]) }),
        { status: 200 },
      );
    });

    const client = createOllamaEmbeddingClient({
      baseUrl: "http://localhost:11434",
      model: "bge-m3",
    });
    const texts = Array.from({ length: 40 }, (_, i) => String(i));
    const results = await client.embedBatch(texts);

    expect(results).toEqual(texts.map((t) => [Number(t)]));
    // 40 textes → lots de 16 : 16 + 16 + 8.
    expect(batchSizes.sort((a, b) => b - a)).toEqual([16, 16, 8]);
    expect(maxInFlight).toBeLessThanOrEqual(2);
    expect(maxInFlight).toBeGreaterThan(1);

    fetchSpy.mockRestore();
  });

  it("retombe sur /api/embeddings (legacy, par texte) si /api/embed renvoie 404", async () => {
    // Vieux serveur Ollama sans /api/embed : la 1re tentative de lot 404 → bascule
    // legacy mémorisée, tous les textes passent quand même.
    const urls: string[] = [];
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockImplementation((url, init) => {
      urls.push(url as string);
      if ((url as string).endsWith("/api/embed")) {
        return Promise.resolve(new Response("not found", { status: 404, statusText: "Not Found" }));
      }
      const { prompt } = JSON.parse((init as RequestInit).body as string) as { prompt: string };
      return Promise.resolve(new Response(JSON.stringify({ embedding: [Number(prompt)] }), { status: 200 }));
    });

    const client = createOllamaEmbeddingClient({
      baseUrl: "http://localhost:11434",
      model: "bge-m3",
    });
    const results = await client.embedBatch(["0", "1", "2"]);

    expect(results).toEqual([[0], [1], [2]]);
    // 1 tentative batch (404) puis 3 requêtes legacy.
    expect(urls.filter((u) => u.endsWith("/api/embed"))).toHaveLength(1);
    expect(urls.filter((u) => u.endsWith("/api/embeddings"))).toHaveLength(3);

    // Le lot SUIVANT ne retente pas /api/embed (bascule mémorisée).
    urls.length = 0;
    await client.embedBatch(["3"]);
    expect(urls.filter((u) => u.endsWith("/api/embed"))).toHaveLength(0);
    expect(urls.filter((u) => u.endsWith("/api/embeddings"))).toHaveLength(1);

    fetchSpy.mockRestore();
  });

  it("embedBatch propage l'échec d'un lot (erreur serveur ≠ 404)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response("boom", { status: 500, statusText: "Internal Server Error" }),
    );

    const client = createOllamaEmbeddingClient({
      baseUrl: "http://localhost:11434",
      model: "bge-m3",
    });

    await expect(client.embedBatch(["ok", "bad"])).rejects.toThrow(
      "Ollama embedding failed: 500 Internal Server Error",
    );

    fetchSpy.mockRestore();
  });

  it("strips trailing slashes from baseUrl", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ embedding: [0.5] }), { status: 200 }),
    );

    const client = createOllamaEmbeddingClient({
      baseUrl: "http://localhost:11434/",
      model: "bge-m3",
    });
    await client.embed("test");

    expect(fetchSpy).toHaveBeenCalledWith(
      "http://localhost:11434/api/embeddings",
      expect.anything(),
    );

    fetchSpy.mockRestore();
  });

  it("embed rejette une réponse sans vecteur (corruption silencieuse évitée)", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ embedding: [] }), { status: 200 }),
    );
    const client = createOllamaEmbeddingClient({ baseUrl: "http://localhost:11434", model: "bge-m3" });

    await expect(client.embed("x")).rejects.toThrow(/invalide/i);

    fetchSpy.mockRestore();
  });

  it("embedBatch rejette une réponse à cardinalité incohérente", async () => {
    // 1 vecteur renvoyé pour 2 textes → sans garde, results[1] = undefined stocké.
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ embeddings: [[0.1, 0.2]] }), { status: 200 }),
    );
    const client = createOllamaEmbeddingClient({ baseUrl: "http://localhost:11434", model: "bge-m3" });

    await expect(client.embedBatch(["a", "b"])).rejects.toThrow(/invalide/i);

    fetchSpy.mockRestore();
  });

  it("embed retente une erreur réseau transitoire puis réussit", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockRejectedValueOnce(new Error("ECONNRESET"))
      .mockResolvedValueOnce(new Response(JSON.stringify({ embedding: [0.1, 0.2] }), { status: 200 }));
    const client = createOllamaEmbeddingClient({ baseUrl: "http://localhost:11434", model: "bge-m3" });

    expect(await client.embed("x")).toEqual([0.1, 0.2]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    fetchSpy.mockRestore();
  });

  it("embed retente un 5xx transitoire puis réussit", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response("err", { status: 503, statusText: "Service Unavailable" }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ embedding: [1, 0] }), { status: 200 }));
    const client = createOllamaEmbeddingClient({ baseUrl: "http://localhost:11434", model: "bge-m3" });

    expect(await client.embed("x")).toEqual([1, 0]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    fetchSpy.mockRestore();
  });
});
