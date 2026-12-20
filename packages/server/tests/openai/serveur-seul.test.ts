// « Serveur seul » dans le chat compatible OpenAI (analyses, conclusions, chat par juridiction) : pour la France,
// quand la recherche en ligne est en service, le pack local n'est jamais lu, rien ne part vers le serveur, et le
// modèle est prévenu que la bibliothèque juridique n'a pas été consultée.
import { describe, expect, it, vi } from "vitest";

import { handleChatCompletions } from "../../src/api/v1/openai/chat-completions.js";
import { maybeBuildCaseLegalContext } from "../../src/api/v1/openai/legal-context.js";
import { LEGAL_LIBRARY_NOT_CONSULTED_RULE } from "../../src/api/v1/openai/system-persona.js";
import type { RemoteLegalSearchService } from "../../src/legal-remote/remote-search.js";
import { makeCtx } from "./_fixtures.js";

const HIT = {
  id: "legi-1103",
  title: "Code civil - Article 1103",
  sourceId: "legi",
  jurisdictionId: "FR" as const,
  citation: "Code civil, art. 1103",
  url: "https://www.legifrance.gouv.fr/codes/article_lc/LEGIARTI000032040772",
  text: "Les contrats légalement formés tiennent lieu de loi à ceux qui les ont faits.",
  score: 1,
};
const BODY = { model: "praxia-local", messages: [{ role: "user" as const, content: "Force obligatoire du contrat ?" }] };

function remoteService() {
  const service = {
    available: vi.fn(() => Promise.resolve(true)),
    search: vi.fn(() => Promise.resolve([])),
    searchRaw: vi.fn(() => Promise.resolve({ ok: false as const, error: "disabled" as const })),
    readArticle: vi.fn(),
  };
  return service as typeof service & RemoteLegalSearchService;
}

function systemPrompt(ctx: ReturnType<typeof makeCtx>): string {
  const arg = ctx.llm.chat.mock.calls[0]?.[0] as { messages: Array<{ role: string; content: string }> };
  return arg.messages[0]?.role === "system" ? (arg.messages[0]?.content ?? "") : "";
}

