import { describe, expect, it, vi } from "vitest";

import { handleChatCompletions } from "../../src/api/v1/openai/chat-completions.js";
import { makeCtx } from "./_fixtures.js";

const VALID_BODY = {
  model: "qwen2.5:7b",
  messages: [
    { role: "user" as const, content: "Bonjour, je suis Maître Dupont." },
  ],
};

describe("handleChatCompletions — happy path", () => {
  it("retourne 200 + structure OpenAI exacte", async () => {
    const ctx = makeCtx();
    const r = await handleChatCompletions(VALID_BODY, "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok && !("stream" in r)) {
      expect(r.body.object).toBe("chat.completion");
      expect(r.body.choices).toHaveLength(1);
      expect(r.body.choices[0]?.finish_reason).toBe("stop");
      expect(r.body.choices[0]?.message.role).toBe("assistant");
      expect(r.body.usage.total_tokens).toBe(r.body.usage.prompt_tokens + r.body.usage.completion_tokens);
      expect(r.body.model).toBe("qwen2.5:7b");
      expect(r.body.id).toMatch(/^chatcmpl-[a-f0-9]+$/);
    }
  });

  it("logge un audit avec routing_decision=local", async () => {
    const ctx = makeCtx();
    await handleChatCompletions(VALID_BODY, "valid-token", ctx);
    expect(ctx.audit.log).toHaveBeenCalledOnce();
    const entry = ctx.audit.log.mock.calls[0]?.[0] as { routing_decision: string; user_id: number; action_type: string };
    expect(entry.routing_decision).toBe("local");
    expect(entry.user_id).toBe(42);
    expect(entry.action_type).toBe("chat");
  });

  it("logge routing_decision=online + fournisseur quand le chat part vers OpenRouter", async () => {
    const ctx = makeCtx();
    Object.assign(ctx.llm, { routingDecision: () => "online" as const, routingProvider: () => "openrouter" as const });
    await handleChatCompletions(VALID_BODY, "valid-token", ctx);
    const entry = ctx.audit.log.mock.calls[0]?.[0] as { routing_decision: string; routing_reason?: string | null };
    expect(entry.routing_decision).toBe("online");
    expect(entry.routing_reason).toBe("openrouter");
  });

  it("requête avec images en mode en ligne : servie localement, auditée « local »", async () => {
    const ctx = makeCtx();
    Object.assign(ctx.llm, { routingDecision: () => "online" as const });
    await handleChatCompletions(
      { ...VALID_BODY, praxia_images: ["data:image/png;base64,AAAABBBBCCCC"] },
      "valid-token",
      ctx,
    );
    const entry = ctx.audit.log.mock.calls[0]?.[0] as { routing_decision: string; routing_reason?: string | null };
    expect(entry.routing_decision).toBe("local");
    expect(entry.routing_reason).toBeNull();
  });

  it("compte les PII détectés sur entrée + sortie", async () => {
    const ctx = makeCtx();
    ctx.pii.countPii.mockResolvedValue(3);
    await handleChatCompletions(VALID_BODY, "valid-token", ctx);
    expect(ctx.pii.countPii).toHaveBeenCalledTimes(2);
  });

  it("transmet le workspace de dossier au client LLM quand praxia_case_id est fourni", async () => {
    const ctx = makeCtx({
      cases: {
        get: () => Promise.resolve({ id: "dossier-a" }),
      },
    });
    await handleChatCompletions({ ...VALID_BODY, praxia_case_id: "dossier-a" }, "valid-token", ctx);
    expect(ctx.llm.chat).toHaveBeenCalledWith(expect.objectContaining({
      model: "qwen2.5:7b",
      workspaceSlug: "dossier-a",
    }));
  });

  it("attache les images (base64 sans préfixe data:) au dernier message utilisateur", async () => {
    const ctx = makeCtx();
    await handleChatCompletions(
      { ...VALID_BODY, praxia_images: ["data:image/png;base64,AAAABBBBCCCC"] },
      "valid-token",
      ctx,
    );
    const callArg = ctx.llm.chat.mock.calls[0]?.[0] as {
      messages: Array<{ role: string; content: string; images?: readonly string[] }>;
    };
    const lastUser = [...callArg.messages].reverse().find((m) => m.role === "user");
    expect(lastUser?.images).toEqual(["AAAABBBBCCCC"]);
  });

  it("cite les sources juridiques locales dans un prompt persona quand le dossier a une juridiction", async () => {
    const ctx = makeCtx({
      cases: {
        get: () => Promise.resolve({ id: "dossier-a", jurisdiction_id: "FR" }),
      },
      legalKnowledge: {
        search: () =>
          Promise.resolve([
            {
              id: "legi-1103",
              title: "Code civil - Article 1103",
              sourceId: "legi",
              jurisdictionId: "FR",
              citation: "Code civil, art. 1103",
              url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
              text: "Les contrats légalement formés tiennent lieu de loi à ceux qui les ont faits.",
              score: 1,
            },
          ]),
      },
    });

    const r = await handleChatCompletions({ ...VALID_BODY, praxia_case_id: "dossier-a" }, "valid-token", ctx);

    expect(r.ok).toBe(true);
    const arg = ctx.llm.chat.mock.calls[0]?.[0] as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(arg.messages[0]?.role).toBe("system");
    expect(arg.messages[0]?.content).toContain("assistant juridique");
    expect(arg.messages[0]?.content).toContain("[1]");
    expect(arg.messages[0]?.content).toContain("Code civil, art. 1103");
    expect(arg.messages[0]?.content).toContain(
      "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
    );
    if (r.ok && !("stream" in r)) {
      expect(r.body.praxia_sources?.[0]).toMatchObject({ n: 1, type: "legal" });
    }
  });

  it("cite les extraits documentaires locaux du dossier dans le prompt persona", async () => {
    const ctx = makeCtx({
      cases: {
        get: () => Promise.resolve({ id: "dossier-a" }),
      },
      caseDocumentEvidence: {
        buildContext: () => Promise.resolve({ context: "", sources: [] }),
        retrieve: () =>
          Promise.resolve([
            {
              chunkId: "ch1",
              documentId: "doc1",
              sourceLabel: "Client A/Fiscal/2025/avis.txt",
              pageRange: null,
              headingPath: [],
              snippet: "Somme qu'il vous reste à payer : 1 196,00 €.",
              score: 1,
              retrievalMode: "hybrid" as const,
            },
          ]),
      },
    });

    const r = await handleChatCompletions(
      {
        ...VALID_BODY,
        praxia_case_id: "dossier-a",
        messages: [{ role: "user" as const, content: "Combien reste-t-il à payer ?" }],
      },
      "valid-token",
      ctx,
    );

    expect(r.ok).toBe(true);
    expect(ctx.llm.chat).toHaveBeenCalledOnce();
    const arg = ctx.llm.chat.mock.calls[0]?.[0] as {
      messages: Array<{ role: string; content: string }>;
    };
    expect(arg.messages[0]?.role).toBe("system");
    expect(arg.messages[0]?.content).toContain("assistant juridique");
    expect(arg.messages[0]?.content).toContain("[1]");
    expect(arg.messages[0]?.content).toContain("Client A/Fiscal/2025/avis.txt");
    expect(arg.messages[0]?.content).toContain("1 196,00 €");
  });

  it("numérote les sources : pièces d'abord, puis bibliothèque juridique", async () => {
    const ctx = makeCtx({
      cases: {
        get: () => Promise.resolve({ id: "dossier-a", jurisdiction_id: "FR" }),
      },
      legalKnowledge: {
        search: () =>
          Promise.resolve([
            {
              id: "legi-1103",
              title: "Code civil - Article 1103",
              sourceId: "legi",
              jurisdictionId: "FR",
              citation: "Code civil, art. 1103",
              url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
              text: "Les contrats légalement formés tiennent lieu de loi à ceux qui les ont faits.",
              score: 1,
            },
          ]),
      },
      caseDocumentEvidence: {
        buildContext: () => Promise.resolve({ context: "", sources: [] }),
        retrieve: () =>
          Promise.resolve([
            {
              chunkId: "ch1",
              documentId: "doc1",
              sourceLabel: "Client A/Fiscal/2025/avis.txt",
              pageRange: null,
              headingPath: [],
              snippet: "Somme qu'il vous reste à payer : 1 196,00 €.",
              score: 2,
              retrievalMode: "hybrid" as const,
            },
          ]),
      },
    });

    const r = await handleChatCompletions(
      {
        ...VALID_BODY,
        praxia_case_id: "dossier-a",
        messages: [{ role: "user" as const, content: "Contrat et montant restant ?" }],
      },
      "valid-token",
      ctx,
    );

    expect(r.ok).toBe(true);
    if (r.ok && !("stream" in r)) {
      expect(r.body.praxia_sources).toHaveLength(2);
      expect(r.body.praxia_sources?.[0]).toMatchObject({ n: 1, type: "document" });
      expect(r.body.praxia_sources?.[1]).toMatchObject({ n: 2, type: "legal" });
    }
  });

  it("chat bibliothèque (sans dossier, praxia_jurisdiction_id) : RAG juridique du pack", async () => {
    const search = vi.fn(() =>
      Promise.resolve([
        {
          id: "legi-1103",
          title: "Code civil - Article 1103",
          sourceId: "legi",
          jurisdictionId: "FR" as const,
          citation: "Code civil, art. 1103",
          url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
          text: "Les contrats légalement formés tiennent lieu de loi à ceux qui les ont faits.",
          score: 1,
        },
      ]),
    );
    const ctx = makeCtx({ legalKnowledge: { search } });

    const r = await handleChatCompletions(
      {
        ...VALID_BODY,
        praxia_jurisdiction_id: "FR",
        messages: [{ role: "user" as const, content: "Force obligatoire du contrat ?" }],
      },
      "valid-token",
      ctx,
    );

    expect(r.ok).toBe(true);
    // Pas de vérification d'accès dossier requise (aucun caseId).
    expect(search).toHaveBeenCalledWith({
      jurisdictionId: "FR",
      query: "Force obligatoire du contrat ?",
      limit: 5,
    });
    const arg = ctx.llm.chat.mock.calls[0]?.[0] as {
      messages: Array<{ role: string; content: string }>;
      workspaceSlug?: string;
    };
    expect(arg.workspaceSlug).toBeUndefined(); // pas de scope dossier
    expect(arg.messages[0]?.role).toBe("system");
    expect(arg.messages[0]?.content).toContain("[1]");
    expect(arg.messages[0]?.content).toContain("Code civil, art. 1103");
    if (r.ok && !("stream" in r)) {
      expect(r.body.praxia_sources?.[0]).toMatchObject({ n: 1, type: "legal" });
    }
  });

  it("sans dossier ET sans praxia_jurisdiction_id : aucune recherche juridique", async () => {
    const search = vi.fn(() => Promise.resolve([]));
    const ctx = makeCtx({ legalKnowledge: { search } });

    const r = await handleChatCompletions(VALID_BODY, "valid-token", ctx);

    expect(r.ok).toBe(true);
    expect(search).not.toHaveBeenCalled();
    if (r.ok && !("stream" in r)) {
      expect(r.body.praxia_sources).toBeUndefined();
    }
  });

  it("recherche approfondie court-circuite la réponse factuelle rapide", async () => {
    const answerQuestion = vi.fn(() => Promise.resolve("Réponse factuelle rapide."));
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: "dossier-a", jurisdiction_id: "FR" }) },
      caseDocumentFacts: { answerQuestion },
      legalKnowledge: { search: () => Promise.resolve([]) },
      caseDocumentEvidence: {
        buildContext: () => Promise.resolve({ context: "", sources: [] }),
        retrieve: () =>
          Promise.resolve([
            {
              chunkId: "ch1",
              documentId: "doc1",
              sourceLabel: "pièce.pdf",
              pageRange: null,
              headingPath: [],
              snippet: "x",
              score: 1,
              retrievalMode: "hybrid" as const,
            },
          ]),
      },
    });

    const r = await handleChatCompletions(
      {
        ...VALID_BODY,
        praxia_case_id: "dossier-a",
        praxia_deep_research: true,
        messages: [{ role: "user" as const, content: "Analyse ?" }],
      },
      "valid-token",
      ctx,
    );

    expect(r.ok).toBe(true);
    expect(answerQuestion).not.toHaveBeenCalled(); // bypass du chemin factuel
    expect(ctx.llm.chat).toHaveBeenCalled(); // la boucle + synthèse ont tourné
  });

  it("recherche approfondie : boucle agent, sources et étapes dans le flux SSE", async () => {
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: "dossier-a", jurisdiction_id: "FR" }) },
      legalKnowledge: { search: () => Promise.resolve([]) },
      caseDocumentEvidence: {
        buildContext: () => Promise.resolve({ context: "", sources: [] }),
        retrieve: () =>
          Promise.resolve([
            {
              chunkId: "ch1",
              documentId: "doc1",
              sourceLabel: "pièce.pdf",
              pageRange: "p. 1",
              headingPath: [],
              snippet: "extrait",
              score: 1,
              retrievalMode: "hybrid" as const,
            },
          ]),
      },
    });

    const r = await handleChatCompletions(
      {
        ...VALID_BODY,
        stream: true,
        praxia_case_id: "dossier-a",
        praxia_deep_research: true,
        messages: [{ role: "user" as const, content: "Analyse approfondie ?" }],
      },
      "valid-token",
      ctx,
    );

    expect(r.ok).toBe(true);
    if (r.ok && "stream" in r) {
      const lines: string[] = [];
      for await (const l of r.stream) lines.push(l);
      expect(lines.some((l) => l.includes("praxia_step"))).toBe(true);
      expect(lines.some((l) => l.includes("praxia_sources"))).toBe(true);
      expect(lines[lines.length - 1]).toBe("data: [DONE]\n\n");
    }
  });

  it("répond depuis les faits documentaires du dossier avant d'appeler le LLM", async () => {
    const ctx = makeCtx({
      cases: {
        get: () => Promise.resolve({ id: "dossier-a" }),
      },
      caseDocumentFacts: {
        answerQuestion: () => Promise.resolve("Somme qu'il vous reste à payer : 1 196,00 €."),
      },
    });

    const r = await handleChatCompletions(
      { ...VALID_BODY, praxia_case_id: "dossier-a" },
      "valid-token",
      ctx,
    );

    expect(ctx.llm.chat).not.toHaveBeenCalled();
    expect(r.ok).toBe(true);
    if (r.ok && !("stream" in r)) {
      expect(r.body.choices[0]?.message.content).toBe("Somme qu'il vous reste à payer : 1 196,00 €.");
    }
  });

  it("403 si praxia_case_id ne correspond pas à un dossier du cabinet", async () => {
    const ctx = makeCtx({
      cases: {
        get: () => Promise.resolve(null),
      },
    });

    const r = await handleChatCompletions({ ...VALID_BODY, praxia_case_id: "autre-workspace" }, "valid-token", ctx);

    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(403);
    expect(ctx.llm.chat).not.toHaveBeenCalled();
  });
});

