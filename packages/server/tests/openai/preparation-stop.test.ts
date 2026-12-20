// Client parti pendant la préparation d'une réponse (recherche approfondie, textes de loi en ligne) : les étapes
// s'arrêtent au prochain point d'attente, et l'audit dit ce qui est réellement parti (rien vers le modèle → pas de
// tokens_in ; une recherche en ligne ou un appel de modèle pendant la préparation → visible au routage).
import { describe, expect, it, vi } from "vitest";

import { handleChatCompletions, routingOfEgress } from "../../src/api/v1/openai/chat-completions.js";
import { meteredFetch } from "../../src/api/v1/egress-meter.js";
import type { RemoteLegalSearchService } from "../../src/legal-remote/remote-search.js";
import { makeCtx } from "./_fixtures.js";

type AuditEntry = { status: string; tokens_in: number | null; tokens_out: number | null; routing_decision: string; routing_reason?: string | null };
const entries = (ctx: ReturnType<typeof makeCtx>) => ctx.audit.log.mock.calls.map((c) => c[0] as AuditEntry);

const HIT = {
  chunkId: "ch1",
  documentId: "doc1",
  sourceLabel: "pièce.pdf",
  pageRange: null,
  headingPath: [],
  snippet: "extrait",
  score: 1,
  retrievalMode: "hybrid" as const,
};

async function drain(out: Awaited<ReturnType<typeof handleChatCompletions>>): Promise<void> {
  if (out.ok && "stream" in out && out.stream) for await (const _ of out.stream) void _;
}

describe("préparation arrêtée par le client", () => {
  it("recherche approfondie : plus aucun appel du modèle après le départ, audit « cancelled » sans tokens_in", async () => {
    const controller = new AbortController();
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: "dossier-a", jurisdiction_id: "FR" }) },
      legalKnowledge: { search: () => Promise.resolve([]) },
      caseDocumentEvidence: { buildContext: () => Promise.resolve({ context: "", sources: [] }), retrieve: () => Promise.resolve([HIT]) },
    });
    Object.assign(ctx.llm, { routingDecision: () => "online" as const, routingProvider: () => "openrouter" as const });
    // Premier appel de la boucle : le client part pendant que le modèle répond.
    ctx.llm.chat.mockImplementation((() => {
      controller.abort();
      return Promise.resolve({ message: { role: "assistant", content: '{"query":"licenciement","done":false}' } });
    }) as never);
    const stream = vi.fn();
    ctx.llm.chatStream = stream as never;

    const out = await handleChatCompletions(
      {
        model: "m",
        stream: true,
        messages: [{ role: "user", content: "Analyse le licenciement." }],
        praxia_case_id: "dossier-a",
        praxia_deep_research: true,
      },
      "valid-token",
      ctx,
      { signal: controller.signal },
    );
    await drain(out);

    expect(ctx.llm.chat).toHaveBeenCalledTimes(1);
    // Le signal d'arrêt part avec l'appel : le modèle en ligne est coupé, pas seulement l'étape suivante.
    expect((ctx.llm.chat.mock.calls[0] as unknown[])[0]).toMatchObject({ signal: controller.signal });
    expect(stream).not.toHaveBeenCalled();
    expect(entries(ctx)).toEqual([
      expect.objectContaining({ status: "cancelled", tokens_in: null, tokens_out: null, routing_decision: "online", routing_reason: "openrouter" }),
    ]);
  });

  it("textes de loi en ligne : la recherche partie apparaît au routage, aucune lecture d'article ni modèle ensuite", async () => {
    const controller = new AbortController();
    const remote = {
      available: vi.fn(() => Promise.resolve(true)),
      search: vi.fn(() => Promise.resolve([])),
      // La recherche part réellement (fetch compté), puis le client s'en va.
      searchRaw: vi.fn(async () => {
        await meteredFetch(() => Promise.resolve(new Response("{}")))("https://legal.test/search");
        controller.abort();
        return {
          ok: true,
          baseVersion: "2026.11.20",
          sentQuery: "",
          removedCount: 0,
          results: [
            {
              id: "LEGIARTI000036762052",
              citation: "Code du travail, art. L. 1232-1",
              title: "Code du travail - Article L1232-1",
              snippet: "Tout licenciement pour motif personnel est motivé.",
              url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000036762052",
              articleNumber: "L1232-1",
            },
          ],
        };
      }),
      readArticle: vi.fn(() => Promise.resolve({ found: false, message: "" })),
    } as unknown as RemoteLegalSearchService & {
      readArticle: ReturnType<typeof vi.fn>;
      searchRaw: ReturnType<typeof vi.fn>;
    };
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: "dossier-a", jurisdiction_id: "FR", matter: "Licenciement pour faute grave" }) },
      loadWholeCaseSources: () =>
        Promise.resolve([{ n: 1, type: "document", label: "Lettre.pdf", documentId: "doc-1", snippet: "Licenciement pour faute grave, article L. 1232-1 du Code du travail.", score: 1 }]),
      remoteLegalSearch: remote,
    });
    const stream = vi.fn();
    ctx.llm.chatStream = stream as never;

    const out = await handleChatCompletions(
      {
        model: "m",
        stream: true,
        messages: [{ role: "user", content: "Analyse les forces du dossier." }],
        praxia_case_id: "dossier-a",
        praxia_whole_case: true,
      },
      "valid-token",
      ctx,
      { signal: controller.signal },
    );
    await drain(out);

    expect(remote.searchRaw).toHaveBeenCalledTimes(1);
    expect(remote.readArticle).not.toHaveBeenCalled();
    expect(stream).not.toHaveBeenCalled();
    expect(ctx.llm.chat).not.toHaveBeenCalled();
    expect(entries(ctx)).toEqual([
      expect.objectContaining({ status: "cancelled", tokens_in: null, tokens_out: null, routing_decision: "web_n1_legal_source", routing_reason: "legal-api" }),
    ]);
  });

  it("client parti avant le modèle, moteur en ligne : routage « local », rien n'est parti", async () => {
    const controller = new AbortController();
    controller.abort();
    const ctx = makeCtx();
    ctx.llm.routingDecision = () => "online";
    const stream = vi.fn();
    ctx.llm.chatStream = stream as never;
    const out = await handleChatCompletions(
      { model: "m", stream: true, messages: [{ role: "user", content: "Bonjour" }] },
      "valid-token",
      ctx,
      { signal: controller.signal },
    );
    await drain(out);
    expect(stream).not.toHaveBeenCalled();
    expect(entries(ctx)).toEqual([
      expect.objectContaining({ status: "cancelled", tokens_in: null, tokens_out: null, routing_decision: "local", routing_reason: null }),
    ]);
  });
});

