import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { OllamaClient, OllamaError, asMessages } from "../src/ollama-client.js";

type FetchFn = typeof globalThis.fetch;
const fetchMock = vi.fn<FetchFn>();
const realFetch = globalThis.fetch;

beforeEach(() => {
  fetchMock.mockReset();
  globalThis.fetch = fetchMock;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe("OllamaClient", () => {
  it("list() POSTs nothing and returns the models array", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ models: [{ name: "phi4:mini", size: 1 }] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const c = new OllamaClient();
    const r = await c.list();
    expect(r).toEqual([{ name: "phi4:mini", size: 1 }]);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/\/api\/tags$/), { redirect: "error" });
  });

  it("list() returns [] when Ollama omits models", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({}), { status: 200 }));
    const c = new OllamaClient();
    await expect(c.list()).resolves.toEqual([]);
  });

  it("list() throws OllamaError on non-2xx", async () => {
    fetchMock.mockResolvedValue(new Response("nope", { status: 503 }));
    const c = new OllamaClient();
    await expect(c.list()).rejects.toThrow(OllamaError);
  });

  it("chat() POSTs /api/chat with stream=false", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          message: { role: "assistant", content: "hello" },
          done: true,
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );
    const c = new OllamaClient();
    const r = await c.chat({
      model: "phi4:mini",
      messages: [{ role: "user", content: "hi" }],
    });
    expect(r.message.content).toBe("hello");
    const call = fetchMock.mock.calls[0];
    expect(call?.[0]).toMatch(/\/api\/chat$/);
    expect((call?.[1] as RequestInit).method).toBe("POST");
    const body = JSON.parse((call?.[1] as { body: string }).body) as { stream: boolean };
    expect(body.stream).toBe(false);
  });

  it("embed() returns a 2D array of vectors", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ embeddings: [[0.1, 0.2, 0.3]] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const c = new OllamaClient();
    const r = await c.embed("nomic", "hello world");
    expect(r).toEqual([[0.1, 0.2, 0.3]]);
  });

  it("pull() POSTs /api/pull with stream=false and throws on failure", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const c = new OllamaClient();
    await c.pull("phi4:mini");
    const pullCall = fetchMock.mock.calls[0];
    expect(pullCall?.[0]).toMatch(/\/api\/pull$/);
    expect((pullCall?.[1] as RequestInit).method).toBe("POST");
    const pullBody = (pullCall?.[1] as RequestInit).body;
    if (typeof pullBody !== "string") {
      throw new Error("Expected pull body to be serialized JSON");
    }
    expect(JSON.parse(pullBody)).toEqual({
      name: "phi4:mini",
      stream: false,
    });

    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 500 }));
    await expect(c.pull("bad")).rejects.toThrow(/pull failed: HTTP 500/);
  });

  it("delete() DELETEs /api/delete and throws on failure", async () => {
    fetchMock.mockResolvedValueOnce(new Response("{}", { status: 200 }));
    const c = new OllamaClient();
    await c.delete("phi4:mini");
    const deleteCall = fetchMock.mock.calls[0];
    expect(deleteCall?.[0]).toMatch(/\/api\/delete$/);
    expect((deleteCall?.[1] as RequestInit).method).toBe("DELETE");
    const deleteBody = (deleteCall?.[1] as RequestInit).body;
    if (typeof deleteBody !== "string") {
      throw new Error("Expected delete body to be serialized JSON");
    }
    expect(JSON.parse(deleteBody)).toEqual({
      name: "phi4:mini",
    });

    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 404 }));
    await expect(c.delete("missing")).rejects.toThrow(/delete failed: HTTP 404/);
  });

  it("chat() and embed() throw OllamaError on non-2xx", async () => {
    const c = new OllamaClient();

    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 503 }));
    await expect(
      c.chat({ model: "phi4:mini", messages: [{ role: "user", content: "hi" }] }),
    ).rejects.toThrow(/chat failed: HTTP 503/);

    fetchMock.mockResolvedValueOnce(new Response("nope", { status: 502 }));
    await expect(c.embed("nomic", "hello")).rejects.toThrow(/embed failed: HTTP 502/);
  });

  it("custom baseUrl is respected", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 200 }));
    const c = new OllamaClient({ baseUrl: "http://10.0.0.5:9999" });
    await c.list().catch(() => null);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(/^http:\/\/10\.0\.0\.5:9999\//), { redirect: "error" });
  });
});

describe("asMessages helper", () => {
  it("returns [user] only when no systemPrompt", () => {
    const m = asMessages(null, "hello");
    expect(m).toHaveLength(1);
    expect(m[0]).toEqual({ role: "user", content: "hello" });
  });

  it("returns [system, user] when systemPrompt is given", () => {
    const m = asMessages("You are X.", "hi");
    expect(m).toHaveLength(2);
    expect(m[0]?.role).toBe("system");
    expect(m[1]?.role).toBe("user");
  });
});