describe("chat compatible OpenAI — serveur seul", () => {
  it("France case, online search in service: the local pack is not read and the model is told", async () => {
    const search = vi.fn(() => Promise.resolve([HIT]));
    const remote = remoteService();
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: "dossier-a", jurisdiction_id: "FR" }) },
      legalKnowledge: { search },
      remoteLegalSearch: remote,
    });

    const r = await handleChatCompletions({ ...BODY, praxia_case_id: "dossier-a" }, "valid-token", ctx);

    expect(r.ok).toBe(true);
    expect(search).not.toHaveBeenCalled();
    // Rien ne part vers le serveur depuis ce chat : la question de l'avocat n'est pas une requête décidée.
    expect(remote.search).not.toHaveBeenCalled();
    expect(remote.searchRaw).not.toHaveBeenCalled();
    const prompt = systemPrompt(ctx);
    expect(prompt).toContain(LEGAL_LIBRARY_NOT_CONSULTED_RULE);
    expect(prompt).toContain("La bibliothèque juridique n'a pas été consultée.");
    expect(prompt).not.toContain("Code civil, art. 1103");
  });

  it("France jurisdiction chat without a case: same rule, and a system prompt is still sent", async () => {
    const search = vi.fn(() => Promise.resolve([HIT]));
    const ctx = makeCtx({ legalKnowledge: { search }, remoteLegalSearch: remoteService() });

    const r = await handleChatCompletions({ ...BODY, praxia_jurisdiction_id: "FR" }, "valid-token", ctx);

    expect(r.ok).toBe(true);
    expect(search).not.toHaveBeenCalled();
    expect(systemPrompt(ctx)).toContain(LEGAL_LIBRARY_NOT_CONSULTED_RULE);
  });

  it("online search switched off by the operator (null): local pack as before, no warning", async () => {
    const search = vi.fn(() => Promise.resolve([HIT]));
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: "dossier-a", jurisdiction_id: "FR" }) },
      legalKnowledge: { search },
      remoteLegalSearch: null,
    });

    await handleChatCompletions({ ...BODY, praxia_case_id: "dossier-a" }, "valid-token", ctx);

    expect(search).toHaveBeenCalledOnce();
    const prompt = systemPrompt(ctx);
    expect(prompt).toContain("Code civil, art. 1103");
    expect(prompt).not.toContain(LEGAL_LIBRARY_NOT_CONSULTED_RULE);
  });

  it("another jurisdiction is not served online: its local pack is still read", async () => {
    const search = vi.fn(() => Promise.resolve([{ ...HIT, jurisdictionId: "CA-QC" as const }]));
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: "dossier-b", jurisdiction_id: "CA-QC" }) },
      legalKnowledge: { search },
      remoteLegalSearch: remoteService(),
    });

    await handleChatCompletions({ ...BODY, praxia_case_id: "dossier-b" }, "valid-token", ctx);

    expect(search).toHaveBeenCalledOnce();
    expect(systemPrompt(ctx)).not.toContain(LEGAL_LIBRARY_NOT_CONSULTED_RULE);
  });

  it("case with no applicable law: nothing is read and no France warning is invented", async () => {
    const search = vi.fn(() => Promise.resolve([HIT]));
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: "dossier-c" }) },
      legalKnowledge: { search },
      remoteLegalSearch: remoteService(),
    });

    await handleChatCompletions({ ...BODY, praxia_case_id: "dossier-c" }, "valid-token", ctx);

    expect(search).not.toHaveBeenCalled();
    expect(systemPrompt(ctx)).not.toContain(LEGAL_LIBRARY_NOT_CONSULTED_RULE);
  });

  it.each([
    { name: "online search in service: the local pack is not read", remote: true, calls: 0 },
    // Témoin : même parcours, recherche en ligne désactivée → la recherche juridique est bien atteinte.
    { name: "online search switched off: the local pack is read", remote: false, calls: 1 },
  ])("deep research on a France case — $name", async ({ remote, calls }) => {
    const search = vi.fn(() => Promise.resolve([HIT]));
    const ctx = makeCtx({
      cases: { get: () => Promise.resolve({ id: "dossier-a", jurisdiction_id: "FR" }) },
      legalKnowledge: { search },
      remoteLegalSearch: remote ? remoteService() : null,
      caseDocumentEvidence: {
        buildContext: () => Promise.resolve({ context: "", sources: [] }),
        retrieve: () => Promise.resolve([]),
      },
    });
    // Plan explicite : une requête, puis arrêt.
    const reply = (content: string) => ({ message: { role: "assistant" as const, content }, eval_count: 1, prompt_eval_count: 1 });
    ctx.llm.chat
      .mockResolvedValueOnce(reply('{"query":"force obligatoire du contrat"}'))
      .mockResolvedValueOnce(reply('{"stop":true}'));

    const r = await handleChatCompletions(
      { ...BODY, praxia_case_id: "dossier-a", praxia_deep_research: true },
      "valid-token",
      ctx,
    );

    expect(r.ok).toBe(true);
    expect(search).toHaveBeenCalledTimes(calls);
  });

  it("the tool-context variant returns nothing for France when online search is in service", async () => {
    const buildToolContext = vi.fn(() => Promise.resolve("Base juridique locale installee."));
    const ctx = makeCtx({
      legalKnowledge: { buildToolContext, search: vi.fn(() => Promise.resolve([])) },
      remoteLegalSearch: remoteService(),
    });

    const context = await maybeBuildCaseLegalContext({ caseFile: { jurisdiction_id: "FR" }, userMessage: "Préavis ?", ctx });

    expect(context).toBe("");
    expect(buildToolContext).not.toHaveBeenCalled();
  });
});
