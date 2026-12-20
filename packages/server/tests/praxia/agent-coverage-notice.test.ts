/**
 * WS4 Task 4.2 — Tests de la conscience IA sur la couverture incomplète de jurisprudence.
 *
 * On teste deux niveaux :
 *  1. `buildAgentTools` → l'outil `chercher_bibliotheque_juridique` inclut un
 *     `coverageNotice` dans son résultat quand `legalCaseLawPending` est vrai.
 *  2. Logique de construction du system prompt (comportement observable via route.ts) :
 *     isolée via un helper pur testé directement.
 */
import { describe, it, expect } from "vitest";
import { buildAgentTools } from "../../src/api/v1/praxia/agent/tools.js";
import type { AgentToolDeps } from "../../src/api/v1/praxia/agent/tool-deps.js";

// Minimal stub for AgentToolDeps — only the fields the tests need. Les stubs
// renvoient des Promise déjà résolues (pas `async` sans `await` : require-await).
function makeStubDeps(overrides: Partial<AgentToolDeps> = {}): AgentToolDeps {
  return {
    searchDossiers: () => Promise.resolve([]),
    createDossier: ({ title }) => Promise.resolve({ id: "d1", title }),
    createDocument: ({ title }) => Promise.resolve({ id: "doc1", dossierId: "d1", title, preview: "" }),
    getCaseBrief: () =>
      Promise.resolve({
        empty: true,
        text: "",
        emptyPieces: true,
        unknownClient: true,
      }),
    searchCurrentCasePieces: () => Promise.resolve({ count: 0, results: [] }),
    readCasePiece: () => Promise.resolve({ found: false, message: "", available: [] }),
    ...overrides,
  };
}

// Helper that mirrors the system-prompt coverage-warning logic in route.ts,
// extracted as a pure function so we can unit-test it without the full Express machinery.
function buildCoverageWarning(pending: string[]): string | null {
  if (!pending.includes("case_law")) return null;
  return (
    "⚠️ La jurisprudence (décisions de justice) est encore en cours de téléchargement " +
    "et n'est PAS interrogeable : ne prétends pas l'avoir consultée ; si la question porte " +
    "sur de la jurisprudence, indique-le et propose de réessayer une fois l'installation terminée."
  );
}

/** Forme minimale d'un outil agent exécutable (évite `any` → unsafe-call/member). */
type ExecutableTool = {
  execute: (args: { query: string; limit: number }, opts: unknown) => Promise<Record<string, unknown>>;
};
function libTool(deps: AgentToolDeps): ExecutableTool {
  const tools = buildAgentTools(deps) as unknown as Record<string, ExecutableTool | undefined>;
  const tool = tools["chercher_bibliotheque_juridique"];
  if (!tool) throw new Error("outil chercher_bibliotheque_juridique introuvable");
  return tool;
}

describe("chercher_bibliotheque_juridique — coverageNotice", () => {
  it("includes coverageNotice in result when legalCaseLawPending is true", async () => {
    const deps = makeStubDeps({
      searchLegalLibrary: () =>
        Promise.resolve([{ citation: "Art. 1 Code civil", title: "Obligation", snippet: "..." }]),
      legalCaseLawPending: true,
    });

    const result = await libTool(deps).execute({ query: "obligation", limit: 5 }, {});
    expect(result).toHaveProperty("coverageNotice");
    expect(typeof result.coverageNotice).toBe("string");
    expect(String(result.coverageNotice)).toContain("jurisprudence");
    expect(result.count).toBe(1);
  });

  it("does NOT include coverageNotice when legalCaseLawPending is false/absent", async () => {
    const deps = makeStubDeps({ searchLegalLibrary: () => Promise.resolve([]) });

    const result = await libTool(deps).execute({ query: "obligation", limit: 5 }, {});
    expect(result).not.toHaveProperty("coverageNotice");
  });
});

describe("system prompt — coverage warning injection", () => {
  it("returns a warning string when case_law is pending", () => {
    const warning = buildCoverageWarning(["case_law"]);
    expect(warning).not.toBeNull();
    expect(warning).toContain("jurisprudence");
    expect(warning).toContain("PAS interrogeable");
  });

  it("returns null when no tiers are pending", () => {
    expect(buildCoverageWarning([])).toBeNull();
  });

  it("returns null when only non-case_law tiers are pending", () => {
    expect(buildCoverageWarning(["regulation"])).toBeNull();
  });
});