describe("OllamaClient.chatStream", () => {
  const ndjson = (lines: unknown[], split = false): Response => {
    const text = lines.map((l) => JSON.stringify(l)).join("\n") + "\n";
    const enc = new TextEncoder();
    const bytes = enc.encode(text);
    const parts = split ? [bytes.slice(0, 10), bytes.slice(10)] : [bytes];
    return new Response(
      new ReadableStream({
        start(c) {
          for (const p of parts) c.enqueue(p);
          c.close();
        },
      }),
      { status: 200 },
    );
  };
  const collect = async (c: OllamaClient): Promise<string[]> => {
    const out: string[] = [];
    for await (const d of c.chatStream({ model: "m", messages: [] })) out.push(d);
    return out;
  };

  it("POSTs stream=true et émet les deltas, même coupés en milieu de ligne", async () => {
    fetchMock.mockResolvedValue(
      ndjson(
        [
          { message: { role: "assistant", content: "Le " }, done: false },
          { message: { role: "assistant", content: "salarié" }, done: false },
          { message: { role: "assistant", content: "" }, done: true },
        ],
        true,
      ),
    );
    await expect(collect(new OllamaClient())).resolves.toEqual(["Le ", "salarié"]);
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(JSON.parse(init.body as string)).toMatchObject({ stream: true, keep_alive: "2m" });
  });

  it("« Arrêter » : le signal d'annulation va jusqu'à la requête vers Ollama", async () => {
    fetchMock.mockResolvedValue(ndjson([{ message: { role: "assistant", content: "" }, done: true }]));
    const controller = new AbortController();
    for await (const _ of new OllamaClient().chatStream({ model: "m", messages: [] }, { signal: controller.signal })) void _;
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.signal).toBe(controller.signal);
    expect(JSON.parse(init.body as string)).not.toHaveProperty("signal");
  });

  it("lecture interrompue (le client ne lit plus) : la réponse d'Ollama est fermée, la génération s'arrête", async () => {
    let cancelled = false;
    fetchMock.mockResolvedValue(
      new Response(
        new ReadableStream({
          pull(c) {
            c.enqueue(new TextEncoder().encode(JSON.stringify({ message: { content: "mot " }, done: false }) + "\n"));
          },
          cancel() {
            cancelled = true;
          },
        }),
        { status: 200 },
      ),
    );
    const it = new OllamaClient().chatStream({ model: "m", messages: [] });
    await it.next();
    await it.return(undefined as never);
    expect(cancelled).toBe(true);
  });

  it("lève OllamaError si le flux s'arrête avant done:true", async () => {
    fetchMock.mockResolvedValue(ndjson([{ message: { role: "assistant", content: "Par" }, done: false }]));
    await expect(collect(new OllamaClient())).rejects.toThrow(OllamaError);
  });

  it("lève OllamaError sur HTTP non-2xx", async () => {
    fetchMock.mockResolvedValue(new Response("x", { status: 500 }));
    await expect(collect(new OllamaClient())).rejects.toThrow(OllamaError);
  });

  const finishOf = async (c: OllamaClient): Promise<unknown> => {
    const it = c.chatStream({ model: "m", messages: [] });
    for (;;) {
      const r = await it.next();
      if (r.done) return r.value;
    }
  };

  it("motif de fin : done_reason « length » → { finishReason: \"length\" } (texte coupé)", async () => {
    fetchMock.mockResolvedValue(
      ndjson([
        { message: { role: "assistant", content: "En conséquence, il" }, done: false },
        { message: { role: "assistant", content: "" }, done: true, done_reason: "length" },
      ]),
    );
    await expect(finishOf(new OllamaClient())).resolves.toEqual({ finishReason: "length" });
  });

  it("motif de fin : done_reason « stop » ou absent → { finishReason: \"stop\" }", async () => {
    fetchMock.mockResolvedValue(ndjson([{ message: { role: "assistant", content: "Fin." }, done: true, done_reason: "stop" }]));
    await expect(finishOf(new OllamaClient())).resolves.toEqual({ finishReason: "stop" });
    fetchMock.mockResolvedValue(ndjson([{ message: { role: "assistant", content: "Fin." }, done: true }]));
    await expect(finishOf(new OllamaClient())).resolves.toEqual({ finishReason: "stop" });
  });

  it("motif de fin inconnu (ni « stop » ni « length ») → { finishReason: \"error\" }, jamais une fin normale", async () => {
    fetchMock.mockResolvedValue(ndjson([{ message: { role: "assistant", content: "Fin." }, done: true, done_reason: "unload" }]));
    await expect(finishOf(new OllamaClient())).resolves.toEqual({ finishReason: "error" });
  });
});