describe("handleChatCompletions — auth", () => {
  it("401 sans token", async () => {
    const r = await handleChatCompletions(VALID_BODY, null, makeCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.status).toBe(401);
      expect(r.body.error.type).toBe("authentication_error");
    }
  });

  it("401 token invalide", async () => {
    const r = await handleChatCompletions(VALID_BODY, "wrong", makeCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(401);
  });

  it("requireAuth=false → bypass auth", async () => {
    const ctx = makeCtx({ requireAuth: false });
    const r = await handleChatCompletions(VALID_BODY, null, ctx);
    expect(r.ok).toBe(true);
  });
});

describe("handleChatCompletions — validation", () => {
  it("400 si messages vide", async () => {
    const r = await handleChatCompletions({ model: "m", messages: [] }, "valid-token", makeCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.status).toBe(400);
      expect(r.body.error.type).toBe("invalid_request_error");
    }
  });

  it("400 si model manquant", async () => {
    const r = await handleChatCompletions({ messages: [{ role: "user", content: "hi" }] }, "valid-token", makeCtx());
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(400);
  });
});

describe("handleChatCompletions — streaming SSE", () => {
  it("stream:true retourne un AsyncIterable SSE qui termine par [DONE]", async () => {
    const ctx = makeCtx();
    const r = await handleChatCompletions({ ...VALID_BODY, stream: true }, "valid-token", ctx);
    expect(r.ok).toBe(true);
    if (r.ok && "stream" in r) {
      const lines: string[] = [];
      for await (const l of r.stream) lines.push(l);
      expect(lines[lines.length - 1]).toBe("data: [DONE]\n\n");
      expect(lines.some((l) => l.includes('"role":"assistant"'))).toBe(true);
      expect(lines.some((l) => l.includes('"finish_reason":"stop"'))).toBe(true);
    }
  });
});

