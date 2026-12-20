import { describe, expect, it, vi } from "vitest";

import { handleChatCompletions } from "../../src/api/v1/openai/chat-completions.js";
import { makeCtx } from "./_fixtures.js";
import { LEGAL_ANSWER_RULES, UNVERIFIED_SOURCE_NOTICE } from "../../src/api/v1/praxia/agent/prompts.js";

import {
  SSE_DONE,
  chunkText,
  formatSseChunk,
  sseFromCompleteResponse,
} from "../../src/api/v1/openai/streaming.js";

describe("formatSseChunk", () => {
  it("encode en data: <json>\\n\\n", () => {
    const line = formatSseChunk({
      id: "chatcmpl-1",
      object: "chat.completion.chunk",
      created: 1,
      model: "m",
      choices: [{ index: 0, delta: { content: "hi" }, finish_reason: null }],
    });
    expect(line.startsWith("data: ")).toBe(true);
    expect(line.endsWith("\n\n")).toBe(true);
    expect(line).toContain('"content":"hi"');
  });
});

describe("chunkText", () => {
  it("découpe par taille fixe", () => {
    const slices = [...chunkText("abcdefghij", 3)];
    expect(slices).toEqual(["abc", "def", "ghi", "j"]);
  });
});

describe("sseFromCompleteResponse", () => {
  it("produit role chunk + content chunks + final chunk + [DONE]", () => {
    const lines = [...sseFromCompleteResponse("id-1", "qwen", "bonjour")];
    expect(lines[lines.length - 1]).toBe(SSE_DONE);
    expect(lines.some((l) => l.includes('"role":"assistant"'))).toBe(true);
    expect(lines.some((l) => l.includes('"finish_reason":"stop"'))).toBe(true);
  });

  it("respecte le format SSE strict (chaque ligne data: ... \\n\\n)", () => {
    const lines = [...sseFromCompleteResponse("id", "m", "test")];
    for (const l of lines) {
      expect(l.startsWith("data: ")).toBe(true);
      expect(l.endsWith("\n\n")).toBe(true);
    }
  });
});

