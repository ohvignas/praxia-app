import { describe, it, expect, vi } from "vitest";
import { buildWebSearchTool } from "../../../src/api/v1/praxia/agent/web-search-tool";

/** Accès typé à l'`execute` d'un outil AI SDK pour les tests (évite `any`). */
const execOf = (t: unknown) =>
  (t as { execute: (a: Record<string, unknown>) => Promise<unknown> }).execute;

describe("rechercher_web", () => {
  it("sanitize + garde PII avant la recherche (jamais la requête brute) + porte engine & hits", async () => {
    const search = vi.fn(() =>
      Promise.resolve([{ title: "T", url: "https://x", snippet: "s" }]),
    );
    const sanitize = vi.fn(() =>
      Promise.resolve({ sanitized: "question générique", reformulated: true, piiCount: 2 }),
    );
    const tool = buildWebSearchTool({ engine: "DuckDuckGo", sanitize, search });
    const out = (await execOf(tool)({ query: "litige M. Dupont 12 rue X" })) as {
      configured: boolean;
      engine: string;
      hits: unknown[];
    };
    expect(sanitize).toHaveBeenCalledWith("litige M. Dupont 12 rue X");
    expect(search).toHaveBeenCalledWith("question générique"); // jamais la requête brute
    expect(out.configured).toBe(true);
    expect(out.engine).toBe("DuckDuckGo");
    expect(out.hits).toHaveLength(1);
  });

  it("si le moteur échoue → { configured:false, message } (pas de crash du stream) + log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const search = vi.fn(() => Promise.reject(new Error("DuckDuckGo HTTP 503")));
    const sanitize = vi.fn((q: string) =>
      Promise.resolve({ sanitized: q, reformulated: false, piiCount: 0 }),
    );
    const tool = buildWebSearchTool({ engine: "Perplexity", sanitize, search });
    const out = (await execOf(tool)({ query: "bail commercial" })) as {
      configured: boolean;
      engine: string;
      message: string;
    };
    expect(out.configured).toBe(false);
    expect(out.engine).toBe("Perplexity");
    expect(out.message).toMatch(/indisponible/i);
    expect(warn).toHaveBeenCalledOnce(); // l'erreur n'est plus avalée en silence
    warn.mockRestore();
  });

  it("clé Perplexity invalide (HTTP 401) → message HONNÊTE pointant les Réglages + log", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const search = vi.fn(() =>
      Promise.reject(new Error("[praxia-web-search] Perplexity HTTP 401: Unauthorized")),
    );
    const sanitize = vi.fn((q: string) =>
      Promise.resolve({ sanitized: q, reformulated: false, piiCount: 0 }),
    );
    const tool = buildWebSearchTool({ engine: "Perplexity", sanitize, search });
    const out = (await execOf(tool)({ query: "bail commercial" })) as {
      configured: boolean;
      message: string;
    };
    expect(out.configured).toBe(false);
    // Une 401 est PERMANENTE (clé invalide), pas « momentanée » : le message doit
    // orienter l'avocat vers le bon réglage.
    expect(out.message).toMatch(/clé perplexity invalide/i);
    expect(out.message).toMatch(/réglages/i);
    expect(out.message).not.toMatch(/momentanément/i);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  // H3 (audit sécurité 2026-11) : le masquage est partiel (motifs), pas une anonymisation.
  it("description honnête : pas de promesse d'anonymisation, les noms ne sont pas détectés", () => {
    const tool = buildWebSearchTool({
      engine: "DuckDuckGo",
      sanitize: vi.fn(),
      search: vi.fn(),
    }) as unknown as { description: string };
    expect(tool.description).not.toMatch(/anonymis|PII retirées/i);
    expect(tool.description).toMatch(/noms/i);
  });

  it("requête trop longue (> 200 caractères) → refusée, rien n'est envoyé au moteur", async () => {
    const search = vi.fn(() => Promise.resolve([]));
    const sanitize = vi.fn((q: string) => Promise.resolve({ sanitized: q, reformulated: false, piiCount: 0 }));
    const tool = buildWebSearchTool({ engine: "DuckDuckGo", sanitize, search });
    const out = (await execOf(tool)({ query: "jurisprudence ".repeat(20) })) as {
      configured: boolean;
      message: string;
    };
    expect(out.configured).toBe(false);
    expect(out.message).toMatch(/trop longue/i);
    expect(sanitize).not.toHaveBeenCalled();
    expect(search).not.toHaveBeenCalled();
  });

  it("« Arrêter » pendant la recherche : le signal part avec la recherche et l'arrêt remonte, jamais « moteur indisponible »", async () => {
    const controller = new AbortController();
    const search = vi.fn((_q: string, signal?: AbortSignal) => {
      controller.abort();
      return Promise.reject(signal?.reason instanceof Error ? signal.reason : new Error("aborted"));
    });
    const sanitize = vi.fn(() => Promise.resolve({ sanitized: "délai de prescription", reformulated: false, piiCount: 0 }));
    const tool = buildWebSearchTool({ engine: "DuckDuckGo", sanitize, search });
    const run = (tool as unknown as { execute: (a: unknown, o: unknown) => Promise<unknown> }).execute;
    await expect(run({ query: "délai de prescription" }, { abortSignal: controller.signal })).rejects.toThrow();
    expect(search).toHaveBeenCalledWith("délai de prescription", controller.signal);
  });

  it("arrêt déjà demandé : aucune recherche ne part", async () => {
    const controller = new AbortController();
    controller.abort();
    const search = vi.fn(() => Promise.resolve([]));
    const sanitize = vi.fn(() => Promise.resolve({ sanitized: "x", reformulated: false, piiCount: 0 }));
    const tool = buildWebSearchTool({ engine: "DuckDuckGo", sanitize, search });
    const run = (tool as unknown as { execute: (a: unknown, o: unknown) => Promise<unknown> }).execute;
    await expect(run({ query: "x" }, { abortSignal: controller.signal })).rejects.toThrow();
    expect(search).not.toHaveBeenCalled();
  });
});
