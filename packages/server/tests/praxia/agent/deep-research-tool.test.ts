import { describe, it, expect, vi } from "vitest";
import { buildDeepResearchTool } from "../../../src/api/v1/praxia/agent/deep-research-tool";
import type { PraxiaSource } from "../../../src/api/v1/openai/system-persona";

/** Accès typé à l'`execute` d'un outil AI SDK pour les tests (évite `any`). */
const execOf = (t: unknown) =>
  (t as { execute: (a: Record<string, unknown>) => Promise<unknown> }).execute;

const SOURCES: PraxiaSource[] = [
  { n: 1, type: "document", label: "Pièce 3", snippet: "extrait", score: 0.9 },
];

describe("recherche_approfondie", () => {
  it("sans dossier ouvert → message, runDeepResearch NON appelé", async () => {
    const run = vi.fn();
    const tool = buildDeepResearchTool({ caseId: undefined, run });
    const out = await execOf(tool)({ question: "analyse le bail" });
    expect(JSON.stringify(out)).toMatch(/dossier/i);
    expect(run).not.toHaveBeenCalled();
  });

  it("avec dossier ouvert → runDeepResearch appelé, renvoie { ok, sources }", async () => {
    const run = vi.fn((_input: { question: string }) => Promise.resolve({ sources: SOURCES }));
    const tool = buildDeepResearchTool({ caseId: "case-1", run });
    const out = (await execOf(tool)({ question: "analyse le bail" })) as {
      ok: boolean;
      sources: PraxiaSource[];
    };
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0]).toMatchObject({ question: "analyse le bail" });
    expect(out.ok).toBe(true);
    expect(out.sources).toEqual(SOURCES);
  });

  it("« Arrêter » : le signal reçu par execute est transmis à la boucle de recherche", async () => {
    const run = vi.fn((_input: { question: string; signal?: AbortSignal }) => Promise.resolve({ sources: SOURCES }));
    const tool = buildDeepResearchTool({ caseId: "case-1", run });
    const controller = new AbortController();
    await (tool as unknown as { execute: (a: unknown, o: unknown) => Promise<unknown> }).execute(
      { question: "analyse le bail" },
      { abortSignal: controller.signal },
    );
    expect(run.mock.calls[0]?.[0]).toEqual({ question: "analyse le bail", signal: controller.signal });
  });
});