describe("handleChatCompletions — erreur LLM", () => {
  it("500 si Ollama plante + audit avec status=error", async () => {
    const ctx = makeCtx();
    ctx.llm.chat.mockRejectedValueOnce(new Error("ollama down"));
    const r = await handleChatCompletions(VALID_BODY, "valid-token", ctx);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.status).toBe(500);
    expect(ctx.audit.log).toHaveBeenCalledOnce();
    const entry = ctx.audit.log.mock.calls[0]?.[0] as { status: string };
    expect(entry.status).toBe("error");
  });
});

describe("lot 5 I-1 : coupure réseau d'une analyse selon le moteur", () => {
  const errorMessage = (r: Awaited<ReturnType<typeof handleChatCompletions>>): string =>
    !r.ok ? JSON.stringify(r.body) : "";

  it("moteur local : « le moteur d'IA de ce Mac ne s'est pas lancé »", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ctx = makeCtx();
    ctx.llm.chat.mockRejectedValueOnce(new Error("fetch failed"));
    const r = await handleChatCompletions(VALID_BODY, "valid-token", ctx);
    expect(errorMessage(r)).toContain("le moteur d'IA de ce Mac ne s'est pas lancé");
  });

  it("moteur en ligne : « modèle en ligne injoignable », jamais « ce Mac ne s'est pas lancé »", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const ctx = makeCtx();
    Object.assign(ctx.llm, { routingDecision: () => "online" as const });
    ctx.llm.chat.mockRejectedValueOnce(new Error("fetch failed"));
    const r = await handleChatCompletions(VALID_BODY, "valid-token", ctx);
    const msg = errorMessage(r);
    expect(msg).toContain("Le modèle en ligne est injoignable.");
    expect(msg).toContain("Réglages › Modèle IA");
    expect(msg).not.toContain("ce Mac ne s'est pas lancé");
  });
});