// Valeur figée dans la chaîne d'audit et l'export : « online » veut dire « texte envoyé à un modèle en ligne ».
// Une recherche dans la base juridique n'envoie que des termes : elle a sa propre valeur.
describe("réponse sans flux (stream: false) et « Arrêter »", () => {
  it("le signal d'arrêt part avec l'appel du modèle : la connexion fermée coupe aussi la réponse sans flux", async () => {
    const controller = new AbortController();
    const ctx = makeCtx();
    ctx.llm.chat.mockImplementation((() =>
      Promise.resolve({ message: { role: "assistant", content: "Réponse." }, prompt_eval_count: 3, eval_count: 2 })) as never);

    await handleChatCompletions(
      { model: "m", stream: false, messages: [{ role: "user", content: "Bonjour" }] },
      "valid-token",
      ctx,
      { signal: controller.signal },
    );

    expect(ctx.llm.chat).toHaveBeenCalledTimes(1);
    expect((ctx.llm.chat.mock.calls[0] as unknown[])[0]).toMatchObject({ signal: controller.signal });
  });
});

describe("routingOfEgress : sens du routage écrit à l'audit", () => {
  const req = { model: "m", messages: [{ role: "user" as const, content: "x" }] };
  const route = (mode: "local" | "online", egress: { modelCalled: boolean; preparationOnline: boolean; legalOnline: boolean }) => {
    const ctx = makeCtx();
    Object.assign(ctx.llm, { routingDecision: () => mode, routingProvider: () => (mode === "online" ? "openrouter" : null) });
    return routingOfEgress(ctx, req, egress);
  };

  it("modèle local seul : local", () => {
    expect(route("local", { modelCalled: true, preparationOnline: false, legalOnline: false })).toEqual({
      routing_decision: "local",
      routing_reason: null,
    });
  });

  it("modèle local + base juridique : web_n1_legal_source, jamais online", () => {
    expect(route("local", { modelCalled: true, preparationOnline: false, legalOnline: true })).toEqual({
      routing_decision: "web_n1_legal_source",
      routing_reason: "legal-api",
    });
  });

  it("modèle en ligne seul : online, openrouter", () => {
    expect(route("online", { modelCalled: true, preparationOnline: false, legalOnline: false })).toEqual({
      routing_decision: "online",
      routing_reason: "openrouter",
    });
  });

  it("modèle « local » derrière le proxy Premium consenti : online, praxia-premium (le texte part au portail)", () => {
    const ctx = makeCtx();
    ctx.llm.routingDecision = () => "local";
    (ctx.llm as { premiumEgress?: () => boolean }).premiumEgress = () => true;
    expect(routingOfEgress(ctx, req, { modelCalled: true, preparationOnline: false, legalOnline: true })).toEqual({
      routing_decision: "online",
      routing_reason: "praxia-premium+legal-api",
    });
    // Modèle jamais appelé : rien n'est parti au portail.
    expect(routingOfEgress(ctx, req, { modelCalled: false, preparationOnline: false, legalOnline: false })).toEqual({
      routing_decision: "local",
      routing_reason: null,
    });
  });

  it("modèle en ligne + base juridique : online, openrouter+legal-api", () => {
    expect(route("online", { modelCalled: true, preparationOnline: false, legalOnline: true })).toEqual({
      routing_decision: "online",
      routing_reason: "openrouter+legal-api",
    });
  });
});
