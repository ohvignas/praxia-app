import { describe, it, expect, vi } from "vitest";
import { NODE_RUNTIME } from "../../src/api/v1/praxia/agents/node-runtime.js";
import { createRemoteLegalSearchRaw } from "../../src/legal-remote/remote-search.js";

const baseCtx = { cabinet_id: "cab-1", user_id: 1 } as const;

describe("NODE_RUNTIME", () => {
  it("agent node calls ctx.llm.chat and returns its text", async () => {
    const ctx = { ...baseCtx, praxia: { llm: { chat: () => Promise.resolve({ message: { content: "résumé" } }) } } } as never;
    const res = await NODE_RUNTIME.agent?.run({ id: "a", kind: "agent", type: "agent", data: { config: { instruction: "résume" } } }, [], ctx) ?? { ok: false };
    expect(res.ok).toBe(true);
    expect(JSON.stringify(res.output)).toContain("résumé");
  });

  it("agent node surfaces an Ollama error honestly", async () => {
    const ctx = { ...baseCtx, praxia: { llm: { chat: () => Promise.reject(new Error("ollama unreachable")) } } } as never;
    const res = await NODE_RUNTIME.agent?.run({ id: "a", kind: "agent", type: "agent", data: { config: { instruction: "x" } } }, [], ctx) ?? { ok: false };
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/ollama/i);
  });

  it("notification output returns the configured message", async () => {
    const res = await NODE_RUNTIME.notification?.run({ id: "o", kind: "output", type: "notification", data: { config: { message: "ok" } } }, [], undefined) ?? { ok: false };
    expect(res.ok).toBe(true);
    expect(JSON.stringify(res.output)).toContain("ok");
  });

  it("cron trigger emits a fired payload", async () => {
    const res = await NODE_RUNTIME.cron?.run({ id: "t", kind: "trigger", type: "cron", data: { config: {} } }, [], undefined) ?? { ok: false };
    expect(res.ok).toBe(true);
  });
  describe("legifrance node — serveur seul", () => {
    const node = { id: "l", kind: "tool", type: "legifrance", data: { config: { query: "préavis de démission", limit: 3 } } };
    const local = () => ({ search: vi.fn(() => Promise.resolve([{ citation: "pack local" }])) });

    it("online search in service: asks the legal server, never the local pack", async () => {
      const legalKnowledge = local();
      const searchRaw = vi.fn(() =>
        Promise.resolve({ ok: true as const, results: [{ citation: "Code du travail, art. L1237-1", title: "t", snippet: "s" }], baseVersion: "2026.11.20", sentQuery: "préavis de démission", removedCount: 0 }),
      );
      const ctx = { ...baseCtx, praxia: { legalKnowledge, remoteLegalSearch: { searchRaw } } } as never;
      const res = (await NODE_RUNTIME.legifrance?.run(node, [], ctx)) ?? { ok: false };
      expect(searchRaw).toHaveBeenCalledWith({ query: "préavis de démission", limit: 3, refuseIfRedacted: true });
      expect(legalKnowledge.search).not.toHaveBeenCalled();
      expect(res).toEqual({ ok: true, output: { results: [{ citation: "Code du travail, art. L1237-1", title: "t", snippet: "s" }] } });
    });

    it("requête de plus de 120 caractères : rien n'est envoyé, erreur lisible dans le graphe", async () => {
      const legalKnowledge = local();
      const searchRaw = vi.fn();
      const ctx = { ...baseCtx, praxia: { legalKnowledge, remoteLegalSearch: { searchRaw } } } as never;
      const long = { ...node, data: { config: { query: "a".repeat(121) } } };
      const res = (await NODE_RUNTIME.legifrance?.run(long, [], ctx)) ?? { ok: true };
      expect(searchRaw).not.toHaveBeenCalled();
      expect(legalKnowledge.search).not.toHaveBeenCalled();
      expect(res).toEqual({ ok: false, error: "Requête trop longue : 120 caractères au plus, termes de recherche." });
    });

    it("requête faite d'espaces : rien n'est envoyé", async () => {
      const searchRaw = vi.fn();
      const ctx = { ...baseCtx, praxia: { remoteLegalSearch: { searchRaw } } } as never;
      const res = (await NODE_RUNTIME.legifrance?.run({ ...node, data: { config: { query: "   " } } }, [], ctx)) ?? { ok: true };
      expect(searchRaw).not.toHaveBeenCalled();
      expect(res.ok).toBe(false);
    });

    it("requête dont le masquage a retiré quelque chose : refusée (refuseIfRedacted)", async () => {
      const searchRaw = vi.fn((input: { refuseIfRedacted?: boolean }) =>
        Promise.resolve(
          input.refuseIfRedacted
            ? ({ ok: false as const, error: "possible_name" as const })
            : ({ ok: true as const, results: [], baseVersion: "v", sentQuery: "arrêt", removedCount: 1 }),
        ),
      );
      const ctx = { ...baseCtx, praxia: { remoteLegalSearch: { searchRaw } } } as never;
      const res = (await NODE_RUNTIME.legifrance?.run({ ...node, data: { config: { query: "arrêt Dupont" } } }, [], ctx)) ?? { ok: true };
      expect(searchRaw).toHaveBeenCalledWith({ query: "arrêt Dupont", limit: 5, refuseIfRedacted: true });
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/n'a pas été envoyée/);
    });

    it.each([["licenciement  abusif", "licenciement abusif"], ["préavis de démission ", "préavis de démission"], ["licenciement abusif ?", "licenciement abusif?"]])(
      "saisie à la main %j sans nom : envoyée (normalisée), pas refusée par refuseIfRedacted",
      async (typed, sent) => {
        const search = vi.fn(() => Promise.resolve({ ok: true as const, coldStart: false, data: { baseVersion: "v", semantic: "fts-only" as const, hits: [] } }));
        const searchRaw = createRemoteLegalSearchRaw({ host: "legal-api.test", search }, {
          detect: () => Promise.resolve({ entities: [] }),
          detectorStatus: () => ({ state: "ready" }),
        } as never);
        const ctx = { ...baseCtx, praxia: { remoteLegalSearch: { searchRaw } } } as never;
        const res = (await NODE_RUNTIME.legifrance?.run({ ...node, data: { config: { query: typed } } }, [], ctx)) ?? { ok: false };
        expect(res.ok).toBe(true);
        expect(search).toHaveBeenCalledTimes(1);
        expect((search.mock.calls[0] as unknown[])[0]).toBe(sent);
      },
    );

    it("says so when a name was removed from the query before sending", async () => {
      const searchRaw = vi.fn(() =>
        Promise.resolve({ ok: true as const, results: [], baseVersion: "v", sentQuery: "responsabilité du fait des choses arrêt", removedCount: 1 }),
      );
      const ctx = { ...baseCtx, praxia: { remoteLegalSearch: { searchRaw } } } as never;
      const res = (await NODE_RUNTIME.legifrance?.run(node, [], ctx)) ?? { ok: false };
      expect(res.ok).toBe(true);
      expect(JSON.stringify(res.output)).toContain("a été retiré de votre recherche");
    });

    it("no licence on this Mac: clear error, and still no fallback to the local pack", async () => {
      const legalKnowledge = local();
      const searchRaw = vi.fn(() => Promise.resolve({ ok: false as const, error: "disabled" as const }));
      const ctx = { ...baseCtx, praxia: { legalKnowledge, remoteLegalSearch: { searchRaw } } } as never;
      const res = (await NODE_RUNTIME.legifrance?.run(node, [], ctx)) ?? { ok: false };
      expect(res).toEqual({ ok: false, error: "La recherche juridique en ligne n'est pas active sur ce poste : elle demande une licence Praxia active." });
      expect(legalKnowledge.search).not.toHaveBeenCalled();
    });

    it("a search that throws is reported as unreachable, without a technical detail", async () => {
      const searchRaw = vi.fn(() => Promise.reject(new Error("ECONNRESET 10.0.0.1")));
      const ctx = { ...baseCtx, praxia: { remoteLegalSearch: { searchRaw } } } as never;
      const res = (await NODE_RUNTIME.legifrance?.run(node, [], ctx)) ?? { ok: false };
      expect(res.ok).toBe(false);
      expect(res.error).toContain("injoignable");
      expect(res.error).not.toContain("ECONNRESET");
    });

    it("a non-numeric limit falls back to 5 instead of sending NaN", async () => {
      const searchRaw = vi.fn(() => Promise.resolve({ ok: true as const, results: [], baseVersion: "v", sentQuery: "q", removedCount: 0 }));
      const ctx = { ...baseCtx, praxia: { remoteLegalSearch: { searchRaw } } } as never;
      await NODE_RUNTIME.legifrance?.run({ ...node, data: { config: { query: "préavis", limit: "abc" } } }, [], ctx);
      expect(searchRaw).toHaveBeenCalledWith({ query: "préavis", limit: 5, refuseIfRedacted: true });
    });

    it("online search switched off by the operator (null): local pack as before", async () => {
      const legalKnowledge = local();
      const ctx = { ...baseCtx, praxia: { legalKnowledge, remoteLegalSearch: null } } as never;
      const res = (await NODE_RUNTIME.legifrance?.run(node, [], ctx)) ?? { ok: false };
      expect(legalKnowledge.search).toHaveBeenCalledWith({ jurisdictionId: "FR", query: "préavis de démission", limit: 3 });
      expect(res.ok).toBe(true);
    });
  });

  it("R-OM3 : l'agent du constructeur utilise le LLM local, jamais le client du chat d'affaire", async () => {
    const ctx = {
      ...baseCtx,
      praxia: {
        llm: { chat: () => Promise.resolve({ message: { content: "local" } }) },
        chatLlm: { chat: () => Promise.reject(new Error("en ligne interdit")) },
      },
    } as never;
    const res = (await NODE_RUNTIME.agent?.run({ id: "a", kind: "agent", type: "agent", data: { config: { instruction: "x" } } }, [], ctx)) ?? { ok: false };
    expect(res).toEqual({ ok: true, output: { text: "local" } });
  });
});