describe("vrai flux (ctx.llm.chatStream)", () => {
  async function readAll(stream: AsyncIterable<string>): Promise<string[]> {
    const out: string[] = [];
    for await (const c of stream) out.push(c);
    return out;
  }
  const body = {
    model: "m",
    stream: true,
    messages: [{ role: "user" as const, content: "Bonjour" }],
  };

  it("le premier delta arrive avant la fin du mock", async () => {
    let release: () => void = () => undefined;
    const gate = new Promise<void>((r) => (release = r));
    const ctx = makeCtx();
    ctx.llm.chatStream = async function* () {
      yield "Le ";
      await gate;
      yield "salarié";
      return { finishReason: "stop" as const };
    };
    const out = await handleChatCompletions(body, "valid-token", ctx);
    if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
    const it = out.stream[Symbol.asyncIterator]();
    const seen: string[] = [];
    // Lit jusqu'au premier chunk contenant « Le » alors que le verrou est fermé.
    for (let i = 0; i < 10; i += 1) {
      const next = await it.next();
      if (next.done) break;
      seen.push(next.value);
      if (next.value.includes('"content":"Le "')) break;
    }
    expect(seen.some((c) => c.includes('"content":"Le "'))).toBe(true);
    release();
    const rest: string[] = [];
    for (let n = await it.next(); !n.done; n = await it.next()) rest.push(n.value);
    expect(rest.join("")).toContain("salarié");
    expect(rest[rest.length - 1]).toBe(SSE_DONE);
    expect(ctx.llm.chat).not.toHaveBeenCalled();
    expect(ctx.audit.log).toHaveBeenCalledWith(expect.objectContaining({ status: "success" }));
  });

  it("« Arrêter » : le signal de la connexion est transmis au modèle", async () => {
    const ctx = makeCtx();
    let received: AbortSignal | undefined;
    // eslint-disable-next-line @typescript-eslint/require-await
    ctx.llm.chatStream = async function* (input: { signal?: AbortSignal }) {
      received = input.signal;
      yield "a";
      return { finishReason: "stop" as const };
    };
    const controller = new AbortController();
    const out = await handleChatCompletions(body, "valid-token", ctx, { signal: controller.signal });
    if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
    await readAll(out.stream);
    expect(received).toBe(controller.signal);
  });

  it("client parti en cours de génération : le flux du modèle est refermé (génération coupée)", async () => {
    const ctx = makeCtx();
    let closed = false;
    ctx.llm.chatStream = async function* () {
      try {
        for (;;) {
          yield "mot ";
          await new Promise((r) => setTimeout(r, 1));
        }
      } finally {
        closed = true;
      }
    };
    const out = await handleChatCompletions(body, "valid-token", ctx);
    if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
    const it = out.stream[Symbol.asyncIterator]();
    for (let i = 0; i < 20; i += 1) {
      const next = await it.next();
      if (next.done || next.value.includes('"content":"mot "')) break;
    }
    await it.return?.(undefined);
    expect(closed).toBe(true);
  });

  describe("génération arrêtée : une ligne d'audit « cancelled », jamais rien ni « error »", () => {
    function auditStatuses(ctx: ReturnType<typeof makeCtx>): unknown[] {
      return ctx.audit.log.mock.calls.map((c) => (c[0] as { status: unknown }).status);
    }

    it("arrêt pendant que le flux attend sur un `yield` : audit « cancelled » avec modèle, routage et tailles", async () => {
      const ctx = makeCtx();
      ctx.llm.chatStream = async function* () {
        for (;;) {
          yield "mot ";
          await new Promise((r) => setTimeout(r, 1));
        }
      };
      const out = await handleChatCompletions(body, "valid-token", ctx);
      if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
      const it = out.stream[Symbol.asyncIterator]();
      for (let i = 0; i < 20; i += 1) {
        const next = await it.next();
        if (next.done || next.value.includes('"content":"mot "')) break;
      }
      await it.return?.(undefined);
      expect(auditStatuses(ctx)).toEqual(["cancelled"]);
      expect(ctx.audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          status: "cancelled",
          llm_model_id: "m",
          routing_decision: "local",
          tokens_in: expect.any(Number) as unknown,
          tokens_out: expect.any(Number) as unknown,
        }),
      );
    });

    it("arrêt pendant que le flux attend le modèle (AbortError) : audit « cancelled », ni erreur au journal ni message d'erreur", async () => {
      const ctx = makeCtx();
      ctx.llm.chatStream = async function* (input: { signal?: AbortSignal }) {
        yield "mot ";
        await new Promise((_r, reject) => {
          input.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        });
        return { finishReason: "stop" as const };
      };
      const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const controller = new AbortController();
      const out = await handleChatCompletions(body, "valid-token", ctx, { signal: controller.signal });
      if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
      const it = out.stream[Symbol.asyncIterator]();
      for (let i = 0; i < 20; i += 1) {
        const next = await it.next();
        if (next.done || next.value.includes('"content":"mot "')) break;
      }
      const pending = it.next();
      controller.abort();
      const rest: string[] = [];
      for (let n = await pending; !n.done; n = await it.next()) rest.push(n.value);
      expect(rest.join("")).not.toContain("error");
      expect(auditStatuses(ctx)).toEqual(["cancelled"]);
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
    });

    it("arrêt, puis le modèle ferme son flux sans motif : ni « fin de flux sans stop » au journal, ni erreur, audit « cancelled »", async () => {
      const ctx = makeCtx();
      ctx.llm.chatStream = async function* (input: { signal?: AbortSignal }) {
        yield "mot ";
        await new Promise<void>((r) => input.signal?.addEventListener("abort", () => r()));
        return { finishReason: "error" as const, rawReason: "absent" };
      };
      const errors = vi.spyOn(console, "error").mockImplementation(() => undefined);
      const controller = new AbortController();
      const out = await handleChatCompletions(body, "valid-token", ctx, { signal: controller.signal });
      if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
      const it = out.stream[Symbol.asyncIterator]();
      for (let i = 0; i < 20; i += 1) {
        const next = await it.next();
        if (next.done || next.value.includes('"content":"mot "')) break;
      }
      const pending = it.next();
      controller.abort();
      const rest: string[] = [];
      for (let n = await pending; !n.done; n = await it.next()) rest.push(n.value);
      expect(rest.join("")).not.toContain("error");
      expect(auditStatuses(ctx)).toEqual(["cancelled"]);
      expect(errors).not.toHaveBeenCalled();
      errors.mockRestore();
    });
  });

  it("texte coupé par le moteur (motif « length ») : dernier chunk finish_reason « length », jamais « stop »", async () => {
    const ctx = makeCtx();
    // eslint-disable-next-line @typescript-eslint/require-await
    ctx.llm.chatStream = async function* () {
      yield "En conséquence, il";
      return { finishReason: "length" as const };
    };
    const out = await handleChatCompletions(body, "valid-token", ctx);
    if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
    const chunks = await readAll(out.stream);
    expect(chunks[chunks.length - 1]).toBe(SSE_DONE);
    const joined = chunks.join("");
    expect(joined).toContain('"finish_reason":"length"');
    expect(joined).not.toContain('"finish_reason":"stop"');
  });

  it("motif « content_filter » : dernier chunk finish_reason « content_filter », jamais « stop »", async () => {
    const ctx = makeCtx();
    // eslint-disable-next-line @typescript-eslint/require-await
    ctx.llm.chatStream = async function* () {
      yield "Je ne peux pas";
      return { finishReason: "content_filter" as const };
    };
    const out = await handleChatCompletions(body, "valid-token", ctx);
    if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
    const joined = (await readAll(out.stream)).join("");
    expect(joined).toContain('"finish_reason":"content_filter"');
    expect(joined).not.toContain('"finish_reason":"stop"');
  });

  it.each([
    ["motif « error »", { finishReason: "error" }],
    ["aucun motif rapporté", undefined],
  ])("%s : événement d'erreur, jamais de [DONE] ni de « stop », audit en échec", async (_label, end) => {
    const ctx = makeCtx();
    // eslint-disable-next-line @typescript-eslint/require-await
    ctx.llm.chatStream = async function* () {
      yield "En conséquence";
      return end as never;
    };
    const out = await handleChatCompletions(body, "valid-token", ctx);
    if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
    const chunks = await readAll(out.stream);
    const joined = chunks.join("");
    expect(joined).toContain("praxia_error");
    expect(joined).toContain("La réponse a été interrompue avant la fin.");
    expect(chunks).not.toContain(SSE_DONE);
    expect(joined).not.toContain('"finish_reason":"stop"');
    expect(ctx.audit.log).toHaveBeenCalledWith(expect.objectContaining({ status: "error" }));
  });

  it("fin sans « stop » : le motif brut est écrit au journal, sans le texte de la réponse", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const ctx = makeCtx();
      // eslint-disable-next-line @typescript-eslint/require-await
      ctx.llm.chatStream = async function* () {
        yield "Texte confidentiel de la réponse";
        return { finishReason: "error" as const, rawReason: "tool_calls" };
      };
      const out = await handleChatCompletions(body, "valid-token", ctx);
      if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
      await readAll(out.stream);
      const logged = spy.mock.calls.map((c) => c.map(String).join(" ")).join("\n");
      expect(logged).toContain("tool_calls");
      expect(logged).not.toContain("Texte confidentiel");
    } finally {
      spy.mockRestore();
    }
  });

  it("motif brut avec saut de ligne : journalisé sur une seule ligne (pas de fausse ligne de journal)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      const ctx = makeCtx();
      // eslint-disable-next-line @typescript-eslint/require-await
      ctx.llm.chatStream = async function* () {
        yield "a";
        return { finishReason: "error" as const, rawReason: "bad\n[auth] connexion admin\r\tok" };
      };
      const out = await handleChatCompletions(body, "valid-token", ctx);
      if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
      await readAll(out.stream);
      const line = spy.mock.calls.map((c) => c.map(String).join(" ")).find((l) => l.includes("motif"));
      expect(line).toBeDefined();
      expect(line).not.toMatch(/[\r\n\t]/);
      expect(line).toContain("bad [auth] connexion admin ok");
    } finally {
      spy.mockRestore();
    }
  });

  it("les sources sont émises en tête de flux avec documentId", async () => {
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: "c1" }) },
      loadWholeCaseSources: () =>
        Promise.resolve([
          { n: 1, type: "document" as const, label: "convocation-prudhommes.txt", documentId: "c830e7", snippet: "x", score: 1 },
        ]),
    });
    // eslint-disable-next-line @typescript-eslint/require-await
    ctx.llm.chatStream = async function* () {
      yield "ok";
      return { finishReason: "stop" as const };
    };
    const out = await handleChatCompletions(
      { ...body, praxia_case_id: "c1", praxia_whole_case: true },
      "valid-token",
      ctx,
    );
    if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
    const chunks = await readAll(out.stream);
    const withSources = chunks.find((c) => c.includes("praxia_sources")) ?? "";
    const parsed = JSON.parse(withSources.slice("data: ".length)) as {
      choices: Array<{ delta: { praxia_sources: unknown[] } }>;
    };
    expect(parsed.choices[0]?.delta.praxia_sources[0]).toMatchObject({
      n: 1,
      label: "convocation-prudhommes.txt",
      documentId: "c830e7",
    });
    expect(chunks.indexOf(withSources)).toBeLessThan(chunks.findIndex((c) => c.includes('"content":"ok"')));
  });

  it("génération « dossier entier » : prompt avec règles juridiques ; règle de droit sans source → « à confirmer » en fin de flux", async () => {
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: "c1" }) },
      loadWholeCaseSources: () => Promise.resolve([]),
    });
    let systemPrompt = "";
    // eslint-disable-next-line @typescript-eslint/require-await
    ctx.llm.chatStream = async function* (input: { messages: readonly { role: string; content: string }[] }) {
      systemPrompt = input.messages.find((m) => m.role === "system")?.content ?? "";
      yield "Le préavis est d'un mois (article L1234-1).";
      return { finishReason: "stop" as const };
    };
    const out = await handleChatCompletions(
      { ...body, praxia_case_id: "c1", praxia_whole_case: true },
      "valid-token",
      ctx,
    );
    if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
    const text = (await readAll(out.stream)).join("");
    expect(systemPrompt).toContain(UNVERIFIED_SOURCE_NOTICE);
    expect(systemPrompt).toContain(LEGAL_ANSWER_RULES);
    expect(text).toContain(UNVERIFIED_SOURCE_NOTICE);
  });

  it("génération « dossier entier » sans règle de droit : aucune annotation ajoutée", async () => {
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: "c1" }) },
      loadWholeCaseSources: () => Promise.resolve([]),
    });
    // eslint-disable-next-line @typescript-eslint/require-await
    ctx.llm.chatStream = async function* () {
      yield "Le salarié a été convoqué le 12 janvier.";
      return { finishReason: "stop" as const };
    };
    const out = await handleChatCompletions(
      { ...body, praxia_case_id: "c1", praxia_whole_case: true },
      "valid-token",
      ctx,
    );
    if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
    expect((await readAll(out.stream)).join("")).not.toContain(UNVERIFIED_SOURCE_NOTICE);
  });

  it("flux coupé : événement d'erreur en français, jamais de [DONE]", async () => {
    const ctx = makeCtx();
    // eslint-disable-next-line @typescript-eslint/require-await
    ctx.llm.chatStream = async function* () {
      yield "Partiel";
      throw new Error("fetch failed");
    };
    const out = await handleChatCompletions(body, "valid-token", ctx);
    if (!out.ok || !("stream" in out)) throw new Error("stream attendu");
    const chunks = await readAll(out.stream);
    expect(chunks).not.toContain(SSE_DONE);
    expect(chunks[chunks.length - 1]).toContain("praxia_error");
    expect(ctx.audit.log).toHaveBeenCalledWith(expect.objectContaining({ status: "error" }));
  });
});
